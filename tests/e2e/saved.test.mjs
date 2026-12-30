// Sections kept under a name, and added as copies to other pages.
import assert from "node:assert/strict";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, open, publishButton, saved, sql, status, step } =
  panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const dialog = (name, tab = panel.page) => tab.getByRole("dialog", { name });
const library = (tab) => dialog("Add section", tab);
/** Not the ones behind the dialog. */
const nameBox = () => panel.page.getByRole("textbox", { name: "Name", exact: true });
const option = (name) => library().getByRole("option", { name });
const document = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const kept = () =>
  JSON.parse(sql("SELECT json_group_array(json(block_json)) AS list FROM saved_sections ORDER BY id").list);
const focused = () => panel.page.evaluate(() => window.document.activeElement?.ariaLabel);
const openPage = (name) =>
  panel.page.getByRole("list", { name: "Pages" }).getByRole("link").filter({ hasText: name }).click();

async function menu(section, action) {
  await panel.page.getByRole("button", { name: new RegExp(`^Actions for ${section}`) }).click();
  await panel.page.getByRole("menuitem", { name: action }).click();
}
async function openLibrary(tab = panel.page) {
  await tab.getByRole("button", { name: "Add section", exact: true }).click();
  await library(tab).getByRole("option").first().waitFor();
}

step("a section is kept under a name", async () => {
  await enter();
  await openLibrary();
  assert.equal(await library().getByText("Saved", { exact: true }).count(), 0, "nothing extra until there are some");
  await panel.page.keyboard.press("Escape");
  await library().waitFor({ state: "detached" });

  const { revision } = panel.stored();
  await menu("Contact form", "Save section");
  assert.equal(await nameBox().inputValue(), "Tell us what breaks at 3 a.m.");
  await looksRight("save section");
  await nameBox().fill("  ");
  assert.ok(await dialog("Save section").getByRole("button", { name: "Save" }).isDisabled());
  await nameBox().fill("Talk to us");
  await panel.page.keyboard.press("Enter");
  await dialog("Save section").waitFor({ state: "detached" });
  await panel.page.getByText("Saved “Talk to us”").waitFor();
  assert.deepEqual(kept(), [document().pages[0].blocks.at(-1)]);
  assert.equal(panel.stored().revision, revision, "the draft is not touched");
});

step("it is added to another page as a copy", async () => {
  await openPage("Pricing");
  await openLibrary();
  await option(/^Talk to us/).waitFor();
  await looksRight("library with saved sections");
  await panel.page.keyboard.type("talk");
  assert.equal(await library().getByRole("option").count(), 1);
  await saved(() => panel.page.keyboard.press("Enter"));
  await library().waitFor({ state: "detached" });
  await settings().getByRole("heading", { name: "Contact form" }).waitFor();
  assert.equal(await panel.page.evaluate(() => window.document.activeElement?.tagName), "H1");
  await canvas().getByRole("heading", { name: "Tell us what breaks at 3 a.m." }).waitFor();

  const [home, pricing] = document().pages;
  const [original, copy] = [home.blocks.at(-1), pricing.blocks.at(-1)];
  assert.notEqual(copy.id, original.id);
  // That page already has a `start`.
  assert.deepEqual(copy.props, { ...original.props, anchor: "start-2" });

  await saved(() => field("Title").fill("Ask us anything"));
  assert.deepEqual(document().pages[0], home, "the original stays the same");
  assert.equal(kept()[0].props.title, "Tell us what breaks at 3 a.m.", "and so does the one that was kept");
  await saved(async () => {
    await panel.page.getByRole("button", { name: "Undo" }).click();
    await panel.page.getByRole("button", { name: "Undo" }).click();
  });
  assert.equal(document().pages[1].blocks.length, pricing.blocks.length - 1);
  await saved(() => panel.page.getByRole("button", { name: "Redo" }).click());
});

step("a hidden one shows when it is added, with its columns and images", async () => {
  await openPage("Product");
  await saved(() => menu("Image and text", "Hide"));
  await menu("Image and text", "Save section");
  await nameBox().fill("A run");
  await panel.page.keyboard.press("Enter");
  await dialog("Save section").waitFor({ state: "detached" });
  await openPage("Pricing");
  await openLibrary();
  await saved(() => option(/^A run/).click());
  await library().waitFor({ state: "detached" });
  const copy = document().pages[1].blocks.at(-1);
  assert.equal(copy.visible, true);
  assert.equal(copy.props.imageId, "img_run");
  // Nothing on that page used its anchor.
  assert.equal(copy.props.anchor, "runs");
  await canvas()
    .getByRole("img", { name: /^A run of the job/ })
    .waitFor();
});

