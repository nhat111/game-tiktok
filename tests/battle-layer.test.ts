import { test } from "node:test";
import assert from "node:assert/strict";
import type { CombatPacket, LiveEvent } from "../packages/shared/src/index.ts";
import {
  battleSeat,
  mobSpot,
  ROOMY_SLOTS,
} from "../apps/web/src/discipleLayout.ts";

// Phaser cần vài thứ của trình duyệt ngay lúc import.
const globals = globalThis as any;
globals.Image ??= class {};
globals.HTMLCanvasElement ??= class {};
const context = new Proxy(
  {},
  {
    get: (_target, key) =>
      key === "getImageData"
        ? (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
          })
        : () => ({ addColorStop() {} }),
    set: () => true,
  },
);
globals.document ??= {
  documentElement: {},
  createElement: () => ({
    getContext: () => context,
    parentNode: { removeChild() {} },
  }),
};
globals.window ??= {
  location: { href: "http://localhost/" },
  addEventListener() {},
  removeEventListener() {},
  Image: globals.Image,
  HTMLCanvasElement: globals.HTMLCanvasElement,
};

const { BattleLayer } = await import("../apps/web/src/battleLayer.ts");
const { Engine } = await import("../apps/server/src/engine.ts");
const { Store } = await import("../apps/server/src/store.ts");

/** Vật thể giả: nhớ các giá trị được gán, và hàm nào cũng trả về chính nó như Phaser. */
function thing(kind: string, live: Set<any>, state: Record<string, any> = {}) {
  const self: any = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === "destroy") return () => live.delete(self);
      const setter = /^set([A-Z]\w*)$/.exec(key);
      return (...args: any[]) => {
        if (setter) {
          const name = setter[1][0].toLowerCase() + setter[1].slice(1);
          if (name === "position") [target.x, target.y] = args;
          else target[name] = args[0];
        } else if (key !== "clear") {
          for (const value of args)
            assert.ok(Number.isFinite(value), `${kind}.${key}(${args})`);
          target.calls = (target.calls ?? 0) + 1;
        } else target.calls = 0;
        return self;
      };
    },
  });
  live.add(self);
  return self;
}
function fakeScene() {
  const images = new Set<any>(),
    texts = new Set<any>(),
    graphics = new Set<any>();
  return {
    images,
    texts,
    graphics,
    scene: {
      add: {
        image: (x: number, y: number, key: string) =>
          thing("image", images, { x, y, key }),
        text: () => thing("text", texts, { text: "" }),
        graphics: () => thing("graphics", graphics),
      },
      textures: { exists: () => true, get: () => ({ setFilter() {} }) },
    } as any,
  };
}

function play(viewers: number, ms: number, each?: (p: CombatPacket) => void) {
  let now = 1000,
    seed = 9;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const engine = new Engine(new Store(":memory:"), () => now, rng);
  const say = (n: number, text: string) =>
    engine.ingest({
      id: `${now}:${n}:${text}`,
      type: "comment",
      source: "mock",
      timestamp: 1,
      user: { id: `v${n}`, name: `Người ${n}` },
      text,
    } satisfies LiveEvent);
  for (let n = 0; n < viewers; n++) say(n, "hi");
  const fake = fakeScene();
  const roomy = viewers <= ROOMY_SLOTS;
  const layer = new BattleLayer((slot) =>
    slot >= 0 && slot < 40 ? battleSeat(slot, roomy) : undefined,
  );
  layer.create(fake.scene);
  const banners = new Set<string>();
  for (let t = 0; t < ms; t += 200) {
    now += 200;
    if (t % 11_000 === 0)
      for (let n = 0; n < viewers; n++) say(n, n % 3 ? "đánh" : "tu");
    const packet = engine.advance();
    layer.receive(packet);
    each?.(packet);
    for (let frame = 0; frame < 4; frame++) {
      layer.update(t + frame * 50, false, 2);
      for (const text of fake.texts)
        if (text.visible && String(text.text).includes("ải"))
          banners.add(text.text);
    }
  }
  engine.store.close();
  return { layer, fake, banners };
}

test("drawing follows a real fight: monsters appear and vanish, banners name the boss and the result", () => {
  const seen = new Set<string>();
  const { layer, fake, banners } = play(5, 8 * 60_000, (p) =>
    p.mobs.forEach((m) => seen.add(m.kind)),
  );
  assert.deepEqual([...seen].sort(), ["boss", "co"]);
  assert.equal(layer.active, true);
  assert.ok(fake.images.size <= 12, `${fake.images.size} hình`);
  assert.equal(fake.texts.size, 17);
  const all = [...banners].join("|");
  assert.match(all, /Hổ Vương Tuyết Nha\nBoss ải 1/);
  assert.match(all, /Qua ải 1\nĐánh mạnh nhất: Người \d/);
});

test("40 people for ten minutes with a hidden tab never piles up monsters", () => {
  const { layer, fake } = play(40, 60_000);
  const mobs = (id: number): CombatPacket => ({
    stage: 1,
    wave: 1,
    waves: 5,
    fighting: true,
    boss: null,
    hp: 1,
    leftMs: 1,
    mobs: [{ id, kind: "co", hp: 1 }],
    fighters: [[0, 100]],
    fx: [],
  });
  for (let id = 1000; id < 4000; id++) layer.receive(mobs(id));
  assert.ok(fake.images.size <= 8, `${fake.images.size} hình`);
  layer.clear();
  assert.equal(fake.images.size, 0);
  assert.equal(layer.active, false);
});

test("seats stay inside the frame and rows do not overlap, big or small", () => {
  for (const [roomy, slots] of [
    [true, ROOMY_SLOTS],
    [false, 40],
  ] as const)
    for (let slot = 0; slot < slots; slot++) {
      const seat = battleSeat(slot, roomy);
      assert.ok(seat.x - seat.labelWidth / 2 >= 0, `${slot}`);
      assert.ok(seat.x + seat.labelWidth / 2 <= 1080, `${slot}`);
      assert.ok(seat.y + 50 <= 1920, `${slot}`);
    }
  for (let count = 1; count <= 4; count++)
    for (let i = 0; i < count; i++) {
      const spot = mobSpot(i, count, false);
      assert.ok(spot.x - spot.size / 2 >= 0 && spot.x + spot.size / 2 <= 1080);
      assert.ok(spot.y < battleSeat(0, true).y - 60);
    }
});
