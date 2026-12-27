import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../apps/server/src/engine.ts";
import { Store } from "../apps/server/src/store.ts";
import {
  CFG,
  Combat,
  STEP_1_RULES,
  newSave,
  need,
  parseCommand,
} from "../packages/shared/src/combat.ts";
import type { CombatPacket, LiveEvent } from "../packages/shared/src/index.ts";

const seeded = (s: number) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

let eventId = 0;
const say = (
  user: string,
  text: string,
  source: LiveEvent["source"] = "mock",
): LiveEvent => ({
  id: `e${++eventId}`,
  type: "comment",
  source,
  timestamp: 1,
  user: { id: user, name: `Tên ${user}` },
  text,
});

/** Đồng hồ của engine đi cùng nhịp với trận đánh. */
function room(store = new Store(":memory:"), seed = 1) {
  let now = 1_000_000;
  const engine = new Engine(store, () => now, seeded(seed));
  const run = (ms: number, each?: (packet: CombatPacket) => void) => {
    for (let t = 0; t < ms; t += CFG.tickMs) {
      now += CFG.tickMs;
      const packet = engine.advance();
      each?.(packet);
    }
  };
  return { store, engine, run };
}
const levels = (engine: Engine) =>
  Object.fromEntries(engine.snapshot().visitors.map((v) => [v.id, v.level]));

test("40 viewers fight for an hour, level up at a similar pace, and keep everything after a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "danh-quai-"));
  const db = join(dir, "test.sqlite");
  try {
    const { store, engine, run } = room(new Store(db));
    const random = seeded(7);
    const next = Array.from({ length: 40 }, () => random() * 30_000);
    let clock = 0,
      wins = 0,
      losses = 0,
      bosses = 0,
      largest = 0;
    run(60 * 60_000, (packet) => {
      clock += CFG.tickMs;
      largest = Math.max(largest, JSON.stringify(packet).length);
      for (const fx of packet.fx)
        if (fx.t === "end") {
          if (fx.win) wins++;
          else losses++;
          if (fx.win && fx.boss) bosses++;
        }
      next.forEach((at, i) => {
        if (clock < at) return;
        next[i] = clock + 20_000 + random() * 20_000;
        engine.ingest(say(`v${i}`, "đánh"));
      });
    });
    const before = levels(engine);
    const reached = Object.values(before);
    assert.equal(reached.length, 40);
    assert.ok(Math.min(...reached) >= 10, `thấp nhất ${Math.min(...reached)}`);
    assert.ok(Math.max(...reached) <= 25, `cao nhất ${Math.max(...reached)}`);
    assert.ok(bosses >= 10, `${bosses} boss`);
    assert.ok(wins > losses * 5, `${wins} thắng, ${losses} thua`);
    assert.ok(largest < 8000, `gói lớn nhất ${largest} byte`);
    engine.battle.flush();
    store.close();

    const again = room(new Store(db));
    assert.equal(again.engine.snapshot().visitors.length, 0);
    for (const id of Object.keys(before)) again.engine.ingest(say(id, "hi"));
    assert.deepEqual(levels(again.engine), before);
    assert.equal(again.engine.advance().stage, 1);
    again.store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one viewer alone can clear waves and beat the first boss", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { store, engine, run } = room(undefined, seed);
    const random = seeded(seed + 100);
    let beaten = false;
    run(10 * 60_000, (packet) => {
      if (random() < 0.01) engine.ingest(say("solo", "đánh"));
      if (!engine.battle.has("solo")) engine.ingest(say("solo", "đánh"));
      beaten ||= packet.fx.some((fx) => fx.t === "end" && fx.boss && fx.win);
    });
    assert.ok(beaten, `seed ${seed}`);
    store.close();
  }
});

