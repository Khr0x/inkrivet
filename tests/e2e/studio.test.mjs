import assert from "node:assert/strict";
import { test } from "node:test";
import { invite, startApi, stop } from "../../scripts/local-site.mjs";
import {
  EMAIL,
  PASSWORD,
  api,
  browser,
  canvas,
  confirmButton,
  context,
  env,
  errors,
  field,
  looksRight,
  open,
  page,
  publicHtml,
  publishButton,
  saved,
  site,
  sql,
  status,
  stored,
} from "./panel.mjs";

test("without a session, the panel only shows the sign-in screen", async () => {
  await page.goto(`${site}/admin/pg_home/blk_intro`);
  await page.getByRole("heading", { name: "Sign in to your site" }).waitFor();
  await looksRight("sign in");
  await field("Email").fill(EMAIL);
  await field("Password").fill("I do not know it yet");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Wrong email or password.").waitFor();

  const reply = await fetch(`${site}/admin`);
  assert.equal(reply.headers.get("cache-control"), "private, no-store");
  assert.equal(reply.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(reply.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal((await fetch(`${site}/internal/v1/ready`)).status, 404);
});

test("the invitation creates the password and works only once", async () => {
  const link = await invite(env);
  await page.goto(link);
  await page.getByRole("heading", { name: "Create your password" }).waitFor();
  assert.equal(await field("Email").inputValue(), EMAIL);
  await looksRight("invitation");
  const submit = page.getByRole("button", { name: "Save and sign in" });
  await field("Password").fill("seven.7");
  await field("Repeat the password").fill("seven.7");
  await submit.click();
  await page.getByText("Use at least 8 characters.").waitFor();
  await field("Password").fill(PASSWORD);
  await field("Repeat the password").fill("green cherries");
  await submit.click();
  await page.getByText("The passwords do not match.").waitFor();
  await field("Repeat the password").fill(PASSWORD);
  await submit.click();
  await page.getByRole("heading", { name: "Hero" }).waitFor();
  assert.equal(page.url(), `${site}/admin`, "the token does not stay in the address");

  const [cookie] = await context.cookies();
  assert.deepEqual(
    [cookie.name, cookie.httpOnly, cookie.secure, cookie.sameSite],
    ["__Host-inkrivet", true, true, "Strict"],
  );
  const other = await open();
  await other.goto(link);
  await other.getByRole("heading", { name: "This link does not work" }).waitFor();
  await other.close();
});

test("changing the title saves the draft without touching the published site", async () => {
  const before = await publicHtml();
  await looksRight("panel");
  // In the order whoever made the block declared them.
  const labels = await page.getByRole("region", { name: "Section settings" }).locator("label").allTextContents();
  assert.deepEqual(labels.slice(0, 3), ["Eyebrow", "Title", "Description"]);

  await saved(() => field("Title").fill("Mountain coffee, <b>freshly</b> roasted."));
  assert.equal(stored().hero.title, "Mountain coffee, <b>freshly</b> roasted.");
  assert.equal(await publicHtml(), before);

  await page.reload();
  assert.equal(await field("Title").inputValue(), "Mountain coffee, <b>freshly</b> roasted.");
  await page.keyboard.press("ControlOrMeta+z");
  assert.equal(stored().revision, 2, "after reloading there is nothing to undo");
});

test("prices are edited in pesos and lists grow", async () => {
  const form = page.getByRole("region", { name: "Section settings" });
  await page.getByRole("link", { name: /Products/ }).click();
  await page.getByRole("heading", { name: "Products" }).waitFor();
  assert.equal(await field("Price").inputValue(), "195.00");
  await field("Price").fill("215,5");
  await page.getByText("Write a number, such as 195.00.").waitFor();
  await saved(() => field("Price").fill("215.5"));
  await field("Price").blur();
  assert.equal(await field("Price").inputValue(), "215.50");

  await saved(async () => {
    await form.getByRole("button", { name: "Add" }).click();
    await page.keyboard.type("Jungle");
  });
  await page.getByText("Fill it in to be able to publish.").waitFor();
  await saved(() => field("Price").nth(1).fill("1,180"));
  await saved(() => form.getByRole("button", { name: "Move up" }).nth(1).click());
  assert.deepEqual(stored().items, [
    { currency: "MXN", name: "Jungle", priceMinor: 118000 },
    { currency: "MXN", name: "Altura", priceMinor: 21550 },
  ]);
  await looksRight("list");

  await saved(() => form.getByRole("button", { name: "Remove" }).first().click());
  assert.equal(stored().items.length, 1);
  await saved(() => page.getByRole("button", { name: "Undo" }).click());
  assert.equal(stored().items.length, 2);
  await saved(() => page.keyboard.press("ControlOrMeta+Shift+z"));
  assert.equal(stored().items.length, 1);
});

test("what the server rejects is marked in its field and not taken as saved", async () => {
  await page.getByRole("link", { name: /Hero/ }).click();
  const { revision } = stored();
  await field("Link").fill("tastings and more");
  await status("invalid");
  assert.equal(await field("Link").getAttribute("aria-invalid"), "true");
  assert.equal(stored().revision, revision);
  await saved(() => field("Link").fill("#coffees"));
  await page.getByRole("tab", { name: "Style" }).click();
  await saved(() => page.getByRole("radio", { name: "Center" }).click());
  await page.getByRole("tab", { name: "Content" }).click();
  assert.equal(stored().hero.align, "center");
});

test("the image is chosen from the library", async () => {
  await page.getByRole("button", { name: "Change: Background image" }).click();
  const photo = page.getByRole("dialog").getByRole("button", { name: "farm" });
  assert.equal(await photo.getAttribute("aria-pressed"), "true");
  assert.ok(await photo.locator("img").evaluate((img) => img.decode().then(() => img.naturalWidth > 0)));
  await looksRight("library");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
});

test("two tabs: the second does not overwrite the first and chooses what to keep", async () => {
  const other = await open();
  await other.goto(`${site}/admin/pg_home/blk_intro`);
  await field("Title", other).waitFor();
  await saved(() => field("Title").fill("Title from the first"));
  await saved(() => field("Eyebrow").fill("Eyebrow from the first"));

  await field("Title", other).fill("Title from the second");
  await field("Description", other).fill("Description from the second");
  await status("conflict", other);
  const dialog = other.getByRole("dialog", { name: "Someone saved another version" });
  await dialog.getByText("Title from the first").waitFor();
  assert.equal(stored().hero.title, "Title from the first");
  await dialog.getByLabel("Hero: Title").uncheck();
  await saved(() => dialog.getByRole("button", { name: "Continue" }).click(), other);
  const { hero } = stored();
  assert.deepEqual(
    [hero.eyebrow, hero.title, hero.description],
    ["Eyebrow from the first", "Title from the first", "Description from the second"],
  );
  await other.close();
  await page.reload();
});

test("if the server goes down, it keeps what was written and saves it when back", async () => {
  await field("Title").waitFor();
  await stop(api);
  await field("Title").fill("Written without a server");
  await status("offline");
  // The sidebar does not cover the notice.
  const sidebar = await page.getByRole("navigation", { name: "Pages and sections" }).boundingBox();
  const notice = await page.getByText("There is no connection to the server.").boundingBox();
  assert.ok(notice.x >= sidebar.x + sidebar.width, "the whole notice can be read");
  const asked = new Promise((done) => page.once("dialog", done));
  const leaving = page.close({ runBeforeUnload: true });
  const dialog = await asked;
  assert.equal(dialog.type(), "beforeunload");
  await dialog.dismiss();
  await leaving;
  await startApi(env);
  await saved(() => page.getByRole("button", { name: "Try again" }).click());
  assert.equal(stored().hero.title, "Written without a server");
});

test("if the session expires, signing in again loses no changes", async () => {
  // The preview also finds out that it expired: it must not get ahead while typing.
  await canvas().getByText("Written without a server").waitFor();
  sql("UPDATE sessions SET revoked_at = unixepoch()");
  await field("Title").fill("Written without a session");
  const dialog = page.getByRole("dialog", { name: "Your session expired" });
  await dialog.waitFor();
  await looksRight("expired session");
  assert.equal(await dialog.getByLabel("Email").inputValue(), EMAIL);
  await dialog.getByLabel("Password").fill(PASSWORD);
  await saved(() => dialog.getByRole("button", { name: "Sign in" }).click());
  assert.equal(stored().hero.title, "Written without a session");
});

test("the preview shows what is saved and keeps its place", async () => {
  await page.goto(`${site}/admin/pg_home/blk_intro`);
  const title = canvas().getByRole("heading", { level: 1 });
  await title.getByText("Written without a session").waitFor();
  // The width is that of the real device, not that of the space available.
  assert.equal(await page.frames()[1].evaluate(() => innerWidth), 1440);
  await page.getByRole("radio", { name: "Phone" }).click();
  await page.waitForFunction(() => frames[0].innerWidth === 390);
  await looksRight("phone view");

  const scroll = () => page.frames()[1].evaluate(() => scrollY);
  await page.frames()[1].evaluate(() => scrollTo(0, 200));
  assert.equal(await scroll(), 200, "the page can be scrolled");
  const steps = await page.evaluate(() => history.length);
  await saved(() => field("Title").fill("Seen after saving"));
  await title.getByText("Seen after saving").waitFor();
  await page.waitForFunction(() => frames[0].document.readyState === "complete");
  assert.equal(await scroll(), 200);
  assert.equal(await page.evaluate(() => history.length), steps, "going back still leads where it did");
  assert.doesNotMatch(await publicHtml(), /Seen after saving/);

  await page.getByRole("radio", { name: "Desktop" }).click();
});

test("only whoever has a session sees the draft", async () => {
  const url = `${site}/_cms/preview/pg_home`;
  const anonymous = await fetch(url);
  assert.equal(anonymous.status, 401);
  assert.doesNotMatch(await anonymous.text(), /Seen after saving/);
  const reply = await context.request.get(url);
  assert.equal(reply.status(), 200);
  const headers = reply.headers();
  assert.equal(headers["cache-control"], "private, no-store");
  assert.equal(headers["x-robots-tag"], "noindex, nofollow");
  assert.match(headers["content-security-policy"], /script-src 'none'.*frame-ancestors 'self'/);
  assert.match(await reply.text(), /data-cms-block="blk_intro"/);
  assert.doesNotMatch(await publicHtml(), /data-cms-/, "the public site carries no marks");
});

test("it is edited by touching the page", async () => {
  await canvas().getByRole("heading", { name: "Our coffees" }).click();
  await page.getByRole("heading", { name: "Products" }).waitFor();
  await page.getByRole("toolbar", { name: "Format of Title" }).waitFor();
  await canvas().getByRole("link", { name: "Explore coffees" }).click();
  await page.getByRole("heading", { name: "Hero" }).waitFor();
  assert.equal(new URL(page.url()).pathname, "/admin/pg_home/blk_intro");

  // Without tools, links work inside the draft.
  await page.getByRole("button", { name: "Preview" }).click();
  await page.getByRole("region", { name: "Section settings" }).waitFor({ state: "detached" });
  await looksRight("only the page");
  await page.getByRole("radio", { name: "Phone" }).click();
  await canvas().getByRole("link", { name: "Explore coffees" }).click();
  await page.waitForFunction(() => frames[0].scrollY > 0);
  assert.match(page.frames()[1].url(), /\/_cms\/preview\/pg_home$/);
  await page.getByRole("button", { name: "Preview" }).click();
  await field("Title").waitFor();
  await page.getByRole("radio", { name: "Desktop" }).click();
});

test("incomplete content is not published, and it leads to the missing field", async () => {
  await saved(() => field("Alternative text").fill(""));
  await publishButton().click();
  await page.getByText("To fix first").waitFor();
  assert.equal(await confirmButton().count(), 0);
  await looksRight("problems when publishing");
  await page.getByRole("button", { name: /Hero: Alternative text/ }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA");
  await saved(() => page.keyboard.type("Ripe cherries"));
});

test("publishing summarizes the changes and another session sees them without rebuilding", async () => {
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(site);
  assert.doesNotMatch(await visitor.content(), /Seen after saving/);

  // With changes that were not saved yet.
  await field("Title").fill("Just published");
  await publishButton().click();
  await confirmButton().waitFor();
  const summary = page.getByRole("dialog", { name: "Publish changes" });
  assert.match(await summary.innerText(), /Title\s+Before:\s+From the mountains to your cup\.\s+Now:\s+Just published/);
  assert.match(await summary.innerText(), /Addresses that change: \//);
  await looksRight("summary");
  assert.doesNotMatch(await publicHtml(), /Just published/, "reviewing does not publish");

  await confirmButton().click();
  await page.getByText("Your site already shows it.").waitFor();
  await visitor.reload();
  await visitor.getByRole("heading", { name: "Just published" }).waitFor();
  await visitor.context().close();
  assert.equal(sql("SELECT max(source_rev) AS rev FROM releases").rev, stored().revision);

  await publishButton().click();
  await page.getByText("Your site is already up to date").waitFor();
  assert.equal(await confirmButton().count(), 0);
  await page.keyboard.press("Escape");
});

test("nobody publishes something other than what they reviewed, and editors do not publish", async () => {
  const link = await invite(env, "bob@loma.example", "editor");
  const other = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  other.setDefaultTimeout(5000);
  const tab = await other.newPage();
  await tab.goto(link);
  await field("Password", tab).fill(PASSWORD);
  await field("Repeat the password", tab).fill(PASSWORD);
  await tab.getByRole("button", { name: "Save and sign in" }).click();
  await saved(() => field("Eyebrow", tab).fill("From Bob"), tab);

  // Ana sees Bob's part too, even though her tab did not know about it.
  await publishButton().click();
  await confirmButton().waitFor();
  await page.getByRole("dialog").getByText("From Bob").waitFor();
  await saved(() => field("Eyebrow", tab).fill("From Bob, again"), tab);
  const before = sql("SELECT count(*) AS n FROM releases").n;
  await confirmButton().click();
  await page.getByText("The content changed while you were reviewing it.").waitFor();
  await page.getByRole("dialog").getByText("From Bob, again").waitFor();
  assert.equal(sql("SELECT count(*) AS n FROM releases").n, before);

  await publishButton(tab).click();
  await tab.getByText("Your account can edit, but not publish.").waitFor();
  assert.equal(await confirmButton(tab).count(), 0);
  await other.close();

  await confirmButton().click();
  await page.getByText("Your site already shows it.").first().waitFor();
  assert.match(await publicHtml(), /From Bob, again/);
});

test("if the session expires when publishing, sign in and repeat", async () => {
  await saved(() => field("Title").fill("After expiring"));
  await publishButton().click();
  await confirmButton().waitFor();
  sql("UPDATE sessions SET revoked_at = unixepoch()");
  await confirmButton().click();
  const dialog = page.getByRole("dialog", { name: "Your session expired" });
  await dialog.getByLabel("Password").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Sign in" }).click();
  await dialog.waitFor({ state: "detached" });
  await publishButton().click();
  await confirmButton().click();
  await page.getByText("Your site already shows it.").first().waitFor();
  assert.match(await publicHtml(), /After expiring/);
});

test("on mobile the page is touched, edited and gone back to", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  const title = canvas().getByRole("heading", { level: 1 });
  await title.waitFor();
  assert.ok(!(await field("Title").isVisible()));
  await looksRight("page on mobile");
  await title.click();
  await field("Title").waitFor();
  assert.ok(!(await title.isVisible()));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  await looksRight("section on mobile");
  await page.goBack();
  await title.waitFor();

  await page.getByRole("button", { name: "Pages and sections" }).click();
  await looksRight("list on mobile");
  await page.getByRole("link", { name: /Products/ }).click();
  await page.getByRole("heading", { name: "Products" }).waitFor();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Back to the page" }).click();
  await page.getByRole("button", { name: "Pages and sections" }).click();
});

test("signing out ends the session on the server", async () => {
  const [cookie] = await context.cookies();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("heading", { name: "Sign in to your site" }).waitFor();
  assert.deepEqual(await context.cookies(), []);
  const reply = await fetch(`${site}/_cms/api/v1/draft`, { headers: { cookie: `${cookie.name}=${cookie.value}` } });
  assert.equal(reply.status, 401);
});

test("visitors download nothing from the editor", async () => {
  const visitor = await browser.newContext();
  const tab = await visitor.newPage();
  const requests = [];
  tab.on("request", (request) => requests.push(request.url().replace(site, "")));
  await tab.goto(site, { waitUntil: "networkidle" });
  await visitor.close();
  assert.deepEqual(
    requests.filter((url) => !/^\/(_cms\/media\/.*|favicon\.ico)?$/.test(url)),
    [],
  );
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
