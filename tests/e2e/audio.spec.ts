import { test, expect } from "./fixture";
test("sound is off until tapped, can be switched off again, and is absent from the admin preview", async ({
  page,
}) => {
  await page.goto("/admin");
  const on = page.getByRole("button", { name: "Bật âm thanh", exact: true });
  const off = page.getByRole("button", { name: "Tắt âm thanh", exact: true });
  await expect(on).toHaveCount(0);
  await page.addInitScript(() => {
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const view = window as Window & { notesStarted?: number };
      view.notesStarted = (view.notesStarted ?? 0) + 1;
      return original.apply(this, args);
    };
  });
  await page.goto("/game");
  const started = () =>
    page.evaluate(
      () => (window as Window & { notesStarted?: number }).notesStarted ?? 0,
    );
  await expect(on).toBeVisible();
  expect(await started()).toBe(0);
  await on.click();
  await expect(off).toBeVisible();
  await expect.poll(started).toBeGreaterThan(0);
  await off.click();
  await expect(on).toBeVisible();
});
