// Collections: entries that share a design, are listed on other pages and start as a draft.
import assert from "node:assert/strict";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, publishButton, saved, sql, step } = panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const dialog = (name) => panel.page.getByRole("dialog", { name });
const button = (name) => panel.page.getByRole("button", { name, exact: true });
/** Not the ones behind the dialog. */
const nameBox = () => panel.page.getByRole("textbox", { name: "Name", exact: true });
const list = (name) => panel.page.getByRole("list", { name, exact: true });
const document = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const entry = (path) => document().pages.find((page) => page.path === path);
const names = () => list("Blog").getByRole("link").allInnerTexts();
const open = (group, name) => list(group).getByRole("link").filter({ hasText: name }).click();
const visit = async (path) => {
  const reply = await fetch(panel.site + path);
  return { status: reply.status, html: await reply.text() };
};

async function menu(name, action) {
  await button(`Actions for the page ${name}`).click();
  await panel.page.getByRole("menuitem", { name: action }).click();
}
async function publish() {
  await publishButton().click();
  await confirmButton().click();
  await dialog("Publish changes").waitFor({ state: "detached" });
}
async function add(name) {
  await button("Add post").click();
  await nameBox().fill(name);
  await saved(() => dialog("Add post").getByRole("button", { name: "Add post" }).click());
  await dialog("Add post").waitFor({ state: "detached" });
}

step("the entries have their own list, the newest first", async () => {
  await enter();
  assert.deepEqual(await names(), ["The hour that happens twice", "A retry is not a fix", "Jobs fail in silence"]);
  assert.equal(await list("Pages").getByRole("link").count(), 3);
  await looksRight("sidebar with a blog");
});

