// Videos that play by themselves, and galleries: several photos at once, and enlarging them. On Cronda.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, open, photo, publishButton, saved, sql, step } = panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const picker = () => panel.page.getByRole("dialog", { name: "Choose images" });
const library = () => picker().getByRole("list", { name: "Library" }).getByRole("button");
const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const piece = (type) =>
  draft()
    .pages[0].blocks.find(({ type }) => type === "columns")
    .props.columns.flatMap(({ pieces }) => pieces)
    .find((piece) => piece.type === type)?.props;
const tab = (name) => settings().getByRole("tab", { name }).click();
const choose = (group, name) =>
  saved(() => settings().getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click());
async function add(name) {
  await settings().getByRole("button", { name: "Add to column 1" }).click();
  await panel.page.getByRole("menuitem", { name, exact: true }).click();
  await settings().getByRole("heading", { name, exact: true }).waitFor();
}
async function upload(...files) {
  const chooser = panel.page.waitForEvent("filechooser");
  await picker().getByRole("button", { name: "Upload photos" }).click();
  await (await chooser).setFiles(files);
}
const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

step("a video starts at the second that is chosen", async () => {
  await enter();
  await panel.page.getByRole("button", { name: "Add section after" }).click();
  await panel.page.getByRole("option", { name: /Columns/ }).click();
  // On closing, the library takes the focus to the section: a menu open by then would close.
  await panel.page.getByRole("dialog").waitFor({ state: "detached" });
  await add("Video");
  const start = () => field("Start at");
  assert.equal(await start().count(), 0, "there is no video yet");
  await saved(async () => {
    await field("Title").fill("A run");
    await field("Video").fill("https://youtu.be/dQw4w9WgXcQ?t=1m30s");
  });
  assert.equal(piece("video").url, `${YOUTUBE}&t=90`);
  assert.equal(await start().inputValue(), "1:30");
  await start().fill("2:");
  await settings().getByText("Write minutes and seconds, such as 1:30.").waitFor();
  await looksRight("wrong time");
  await saved(() => start().fill("2:05"));
  assert.equal(piece("video").url, `${YOUTUBE}&t=125`);
  await saved(() => start().fill(""));
  assert.equal(piece("video").url, YOUTUBE);
  await field("Title").focus();
  assert.equal(await start().inputValue(), "0:00");
  await saved(() => start().fill("9"));

  await tab("Style");
  await saved(async () => {
    await settings().getByRole("radio", { name: "By itself, muted and repeating" }).click();
  });
  await choose("Rounded corners", "MD");
  assert.equal(
    await canvas()
      .locator(".video")
      .evaluate((video) => getComputedStyle(video).borderRadius),
    "16px",
  );
  assert.equal(await canvas().locator("[data-loop]").count(), 0, "it does not play while editing");
  await looksRight("video");
  await tab("Content");
  await settings().getByRole("button", { name: "Back to Columns" }).click();
});

step("several photos are uploaded and chosen at once", async () => {
  await add("Gallery");
  await settings().getByRole("button", { name: "Add images" }).click();
  await library().first().waitFor();
  const before = await library().count();
  const [red, green, blue] = [
    await photo("red.jpg", "#a33"),
    await photo("green.jpg", "#3a3"),
    await photo("blue.jpg", "#33a"),
  ];
  // One that is wrong does not lose the rest.
  await upload(red, { ...green, name: "broken.jpg", buffer: green.buffer.subarray(0, 300) }, blue);
  await picker().getByText("broken.jpg: The image is damaged or incomplete.").waitFor();
  assert.equal(await library().count(), before + 1);
  assert.equal(await library().first().getAttribute("aria-pressed"), "true", "what arrived is already chosen");
  await library().last().click();
  await picker().getByRole("button", { name: "Add 2 images" }).waitFor();
  await looksRight("choosing several");
  await saved(() => picker().getByRole("button", { name: "Go on with the rest" }).click());
  await picker().waitFor({ state: "detached" });
  const { images } = piece("gallery");
  assert.equal(images.length, 3);
  assert.equal(new Set(images.map(({ imageId }) => imageId)).size, 3);

  // Only from the library, and changing one's mind.
  await settings().getByRole("button", { name: "Add images" }).click();
  await library().nth(1).click();
  await library().nth(0).click();
  await library().nth(1).click();
  await saved(() => picker().getByRole("button", { name: "Add 1 image" }).click());
  assert.equal(piece("gallery").images.length, 4);
  // The last one is removed: with three it is enough.
  await saved(() =>
    settings().getByRole("group", { name: "4 of 4" }).getByRole("button", { name: "Remove" }).last().click(),
  );

  for (const [i, name] of ["Red", "Another run", "Blue"].entries()) {
    const item = settings().getByRole("group", { name: `${i + 1} of 3` });
    await saved(() => item.getByLabel("Alternative text").fill(name));
  }
  await saved(() => settings().getByRole("group", { name: "1 of 3" }).getByLabel("Caption").fill("All of it red"));
  await canvas().getByText("All of it red").waitFor();
  await tab("Style");
  await choose("Pressing one enlarges it", "Yes");
  assert.equal(piece("gallery").enlarge, "yes");
  await looksRight("gallery");
  await publishButton().click();
  await confirmButton().click();
  await panel.page.getByText("Your site already shows it.").waitFor();
});

