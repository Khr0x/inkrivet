// Looking at the published versions and restoring one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startApi, stop } from "../../scripts/local-site.mjs";
import {
  api,
  confirmButton,
  enter,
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
  step,
  stored,
} from "./panel.mjs";

const history = (tab = page) => tab.getByRole("dialog", { name: "Version history" });
const versions = (tab = page) => history(tab).getByRole("list", { name: "Versions" }).getByRole("button");
const seen = (tab = page) => history(tab).frameLocator("iframe");
const confirm = (tab = page) => tab.getByRole("alertdialog");
const recover = (tab = page) => history(tab).getByRole("button", { name: "Restore this version" });
const openHistory = (tab = page) => tab.getByRole("button", { name: "Version history" }).click();
const closed = (box) => box.waitFor({ state: "detached" });
/** With the confirmation open, the history can no longer be found by its name. */
const allClosed = () => page.waitForFunction(() => !document.querySelector("[role=dialog], [role=alertdialog]"));
const releases = () => sql("SELECT count(*) AS n FROM releases").n;
async function publish() {
  await publishButton().click();
  await confirmButton().click();
  await closed(page.getByRole("dialog", { name: "Publish changes" }));
}

step("shows each version as it was", async () => {
  await enter();
  await saved(() => field("Title").fill("Second hero"));
  await publish();
  await saved(() => field("Title").fill("Unpublished"));
  assert.equal(releases(), 2);
  // With different dates, as in real life.
  sql("UPDATE releases SET published_at = '2026-11-03 15:20:00' WHERE source_rev = 1");

  await openHistory();
  await versions().first().waitFor();
  assert.equal(await versions().count(), 2);
  assert.match(await versions().first().innerText(), /admin@example\.com\s+Published now/);
  assert.match(await versions().last().innerText(), /^November 3, 2026/);
  await seen().getByRole("heading", { name: "Second hero" }).waitFor();
  await looksRight("history");

  await versions().last().click();
  await seen().getByRole("heading", { name: "From the mountains to your cup." }).waitFor();
  assert.equal(await versions().last().getAttribute("aria-current"), "true");
  // Links lead inside that version, not to the site.
  await seen().getByRole("link", { name: "Home" }).click();
  await seen().getByRole("heading", { name: "From the mountains to your cup." }).waitFor();
});

step("before restoring it explains what changes, and it can be cancelled", async () => {
  const before = stored();
  await recover().click();
  await confirm().getByText("You have unpublished changes").waitFor();
  await confirm().getByText("Unpublished", { exact: true }).waitFor();
  await confirm().getByText("From the mountains to your cup.").waitFor();
  await looksRight("restore a version");
  await page.keyboard.press("Escape");
  await closed(confirm());
  await page.waitForFunction(() => document.activeElement?.textContent === "Restore this version");
  assert.deepEqual(stored(), before);
});

step("restoring it changes the draft, not the site", async () => {
  const { revision } = stored();
  await recover().click();
  await confirm().getByRole("button", { name: "Restore", exact: true }).click();
  await allClosed();
  await page.getByText("Version restored").waitFor({ timeout: 1500 });
  assert.equal(stored().revision, revision + 1);
  assert.equal(stored().hero.title, "From the mountains to your cup.");
  assert.equal(await field("Title").inputValue(), "From the mountains to your cup.");
  await page.waitForFunction(() => document.activeElement !== document.body);
  assert.match(await publicHtml(), /Second hero/);
  assert.equal(releases(), 2);
});

step("it can be undone, and what was not published comes back", async () => {
  await saved(() => page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click());
  assert.equal(stored().hero.title, "Unpublished");
  await saved(() => page.keyboard.press("ControlOrMeta+Shift+z"));
  assert.equal(stored().hero.title, "From the mountains to your cup.");
});

step("publishing it creates a new version and keeps the others", async () => {
  await publish();
  assert.match(await publicHtml(), /From the mountains to your cup\./);
  await openHistory();
  await versions().nth(2).waitFor();
  await history().getByText("Your draft is already the same as this version.").waitFor();
  assert.equal(await recover().count(), 0);
  await page.keyboard.press("Escape");
  await allClosed();
  await page.waitForFunction(() => document.activeElement?.ariaLabel === "Version history");
});