step("a new one only asks for its name, and starts as a draft", async () => {
  await button("Add post").click();
  await dialog("Add post").getByRole("button", { name: "Add post" }).click();
  await dialog("Add post").getByText("Write a name.").waitFor();
  await nameBox().fill("Queues at night");
  assert.equal(await field("Address").inputValue(), "/blog/queues-at-night");
  await looksRight("add post");
  await saved(() => panel.page.keyboard.press("Enter"));
  await dialog("Add post").waitFor({ state: "detached" });

  await settings().getByRole("heading", { name: "Post", exact: true }).waitFor();
  await canvas().getByRole("heading", { name: "Queues at night" }).waitFor();
  const page = entry("/blog/queues-at-night");
  assert.deepEqual([page.collection, page.hidden], ["blog", true]);
  assert.match(page.blocks[0].props.date, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(
    page.blocks.map(({ type }) => type),
    ["post", "columns"],
  );
  assert.match((await names())[0], /^Queues at night\s*Draft$/);
  await looksRight("a new post");
});

step("a draft does not get in the way of publishing, and nobody sees it", async () => {
  // Its summary is still missing.
  await publishButton().click();
  await dialog("Publish changes").getByText("Drafts are left out until you show them").waitFor();
  await panel.page.keyboard.press("Escape");
  await dialog("Publish changes").waitFor({ state: "detached" });
  await open("Pages", "Blog");
  await saved(() => field("Description").fill("What we learn at night."));
  await publish();
  await open("Blog", "Queues at night");
  await settings().getByRole("heading", { name: "Post", exact: true }).waitFor();
  assert.equal((await visit("/blog/queues-at-night")).status, 404);
  assert.ok(!(await visit("/blog")).html.includes("Queues at night"));
});

step("its data goes first, and stays with it", async () => {
  // Only the section below can be moved, copied or removed.
  const actions = panel.page.getByRole("button", { name: /^Actions for (?!the page)/ });
  await actions.first().waitFor();
  assert.deepEqual(await actions.evaluateAll((all) => all.map((button) => button.ariaLabel)), ["Actions for Columns"]);
  await button("Add section").click();
  const library = dialog("Add section");
  await library.getByRole("option").first().waitFor();
  assert.equal(await library.getByRole("option", { name: "Post", exact: true }).count(), 0);
  assert.equal(await library.getByRole("option", { name: /^Blog posts/ }).count(), 1);
  await panel.page.keyboard.press("Escape");
  await library.waitFor({ state: "detached" });
});

step("once shown, it is in the listings and has its own page", async () => {
  await saved(() => field("Summary").fill("What waits, and for how long."));
  await saved(() => field("Date").fill("2026-10-30"));
  await saved(() => settings().getByRole("button", { name: "Show on the site" }).click());
  assert.equal(entry("/blog/queues-at-night").hidden, undefined);
  assert.equal((await names())[1], "Queues at night", "sorted by its date");

  await open("Pages", "Blog");
  await canvas().getByRole("link", { name: "Queues at night" }).waitFor();
  // Now what it lacks has to be filled in: its first text is still blank.
  await publishButton().click();
  await dialog("Publish changes").getByRole("listitem").getByRole("button").first().click();
  await dialog("Publish changes").waitFor({ state: "detached" });
  await saved(() => field("Text").fill("Every queue has a last one in line."));
  await publishButton().click();
  await dialog("Publish changes").getByText("Queues at night").first().waitFor();
  await looksRight("publish a post");
  await confirmButton().click();
  await dialog("Publish changes").waitFor({ state: "detached" });
  const { status, html } = await visit("/blog/queues-at-night");
  assert.equal(status, 200);
  assert.match(html, /<title>Queues at night<\/title>/);
  assert.match(html, /October 30, 2026/);
  const listing = (await visit("/blog")).html;
  assert.ok(listing.indexOf("The hour that") < listing.indexOf("Queues at night"));
  assert.ok(listing.indexOf("Queues at night") < listing.indexOf("A retry is not"));
});

step("a listing shows as many as asked for", async () => {
  await open("Pages", "Blog");
  await settings().getByRole("heading", { name: "Blog posts" }).waitFor();
  await saved(() => field("How many posts").fill("2"));
  await canvas().getByRole("link", { name: "A retry is not a fix" }).waitFor({ state: "detached" });
  assert.equal(await canvas().locator("main").getByRole("link").count(), 2);
  await field("How many posts").fill("0");
  await settings().getByText("It must be between 1 and 100.").waitFor();
  await saved(() => field("How many posts").fill(""));
  await canvas().getByRole("link", { name: "A retry is not a fix" }).waitFor();
  assert.ok(!("posts" in entry("/blog").blocks[0].props));
});

step("its address and what search engines show", async () => {
  await menu("Queues at night", "Address and search engines");
  const form = dialog("Address and search engines");
  assert.equal(await field("Title for search engines").getAttribute("placeholder"), "Queues at night");
  await looksRight("post settings");
  await field("Title for search engines").fill("Queues, explained");
  await saved(() => form.getByRole("button", { name: "Save" }).click());
  await form.waitFor({ state: "detached" });
  assert.equal(entry("/blog/queues-at-night").seo.title, "Queues, explained");
  assert.equal((await names())[1], "Queues at night", "in the panel it keeps its name");
});

step("with many, the rest are found by name", async () => {
  for (const name of ["Fifth post", "Sixth post", "Séptimo"]) await add(name);
  assert.equal(await list("Blog").getByRole("link").count(), 5);
  await button("See all (7)").click();
  const all = dialog("Blog");
  assert.equal(await all.getByRole("option").count(), 7);
  await looksRight("all the posts");
  await panel.page.keyboard.type("silence");
  assert.equal(await all.getByRole("option").count(), 1);
  await panel.page.keyboard.press("Enter");
  await all.waitFor({ state: "detached" });
  await canvas().getByRole("heading", { name: "Jobs fail in silence" }).waitFor();
  // The open one is always in the list.
  await list("Blog").getByRole("link").filter({ hasText: "Jobs fail in silence" }).waitFor();
});

step("a copy is another draft", async () => {
  await menu("Jobs fail in silence", "Duplicate");
  await nameBox().fill("Jobs fail out loud");
  await saved(() => dialog("Duplicate post").getByRole("button", { name: "Add post" }).click());
  await dialog("Duplicate post").waitFor({ state: "detached" });
  const [copy, original] = [entry("/blog/jobs-fail-out-loud"), entry("/blog/jobs-fail-in-silence")];
  assert.equal(copy.hidden, true);
  assert.equal(copy.blocks[0].props.summary, original.blocks[0].props.summary);
  assert.notEqual(copy.blocks[0].id, original.blocks[0].id);
});

step("hiding one takes it off the site, and can be undone", async () => {
  await button("See all (8)").click();
  await dialog("Blog")
    .getByRole("option", { name: /^Queues/ })
    .click();
  await menu("Queues at night", "Hide from the site");
  await panel.page.getByText("“Queues at night” is a draft").waitFor();
  await panel.page.locator("[data-status=saved]").waitFor();
  await publish();
  assert.equal((await visit("/blog/queues-at-night")).status, 404);
  assert.ok(!(await visit("/blog")).html.includes("Queues at night"));
  await saved(() => button("Undo").first().click());
  assert.equal(entry("/blog/queues-at-night").hidden, undefined);
  await saved(() => menu("Queues at night", "Remove"));
  assert.equal(entry("/blog/queues-at-night"), undefined);
});

step("on a phone", async () => {
  await panel.page.setViewportSize({ width: 390, height: 844 });
  await looksRight("a post on a phone");
  await panel.page.goto(`${panel.site}/es/blog`);
  await looksRight("the blog on a phone");
  await panel.page.goto(`${panel.site}/es/blog/jobs-fail-in-silence`);
  await looksRight("the post on a phone");
});

step("no errors in the browser", () => assert.deepEqual(errors, []));
