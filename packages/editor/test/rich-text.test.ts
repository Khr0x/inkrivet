import assert from "node:assert/strict";
import { test } from "node:test";
import { type RichText, anchor, plainText, richText, toHtml } from "@inkrivet/sdk";
import { visit } from "../src/blocks.ts";
import { linkAround, mark, marksAt, problem, retype, setLevel, toLink, unformat } from "../src/index.ts";

const text = "From the mountains to your cup.";
const word = { from: 9, to: 18 };
const html = (value: RichText) => toHtml(value);

test("format is added and removed, and without any only the text is stored", () => {
  const bold = mark(text, word, { bold: true });
  assert.deepEqual(bold, {
    runs: [{ text: "From the " }, { text: "mountains", bold: true }, { text: " to your cup." }],
  });
  const { bold: isBold, italic } = marksAt(bold, word);
  assert.deepEqual([isBold, italic], [true, false]);
  assert.equal(marksAt(bold, { from: 5, to: 18 }).bold, false, "only part of it is");

  const both = mark(bold, { from: 14, to: 21 }, { italic: true });
  assert.equal(html(both), "From the <strong>mount</strong><strong><em>ains</em></strong><em> to</em> your cup.");
  assert.equal(plainText(both), text);
  const whole = { from: 0, to: text.length };
  assert.equal(mark(both, whole, { bold: false, italic: false }), text);
});

test("a stretch can have everything at once, and lose it", () => {
  const all = { bold: true, italic: true, underline: true, strike: true, color: "accent", link: "/a" };
  const value = mark("ab", { from: 0, to: 1 }, all);
  assert.equal(
    html(value),
    '<a href="/a"><span data-tone="accent"><strong><em><u><s>a</s></u></em></strong></span></a>b',
  );
  assert.deepEqual(marksAt(value, { from: 0, to: 1 }), all);
  assert.equal(marksAt(value, { from: 0, to: 2 }).color, undefined);
  assert.equal(unformat(value, { from: 0, to: 2 }), "ab");
  assert.equal(mark(mark("ab", { from: 0, to: 1 }, { color: "accent" }), { from: 0, to: 2 }, { color: "" }), "ab");
  // It would leave its attribute.
  assert.equal(html({ runs: [{ text: "a", color: '"x' }] }), "a");
});

test("line breaks are part of the text", () => {
  const bold = mark("One two", { from: 0, to: 3 }, { bold: true });
  const broken = retype(bold, "One\n two", 4);
  assert.equal(html(broken), "<strong>One\n</strong> two");
  assert.equal(retype("One", "One\n", 4), "One\n");
});

test("the usual level is not stored", () => {
  const levels = [2, 3] as const;
  const smaller = setLevel(text, 3, levels);
  assert.deepEqual(smaller, { level: 3, runs: [{ text }] });
  assert.equal(setLevel(smaller, 2, levels), text);
  assert.deepEqual(mark(smaller, word, { bold: true }), {
    level: 3,
    runs: (mark(text, word, { bold: true }) as { runs: [] }).runs,
  });
});

test("rewriting keeps the format of what stays", () => {
  const bold = mark(text, word, { bold: true });
  assert.equal(html(retype(bold, "To the mountains to your cup.")), "To the <strong>mountains</strong> to your cup.");
  assert.equal(html(retype(bold, "From the mountain to your cup.")), "From the <strong>mountain</strong> to your cup.");
  assert.equal(
    html(retype(bold, "From the high mountains to your cup.", 14)),
    "From the high <strong>mountains</strong> to your cup.",
  );
  assert.equal(html(retype(bold, "From the hills to your cup.")), "From the <strong>hills</strong> to your cup.");
  assert.equal(retype(bold, "From to your cup."), "From to your cup.", "nothing bold is left");
  // The same letter again: the cursor says which one is new.
  const first = mark("aa", { from: 0, to: 1 }, { bold: true });
  assert.equal(html(retype(first, "aaa", 1)), "<strong>aa</strong>a");
  assert.equal(html(retype(first, "aaa", 3)), "<strong>a</strong>aa");
});

