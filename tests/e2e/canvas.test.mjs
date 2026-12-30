// The canvas: the page is a sheet that is moved and zoomed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { canvas, enter, errors, field, looksRight, page, step } from "./panel.mjs";

const zoom = (name) => page.getByRole("group", { name: "Zoom" }).getByRole("button", { name });
const hand = () => zoom(/^Move the canvas/);
/** Where the page is, how large it looks and the size its document believes it has. */
const sheet = () =>
  page.evaluate(() => {
    const frame = document.querySelector("iframe");
    const { x, y, width } = frame.getBoundingClientRect();
    const scale = width / frame.clientWidth;
    return { x, y, scale, inner: [frame.clientWidth, frame.clientHeight], scrolled: frames[0].scrollY };
  });
const area = () => page.locator("[data-canvas]").boundingBox();
/** Waits until the page is where expected, give or take a pixel. */
async function reaches(expected, message) {
  let now;
  for (let i = 0; i < 40; i++) {
    now = await sheet();
    if (Object.entries(expected).every(([key, value]) => Math.abs(now[key] - value) < (key === "scale" ? 0.005 : 1.5)))
      return now;
    await page.waitForTimeout(25);
  }
  assert.fail(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(now)}`);
}
/** A point of the background, to the left of the page when it is fitted. */
const background = async () => {
  const { x, y } = await area();
  return [x + 10, y + 300];
};
async function drag([x, y], dx, dy) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}
async function pinch(dy, times = 1) {
  await page.keyboard.down("Control");
  for (let i = 0; i < times; i++) await page.mouse.wheel(0, dy);
  await page.keyboard.up("Control");
}

let fitted;
const fit = async () => {
  await zoom("Fit to the canvas").click();
  const { x, y, scale } = fitted;
  await reaches({ x, y, scale }, "fitted again");
};
step("the page starts fitted, with room around it", async () => {
  await enter();
  await canvas().getByRole("heading", { level: 1 }).waitFor();
  fitted = await sheet();
  const { x, y, width } = await area();
  assert.ok(fitted.x > x && fitted.y > y);
  assert.ok(fitted.x + 1440 * fitted.scale < x + width);
  assert.equal(await zoom("Fit to the canvas").getAttribute("aria-disabled"), "true");
  await looksRight("canvas");
});

step("dragging the background moves the page", async () => {
  await drag(await background(), 60, 40);
  await reaches({ x: fitted.x + 60, y: fitted.y + 40, scale: fitted.scale }, "dragged");
  // The wheel over the background does too.
  await page.mouse.wheel(20, 30);
  await reaches({ x: fitted.x + 40, y: fitted.y + 10 }, "with the wheel");
  await fit();
});

step("it is never lost out of sight", async () => {
  const { x, y, width, height } = await area();
  await page.mouse.move(...(await background()));
  for (let i = 0; i < 5; i++) await page.mouse.wheel(-3000, -3000);
  await reaches({ x: x + width - 80, y: y + height - 80 }, "as far as it goes");
  await fit();
});

step("pinching zooms towards the pointer, without changing the document", async () => {
  // Over the page, where the events belong to its document.
  const at = [fitted.x + 200, fitted.y + 150];
  await page.mouse.move(...at);
  await pinch(-20, 3);
  const scale = fitted.scale * Math.exp(0.6);
  const ratio = scale / fitted.scale;
  const now = await reaches(
    { scale, x: at[0] - 200 * ratio, y: at[1] - 150 * ratio },
    "the point under the pointer stays",
  );
  assert.deepEqual(now.inner, fitted.inner, "the page does not notice");
  assert.equal(now.scrolled, 0);
  await looksRight("zoomed in");
  await pinch(25, 30);
  await reaches({ scale: 0.1 }, "the smallest");
  assert.equal(await zoom("Zoom out").getAttribute("aria-disabled"), "true");
  await fit();
});

step("the buttons go through round values", async () => {
  await zoom("Zoom in").click();
  await reaches({ scale: 0.5 }, "one step");
  await zoom("Zoom in").click();
  await reaches({ scale: 0.75 }, "two steps");
  await zoom("Zoom out").click();
  await reaches({ scale: 0.5 }, "back");
  await zoom(/zoom to 100%/).click();
  await reaches({ scale: 1 }, "actual size");
  assert.equal(await zoom(/zoom to 100%/).innerText(), "100%");
});

step("zoomed in, the wheel scrolls the page and then uncovers the rest of it", async () => {
  const { x, y, height } = await area();
  await page.mouse.move(x + 200, y + 300);
  const before = await sheet();
  await page.mouse.wheel(150, 0);
  await reaches({ x: before.x - 150, y: before.y }, "sideways");
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(60);
  }
  const { inner } = await reaches({ y: y + height - 64 - before.inner[1] }, "its bottom edge is in sight");
  assert.equal(inner[1], before.inner[1]);
  const end = await page.evaluate(() => {
    const root = frames[0].document.documentElement;
    return Math.abs(root.scrollHeight - root.clientHeight - root.scrollTop) < 2;
  });
  assert.ok(end, "the page is at its end");
});

step("choosing a section in the list brings it into view", async () => {
  await page
    .getByRole("list", { name: "Sections" })
    .getByRole("link", { name: /Products/ })
    .click();
  await page.getByRole("heading", { name: "Products", level: 1 }).waitFor();
  await page.getByRole("list", { name: "Sections" }).getByRole("link", { name: /Hero/ }).click();
  await page.waitForFunction(() => {
    const canvas = document.querySelector("[data-canvas]").getBoundingClientRect();
    const frame = document.querySelector("iframe");
    const { top, bottom } = frame.contentDocument.querySelector("[data-cms-block]").getBoundingClientRect();
    const [y, scale] = [frame.getBoundingClientRect().top, frame.getBoundingClientRect().width / frame.clientWidth];
    return y + bottom * scale > canvas.top + 79 && y + top * scale < canvas.bottom - 79;
  });
  await fit();
});

step("with the hand or Space, the page is dragged without touching it", async () => {
  const over = [fitted.x + 200, fitted.y + 200];
  const address = page.url();
  await drag(over, 200, 250);
  await reaches({ x: fitted.x, y: fitted.y }, "without the hand it stays");
  assert.equal(await page.evaluate(() => String(frames[0].getSelection())), "", "no text is left selected");
  await hand().click();
  await drag(over, 50, 30);
  await reaches({ x: fitted.x + 50, y: fitted.y + 30 }, "with the hand");
  assert.equal(page.url(), address, "nothing was selected");
  await looksRight("hand");
  await hand().click();
  await zoom("Fit to the canvas").click();

  // Pressing the background takes the focus away from the buttons.
  await page.mouse.click(...(await background()));
  await page.keyboard.down("Space");
  await page.locator("[data-grab]").waitFor();
  await drag(over, 50, 30);
  await page.keyboard.up("Space");
  await reaches({ x: fitted.x + 50, y: fitted.y + 30 }, "with Space");
  await page.locator("[data-grab]").waitFor({ state: "detached" });
  await zoom("Fit to the canvas").click();

  // While writing, it is a space.
  await field("Title").focus();
  await field("Title").evaluate((input) => input.setSelectionRange(input.value.length, input.value.length));
  await page.keyboard.down("Space");
  assert.equal(await page.locator("[data-grab]").count(), 0);
  await page.keyboard.up("Space");
  assert.match(await field("Title").inputValue(), / $/);
});

step("another size starts fitted, and without tools the page fills the space", async () => {
  await zoom("Zoom in").click();
  await page.getByRole("radio", { name: "Phone" }).click();
  await page.waitForFunction(() => frames[0].innerWidth === 390);
  await reaches({ scale: 1 }, "it fits");
  await page.getByRole("radio", { name: "Desktop" }).click();
  await reaches({ x: fitted.x, y: fitted.y, scale: fitted.scale }, "fitted");

  await page.getByRole("button", { name: "Preview" }).click();
  await zoom("Zoom in").waitFor({ state: "detached" });
  const { x, y } = await area();
  await reaches({ x, y }, "from edge to edge");
  await page.getByRole("button", { name: "Preview" }).click();
  await reaches({ x: fitted.x, y: fitted.y, scale: fitted.scale }, "back on the canvas");
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
