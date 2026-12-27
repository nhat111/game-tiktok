import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOTES,
  nextPhrase,
  renderEcho,
  renderPluck,
} from "../apps/web/src/pluck.ts";

const RATE = 44100;
function seeded(seed = 7) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}
const loudness = (samples: Float32Array, from: number, to: number) => {
  const part = samples.subarray(from * RATE, to * RATE);
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
};
/** Độ lớn của một tần số trong đoạn âm. */
function level(samples: Float32Array, frequency: number) {
  let re = 0,
    im = 0;
  samples.forEach((v, i) => {
    re += v * Math.cos((2 * Math.PI * frequency * i) / RATE);
    im += v * Math.sin((2 * Math.PI * frequency * i) / RATE);
  });
  return Math.hypot(re, im);
}

test("every note is in tune, never clips, and fades out instead of droning", () => {
  for (const note of NOTES) {
    const samples = renderPluck(note, RATE, 3, seeded());
    assert.ok(samples.every((v) => Math.abs(v) <= 0.8001));
    assert.ok(samples.every(Number.isFinite));
    assert.equal(Math.abs(samples[0]!), 0);
    assert.ok(Math.abs(samples.at(-1)!) < 1e-6);
    assert.ok(
      loudness(samples, 2, 2.5) < loudness(samples, 0.05, 0.3) * 0.12,
      `${note} Hz phải tắt dần`,
    );
    const ring = samples.subarray(0.1 * RATE, 0.9 * RATE);
    const right = level(ring, note);
    for (const cents of [-8, 8])
      assert.ok(
        right > level(ring, note * 2 ** (cents / 1200)),
        `${note} Hz lệch cao độ`,
      );
  }
});

test("phrases stay in the scale, leave silence between them, and do not repeat", () => {
  const rng = seeded(3),
    heard = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const { notes, length } = nextPhrase(rng);
    assert.ok(notes.length >= 3 && notes.length <= 5);
    for (const { note, gain } of notes) {
      assert.ok(note in NOTES);
      assert.ok(gain > 0 && gain <= 1);
    }
    assert.ok(length - notes.at(-1)!.at >= 1.9, "phải có quãng nghỉ");
    heard.add(notes.map((n) => n.note).join());
  }
  assert.ok(heard.size > 100);
});

test("the echo dies away", () => {
  const echo = renderEcho(RATE, seeded());
  assert.ok(loudness(echo, 1.8, 2.2) < loudness(echo, 0, 0.3) * 0.02);
});
