import { test, expect } from "@playwright/test";
import { startBrowserFixture, seedIdentity } from "./fixture.mjs";

// Each case owns its progress store, including submitted reviews and delayed draft writes.
let fixture: Awaited<ReturnType<typeof startBrowserFixture>>;
test.beforeEach(async () => {
  fixture = await startBrowserFixture();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await fixture?.stop();
});

// Original questions with the same structural shape as a diagram-matching task.
const options = Array.from({ length: 9 }, (_, index) => ({
  index: String.fromCharCode(65 + index),
  content: "",
}));
const labels = [
  "Reception",
  "Reading room",
  "Workshop",
  "Garden",
  "Cafe",
  "Studio",
];
const questions = [
  {
    questionJson: {
      questionType: "2",
      startIndex: 11,
      endIndex: 12,
      questionNum: 2,
      descriptions:
        "<div>Questions 11 and 12<br>Choose TWO letters, A–E.</div>",
      questions: [
        {
          number: 2,
          content: "Which TWO facilities are available?",
          options: [
            "A quiet room",
            "A workshop",
            "A pool",
            "A gym",
            "A cinema",
          ].map((content) => ({ content })),
        },
      ],
    },
    answerJson: [{ correctValue: ["0", "1"] }],
  },
  {
    questionJson: {
      questionType: "4",
      startIndex: 15,
      endIndex: 20,
      questionNum: 6,
      descriptions:
        "<div>Questions 15–20<br>Label the map below.<br>Write the correct letter, A–I.</div>",
      matchOptions: options,
      optionsImgSrc: "/media/original-layout-map.svg",
      questionsContent: `<div>${labels.map((label, index) => `&nbsp;${index + 15} ${label} ......`).join("<br>")}</div>`,
    },
    answerJson: labels.map((_, index) => ({
      correctValue: "1",
      explain:
        index === 0
          ? "Original explanation. Listen for “Monthly membership” and “register by email”. “conversation club” is outside this range."
          : "Original explanation.",
      ...(index === 0
        ? { sentenceList: [2, 4], positionSentence: "monthly membership" }
        : {}),
    })),
  },
];

test.beforeEach(async ({ page, context }) => {
  if (fixture.hosted) await seedIdentity(context);
  await page.route("**/api/items/demo-listening", async (route) => {
    const response = await route.fetch();
    const item = await response.json();
    item.data.questions = questions;
    await route.fulfill({ json: item });
  });
  await page.route("**/media/original-layout-map.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 400"><rect width="500" height="400" fill="white"/><text x="160" y="30" font-size="22">Learning centre</text><path d="M30 60H470V370H30Z M180 60V370 M330 60V370 M30 160H470 M30 270H470" fill="none" stroke="black" stroke-width="2"/><g font-size="26">' +
        options
          .map(
            (o, i) =>
              `<text x="${90 + (i % 3) * 150}" y="${125 + Math.floor(i / 3) * 105}">${o.index}</text>`,
          )
          .join("") +
        "</g></svg>",
    }),
  );
});