test("step 1 keeps to one school, one monster and one boss, with no loot or boss charge", () => {
  const combat = new Combat(seeded(3), STEP_1_RULES);
  for (let i = 0; i < 10; i++) combat.join(newSave(`p${i}`, `p${i}`));
  const kinds = new Set<string>(),
    names = new Set<string>(),
    events = new Set<string>();
  for (let t = 0; t < 60 * 60_000; t += CFG.tickMs) {
    for (const f of combat.active) f.lastSeen = combat.now;
    for (const e of combat.tick()) events.add(e.t);
    for (const m of combat.mobs) {
      kinds.add(m.kind);
      names.add(m.name);
    }
  }
  assert.deepEqual([...kinds].sort(), ["boss", "co"]);
  assert.deepEqual([...names].sort(), ["Cáo Lửa", "Hổ Vương Tuyết Nha"]);
  for (const off of ["drop", "charge", "break", "smash"])
    assert.ok(!events.has(off), off);
  assert.ok(combat.active.every((f) => !Object.keys(f.gear).length));
});

test("gifts thank the giver without changing level, exp or strength", () => {
  const { store, engine, run } = room();
  engine.ingest(say("free", "hi"));
  engine.ingest({
    id: "big",
    type: "gift",
    source: "mock",
    timestamp: 1,
    user: { id: "giver", name: "Người tặng" },
    giftId: "mock-phi-kiem",
    giftName: "Thái Ất Phi Kiếm",
    count: 100,
    streakId: "s",
    final: true,
  });
  assert.deepEqual(levels(engine), { free: 1, giver: 1 });
  assert.equal(engine.snapshot().session.gifts[0].score, 5000);
  assert.ok(engine.snapshot().announcements.some((a) => a.kind === "gift"));
  run(60_000);
  const { free, giver } = levels(engine);
  assert.equal(free, giver);
  store.close();
});

test("viewers who go quiet leave and return with their level; seats are reused", () => {
  const { store, engine, run } = room();
  engine.ingest(say("a", "hi"));
  assert.equal(engine.snapshot().visitors[0].slot, 2);
  run(CFG.leaveMs + 1000);
  assert.deepEqual(engine.snapshot().visitors, []);
  const saved = engine.battle.top(1)[0];
  assert.ok(saved.level > 1);
  engine.ingest(say("b", "hi"));
  engine.ingest(say("a", "tui về rồi"));
  assert.deepEqual(levels(engine), { b: 1, a: saved.level });
  assert.deepEqual(
    engine.snapshot().visitors.map((v) => v.slot),
    [2, 1],
  );
  store.close();
});

test("level 10 needs a tribulation; the realm changes and the board follows", () => {
  const { store, engine, run } = room();
  engine.battle.players.put(
    "mock",
    [{ ...newSave("a", "A", "kiem", 10), exp: need(10) }],
    1,
  );
  engine.ingest(say("a", "độ kiếp"));
  run(400);
  const state = engine.snapshot();
  const success = state.ceremonies.some(
    (c) => c.action === "tribulation-success",
  );
  assert.equal(success, true);
  assert.equal(state.visitors[0].level, 11);
  assert.equal(state.visitors[0].realmName, "Luyện Khí");
  assert.equal(state.realms[0].level, 11);
  assert.equal(state.totals.breakthroughs, 1);
  store.close();
});

test("test events stay out of a TikTok session, and the two never share levels", () => {
  const { store, engine } = room();
  engine.battle.players.put("mock", [newSave("a", "A", "kiem", 50)], 1);
  engine.ingest(say("a", "hi"));
  assert.deepEqual(levels(engine), { a: 50 });
  engine.setConnector({
    mode: "tiktok",
    state: "connected",
    detail: "",
    attempt: 0,
  });
  assert.deepEqual(levels(engine), {});
  assert.equal(engine.ingest(say("a", "đánh")).result, "ignored");
  assert.deepEqual(levels(engine), {});
  engine.ingest(say("a", "đánh", "tiktok"));
  assert.deepEqual(levels(engine), { a: 1 });
  store.close();
});

test("a new session starts from stage 1 and keeps the people on the field", () => {
  const { store, engine, run } = room();
  engine.ingest(say("a", "hi"));
  let stage = 1;
  run(6 * 60_000, (packet) => (stage = packet.stage));
  assert.ok(stage > 1);
  const before = levels(engine);
  engine.newSession();
  assert.deepEqual(levels(engine), before);
  assert.equal(engine.advance().stage, 1);
  store.close();
});