/** What it asks YouTube for, without asking. */
async function visit(options) {
  const visitor = await open();
  if (options) await visitor.emulateMedia(options);
  const asked = [];
  await visitor.route(/youtube|ytimg/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "<title>player</title>" });
  });
  await visitor.goto(panel.site);
  return { visitor, asked };
}

step("the video plays by itself when it comes into sight, except for whoever wants less movement", async () => {
  const player = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=9";
  const { visitor, asked } = await visit();
  assert.deepEqual(asked, [], "not before");
  await visitor.locator("[data-inkrivet-video]").scrollIntoViewIfNeeded();
  await visitor.locator("iframe[title='A run']").waitFor();
  assert.deepEqual(asked, [`${player}&mute=1&loop=1&playlist=dQw4w9WgXcQ`]);
  assert.ok(await visitor.evaluate(() => document.activeElement === document.body), "it does not take the focus");
  await visitor.close();

  const calm = await visit({ reducedMotion: "reduce" });
  await calm.visitor.locator("[data-inkrivet-video]").scrollIntoViewIfNeeded();
  await calm.visitor.waitForTimeout(500);
  assert.deepEqual(calm.asked, []);
  await calm.visitor.getByRole("link", { name: "A run", exact: true }).click();
  await calm.visitor.locator("iframe[title='A run']").waitFor();
  assert.deepEqual(calm.asked, [player], "with sound: it was pressed");
  await calm.visitor.close();
});

step("a photo is enlarged over the page, and from there the rest", async () => {
  const { visitor } = await visit();
  const large = visitor.getByRole("dialog", { name: "Image" });
  const red = visitor.getByRole("link", { name: "Red" });
  await red.focus();
  await visitor.keyboard.press("Enter");
  await large.getByRole("img", { name: "Red" }).waitFor();
  await large.getByText("All of it red · 1 of 3").waitFor();
  const [shown, full] = [await large.boundingBox(), visitor.viewportSize()];
  assert.deepEqual([shown.width, shown.height], [full.width, full.height]);
  await looksRight("enlarged photo", visitor);
  await visitor.keyboard.press("ArrowRight");
  await large.getByRole("img", { name: "Another run" }).waitFor();
  await large.getByRole("button", { name: "Next" }).click();
  await large.getByRole("img", { name: "Blue" }).waitFor();
  await large.getByRole("button", { name: "Next" }).click();
  await large.getByRole("img", { name: "Red" }).waitFor();
  await visitor.keyboard.press("Escape");
  await large.waitFor({ state: "hidden" });
  assert.ok(await red.evaluate((link) => link === document.activeElement));

  await visitor.setViewportSize({ width: 375, height: 700 });
  await visitor.getByRole("link", { name: "Blue" }).click();
  await looksRight("enlarged on a phone", visitor);
  assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await large.getByRole("button", { name: "Close" }).click();
  await large.waitFor({ state: "hidden" });
  assert.equal(new URL(visitor.url()).pathname, "/");
  await visitor.close();
  assert.match(
    await panel.publicHtml(),
    /<a [^>]*href="[^"]*\/_cms\/media\/img_[^"]*"/,
    "without JavaScript it opens it",
  );
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