test("compact listening keeps the diagram next to a clickable matrix and preserves answers on refresh and review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/item/demo-listening");
  const panel = page.getByRole("region", { name: "地图匹配选项，可横向滚动" });
  await expect(panel).toBeVisible();
  const workspace = await page.locator(".pf-workarea").boundingBox();
  expect(workspace!.height).toBeGreaterThan(700);
  expect(workspace!.y).toBeLessThan(140);
  const choices = page.locator(".exam-choice-question");
  await choices.getByRole("checkbox").nth(0).check();
  await choices.getByRole("checkbox").nth(1).check();
  await expect(choices.getByRole("checkbox").nth(2)).toBeDisabled();
  await choices.getByRole("checkbox").nth(0).uncheck();
  await choices.getByRole("checkbox").nth(2).check();
  await expect(choices.getByRole("checkbox").nth(2)).toBeChecked();
  const map = await page.locator(".exam-map").boundingBox();
  const matrix = await panel.boundingBox();
  expect(map!.x + map!.width).toBeLessThan(matrix!.x);
  const first = page.getByRole("radio", { name: "第 15 题，B", exact: true });
  await first.check();
  await page.getByRole("radio", { name: "第 16 题，B", exact: true }).check();
  await expect(first).toBeChecked();
  await page.getByRole("radio", { name: "第 15 题，C", exact: true }).check();
  await expect(first).not.toBeChecked();
  await page
    .getByRole("radio", { name: "第 15 题，C", exact: true })
    .press("ArrowRight");
  await expect(
    page.getByRole("radio", { name: "第 15 题，D", exact: true }),
  ).toBeChecked();
  await page
    .getByRole("button", { name: "第 20 题，未作答", exact: true })
    .click();
  await expect(
    page.getByRole("radio", { name: "第 20 题，A", exact: true }),
  ).toBeFocused();
  await expect
    .poll(async () => {
      const progress = await page.evaluate(async () =>
        (await fetch("/api/progress")).json(),
      );
      return JSON.stringify(progress.drafts);
    })
    .toContain('"1:0":"3"');
  await page.reload();
  await expect(
    page.getByRole("radio", { name: "第 15 题，D", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("radio", { name: "第 16 题，B", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "交卷检查", exact: true }).click();
  await page.getByRole("button", { name: "确认交卷", exact: true }).click();
  await expect(
    page.getByText("Review · 作答复盘", { exact: true }),
  ).toBeVisible();
  const submittedRadio = page.getByRole("radio", {
    name: "第 15 题，D",
    exact: true,
  });
  await expect(submittedRadio).toBeChecked();
  await expect(submittedRadio).toBeEnabled();
  await expect(page.locator(".exam-matrix-feedback")).toHaveCount(6);
  await expect(page.locator(".exam-matrix-feedback").first()).toContainText(
    "正确答案",
  );
  await expect(page.locator(".exam-matrix-feedback").first()).toContainText(
    "答错",
  );
  const scoreBefore = await page
    .locator(".exam-session-status > strong")
    .textContent();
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
  const progressBefore = await page.evaluate(async () =>
    (await fetch("/api/progress")).json(),
  );
  await page.getByRole("radio", { name: "第 15 题，B", exact: true }).check();
  await expect(
    page.getByRole("radio", { name: "第 15 题，B", exact: true }),
  ).toBeChecked();
  await expect(page.locator(".exam-matrix-feedback").first()).toContainText(
    "答对",
  );
  await choices.getByRole("checkbox").nth(2).uncheck();
  await choices.getByRole("checkbox").nth(0).check();
  await expect(choices.getByRole("checkbox").nth(2)).toBeDisabled();
  await expect(choices.locator(".exam-status")).toHaveText("答对");
  await expect(page.locator(".exam-session-status > strong")).toHaveText(
    scoreBefore!,
  );
  const progressAfter = await page.evaluate(async () =>
    (await fetch("/api/progress")).json(),
  );
  expect({ ...progressAfter, updatedAt: undefined }).toEqual({
    ...progressBefore,
    updatedAt: undefined,
  });
  await page.reload();
  await expect(submittedRadio).toBeChecked();
  await expect(choices.getByRole("checkbox").nth(2)).toBeChecked();
});

test("mobile keeps the shell compact and confines the wide matrix to its own scroller", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/item/demo-listening");
  await expect(page.locator(".exam-map")).toBeVisible();
  const workarea = await page.locator(".pf-workarea").boundingBox();
  expect(workarea!.y).toBeLessThan(155);
  expect(workarea!.height).toBeGreaterThan(620);
  const sizes = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.width);
  const frame = page.locator(".exam-matrix-frame");
  expect(await frame.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  await page.getByRole("radio", { name: "第 20 题，I", exact: true }).check();
  await expect(
    page.getByRole("radio", { name: "第 20 题，I", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("button", { name: "交卷检查", exact: true }),
  ).toBeVisible();
});

test("listening review underlines evidence across lines, jumps to notes and retries", async ({
  page,
}) => {
  let calls = 0;
  await page.route(
    "**/api/items/demo-listening/listening-review/*",
    async (route) => {
      calls++;
      expect(route.request().method()).toBe("POST");
      expect(route.request().postData()).toBeNull();
      if (calls === 1) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({
        json: {
          evidence: [
            {
              line: 0,
              quotes: ["conversation club"],
              answer: "A",
              kind: "correct",
              explanation: "这里说明有会话俱乐部。",
            },
            {
              line: 2,
              quotes: ["library", "garden"],
              answer: "B",
              kind: "correct",
              explanation: "这里说明活动地点。",
            },
            {
              line: 3,
              quotes: ["no need to telephone"],
              answer: "C",
              kind: "distractor",
              explanation: "这里排除了电话报名。",
            },
            {
              line: 2,
              quotes: ["library"],
              answer: "A",
              kind: "correct",
              explanation: "同一句的另一条依据不应重复选段。",
            },
            {
              line: 1,
              quotes: ["invented quotation"],
              answer: "D",
              kind: "correct",
              explanation: "这条不应显示。",
            },
          ],
          unmentioned: ["录音没有提到游泳池。"],
        },
      });
    },
  );
  await page.goto("/#/item/demo-listening");
  await page.getByRole("button", { name: "交卷检查", exact: true }).click();
  await page.getByRole("button", { name: "确认交卷", exact: true }).click();
  expect(calls).toBe(0);
  await page.getByRole("button", { name: "查看第 11–12 题解析" }).click();
  const panel = page.getByRole("region", { name: "Listening transcript" });
  await expect(panel.getByText("解析暂不可用")).toBeVisible();
  await panel.getByRole("button", { name: "重试" }).click();
  await expect(panel.locator("u")).toHaveText([
    "conversation club",
    "library",
    "garden",
    "no need to telephone",
  ]);
  await expect(panel.locator(".exam-evidence-note")).toHaveCount(4);
  const selected = page.locator(".exam-segment-options input:checked");
  const dots = page.locator('.exam-segment-dot[aria-pressed="true"]');
  await expect(selected).toHaveCount(4);
  await expect(dots).toHaveCount(4);
  for (const index of [0, 1, 2, 3]) {
    await expect(
      page.locator(".exam-segment-options input").nth(index),
    ).toBeChecked();
  }
  await expect(
    page.locator(".exam-segment-options input").nth(1),
  ).toBeChecked();
  await page.getByRole("button", { name: /B · 依据/ }).click();
  await expect(panel.locator(".exam-evidence-note.focused")).toContainText(
    "这里说明活动地点。",
  );
  await page.locator(".exam-segment-options input").nth(2).uncheck();
  await expect(selected).toHaveCount(3);
  await page.getByRole("button", { name: "收起第 11–12 题解析" }).click();
  await expect(selected).toHaveCount(3);
  await expect(panel.locator("u")).toHaveCount(0);
  await expect(panel.locator(".exam-evidence-note")).toHaveCount(0);
  await page.getByRole("button", { name: "查看第 11–12 题解析" }).click();
  await expect(selected).toHaveCount(4);
  await page.getByRole("button", { name: "收起原文", exact: true }).click();
  const player = page.locator('audio[aria-label="听力录音"]');
  const timeBeforeMap = await player.evaluate(
    (node: HTMLAudioElement) => node.currentTime,
  );
  await page.getByRole("button", { name: "查看第 15 题解析" }).click();
  await expect(page.getByText("Original explanation.").first()).toBeVisible();
  await expect(panel.locator(".exam-evidence-status")).toHaveCount(0);
  await expect(panel.locator(".exam-evidence-note")).toHaveCount(0);
  await expect(panel.locator("#line-1.located")).toContainText("第 15 题依据");
  await expect(panel.locator("#line-1")).toBeInViewport();
  await expect(panel.locator("u")).toHaveText([
    "monthly membership",
    "register by email",
  ]);
  const sourceLinks = page.getByRole("navigation", { name: "跳到解析引用" });
  await expect(sourceLinks.getByRole("button")).toHaveText([
    "原文 · 00:05",
    "原文 · 00:13",
  ]);
  await sourceLinks.getByRole("button", { name: "原文 · 00:13" }).click();
  await expect(panel.locator("#line-3.located")).toBeInViewport();
  await expect(selected).toHaveCount(3);
  await expect(dots).toHaveCount(3);
  for (const index of [1, 2, 3]) {
    await expect(
      page.locator(".exam-segment-options input").nth(index),
    ).toBeChecked();
    await expect(page.locator(".exam-segment-dot").nth(index)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  await expect(player).toHaveJSProperty("paused", true);
  await expect(player).toHaveJSProperty("currentTime", timeBeforeMap);
  await page.getByRole("button", { name: "收起第 15 题解析" }).click();
  await expect(selected).toHaveCount(3);
  await expect(panel.locator(".located")).toHaveCount(0);
  await expect(panel.locator("u")).toHaveCount(0);
  await page.getByRole("button", { name: "查看第 15 题解析" }).click();
  await expect(panel.locator("#line-1.located")).toBeVisible();
  await page.getByRole("button", { name: "查看第 16 题解析" }).click();
  await expect(selected).toHaveCount(0);
  await expect(dots).toHaveCount(0);
  await expect(panel.locator(".located")).toHaveCount(0);
  await expect(sourceLinks).toHaveCount(0);
  expect(calls).toBe(3);
});

for (const width of [1440, 390]) {
  test(`opening another explanation replaces the segment selection without autoplay at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    // Use the original demo's four questions with one source locator per question.
    await page.unroute("**/api/items/demo-listening");
    let release: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/api/items/demo-listening/listening-review/*",
      async (route) => {
        const second = decodeURIComponent(route.request().url()).endsWith(
          "0:1",
        );
        if (second) await ready;
        await route.fulfill({
          json: {
            evidence: second
              ? [
                  {
                    line: 3,
                    quotes: ["email"],
                    answer: "twenty",
                    kind: "distractor",
                    explanation: "原创干扰项。",
                  },
                ]
              : [
                  {
                    line: 3,
                    quotes: ["email"],
                    answer: "Monday",
                    kind: "distractor",
                    explanation: "原创干扰项。",
                  },
                  {
                    line: 0,
                    quotes: ["Monday"],
                    answer: "Monday",
                    kind: "correct",
                    explanation: "原创正确依据。",
                  },
                  {
                    line: 2,
                    quotes: ["library"],
                    answer: "Monday",
                    kind: "correct",
                    explanation: "另一条原创依据。",
                  },
                ],
            unmentioned: [],
          },
        });
      },
    );
    await page.goto("/#/item/demo-listening");
    await page.getByRole("button", { name: "交卷检查", exact: true }).click();
    await page.getByRole("button", { name: "确认交卷", exact: true }).click();
    const inputs = page.locator(".exam-segment-options input");
    const checked = page.locator(".exam-segment-options input:checked");
    const player = page.locator('audio[aria-label="听力录音"]');
    await page
      .getByRole("button", { name: "查看第 1 题解析", exact: true })
      .click();
    // The unrelated sentence between the first and last evidence is included.
    await expect(checked).toHaveCount(4);
    await expect(inputs.nth(1)).toBeChecked();
    await expect(player).toHaveJSProperty("paused", true);
    await page.getByRole("button", { name: "播放所选", exact: true }).click();
    await expect(player).toHaveJSProperty("paused", false);
    await page
      .getByRole("button", { name: "查看第 2 题解析", exact: true })
      .click();
    // While AI is pending, use only the new question's source locator.
    await expect(checked).toHaveCount(1);
    await expect(inputs.nth(1)).toBeChecked();
    await expect(player).toHaveJSProperty("paused", true);
    release();
    await expect(inputs.nth(3)).toBeChecked();
    await expect(checked).toHaveCount(1);
    await expect(inputs.nth(1)).not.toBeChecked();
    await expect(player).toHaveJSProperty("paused", true);
    await expect(
      page.getByRole("button", { name: "播放所选", exact: true }),
    ).toBeEnabled();
    await page.reload();
    await expect(checked).toHaveCount(0);
    await expect(player).toHaveJSProperty("paused", true);
  });
}

for (const width of [1440, 390]) {
  test(`review answers start blurred and toggle independently at ${width}px`, async ({
    page,
  }) => {
    await page.route("**/api/items/demo-listening", async (route) => {
      const response = await route.fetch();
      const item = await response.json();
      const second = structuredClone(questions[0]);
      second.questionJson.startIndex = 21;
      second.questionJson.endIndex = 22;
      item.data.questions = [questions[0], second];
      await route.fulfill({ json: item });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/item/demo-listening");
    const first = page.locator(".exam-choice-question").first();
    const second = page.locator(".exam-choice-question").nth(1);
    await first.getByRole("checkbox").nth(2).check();
    await page.getByRole("button", { name: "交卷检查", exact: true }).click();
    await page.getByRole("button", { name: "确认交卷", exact: true }).click();
    const openExplanation = first.getByRole("button", {
      name: "查看第 11–12 题解析",
      exact: true,
    });
    const showAttempt = first.getByRole("button", {
      name: "显示第 11–12 题的作答",
      exact: true,
    });
    const hideAttempt = first.getByRole("button", {
      name: "隐藏第 11–12 题的作答",
      exact: true,
    });
    const toggle = first.getByRole("button", {
      name: "显示第 11–12 题答案",
      exact: true,
    });
    await openExplanation.click();
    await expect(showAttempt).toHaveAccessibleDescription("");
    await expect(showAttempt.locator("strong")).toHaveCSS(
      "filter",
      "blur(5px)",
    );
    await expect(showAttempt.locator("strong")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await showAttempt.click();
    await expect(hideAttempt).toHaveAccessibleDescription("C");
    await expect(hideAttempt.locator("strong")).toHaveCSS("filter", "none");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle).toHaveAccessibleDescription("");
    await expect(toggle.locator("strong")).toHaveCSS("filter", "blur(5px)");
    await expect(toggle.locator("strong")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await expect(
      first.locator(".exam-choice-correct, .exam-choice-verdict"),
    ).toHaveCount(0);
    await hideAttempt.press("Space");
    await expect(showAttempt.locator("strong")).toHaveCSS(
      "filter",
      "blur(5px)",
    );
    await toggle.click();
    const hide = first.getByRole("button", {
      name: "隐藏第 11–12 题答案",
      exact: true,
    });
    await expect(hide).toHaveAttribute("aria-pressed", "true");
    await expect(hide).toHaveAccessibleDescription("A, B");
    await expect(hide.locator("strong")).toHaveText("A, B");
    await expect(hide.locator("strong")).toHaveCSS("filter", "none");
    await expect(showAttempt).toHaveAttribute("aria-pressed", "false");
    await expect(first.locator(".exam-choice-correct")).toHaveCount(2);
    await expect(
      second.locator(".exam-choice-correct, .exam-choice-verdict"),
    ).toHaveCount(0);
    await hide.press("Space");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle).toHaveAccessibleDescription("");
    await expect(
      first.locator(".exam-choice-correct, .exam-choice-verdict"),
    ).toHaveCount(0);
    await toggle.press("Enter");
    await expect(hide).toHaveAttribute("aria-pressed", "true");
    await expect(hide).toHaveAccessibleDescription("A, B");
    await showAttempt.press("Enter");
    await first.getByRole("button", { name: "收起第 11–12 题解析" }).click();
    await openExplanation.click();
    await expect(showAttempt.locator("strong")).toHaveCSS(
      "filter",
      "blur(5px)",
    );
    await expect(page.locator(".practice-frame")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: `test-results/answer-revealed-${width}.png`,
      fullPage: true,
    });
    await hide.click();
    await page.screenshot({
      path: `test-results/answer-concealed-${width}.png`,
      fullPage: true,
    });
    await page.reload();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle).toHaveAccessibleDescription("");
    await expect(
      first.locator(".exam-choice-correct, .exam-choice-verdict"),
    ).toHaveCount(0);
    await openExplanation.click();
    await expect(showAttempt.locator("strong")).toHaveCSS(
      "filter",
      "blur(5px)",
    );
  });
}