step("a version with other pages can be walked and is restored whole", async () => {
  await page.getByRole("button", { name: "Add page", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Tastings");
  await saved(() => page.getByRole("dialog").getByRole("button", { name: "Add page" }).click());
  await publish();
  await openHistory();
  await history().getByRole("combobox", { name: "Page" }).getByText("Tastings").waitFor();
  await seen().getByRole("link", { name: "Home" }).click();
  await seen().getByRole("heading", { name: "From the mountains to your cup." }).waitFor();
  await history().getByRole("combobox", { name: "Page" }).getByText("Home").waitFor();
  // The previous one did not have it: the panel does not stay on a page that no longer exists.
  await versions().nth(1).click();
  await recover().click();
  await confirm().getByText("Removed").waitFor();
  await confirm().getByRole("button", { name: "Restore", exact: true }).click();
  await allClosed();
  assert.equal(new URL(page.url()).pathname, "/admin");
  await page.getByRole("button", { name: "Actions for the page Home" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Actions for the page Tastings" }).count(), 0);
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  await page.getByRole("button", { name: "Actions for the page Tastings" }).waitFor();
});

step("if someone else saved meanwhile, their change is not overwritten", async () => {
  await openHistory();
  await versions().nth(1).click();
  await recover().click();
  sql(`UPDATE site_state SET draft_rev = draft_rev + 1,
       draft_json = json_set(draft_json, '$.pages[0].blocks[0].props.title', 'From someone else')`);
  await confirm().getByRole("button", { name: "Restore", exact: true }).click();
  await confirm().getByText("Someone changed the draft meanwhile.").waitFor();
  await confirm().getByText("From someone else").waitFor();
  assert.equal(stored().hero.title, "From someone else");
  await looksRight("the draft changed");
  // Now that they know, they can go on.
  await confirm().getByRole("button", { name: "Restore", exact: true }).click();
  await allClosed();
  assert.equal(stored().hero.title, "From the mountains to your cup.");
});

step("if the answer is lost, retrying does not do it twice", async () => {
  await openHistory();
  await versions().nth(2).click();
  await recover().click();
  const { revision } = stored();
  await page.route("**/restore", async (route) => {
    await route.fetch();
    await route.abort();
  });
  const again = confirm().getByRole("button", { name: "Restore", exact: true });
  await again.click();
  await confirm().getByText("There is no connection").waitFor();
  await page.unroute("**/restore");
  await again.click();
  await allClosed();
  assert.equal(stored().revision, revision + 1);
  assert.equal(await field("Title").inputValue(), "Second hero");
});

step("a long history arrives in parts, and a failure can be retried", async () => {
  sql(`WITH RECURSIVE n(i) AS (SELECT 1000 UNION ALL SELECT i + 1 FROM n WHERE i < 1039)
       INSERT INTO releases (source_rev, document_json, published_by)
       SELECT i, (SELECT document_json FROM releases WHERE source_rev = 1), 'cli' FROM n`);
  await page.route("**/api/v1/releases", (route) => route.abort());
  await openHistory();
  await history().getByRole("alert").waitFor();
  await page.unroute("**/api/v1/releases");
  await history().getByRole("button", { name: "Try again" }).click();
  await versions().nth(29).waitFor();
  assert.equal(await versions().count(), 30);
  await history().getByRole("button", { name: "Show older" }).click();
  await versions().nth(30).waitFor();
  assert.equal(await versions().count(), releases());
  assert.equal(await history().getByRole("button", { name: "Show older" }).count(), 0);
  await page.keyboard.press("Escape");
  sql("DELETE FROM releases WHERE source_rev >= 1000");
});

step("with a limit, publishing deletes the oldest ones and the history says so", async () => {
  await openHistory();
  await versions().last().waitFor();
  assert.equal(await history().getByText("versions are kept").count(), 0, "without a limit there is no notice");
  await page.keyboard.press("Escape");
  await allClosed();
  // Fifteen versions, all of them older than the draft.
  sql("CREATE TABLE copy AS SELECT * FROM releases");
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 15)
       INSERT OR IGNORE INTO releases (source_rev, document_json, published_by)
       SELECT i, (SELECT document_json FROM releases WHERE source_rev = 1), 'cli' FROM n`);
  sql("UPDATE site_state SET draft_rev = 100");
  await stop(api);
  const limited = await startApi({ ...env, INKRIVET_HISTORY_LIMIT: "5" });
  await page.reload();
  await openHistory();
  await history().getByText("The latest 5 versions are kept.").waitFor();
  await looksRight("history with a limit");
  await page.keyboard.press("Escape");
  await allClosed();

  await saved(() => field("Title").fill("With a limit"));
  await publish();
  assert.equal(releases(), 5);
  assert.match(await publicHtml(), /With a limit/);
  await openHistory();
  await versions().nth(4).waitFor();
  assert.equal(await versions().count(), 5);
  await page.keyboard.press("Escape");
  await allClosed();

  await stop(limited);
  await startApi(env);
  sql("INSERT OR IGNORE INTO releases SELECT * FROM copy");
  sql("DROP TABLE copy");
});

step("an editor sees the versions, without restoring them", async () => {
  sql("UPDATE users SET role = 'editor'");
  const other = await open();
  await other.goto(`${site}/admin`);
  await openHistory(other);
  await versions(other).last().click();
  await history(other).getByText("Your account can see the versions, but not restore them.").waitFor();
  assert.equal(await recover(other).count(), 0);
  await other.close();
  sql("UPDATE users SET role = 'owner'");
});

step("on mobile it is chosen, looked at and restored", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await openHistory();
  await versions().last().waitFor();
  await looksRight("history on mobile");
  await versions().last().click();
  await page.waitForFunction(() => document.activeElement?.ariaLabel === "Back to the list");
  await seen().getByRole("heading", { name: "From the mountains to your cup." }).waitFor();
  await looksRight("version on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  await history().getByRole("button", { name: "Back to the list" }).click();
  await page.waitForFunction(() => document.activeElement?.dataset.revision === "1");
  await page.keyboard.press("Enter");
  await recover().click();
  await looksRight("restore on mobile");
  await confirm().getByRole("button", { name: "Restore", exact: true }).click();
  await allClosed();
  await status("saved");
  assert.equal(stored().hero.title, "From the mountains to your cup.");
  await page.waitForFunction(() => document.activeElement !== document.body);
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
