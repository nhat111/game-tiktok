import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { Engine } from "../apps/server/src/engine.ts";
import { Store } from "../apps/server/src/store.ts";
import { checkName } from "../apps/server/src/names.ts";
import { PLAY_LIMITS, PublicPlay, addressOf } from "../apps/server/src/play.ts";
import { CFG } from "../packages/shared/src/combat.ts";
import type { LiveEvent, PlayUpdate } from "../packages/shared/src/index.ts";

function room(store = new Store(":memory:"), open = true) {
  let now = 1_000_000;
  const engine = new Engine(
    store,
    () => now,
    () => 0.5,
  );
  const play = new PublicPlay(engine, open);
  const run = (ms: number) => {
    for (let t = CFG.tickMs; t <= ms; t += CFG.tickMs) {
      now += CFG.tickMs;
      engine.advance();
      if (t % 1000 === 0) play.tick();
      if (t % 2000 === 0) engine.tick();
    }
  };
  const visit = (address = "1.1.1.1") => {
    const heard: PlayUpdate[] = [];
    let closed = false;
    const connection = play.connect(
      address,
      (update) => heard.push(update),
      () => {
        closed = true;
        play.disconnect(connection);
      },
    );
    const say = (message: unknown) => {
      const from = heard.length;
      play.receive(connection, JSON.stringify(message));
      return heard[from];
    };
    return {
      heard,
      say,
      join: (name: string, token?: string) =>
        say({ type: "join", name, ...(token ? { token } : {}) }),
      act: (act: string) => say({ type: "act", act }),
      leave: () => play.disconnect(connection),
      get id() {
        return connection.id;
      },
      get closed() {
        return closed;
      },
    };
  };
  const names = () =>
    engine
      .snapshot()
      .visitors.map((v) => v.name)
      .sort();
  return { engine, play, run, visit, names, store };
}

test("one person is enough to start a fight, and bots give their places to real players", () => {
  const { run, visit, names, engine } = room();
  run(5000);
  assert.deepEqual(names(), [], "sân trống thì không có người máy");
  const first = visit("1.0.0.1");
  assert.equal(first.join("Bông")!.fighter!.name, "Bông");
  assert.equal(names().length, 5);
  assert.equal(names().filter((n) => n.endsWith("(máy)")).length, 4);
  run(1200);
  assert.ok(engine.advance().mobs.length > 0, "quái phải tới ngay");

  const friends = ["Mây", "Gió", "Mưa", "Nắng"].map((name, i) => {
    const friend = visit(`1.0.0.${i + 2}`);
    assert.ok(friend.join(name)!.fighter);
    return friend;
  });
  assert.deepEqual(names(), ["Bông", "Gió", "Mây", "Mưa", "Nắng"].sort());
  for (const friend of friends) friend.leave();
  run(PLAY_LIMITS.graceMs + 2000);
  assert.equal(names().filter((n) => n.endsWith("(máy)")).length, 4);
  first.leave();
  run(PLAY_LIMITS.graceMs + 2000);
  assert.deepEqual(names(), []);
});

test("nobody can act as someone else, with their name or with their public id", () => {
  const { run, visit, engine } = room();
  const owner = visit("1.0.0.1"),
    thief = visit("2.0.0.2");
  const { token } = owner.join("Bông")!;
  run(2000);
  assert.match(thief.join("bong")!.error!, /tên này/);
  assert.equal(thief.act("danh")!.error, "Bạn chưa ở trên sân.");

  const publicId = engine
    .snapshot()
    .visitors.find((v) => v.name === "Bông")!.id;
  assert.ok(!JSON.stringify(engine.snapshot()).includes(token!));
  // Lấy mã công khai làm mã bí mật thì chỉ được một nhân vật mới.
  const other = thief.join("Kẻ trộm", publicId.slice(4).padEnd(43, "0"))!;
  assert.equal(other.fighter!.level, 1);
  assert.notEqual(thief.id, owner.id);
  assert.equal(thief.act("danh")!.result, "skill");
  assert.equal(engine.battle.status(owner.id!)!.skillMs, 0);
  assert.equal(owner.act("danh")!.result, "skill");
});

