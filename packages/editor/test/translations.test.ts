import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Document, Manifest } from "@inkrivet/client/studio";
import type { Question } from "@inkrivet/sdk/schema";
import {
  type Command,
  conflictChanges,
  countAllMissing,
  countMissing,
  countOutdated,
  createEditor,
  languageCommands,
  languagesOf,
  isMissing,
  localize,
  originals,
  outdatedIn,
  summarize,
  withLevel,
  withOptions,
} from "../src/index.ts";

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8"));
const manifest: Manifest = read("apps/landing/src/cms/manifest.json");
const seed: Document = read("apps/landing/src/cms/document.json");
type Page = Document["pages"][number];
type Block = Page["blocks"][number];
const never = { draft: () => Promise.reject(new Error()), saveDraft: () => new Promise<number>(() => {}) };

function after(document: Document, ...commands: Command[]) {
  const editor = createEditor(never, { revision: 1, document });
  editor.change({ pageId: "" }, ...commands);
  editor.dispose();
  return editor.store.getState().document;
}
const set = (field: string, value: unknown, blockId = "blk_hero"): Command => ({
  op: "field.set",
  pageId: "pg_home",
  blockId,
  field,
  value,
});
const SPANISH = { code: "es", label: "Español" };
const FRENCH = { code: "fr", label: "Français" };
const hero = (document: Document) => document.pages[0]!.blocks[0]!;
const fieldsOf = (type: string) => manifest.blocks.find((block) => block.type === type)!.fields;

test("the example site is translated in full", () => {
  assert.equal(countAllMissing(seed, manifest, "es"), 0);
});

test("what is missing is counted, except what is hidden or has no words", () => {
  const less = after(seed, set("@es.title", undefined), set("jobs.0.@es.name", undefined), set("caption", "24/7"));
  assert.equal(countMissing(manifest, hero(less), "es"), 2);
  assert.equal(countAllMissing(less, manifest, "es"), 2);
  const number = after(less, set("@es.caption", undefined));
  assert.equal(countMissing(manifest, hero(number), "es"), 2, "a number is the same in every language");
  assert.equal(countMissing(manifest, { ...hero(less), visible: false }, "es"), 0);

  const unnamed = after(
    seed,
    { op: "page.translate", pageId: "pg_home", language: "es", field: "title", value: undefined },
    { op: "page.translate", pageId: "pg_home", language: "es", field: "label", value: undefined },
    { op: "site.translate", language: "es", field: "footer", value: undefined },
  );
  assert.equal(countAllMissing(unnamed, manifest, "es"), 3);
});

test("removing the last text of a language leaves nothing behind", () => {
  let document = after(seed, set("jobs.0.@es.name", undefined));
  assert.equal("@es" in (hero(document).props.jobs as object[])[0]!, false);
  document = after(
    document,
    { op: "site.translate", language: "es", field: "footer", value: undefined },
    { op: "page.translate", pageId: "pg_home", language: "es", field: "label", value: undefined },
    { op: "page.translate", pageId: "pg_home", language: "es", field: "title", value: undefined },
    { op: "page.translate", pageId: "pg_home", language: "es", field: "description", value: undefined },
    { op: "site.language", language: "es", value: undefined },
  );
  assert.equal("translations" in document.globals, false);
  assert.equal("translations" in document.globals.navigation[0]!, false);
  assert.equal("translations" in document.pages[0]!, false);
  assert.equal("languages" in document, false);
  // The others stay.
  assert.deepEqual(document.globals.navigation[1]!.translations, { es: "Precios" });
});

