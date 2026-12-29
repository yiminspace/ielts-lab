import { test, expect } from "@playwright/test";
import { startBrowserFixture, seedIdentity } from "./fixture.mjs";

let fixture: Awaited<ReturnType<typeof startBrowserFixture>>;
test.beforeEach(async ({ page, context }) => {
  fixture = await startBrowserFixture();
  if (fixture.hosted) await seedIdentity(context);
  await page.route("**/api/items/demo-listening", async (route) => {
    const response = await route.fetch();
    const item = await response.json();
    item.data.questions = [
      {
        questionJson: {
          questionType: "4",
          startIndex: 15,
          endIndex: 20,
          questionNum: 6,
          descriptions:
            "<p>Questions 15–20</p><p>Which topic will each speaker discuss? Choose SIX answers, A–G.</p>",
          optionsTitle: "<p>Topics</p>",
          matchOptions: [
            "Finding a first job",
            "Planning a community project",
            "Learning from a business setback",
            "Working across different countries",
            "Managing a small budget",
            "Adapting to new markets",
            "Supporting a local charity",
          ].map((content, i) => ({
            index: String.fromCharCode(65 + i),
            content: `<strong>${content}</strong>`,
          })),
          questionsContent:
            "<p>Speakers</p>" +
            ["Alex", "Blair", "Casey", "Drew", "Eden", "Frankie"]
              .map((name, i) => `<p>${15 + i} ${name} ......</p>`)
              .join(""),
        },
        answerJson: Array.from({ length: 6 }, () => ({
          correctValue: "1",
          explain: "Original explanation.",
        })),
      },
    ];
    await route.fulfill({ json: item });
  });
});
test.afterEach(async ({ page }) => {
  await page.close();
  await fixture.stop();
});

for (const width of [1440, 390]) {
  test(`matching dropdown shows descriptions and keeps a compact answer at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/item/demo-listening");
    const first = page.getByRole("combobox", {
      name: "第 15 题答案",
      exact: true,
    });
    await expect(first).toBeVisible();
    await expect(first.locator("option").nth(2)).toHaveText(
      "B — Planning a community project",
    );
    await first.selectOption("1");
    await expect(
      first.locator("..").locator(".matching-select-value"),
    ).toHaveText("B");
    await expect(first).toHaveAttribute(
      "title",
      "B — Planning a community project",
    );
    await first.selectOption("");
    await expect(first).toHaveValue("");
    await first.focus();
    await expect(first).toBeFocused();
    await first.press("Tab");
    await expect(
      page.getByRole("combobox", { name: "第 16 题答案", exact: true }),
    ).toBeFocused();
    await first.selectOption("1");
    await page
      .getByRole("combobox", { name: "第 16 题答案", exact: true })
      .selectOption("1");
    await expect
      .poll(async () =>
        page.evaluate(async () =>
          JSON.stringify((await (await fetch("/api/progress")).json()).drafts),
        ),
      )
      .toContain('"0:1":"1"');
    await page.reload();
    await expect(first).toHaveValue("1");
    await expect(
      page.getByRole("combobox", { name: "第 16 题答案", exact: true }),
    ).toHaveValue("1");
    expect((await first.boundingBox())!.width).toBeLessThanOrEqual(100);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await first.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath("matching.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: "交卷检查", exact: true }).click();
    await page.getByRole("button", { name: "确认交卷", exact: true }).click();
    await expect(first).toBeEnabled();
    await expect(
      first.locator("..").locator(".matching-select-value"),
    ).toHaveText("B");
    await expect(page.locator(".exam-session-status > strong")).toHaveText(
      "2 / 6",
    );
    await expect
      .poll(async () => {
        const progress = await page.evaluate(async () =>
          (await fetch("/api/progress")).json(),
        );
        return (
          progress.attempts.length > 0 &&
          progress.drafts["demo-listening"]?.submitted === true
        );
      })
      .toBe(true);
    const beforeReview = await page.evaluate(async () =>
      (await fetch("/api/progress")).json(),
    );
    const third = page.getByRole("combobox", {
      name: "第 17 题答案",
      exact: true,
    });
    const thirdWrap = page.locator("#question-0\\:2");
    await expect(third).toBeEnabled();
    await expect(third).toHaveValue("");
    await expect(thirdWrap).toContainText("未作答");
    await third.selectOption("0");
    await expect(
      third.locator("..").locator(".matching-select-value"),
    ).toHaveText("A");
    await expect(thirdWrap).toContainText("答错");
    await third.selectOption("1");
    await expect(
      third.locator("..").locator(".matching-select-value"),
    ).toHaveText("B");
    await expect(thirdWrap).toContainText("答对");
    await expect(page.locator(".exam-session-status > strong")).toHaveText(
      "2 / 6",
    );
    await page
      .getByRole("button", { name: "查看第 17 题解析", exact: true })
      .click();
    await expect(page.locator("#solution-0\\:2")).toContainText(
      "你的答案：未作答",
    );
    const afterReview = await page.evaluate(async () =>
      (await fetch("/api/progress")).json(),
    );
    expect({ ...afterReview, updatedAt: undefined }).toEqual({
      ...beforeReview,
      updatedAt: undefined,
    });
    await page.reload();
    await expect(first).toHaveValue("1");
    await expect(third).toHaveValue("");
    await expect(thirdWrap).toContainText("未作答");
    const attemptId = beforeReview.attempts[0]?.id;
    expect(attemptId).toBeTruthy();
    await page.goto(`/#/item/demo-listening?review=${attemptId}`);
    await expect(page.getByText(/逐题解析对照当前本地标准答案/)).toBeVisible();
    await expect(third).toBeEnabled();
    const beforeHistoryReview = await page.evaluate(async () =>
      (await fetch("/api/progress")).json(),
    );
    await third.selectOption("1");
    await expect(thirdWrap).toContainText("答对");
    await page.reload();
    await expect(page.getByText(/逐题解析对照当前本地标准答案/)).toBeVisible();
    await expect(third).toHaveValue("");
    await expect(thirdWrap).toContainText("未作答");
    const afterHistoryReview = await page.evaluate(async () =>
      (await fetch("/api/progress")).json(),
    );
    expect({ ...afterHistoryReview, updatedAt: undefined }).toEqual({
      ...beforeHistoryReview,
      updatedAt: undefined,
    });
    expect(afterHistoryReview.drafts).toEqual(beforeReview.drafts);
    expect(afterHistoryReview.attempts).toEqual(beforeReview.attempts);
  });
}