test("the secret brings back the same character after a reload, and levels survive a restart", () => {
  const { run, visit, store, play, engine } = room();
  const first = visit();
  const { token } = first.join("Bông")!;
  const id = first.id!;
  for (let i = 0; i < 40; i++) {
    first.act("danh");
    run(10_000);
  }
  const { level } = engine.battle.status(id)!;
  assert.ok(level > 1);
  assert.ok(engine.snapshot().realms.some((r) => r.userId === id));
  first.leave();
  run(PLAY_LIMITS.graceMs - 2000);
  const again = visit();
  assert.equal(again.join("tên khác", token)!.fighter!.name, "Bông");
  assert.equal(again.id, id);
  run(PLAY_LIMITS.graceMs);
  assert.ok(engine.battle.has(id), "có mạng lại thì không bị rời sân");
  play.setOpen(true);
  engine.battle.flush();

  const next = room(store);
  assert.equal(next.visit().join("Bông", token)!.fighter!.level, level);
  const saved = store.db
    .prepare("SELECT DISTINCT source FROM players")
    .all() as { source: string }[];
  assert.deepEqual(
    saved.map((row) => row.source),
    ["web"],
    "người máy không được lưu",
  );
});

test("flooding is refused, then disconnected, and does not lock out the neighbours", () => {
  const { run, visit } = room();
  const spammer = visit();
  spammer.join("Bông");
  run(2000);
  for (let i = 0; i < 100; i++) spammer.act("danh");
  assert.ok(spammer.closed);
  assert.equal(
    spammer.heard.filter((u) => /nhanh quá/.test(u.error ?? "")).length,
    1,
  );
  assert.ok(visit("9.9.9.9").join("Gió")!.fighter);
  run(5000);
  assert.ok(visit().join("Mây")!.fighter, "cùng wifi vẫn vào được");
});

test("one address cannot fill the field, and a full field says so", () => {
  const { visit, run, names } = room();
  let refused = "";
  for (let i = 0; i < 12; i++) {
    refused = visit("5.5.5.5").join(`Ban ${"abcdefghijkl"[i]}`)!.error ?? "";
    run(200);
  }
  assert.match(refused, /quá nhiều người/);
  assert.equal(names().length, PLAY_LIMITS.playersPerAddress);
  for (let i = 8; i < CFG.maxField; i++)
    assert.ok(visit(`6.6.6.${i}`).join(`So ${i}`)!.fighter, `người ${i}`);
  assert.equal(names().length, CFG.maxField);
  assert.match(visit("7.7.7.7").join("Muộn")!.error!, /đủ 40 người/);

  const crowd = room();
  let error = "";
  for (let i = 0; i < PLAY_LIMITS.joinsInAll + 1; i++) {
    const guest = crowd.visit(`8.8.${i}.1`);
    error = guest.join(`So ${i}`)!.error ?? "";
    if (guest.id) crowd.engine.battle.leave(guest.id);
  }
  assert.match(error, /quá đông/);
});

test("the owner can remove a player and close the page; both stick", () => {
  const { play, visit, run, engine, store } = room();
  const rude = visit("3.3.3.3"),
    friend = visit("4.4.4.4");
  const { token } = rude.join("Phiền")!;
  friend.join("Mây");
  assert.equal(play.kick("tiktok-viewer"), false);
  assert.equal(play.kick(rude.id!), true);
  assert.match(rude.heard.at(-1)!.error!, /mời bạn ra/);
  assert.equal(rude.act("danh")!.fighter, null);
  assert.match(visit("3.3.3.3").join("Khác")!.error!, /mời ra/);
  run(PLAY_LIMITS.kickMs + 1000);
  assert.match(visit("3.3.3.3").join("Phiền", token)!.error!, /mời ra/);
  assert.ok(visit("3.3.3.3").join("Khác")!.fighter);

  friend.join("Mây");
  play.setOpen(false);
  assert.equal(engine.snapshot().visitors.length, 0);
  assert.match(friend.heard.at(-1)!.error!, /đóng/);
  assert.match(friend.join("Mây")!.error!, /đóng/);
  assert.equal(new PublicPlay(engine, true).open, false);
  assert.equal(new PublicPlay(new Engine(store), true).open, false);
});

