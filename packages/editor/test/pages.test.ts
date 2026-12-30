import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Document, type Manifest, StudioError } from "@inkrivet/client/studio";
import {
  type Change,
  type Command,
  type PageSettings,
  aliasesOf,
  conflictChanges,
  countLinks,
  createEditor,
  freePath,
  newLink,
  newPage,
  pathProblem,
  settingsCommands,
  settingsOf,
  siteCommands,
  toPath,
} from "../src/index.ts";

const contract = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../../contracts/${path}`, import.meta.url), "utf8"));
const manifest: Manifest = contract("blocks/loma-cafe.manifest.json");
const seed: Document = contract("fixtures/loma-cafe.document.json");
const home = seed.pages[0]!;
const never = { draft: () => Promise.reject(new Error()), saveDraft: () => new Promise<number>(() => {}) };

/** The document after those changes, going the same way as the panel. */
function after(document: Document, ...commands: Command[]) {
  const editor = createEditor(never, { revision: 1, document });
  editor.change({ pageId: "" }, ...commands);
  editor.dispose();
  return editor.store.getState().document;
}
const adjust = (document: Document, id: string, change: Partial<PageSettings>, aliases?: string[]) => {
  const page = document.pages.find((page) => page.id === id)!;
  return after(
    document,
    ...settingsCommands(document, manifest, page, { ...settingsOf(document, page), ...change }, aliases),
  );
};
const insert = (page: Document["pages"][number]): Command => ({ op: "page.insert", pageId: page.id, page });
const menu = ({ globals }: Document) => globals.navigation.map(({ label }) => label);
const path = (document: Document, id: string) => document.pages.find((page) => page.id === id)?.path;

const tastings = { ...newPage(manifest, { path: "/tastings", title: "Tastings" }), id: "pg_tastings" };
/** With `/tastings` in the menu, and the home page linking to it. */
const site = after(
  seed,
  insert(tastings),
  { op: "page.menu", pageId: "pg_tastings", label: "Tastings" },
  { op: "field.set", pageId: "pg_home", blockId: "blk_intro", field: "ctaHref", value: "/tastings" },
);

test("the address comes from the name and does not clash with another", () => {
  assert.equal(freePath(seed, "  Crème Brûlée & Piñatas "), "/creme-brulee-pinatas");
  assert.equal(freePath(site, "Tastings"), "/tastings-2");
  assert.equal(freePath(seed, "Admin"), "/admin-2");
  assert.equal(freePath(seed, "Mon/Tue"), "/mon-tue");
  assert.equal(freePath(seed, "¿?"), "");
  assert.equal(toPath("Offers / Summer 2026/"), "/offers/summer-2026");
  assert.equal(toPath("/"), "/");
});

test("rejects the same as Rust", () => {
  for (const bad of [
    "",
    "tastings",
    "/tastings/",
    "//",
    "/a//b",
    "/../etc",
    "/Tastings",
    "/_cms",
    "/robots.txt",
    "/a b",
    "/tastings\n",
  ]) {
    assert.equal(pathProblem(seed, bad), "invalid_path", JSON.stringify(bad));
  }
  for (const reserved of ["/admin", "/internal/v1", "/api"]) assert.equal(pathProblem(seed, reserved), "reserved_path");
  for (const ok of ["/administration", "/tastings/admin", "/offers/summer-2026"])
    assert.equal(pathProblem(seed, ok), undefined);
  assert.equal(pathProblem(site, "/tastings"), "duplicate_path");
  assert.equal(pathProblem(site, "/tastings", "pg_tastings"), undefined, "la theirs");
});

test("a new page starts blank or as a copy, with its own identity", () => {
  const blank = newPage(manifest, { path: "/tastings", title: "Tastings" });
  assert.match(blank.id, /^pg_[a-z0-9]{12}$/);
  assert.deepEqual([blank.blocks, blank.layout, blank.seo.index], [[], "default", true]);

  const page = structuredClone(home);
  page.path = "/summer";
  page.blocks.push({
    ...structuredClone(page.blocks[0]!),
    id: "blk_other",
    props: { ...page.blocks[0]!.props, ctaHref: "/summer" },
  });
  const copy = newPage(manifest, { path: "/autumn", title: "Autumn" }, page);
  const ids = [page, copy].flatMap(({ id, blocks }) => [id, ...blocks.map(({ id }) => id)]);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(
    copy.blocks.map(({ props }) => props.ctaHref ?? props.anchor),
    ["#coffees", "coffees", "/autumn"],
    "its links to itself follow it; its anchors do not change",
  );
  assert.deepEqual(copy.seo, { ...home.seo, title: "Autumn" });
});

test("the menu and the links follow an address when it changes", () => {
  const moved = adjust(site, "pg_tastings", { path: "/events/tastings" }, ["/tastings"]);
  assert.equal(path(moved, "pg_tastings"), "/events/tastings");
  assert.equal(moved.pages[0]!.blocks[0]!.props.ctaHref, "/events/tastings");
  assert.deepEqual(moved.redirects, [{ from: "/tastings", pageId: "pg_tastings" }]);
  assert.equal(pathProblem(moved, "/tastings"), undefined, "another page can take the previous address");

  // On the way back: the redirect would hide the page.
  const back = adjust(moved, "pg_tastings", { path: "/tastings" });
  assert.deepEqual([back.redirects, path(back, "pg_tastings")], [[], "/tastings"]);
  const other = after(moved, insert(newPage(manifest, { path: "/tastings", title: "Other" })));
  assert.deepEqual(other.redirects, []);
  assert.deepEqual(aliasesOf(moved, "pg_tastings"), ["/tastings"]);
});

test("the menu link is added at the end, changes in place and is removed", () => {
  assert.deepEqual(menu(site), ["Home", "Tastings"]);
  assert.deepEqual(menu(adjust(site, "pg_home", { label: "Hero" })), ["Hero", "Tastings"]);
  const without = adjust(site, "pg_home", { label: undefined });
  assert.deepEqual(menu(without), ["Tastings"]);
  assert.equal("label" in settingsOf(without, home), false);
  assert.deepEqual(
    settingsCommands(site, manifest, home, settingsOf(site, home)),
    [],
    "without changes there is nothing to save",
  );
});

test("removing a page also removes whatever led to it", () => {
  const moved = adjust(site, "pg_tastings", { path: "/samplings" }, ["/tastings"]);
  const removed = after(moved, { op: "page.remove", pageId: "pg_tastings" });
  assert.deepEqual([menu(removed), removed.redirects, removed.pages.length], [["Home"], [], 1]);
  assert.equal(countLinks(moved, manifest, moved.pages[1]!), 1, "the one on the home page is left to be fixed");
  assert.equal(countLinks(seed, manifest, home), 0);
});

test("several changes to a page are a single undo step", () => {
  const editor = createEditor(never, { revision: 1, document: seed });
  editor.change({ pageId: "pg_tastings" }, insert(tastings), {
    op: "page.menu",
    pageId: "pg_tastings",
    label: "Tastings",
  });
  assert.deepEqual(menu(editor.store.getState().document), ["Home", "Tastings"]);
  assert.deepEqual(editor.undo(), { pageId: "pg_tastings" });
  assert.deepEqual(editor.store.getState().document, seed);
  editor.redo();
  assert.equal(editor.store.getState().document.pages.length, 2);
  editor.dispose();
});

const describe = (changes: Change[]) =>
  changes.map(({ command, kind }) =>
    [command.op, "pageId" in command && command.pageId.replace("pg_", ""), kind].filter(Boolean).join(" "),
  );

/** Leaves the conflict with those changes. */
async function resolved(
  base: Document,
  local: Command[],
  remote: Document,
  keep: (changes: Change[]) => Change[] = (all) => all,
) {
  const stale = () => Promise.reject(new StudioError("stale_revision", ""));
  const editor = createEditor(
    { draft: async () => ({ revision: 2, document: remote }), saveDraft: stale },
    { revision: 1, document: base },
  );
  editor.change({ pageId: "" }, ...local);
  await editor.flush();
  editor.resolve(keep(editor.store.getState().changes));
  editor.dispose();
  return editor.store.getState().document;
}

test("a conflict keeps the pages each person created", async () => {
  const mine: Command[] = [insert(tastings), { op: "page.menu", pageId: "pg_tastings", label: "Tastings" }];
  const history = { ...newPage(manifest, { path: "/history", title: "History" }), id: "pg_history" };
  const remote = after(seed, insert(history), { op: "page.menu", pageId: "pg_history", label: "History" });
  assert.deepEqual(describe(conflictChanges(seed, after(seed, ...mine), remote)), [
    "page.insert tastings mine",
    "page.menu tastings mine",
  ]);
  assert.deepEqual(menu(await resolved(seed, mine, remote)), ["Home", "History", "Tastings"]);
  // Without the page, its link cannot be left dangling.
  const menuOnly = await resolved(seed, mine, remote, (all) => all.slice(1));
  assert.deepEqual([menu(menuOnly), menuOnly.pages.length], [["Home", "History"], 2]);
});

test("a conflict tells whether both people changed the same page", async () => {
  const move = (to: string): Command => ({ op: "page.move", pageId: "pg_tastings", path: to, aliases: ["/tastings"] });
  const title = (value: string): Command => ({ op: "page.seo", pageId: "pg_tastings", field: "title", value });
  const rename = (label: string): Command => ({ op: "page.menu", pageId: "pg_tastings", label });
  const mine = [move("/mine"), title("Mine"), rename("Mine")];
  const local = after(site, ...mine);
  assert.deepEqual(describe(conflictChanges(site, local, site)), [
    "page.move tastings mine",
    "page.seo tastings mine",
    "page.menu tastings mine",
  ]);
  assert.deepEqual(conflictChanges(site, local, local), [], "both people did the same");

  const remote = after(site, move("/theirs"), title("Theirs"), rename("Theirs"));
  const both = conflictChanges(site, local, remote);
  assert.deepEqual(
    both.map(({ kind, theirs }) => [kind, theirs]),
    [
      ["both", "/theirs"],
      ["both", "Theirs"],
      ["both", "Theirs"],
    ],
  );
  const merged = await resolved(site, mine, remote, (all) => all.slice(0, 1));
  assert.deepEqual(
    [path(merged, "pg_tastings"), merged.pages[1]!.seo.title, menu(merged)[1]],
    ["/mine", "Theirs", "Theirs"],
  );

  // They removed it: it is not recreated halfway.
  const gone = after(site, { op: "page.remove", pageId: "pg_tastings" });
  assert.deepEqual(new Set(conflictChanges(site, local, gone).map(({ kind }) => kind)), new Set(["gone"]));
  assert.deepEqual(menu(await resolved(site, mine, gone)), ["Home"]);

  // I removed it and the other person changed it.
  const remove: Command = { op: "page.remove", pageId: "pg_tastings" };
  assert.deepEqual(describe(conflictChanges(site, after(site, remove), remote)), ["page.remove tastings both"]);
  assert.deepEqual(describe(conflictChanges(site, after(site, remove), site)), ["page.remove tastings mine"]);
  assert.equal((await resolved(site, [remove], remote)).pages.length, 1);
});

test("a page added in a save without an answer is not duplicated", () => {
  const local = after(seed, insert(tastings), {
    op: "page.seo",
    pageId: "pg_tastings",
    field: "title",
    value: "Later",
  });
  assert.deepEqual(describe(conflictChanges(seed, local, after(seed, insert(tastings)))), ["page.seo tastings mine"]);
});

test("restoring a version is a step that can be undone", async () => {
  const saves: [number, Document][] = [];
  const saveDraft = async (revision: number, document: Document) => {
    saves.push([revision, document]);
    return revision + 1;
  };
  const editor = createEditor({ ...never, saveDraft }, { revision: 4, document: site });
  editor.adopt({ revision: 5, document: seed }, { pageId: "pg_tastings" });
  const { document, revision, status } = editor.store.getState();
  assert.deepEqual([document, revision, status], [seed, 5, "saved"]);
  await editor.flush();
  assert.equal(saves.length, 0, "the server already has it");
  assert.deepEqual(editor.undo(), { pageId: "pg_tastings" });
  await editor.flush();
  assert.deepEqual(saves, [[5, site]]);
  editor.dispose();
});

const history = { ...newPage(manifest, { path: "/history", title: "History" }), id: "pg_history" };
/** With three links: Home, Tastings and History. */
const three = after(site, insert(history), { op: "page.menu", pageId: "pg_history", label: "History" });
const ordered = (...ids: string[]): Command => ({ op: "site.menu", order: ids.map((id) => `pg_${id}`) });

test("the menu, the name and the footer change with the bare minimum", () => {
  const { name, footer, navigation } = three.globals;
  assert.deepEqual(siteCommands(three, { name, footer, navigation }), []);

  const [home, tastings, history] = navigation as [Link, Link, Link];
  const next = { name: "Loma", footer: "", navigation: [history, { ...home, label: "Hero" }] };
  const commands = siteCommands(three, next);
  assert.deepEqual(
    commands.map(({ op }) => op),
    ["site.set", "site.set", "page.menu", "page.menu", "site.menu"],
  );
  const changed = after(three, ...commands);
  assert.deepEqual(changed.globals, { ...three.globals, ...next });
  assert.equal(changed.pages, three.pages, "the pages do not change");
  assert.deepEqual(menu(after(changed, ...siteCommands(changed, { ...next, navigation: [history, tastings, home] }))), [
    "History",
    "Tastings",
    "Home",
  ]);
});
type Link = Document["globals"]["navigation"][number];

test("a link to a page that does not exist can be removed", () => {
  const broken = structuredClone(site);
  broken.globals.navigation.push({ pageId: "pg_lost", label: "Lost" });
  const { name, footer } = site.globals;
  const fixed = after(broken, ...siteCommands(broken, { name, footer, navigation: site.globals.navigation }));
  assert.deepEqual(menu(fixed), ["Home", "Tastings"]);
});

test("a conflict keeps the menu order and what the other person added", async () => {
  const mine: Command[] = [{ op: "site.set", field: "name", value: "Loma" }, ordered("history", "home", "tastings")];
  const contact = { ...newPage(manifest, { path: "/contact", title: "Contact" }), id: "pg_contact" };
  const remote = after(three, { op: "site.set", field: "footer", value: "Chiapas" }, insert(contact), {
    op: "page.menu",
    pageId: "pg_contact",
    label: "Contact",
  });
  assert.deepEqual(describe(conflictChanges(three, after(three, ...mine), remote)), [
    "site.set mine",
    "site.menu mine",
  ]);
  const merged = await resolved(three, mine, remote);
  // Stays behind the one that was in front of it.
  assert.deepEqual(menu(merged), ["History", "Contact", "Home", "Tastings"]);
  assert.deepEqual([merged.globals.name, merged.globals.footer], ["Loma", "Chiapas"]);

  const other = after(three, { op: "site.set", field: "name", value: "Other" }, ordered("tastings", "home", "history"));
  const both = conflictChanges(three, after(three, ...mine), other);
  assert.deepEqual(
    both.map(({ kind, theirs }) => [kind, theirs]),
    [
      ["both", "Other"],
      ["both", undefined],
    ],
  );
  assert.deepEqual(conflictChanges(three, after(three, ...mine), after(three, ...mine)), []);
});

test("a new link keeps the place it was given, also after a conflict", async () => {
  const mine: Command[] = [
    insert(history),
    { op: "page.menu", pageId: "pg_history", label: "History" },
    ordered("history", "home", "tastings"),
  ];
  const remote = after(site, { op: "site.set", field: "footer", value: "x" });
  assert.deepEqual(menu(await resolved(site, mine, remote)), ["History", "Home", "Tastings"]);
  // At the end, which is where they are added, there is nothing to sort.
  assert.deepEqual(describe(conflictChanges(site, after(site, ...mine.slice(0, 2)), remote)), [
    "page.insert history mine",
    "page.menu history mine",
  ]);
});

test("how the whole site looks", () => {
  const paint = (value: string | undefined): Command => ({ op: "site.style", field: "palette", value });
  const forest = after(site, paint("forest"));
  assert.deepEqual(forest.style, { palette: "forest" });
  // The server does not keep an empty one: it would look like someone else's change.
  assert.equal("style" in after(forest, paint(undefined)), false);

  const kinds = (remote: Document, local = forest) =>
    conflictChanges(site, local, remote).map(({ command, kind }) => `${command.op} ${kind}`);
  assert.deepEqual(kinds(after(site, { op: "site.set", field: "footer", value: "x" })), ["site.style mine"]);
  assert.deepEqual(kinds(after(site, paint("violet"))), ["site.style both"]);
  assert.deepEqual(kinds(after(site, paint("forest"))), []);
  assert.deepEqual(
    conflictChanges(forest, site, after(forest, paint("violet"))).map(({ command, theirs }) => [command, theirs]),
    [[paint(undefined), "violet"]],
  );
});

test("the menu can lead outside the site", async () => {
  const { name, footer, navigation } = site.globals;
  const shop = { ...newLink(), label: "Shop", href: "https://shop.example/" };
  const save = (document: Document, next: Link[]) => siteCommands(document, { name, footer, navigation: next });
  const linked = after(site, ...save(site, [shop, ...navigation]));
  assert.deepEqual(menu(linked), ["Shop", "Home", "Tastings"]);
  assert.deepEqual(save(linked, linked.globals.navigation), []);

  const moved = { ...shop, href: "https://other.example/" };
  assert.deepEqual(
    save(linked, [moved, ...navigation]).map(({ op }) => op),
    ["site.link"],
  );
  assert.deepEqual(menu(after(linked, ...save(linked, navigation))), ["Home", "Tastings"]);

  // Two people: one adds it, and the other one changes the footer.
  const remote = after(site, { op: "site.set", field: "footer", value: "x" });
  const merged = await resolved(site, save(site, [shop, ...navigation]), remote);
  assert.deepEqual([menu(merged), merged.globals.footer], [["Shop", "Home", "Tastings"], "x"]);
  const [change] = conflictChanges(linked, after(linked, ...save(linked, [moved, ...navigation])), site);
  assert.equal(change?.kind, "both", "it was removed meanwhile");
});