step("they are renamed and deleted without touching the pages", async () => {
  const before = document();
  await openLibrary();
  await library().getByRole("button", { name: "Rename or delete the saved ones" }).click();
  const list = dialog("Saved sections");
  await list.waitFor();
  await looksRight("saved sections");
  await list.getByRole("button", { name: "Rename Talk to us" }).click();
  await nameBox().fill("Nothing");
  await panel.page.keyboard.press("Escape");
  await list.getByText("Talk to us").waitFor();
  assert.equal(await focused(), "Rename Talk to us", "only the name is cancelled");
  await list.getByRole("button", { name: "Rename Talk to us" }).click();
  await looksRight("renaming");
  await nameBox().fill("Contact");
  await panel.page.keyboard.press("Enter");
  await list.getByText("Contact", { exact: true }).waitFor();
  assert.equal(sql("SELECT name FROM saved_sections WHERE id = 1").name, "Contact");

  await list.getByRole("button", { name: "Delete A run" }).click();
  const confirm = panel.page.getByRole("alertdialog", { name: "Delete “A run”?" });
  await looksRight("delete a saved section");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await confirm.waitFor({ state: "detached" });
  assert.equal(await list.getByRole("listitem").count(), 1);
  assert.equal(await focused(), "Rename Contact", "the focus goes to the one that took its place");
  assert.equal(kept().length, 1);
  await list.getByRole("button", { name: "Add section" }).click();
  await option(/^Contact/)
    .first()
    .waitFor();
  await panel.page.keyboard.press("Escape");
  await library().waitFor({ state: "detached" });
  assert.deepEqual(document(), before);
});

step("someone else's are seen when opening, and may be gone", async () => {
  sql("INSERT INTO saved_sections (name, block_json, created_by) SELECT 'Theirs', block_json, 'x' FROM saved_sections");
  await openLibrary();
  await option(/^Theirs/).waitFor();
  await library().getByRole("button", { name: "Rename or delete the saved ones" }).click();
  sql("DELETE FROM saved_sections WHERE name = 'Theirs'");
  const list = dialog("Saved sections");
  await list.getByRole("button", { name: "Delete Theirs" }).click();
  await panel.page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await panel.page.getByRole("alertdialog").waitFor({ state: "detached" });
  await list.waitFor();
  assert.equal(await list.getByText("Theirs").count(), 0);
  await panel.page.keyboard.press("Escape");
  await list.waitFor({ state: "detached" });
});

step("one the site no longer accepts cannot be added", async () => {
  sql(`INSERT INTO saved_sections (name, block_json, created_by)
       SELECT 'Outdated', json_set(block_json, '$.version', 9), 'x' FROM saved_sections`);
  await openLibrary();
  await option(/^Outdated.*no longer accepts it/).waitFor();
  assert.equal(await option(/^Outdated/).getAttribute("aria-disabled"), "true");
  await looksRight("an outdated section");
  await panel.page.keyboard.press("Escape");
  await library().waitFor({ state: "detached" });
});

step("without the saved ones, the rest can still be added", async () => {
  const tab = await open();
  await tab.route("**/_cms/api/v1/sections", (route) => route.abort());
  await tab.goto(`${panel.site}/admin`);
  await openLibrary(tab);
  await library(tab).getByText("The saved sections did not load.").waitFor();
  assert.ok((await library(tab).getByRole("option").count()) > 3);
  await looksRight("saved sections did not load", tab);
  await tab.unroute("**/_cms/api/v1/sections");
  await library(tab).getByRole("button", { name: "Try again" }).click();
  await library(tab)
    .getByRole("option", { name: /^Contact Contact form/ })
    .waitFor();
  await tab.setViewportSize({ width: 390, height: 844 });
  await looksRight("library on a phone", tab);
  await tab.close();
});

step("visitors only see the copies, and restoring a version keeps the saved ones", async () => {
  await publishButton().click();
  await confirmButton().click();
  await panel.page.getByRole("dialog").waitFor({ state: "detached" });
  const html = await (await fetch(`${panel.site}/pricing`)).text();
  assert.match(html, /id="start-2"/);
  assert.ok(!html.includes("Outdated"));

  const before = kept();
  await panel.page.getByRole("button", { name: "Version history" }).click();
  const history = dialog("Version history");
  await history.getByRole("list").getByRole("button").last().click();
  await history.getByRole("button", { name: "Restore this version" }).click();
  await panel.page.getByRole("alertdialog").getByRole("button", { name: "Restore", exact: true }).click();
  await panel.page.getByText("Version restored").waitFor();
  assert.ok(!JSON.stringify(document()).includes("start-2"), "back to the first version");
  assert.deepEqual(kept(), before);
  await status("saved");
  assert.deepEqual(errors, []);
});
