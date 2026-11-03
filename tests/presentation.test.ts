import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine } from "../apps/server/src/engine.ts";
import { Store } from "../apps/server/src/store.ts";

test("like and follow ceremonies identify their participant without changing cultivation", () => {
  const store = new Store(":memory:");
  try {
    const engine = new Engine(store, () => 1000);
    const user = { id: "participant", name: "Thanh Huyền" };
    engine.ingest({
      id: "like",
      timestamp: 1000,
      source: "mock",
      type: "like",
      count: 3,
      user,
    });
    engine.ingest({
      id: "follow",
      timestamp: 1000,
      source: "mock",
      type: "follow",
      user,
    });
    const state = engine.snapshot();
    assert.deepEqual(
      state.ceremonies.map((c) => [c.action, c.userId]),
      [
        ["like", user.id],
        ["follow", user.id],
      ],
    );
    assert.equal(state.progress, 0);
    assert.equal(state.visitors.length, 1);
    assert.equal(state.totals.likes, 3);
    assert.equal(state.realms[0].tuVi, 0);
  } finally {
    store.close();
  }
});
