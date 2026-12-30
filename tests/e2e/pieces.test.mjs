// Video, gallery, questions and testimonial: put together in the panel, and as visitors use them.
import assert from "node:assert/strict";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, open, publishButton, saved, sql, step } = panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const back = () => settings().getByRole("button", { name: "Back to Columns" }).click();
const picker = () => panel.page.getByRole("dialog", { name: "Choose an image" });
const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const piece = (type) =>
  draft()
    .pages[0].blocks.find(({ type }) => type === "columns")
    .props.columns.flatMap(({ pieces }) => pieces)
    .find((piece) => piece.type === type)?.props;

async function add(column, name) {
  await settings()
    .getByRole("button", { name: `Add to column ${column}` })
    .click();
  await panel.page.getByRole("menuitem", { name, exact: true }).click();
  await settings().getByRole("heading", { name, exact: true }).waitFor();
}
async function pickImage(label, within = settings()) {
  await within.getByRole("button", { name: `Choose: ${label}` }).click();
  await saved(() => picker().getByRole("list").getByRole("button").first().click());
  await picker().waitFor({ state: "detached" });
}

/** In the middle of the page: at the bottom, the bar of the open piece would be over it. */
async function press(locator, position) {
  await locator.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await locator.click({ position });
}

step("a video is any address of YouTube or Vimeo, and nothing else", async () => {
  await enter();
  await panel.page.getByRole("button", { name: "Add section after" }).click();
  await panel.page.getByRole("option", { name: /Columns/ }).click();
  await add(1, "Video");
  await field("Title").fill("A run, from start to end");
  await field("Video").fill("https://example.com/film.mp4");
  await settings().getByText("Paste the address of a YouTube or Vimeo video.").waitFor();
  await looksRight("wrong video");
  await field("Title").focus();
  assert.equal(await field("Video").inputValue(), "https://example.com/film.mp4", "what was pasted is not lost");
  await saved(() => field("Video").fill("https://youtu.be/dQw4w9WgXcQ?si=share"));
  assert.equal(piece("video").url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(await settings().getByText("Paste the address").count(), 0);
  await field("Title").focus();
  assert.equal(await field("Video").inputValue(), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  await saved(() => panel.page.getByRole("button", { name: "Undo" }).click());
  await saved(() => panel.page.getByRole("button", { name: "Redo" }).click());
  assert.equal(await field("Video").inputValue(), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

  await pickImage("Cover");
  await canvas().getByText("A run, from start to end").waitFor();
  assert.equal(await canvas().locator("[data-inkrivet-video]").count(), 0, "it does not play while editing");
  await looksRight("video");
  await back();
});

step("the images of a gallery are chosen one by one", async () => {
  await add(1, "Gallery");
  for (const [index, alt] of ["A run", "The same run"].entries()) {
    await settings().getByRole("button", { name: "Add", exact: true }).click();
    const item = settings().getByRole("group", { name: `${index + 1} of ${index + 1}` });
    await pickImage("Image", item);
    await saved(() => item.getByLabel("Alternative text").fill(alt));
  }
  assert.deepEqual(
    piece("gallery").images.map(({ alt }) => alt),
    ["A run", "The same run"],
  );
  const last = settings().getByRole("group", { name: "2 of 2" });
  const inLast = () => last.evaluate((item) => item.contains(document.activeElement));
  await settings().getByRole("heading").focus();
  // The page is loaded again after saving, and then it can be pressed.
  for (let i = 0; i < 20 && !(await inLast()); i++) {
    await press(canvas().getByRole("img", { name: "The same run" }), { x: 5, y: 5 });
    await panel.page.waitForTimeout(100);
  }
  assert.ok(await inLast(), "the one that was pressed");
  await looksRight("gallery");
  await settings().getByRole("tab", { name: "Style" }).click();
  await saved(() => settings().getByRole("radio", { name: "Four" }).click());
  // The panel stays in the tab that was open.
  await settings().getByRole("tab", { name: "Content" }).click();
  await back();
});

step("an answer is written on the page, with links", async () => {
  await add(2, "Questions and answers");
  await saved(async () => {
    await settings().getByRole("button", { name: "Add", exact: true }).click();
    await field("Question").fill("Can I leave?");
    await field("Answer").fill("Whenever you want.");
  });
  const answer = canvas().getByText("Whenever you want.");
  // Past its last word: that is where the cursor goes.
  await press(answer);
  const bar = panel.page.getByRole("toolbar", { name: "Format of Answer" });
  await bar.waitFor();
  await saved(async () => {
    await panel.page.keyboard.type(" Really.");
    await bar.getByRole("button", { name: "Bold" }).click();
  });
  assert.deepEqual(piece("faq").items, [
    { question: "Can I leave?", answer: { runs: [{ text: "Whenever you want. Really.", bold: true }] } },
  ]);
  assert.equal(await field("Answer").inputValue(), "Whenever you want. Really.");
  // Done writing, the page is loaded again.
  await panel.page.evaluate(() => {
    document.querySelector("iframe").contentDocument.body.dataset.old = "yes";
  });
  await panel.page.keyboard.press("Escape");
  await panel.page.waitForFunction(() => {
    const { contentDocument } = document.querySelector("iframe");
    return !contentDocument.body?.dataset.old && contentDocument.readyState === "complete";
  });
  // Pressing the question edits it, and does not close its answer.
  await press(canvas().getByText("Can I leave?"));
  await panel.page.getByRole("toolbar", { name: "Format of Question" }).waitFor();
  await answer.waitFor();
  await panel.page.keyboard.press("Escape");
  await panel.page.waitForFunction(() => document.activeElement?.value === "Can I leave?");
  await looksRight("questions and answers");
  await back();
});

step("a testimonial needs who says it", async () => {
  await add(2, "Testimonial");
  await saved(() => field("Quote").fill("Nobody checks the jobs by hand anymore."));
  await back();
  await publishButton().click();
  await panel.page
    .getByRole("dialog")
    .getByRole("button", { name: /Testimonial, Who says it/ })
    .click();
  await saved(() => field("Who says it").fill("Ana Ruiz"));
  await saved(() => field("Role or company").fill("Operations"));
  await pickImage("Photo");
  await looksRight("testimonial");
  await publishButton().click();
  await confirmButton().click();
  await panel.page.getByRole("dialog").waitFor({ state: "detached" });
});

step("a visitor plays the video there, and until then nobody else knows", async () => {
  const tab = await open();
  const asked = [];
  await tab.route(/youtube|vimeo|ytimg/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "<title>player</title>" });
  });
  await tab.goto(panel.site);
  const play = tab.getByRole("link", { name: "A run, from start to end" });
  await play.scrollIntoViewIfNeeded();
  await looksRight("public pieces", tab);
  assert.deepEqual(asked, []);
  const before = await tab.locator("[data-inkrivet-video]").boundingBox();
  await play.focus();
  await tab.keyboard.press("Enter");
  const player = tab.locator("iframe[title='A run, from start to end']");
  await player.waitFor();
  assert.deepEqual(asked, ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0"]);
  assert.ok(await player.evaluate((frame) => frame === document.activeElement));
  const { width, height } = await player.boundingBox();
  assert.deepEqual([width, height], [before.width, before.height]);
  assert.equal(new URL(tab.url()).pathname, "/");

  // The answers open one by one, also with the keyboard.
  const answer = tab.getByText("Whenever you want. Really.");
  assert.equal(await answer.isVisible(), false);
  await tab.locator("summary", { hasText: "Can I leave?" }).focus();
  await tab.keyboard.press("Enter");
  await answer.waitFor();
  await looksRight("an open answer", tab);

  const across = () =>
    tab
      .getByRole("list")
      .filter({ has: tab.getByRole("img", { name: "The same run" }) })
      .evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(" ").length);
  assert.equal(await across(), 4);
  await tab.setViewportSize({ width: 390, height: 844 });
  assert.equal(await across(), 2, "on a phone they would be too small");
  await looksRight("public pieces on a phone", tab);
  await tab.close();

  const html = await panel.publicHtml();
  assert.match(
    html,
    /<a [^>]*href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"/,
    "without JavaScript it leads there",
  );
  assert.deepEqual(errors, []);
});