test("it finds what can be translated inside lists, questions and columns", () => {
  const props = {
    columns: [
      {
        id: "col_a",
        span: 12,
        pieces: [
          { id: "pc_a", type: "text", visible: true, props: { text: "Hello", "@es": { text: "Hola" } } },
          { id: "pc_b", type: "gone", visible: true, props: { text: "x" } },
        ],
      },
    ],
  };
  const found = originals(fieldsOf("columns"), props, "es");
  assert.deepEqual(
    found.map(({ path, word }) => [path, word]),
    [["columns.0.pieces.0.props.text", "Hola"]],
  );
  const form = seed.pages[0]!.blocks.find(({ type }) => type === "contact")!;
  const options = originals(fieldsOf("contact"), form.props, "es").filter(({ option }) => option);
  assert.deepEqual(options.at(-1), { ...options.at(-1)!, path: "questions.1.options", word: "Más de 200" });
  assert.equal(options.some(isMissing), false);
});

test("what is read in a language falls back to the main one", () => {
  const props = {
    title: { level: 2, runs: [{ text: "Hello" }] },
    note: "Note",
    "@es": { title: "Hola", note: " " },
    questions: [{ options: ["Mon", "Tue"], "@es": { options: { Mon: "Lun" } } }],
  };
  assert.deepEqual(localize(props, "es"), {
    title: { level: 2, runs: [{ text: "Hola" }] },
    note: "Note",
    questions: [{ options: ["Lun", "Tue"] }],
  });
  assert.deepEqual(localize(props), {
    title: props.title,
    note: "Note",
    questions: [{ options: ["Mon", "Tue"] }],
  });
  assert.deepEqual(withLevel({ level: 3, runs: [{ text: "Hola" }] }, "Hello"), { runs: [{ text: "Hola" }] });
});

test("rewording an option keeps what it is called in other languages", () => {
  const question = {
    id: "q_a",
    kind: "choice",
    label: "Day",
    required: false,
    options: ["Mon", "Tue"],
    "@es": { options: { Mon: "Lun", Tue: "Mar" } },
  } as Question;
  const words = (options: string[]) =>
    (withOptions(question, options) as unknown as typeof question & object)["@es" as never];
  assert.deepEqual(words(["Monday", "Tue"]), { options: { Monday: "Lun", Tue: "Mar" } });
  // Sorting them, or adding one, changes no name.
  assert.deepEqual(words(["Tue", "Mon"]), { options: { Mon: "Lun", Tue: "Mar" } });
  assert.deepEqual(words(["Mon", "Tue", "Wed"]), { options: { Mon: "Lun", Tue: "Mar" } });
});

test("the summary tells what changes in each language", () => {
  const document = after(
    seed,
    set("@es.title", "Otro"),
    { op: "page.translate", pageId: "pg_home", language: "es", field: "title", value: undefined },
    { op: "page.translate", pageId: "pg_pricing", language: "es", field: "label", value: "Planes" },
    { op: "site.translate", language: "es", field: "footer", value: "Pie" },
    { op: "site.language", language: "es", value: SPANISH },
  );
  const { pages, site } = summarize(seed, document);
  assert.deepEqual(site.map(({ field }) => field).sort(), ["@es.footer", "@es.navigation", "languages"]);
  assert.deepEqual(
    pages[0]!.fields.map(({ field }) => field),
    ["@es.title"],
  );
  assert.deepEqual(pages[0]!.blocks[0]!.fields, [
    { field: "@es.title", before: "Tareas que llegan a tiempo", after: "Otro" },
  ]);
  // Inside a list, the whole list as it is read there.
  const inside = summarize(seed, after(seed, set("jobs.0.@es.name", "Otra")));
  assert.deepEqual(
    inside.pages[0]!.blocks[0]!.fields.map(({ field }) => field),
    ["@es.jobs"],
  );
});

