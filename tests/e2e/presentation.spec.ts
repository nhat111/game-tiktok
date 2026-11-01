import { test, expect, seed, fixedTime } from "./fixture";

for (const scenario of [
  { count: 0, width: 1080, height: 1920 },
  { count: 4, width: 390, height: 844 },
  { count: 40, width: 1080, height: 1920 },
  { count: 40, width: 390, height: 844 },
]) {
  test(`upper HUD clears ${scenario.count} disciples at ${scenario.width}px`, async ({
    page,
    temple,
  }) => {
    seed(temple, scenario.count);
    if (scenario.count === 40) {
      for (let i = 0; i < 3; i++) temple.engine.ingest({
        id: `layout-gift:${i}`, type: "gift", source: "mock", timestamp: fixedTime,
        user: { id: `seed:${i}`, name: ["Vân Tiêu", "Thanh Huyền", "Hàn Lập"][i] },
        giftId: "mock-linh-thach", giftName: "Linh Thạch", count: 3 - i,
        streakId: `layout:${i}`, final: true,
      });
    }
    await page.setViewportSize({
      width: scenario.width,
      height: scenario.height,
    });
    await page.goto("/overlay?capture=1");
    await page.waitForFunction(() => window.__TEMPLE_STATS__?.ready);
    await page.evaluate(() => document.fonts.ready);
    const stage = (await page.locator(".temple-stage").boundingBox())!;
    const hud = (await page.getByTestId("stream-hud").boundingBox())!;
    expect(
      ((hud.y + hud.height - stage.y) / stage.height) * 1920,
    ).toBeLessThanOrEqual(480);
    expect(hud.x).toBeGreaterThanOrEqual(stage.x);
    expect(hud.x + hud.width).toBeLessThanOrEqual(stage.x + stage.width + 1);
    await expect(
      page.getByRole("progressbar", { name: "Linh khí tông môn" }),
    ).toBeVisible();
    expect(await page.getByRole("button").count()).toBe(0);
    const guide = (await page.locator(".stream-comment-guide span").boundingBox())!;
    const information = (await page.getByTestId("stream-information").boundingBox())!;
    expect(guide.y + guide.height).toBeLessThanOrEqual(information.y + information.height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `docs/qa/livestream-${scenario.count}-${scenario.width}.png`,
      animations: "disabled",
    });
  });
}

test("breakthrough and approved vow share the bounded upper information slot", async ({
  page,
  temple,
}) => {
  seed(temple, 40);
  await page.clock.setFixedTime(new Date(fixedTime));
  await page.setViewportSize({ width: 1080, height: 1920 });
  await page.goto("/overlay");
  await page.waitForFunction(() => window.__TEMPLE_STATS__?.ready);
  temple.engine.ingest({
    id: "presentation-gift",
    type: "gift",
    source: "mock",
    timestamp: fixedTime,
    user: { id: "seed:0", name: "Vân Tiêu" },
    giftId: "mock-tien-dan",
    giftName: "Cửu Chuyển Kim Đan",
    count: 1,
    streakId: "presentation",
    final: true,
  });
  await expect(page.locator(".offering-note")).toContainText("Đột phá Trúc Cơ");
  const slot = (await page.getByTestId("stream-information").boundingBox())!;
  expect(slot.y + slot.height).toBeLessThanOrEqual(480);
  await expect(page.locator(".stream-thanks")).toHaveCount(0);
  await page.screenshot({
    path: "docs/qa/livestream-breakthrough.png",
    animations: "disabled",
  });
});