test("a link is found from the cursor and does not grow by writing after it", () => {
  const link = "/tastings";
  const linked = mark(mark(text, word, { link }), { from: 9, to: 12 }, { bold: true });
  assert.equal(html(linked), 'From the <a href="/tastings"><strong>mou</strong>ntains</a> to your cup.');
  for (const position of [9, 11, 12, 15, 18]) assert.deepEqual(linkAround(linked, position), word, String(position));
  for (const position of [0, 8, 19, 30]) assert.equal(linkAround(linked, position), undefined, String(position));
  const after = retype(linked, "From the mountains! to your cup.", 19);
  assert.equal(html(after), 'From the <a href="/tastings"><strong>mou</strong>ntains</a>! to your cup.');
  const inside = retype(linked, "From the mountXains to your cup.", 15);
  assert.deepEqual(linkAround(inside, 12), { from: 9, to: 19 });
});

test("addresses are completed, and only the ones that lead somewhere are links", () => {
  for (const [input, link] of [
    [" /tastings ", "/tastings"],
    ["#coffees", "#coffees"],
    ["loma.example", "https://loma.example/"],
    ["www.loma.example/a b", "https://www.loma.example/a%20b"],
    ["HTTP://loma.example", "http://loma.example/"],
    ["https://cañón.example/ñ", "https://xn--can-8ma3a.example/%C3%B1"],
    ["hello@loma.example", "mailto:hello@loma.example"],
    ["wa.me/525512345678", "https://wa.me/525512345678"],
    ["+52 (55) 1234-5678", "tel:+525512345678"],
    ["tel:55 1234 5678", "tel:5512345678"],
    ["911", "tel:911"],
  ] as const) {
    const found = toLink(input);
    if (input.includes("cañón")) assert.match(found!, /^https:\/\/xn--[a-z0-9-]+\.example\/%C3%B1$/);
    else assert.equal(found, link, input);
  }
  for (const bad of [
    "",
    "tastings",
    "/No Path",
    "javascript:alert(1)",
    "data:text/html,x",
    "two words",
    "file:///etc",
    "12",
    "1234567890123456",
  ])
    assert.equal(toLink(bad), undefined, bad);
});

test("what is written never becomes markup", () => {
  const value = { runs: [{ text: '<img src=x onerror="a()">&', link: "javascript:alert(1)" }] };
  assert.equal(html(value), '&lt;img src=x onerror="a()"&gt;&amp;');
  assert.equal(
    html({ runs: [{ text: "a", link: "https://a.example/?b=1&c" }] }),
    '<a href="https://a.example/?b=1&amp;c">a</a>',
  );
});

test("warns with Rust's codes", () => {
  const field = richText({ label: "A", max: 3, required: true });
  assert.equal(problem(field, { runs: [{ text: "abc", bold: true }] }), undefined);
  assert.equal(problem(field, { runs: [{ text: "abcd", bold: true }] }), "too_long");
  assert.equal(problem(field, { runs: [] }), "required");
  assert.equal(problem(field, { runs: [{ text: "a", link: "x" }] }), "invalid_link");
  assert.equal(problem(field, { runs: [{ text: "a", color: "red" }] }), "invalid_option");
  const colored = richText({ label: "A", max: 3, colors: { red: "Red" } });
  assert.equal(problem(colored, { runs: [{ text: "a", color: "red" }] }), undefined);
  assert.throws(() => richText({ label: "A", max: 3, colors: { "a b": "A" } }), /can only have/);
});

test("the links of a text follow a page to its new address, and a copied section to its anchor", () => {
  const fields = { anchor: anchor({ label: "" }), title: richText({ label: "", max: 99 }) };
  const props = { anchor: "a", title: { level: 2, runs: [{ text: "x", link: "#a" }, { text: "y" }] } };
  assert.deepEqual(
    visit(fields, props, "link", (href) => (href === "#a" ? "#b" : href)),
    { anchor: "a", title: { level: 2, runs: [{ text: "x", link: "#b" }, { text: "y" }] } },
  );
  assert.deepEqual(
    visit(fields, { title: "plain" }, "link", () => "#b"),
    { title: "plain" },
  );
});