test("combat packets carry seat numbers, never viewer ids", () => {
  const { store, engine, run } = room();
  const event = say("secret-viewer-id", "đánh");
  engine.ingest({
    ...event,
    user: { id: "secret-viewer-id", name: "An" },
  } as LiveEvent);
  run(60_000, (packet) =>
    assert.ok(!JSON.stringify(packet).includes("secret-viewer-id")),
  );
  store.close();
});

test("a version 1 database moves its cultivators to the players table once", () => {
  const dir = mkdtempSync(join(tmpdir(), "danh-quai-"));
  const path = join(dir, "old.sqlite");
  try {
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE state (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
      CREATE TABLE events (id TEXT PRIMARY KEY, payload TEXT NOT NULL, result TEXT NOT NULL, received_at INTEGER NOT NULL);
      CREATE TABLE config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      PRAGMA user_version=1;`);
    old.prepare("INSERT INTO state VALUES(1,?)").run(
      JSON.stringify({
        version: 1,
        seq: 5,
        progress: 42,
        milestones: [],
        mappings: [],
        ceremonies: [],
        recent: [],
        prayers: [],
        cooldowns: {},
        streaks: {},
        prayerId: 0,
        visitors: [{ id: "x" }],
        cultivators: {
          k: { userId: "k", userName: "Kim", tuVi: 100, realmIndex: 3 },
        },
      }),
    );
    old.close();
    for (let open = 0; open < 2; open++) {
      const store = new Store(path),
        engine = new Engine(store, () => 1000);
      assert.equal(engine.snapshot().progress, 42);
      assert.equal(engine.snapshot().realms[0].userName, "Kim");
      assert.equal(engine.snapshot().realms[0].level, 31);
      assert.equal(engine.snapshot().realms[0].realmName, "Kim Đan");
      assert.ok(!("cultivators" in store.load<object>()!));
      store.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only a whole comment is a command, with or without accents, case or marks", () => {
  for (const text of ["đánh", "ĐÁNH", "danh", " !đánh ", "Đánh!!!", "chém"])
    assert.equal(parseCommand(text), "danh", text);
  assert.equal(parseCommand("Độ kiếp"), "dokiep");
  assert.equal(parseCommand("!dan"), "tu");
  for (const text of ["đánh đi anh em", "", "constructor", "123", "tu sĩ"])
    assert.equal(parseCommand(text), undefined, text);
});

test("a player sees its own level, health and cooldowns, and cannot skip them", () => {
  const { engine, run } = room();
  const me = () => engine.battle.status("web:me")!;
  assert.equal(engine.battle.status("web:me"), null);
  engine.ingest(say("web:me", "cho vào với"));
  assert.deepEqual(
    { ...me(), slot: 0 },
    {
      name: "Tên web:me",
      slot: 0,
      level: 1,
      realmName: "Phàm Nhân",
      exp: 0,
      need: need(1),
      hp: me().maxHp,
      maxHp: me().maxHp,
      skillMs: 0,
      healMs: 0,
      reviveMs: 0,
      riteReady: false,
    },
  );
  run(2000);
  assert.equal(engine.ingest(say("web:me", "đánh")).result, "skill");
  assert.equal(me().skillMs, CFG.skillCdMs);
  run(4000);
  assert.equal(me().skillMs, CFG.skillCdMs - 4000);
  assert.equal(engine.ingest(say("web:me", "đánh")).result, "cooldown");
  assert.equal(engine.ingest(say("web:me", "độ kiếp")).result, "not-ready");
  assert.equal(engine.ingest(say("web:me", "tu")).result, "heal");
  assert.equal(me().healMs, CFG.healCdMs);

  const combat = engine.battle["combat"];
  const fighter = combat.field.get("web:me")!;
  fighter.hp = 0;
  fighter.downUntil = combat.now + CFG.reviveMs;
  assert.deepEqual([me().hp, me().reviveMs], [0, CFG.reviveMs]);
  assert.equal(engine.ingest(say("web:me", "đánh")).result, "down");
  let up = false;
  run(CFG.reviveMs + CFG.restMs + 1000, () => {
    if (me().hp > 0) up ||= me().reviveMs === 0;
  });
  assert.ok(up);

  run(CFG.leaveMs + 60_000);
  assert.equal(engine.battle.status("web:me"), null);
});