test("two people translating different things do not get in each other's way", () => {
  const mine = after(seed, set("@es.title", "Mío"), {
    op: "page.translate",
    pageId: "pg_home",
    language: "es",
    field: "title",
    value: "Mío",
  });
  const theirs = after(seed, set("@es.description", "Suyo"), set("title", "Theirs"));
  const changes = conflictChanges(seed, mine, theirs);
  assert.deepEqual(
    changes.map(({ kind }) => kind),
    ["mine", "mine"],
  );
  const joined = after(theirs, ...changes.map(({ command }) => command));
  const { "@es": words, title } = hero(joined).props as { "@es": Record<string, string>; title: string };
  assert.deepEqual([words.title, words.description, title], ["Mío", "Suyo", "Theirs"]);
  assert.equal(joined.pages[0]!.translations!.es!.title, "Mío");

  const same = conflictChanges(seed, mine, after(seed, set("@es.title", "Suyo")));
  assert.deepEqual(same.find(({ command }) => command.op === "field.set")?.kind, "both");
});

test("the languages of the site are chosen, and removing one keeps what it says", () => {
  const [english, spanish] = languagesOf(seed);
  const leave = (document: Document, ...languages: ReturnType<typeof languagesOf>) =>
    after(document, ...languageCommands(document, languages));
  assert.deepEqual(languageCommands(seed, [english!, spanish!]), []);
  const more = leave(seed, english!, SPANISH, FRENCH);
  assert.deepEqual(more.languages, [english, SPANISH, FRENCH]);
  assert.ok(countAllMissing(more, manifest, "fr") > 0);

  const alone = leave(more, english!);
  // As if it had never had any.
  assert.equal("languages" in alone, false);
  assert.deepEqual(languagesOf(alone), [english]);
  assert.equal(countAllMissing(leave(alone, english!, SPANISH), manifest, "es"), 0);

  // The one it is written in can take the place of another one.
  assert.deepEqual(leave(more, FRENCH, english!, SPANISH).languages, [FRENCH, SPANISH, english]);
  assert.deepEqual(leave(more, FRENCH).languages, [FRENCH]);
});

test("two people choosing languages keep both choices", () => {
  const [english, spanish] = languagesOf(seed);
  const mine = after(seed, { op: "site.language", language: "fr", value: FRENCH });
  const theirs = after(seed, { op: "site.language", language: "es", value: SPANISH });
  const changes = conflictChanges(seed, mine, theirs);
  assert.deepEqual(
    changes.map(({ kind }) => kind),
    ["mine"],
  );
  assert.deepEqual(after(theirs, ...changes.map(({ command }) => command)).languages, [english, SPANISH, FRENCH]);
  const without = after(seed, { op: "site.language", language: "es", value: undefined });
  assert.deepEqual(
    conflictChanges(seed, without, theirs).map(({ kind, theirs }) => [kind, theirs]),
    [["both", SPANISH]],
  );
  assert.ok(spanish!.visible);
});

test("it tells which translations may no longer say the same", () => {
  const [page] = seed.pages as [Page];
  const [hero] = page.blocks as [Block];
  const edit = (field: string, value: unknown): Command => ({
    op: "field.set",
    pageId: page.id,
    blockId: hero.id,
    field,
    value,
  });
  const count = (now: Document) => countOutdated(seed, now, manifest, "es");
  assert.equal(count(seed), 0);
  assert.equal(countOutdated(null, seed, manifest, "es"), 0, "nothing is published");

  const changed = after(seed, edit("ctaLabel", "Start now"));
  assert.equal(count(changed), 1);
  const [text] = outdatedIn(manifest, hero, changed.pages[0]!.blocks[0]!, "es");
  assert.equal(text?.path, "ctaLabel");
  assert.equal(count(after(changed, edit("@es.ctaLabel", "Empieza ya"))), 0, "both changed");
  // One without a translation is missing, which is told apart.
  assert.equal(count(after(changed, edit("@es.ctaLabel", undefined))), 0);
  assert.equal(count(after(seed, { op: "site.set", field: "footer", value: "Other" })), 1);

  const jobs = hero.props.jobs as unknown[];
  assert.equal(count(after(seed, edit("jobs", jobs.toReversed()))), 0, "sorting is not rewording");
});