test("web players never enter a TikTok session or its saved characters", () => {
  const { play, engine, visit, run, store } = room();
  const guest = visit();
  guest.join("Bông");
  const id = guest.id!;
  engine.setConnector({
    mode: "tiktok",
    state: "connected",
    detail: "",
    attempt: 0,
  });
  run(1000);
  assert.equal(play.open, false);
  assert.equal(engine.battle.has(id), false);
  assert.match(guest.join("Bông")!.error!, /đóng/);
  const event: LiveEvent = {
    id: "e1",
    type: "comment",
    source: "tiktok",
    timestamp: 1,
    user: { id: "77", name: "Người xem" },
    text: "đánh",
  };
  engine.ingest(event);
  run(60_000);
  assert.deepEqual(
    engine.snapshot().visitors.map((v) => v.id),
    ["77"],
    "không có người máy trong buổi live",
  );
  engine.battle.flush();
  assert.equal(engine.battle.players.get("tiktok", id), undefined);
  // Mở lại game sau buổi live: phiên vẫn là của TikTok nên trang web vẫn đóng.
  assert.equal(new PublicPlay(new Engine(store), true).open, false);
});

test("public play starts closed on a PC", () => {
  const { visit } = room(undefined, false);
  assert.match(visit().join("Bông")!.error!, /đóng/);
});

test("names: length, letters, and rude words however they are typed", () => {
  for (const name of [
    "Kang",
    "Vân Tiêu",
    "Địch Lệ",
    "Buổi Sáng",
    "Các Bạn",
    "Niger",
    "Dư Mạnh",
    "Đức Đụng",
    "Đĩa Bay",
    "Hồn Lớn",
    "剑仙 88",
    "Bi_99",
  ])
    assert.deepEqual(checkName(name), { name }, name);
  assert.deepEqual(checkName("  Vân   Tiêu "), { name: "Vân Tiêu" });
  assert.deepEqual(checkName("𝓚𝓪𝓷𝓰"), { name: "Kang" });
  for (const name of [
    "",
    "a",
    "a".repeat(17),
    "...",
    "<b>x</b>",
    "a\u202Eb",
    "ab\u200Bc",
    "Каng",
    "ㅤㅤㅤ",
    "địt mẹ",
    "Đ Ị T",
    "djt.lồn",
    "ĐỊTTTT",
    "đụ má",
    "dit me",
    "d1t m3",
    "vcl",
    "FuCk you",
    "f.u.c.k",
    "fuuuck",
    "n1gger",
    "𝓯𝓾𝓬𝓴",
  ])
    assert.ok("error" in checkName(name), name);
});

test("addresses: proxy headers count only behind the proxy, one IPv6 home is one address", () => {
  const request = (headers: Record<string, string>) =>
    ({
      headers,
      socket: { remoteAddress: "10.0.0.1" },
    }) as unknown as IncomingMessage;
  const forwarded = { "x-forwarded-for": "1.2.3.4, 10.9.9.9" };
  assert.equal(addressOf(request(forwarded), true), "1.2.3.4");
  assert.equal(addressOf(request(forwarded), false), "10.0.0.1");
  assert.equal(
    addressOf(request({ ...forwarded, "true-client-ip": "5.6.7.8" }), true),
    "5.6.7.8",
  );
  const home = (tail: string) =>
    addressOf(request({ "cf-connecting-ip": `2001:db8:1:2:${tail}` }), true);
  assert.equal(home("a:b:c:d"), home("1:2:3:4"));
});
