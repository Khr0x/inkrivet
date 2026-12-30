import assert from "node:assert/strict";
import { test } from "node:test";
import { anchor, integer, link, list, media, questions, select, style, text } from "@inkrivet/sdk";
import { emptyItem, formatDecimal, formatTime, parseTime, parseDecimal, parseOptions, problem } from "../src/index.ts";

test("amounts are read and written the way people see them", () => {
  for (const [value, shown] of [
    [19500, "195.00"],
    [5, "0.05"],
    [0, "0.00"],
    [-150, "-1.50"],
  ] as const) {
    assert.equal(formatDecimal(value, 2), shown);
    assert.equal(parseDecimal(shown, 2), value);
  }
  assert.equal(formatDecimal(7), "7");
  for (const [shown, value] of [
    ["195", 19500],
    ["195.", 19500],
    ["195.5", 19550],
    [" 1,250.00 ", 125000],
    ["1.15", 115],
  ] as const) {
    assert.equal(parseDecimal(shown, 2), value, shown);
  }
  for (const bad of ["", "abc", "195,50", "1.234", "12,34", "$195", "1e3", "-", "9".repeat(20)]) {
    assert.equal(parseDecimal(bad, 2), undefined, bad);
  }
  assert.equal(parseDecimal("1.5"), undefined);
});

test("warns with Rust's codes", () => {
  const label = "A";
  const cases = [
    [text({ label, max: 3, required: true }), " ", "required"],
    [text({ label, max: 3 }), "", undefined],
    [text({ label, max: 3 }), "abcd", "too_long"],
    [integer({ label, min: 1, max: 5 }), undefined, "required"],
    [integer({ label, min: 1, max: 5 }), 9, "out_of_range"],
    [select({ label, options: { a: "A" } }), "b", "invalid_option"],
    [select({ label, options: { a: "A" } }), undefined, "required"],
    [style({ label, options: { a: "A" } }), "b", "invalid_option"],
    [style({ label, options: { a: "A" } }), undefined, undefined],
    [link({ label }), "tastings", "invalid_link"],
    [link({ label }), "tel:+525512345678", undefined],
    [link({ label }), undefined, undefined],
    [link({ label, required: true }), undefined, "required"],
    [anchor({ label }), "#a", "invalid_anchor"],
    [media({ label, required: true }), "", "required"],
    [list({ label, max: 1, required: true, of: {} }), [], "required"],
    [list({ label, max: 1, of: {} }), [{}, {}], "too_many_items"],
    [questions({ label, max: 1, required: true, start: [] }), [], "required"],
    [questions({ label, max: 1, start: [] }), [{}, {}], "too_many_items"],
  ] as const;
  for (const [field, value, expected] of cases) assert.equal(problem(field, value), expected);
});

test("a new item does not make up prices", () => {
  const fields = {
    name: text({ label: "", max: 9 }),
    price: integer({ label: "", min: 0, max: 9 }),
    currency: select({ label: "", options: { MXN: "Pesos" } }),
  };
  assert.deepEqual(emptyItem(fields), { name: "", currency: "MXN" });
});

test("a new form brings its questions, with their own identity", () => {
  const start = [
    { kind: "name", label: "Name", required: true },
    { kind: "email", label: "Email" },
  ] as const;
  const fields = { form: questions({ label: "", max: 5, start }) };
  const [a, b] = [emptyItem(fields), emptyItem(fields)].map(({ form }) => form as { id: string }[]);
  assert.deepEqual(
    a!.map(({ id, ...rest }) => rest),
    [
      { kind: "name", label: "Name", required: true, options: [] },
      { kind: "email", label: "Email", required: false, options: [] },
    ],
  );
  const ids = [...a!, ...b!].map(({ id }) => id);
  assert.equal(new Set(ids).size, 4);
  assert.ok(ids.every((id) => /^q_[a-z0-9]+$/.test(id)));
});

test("options are written one per line", () => {
  assert.deepEqual(parseOptions(" Saturday\r\n\nSunday \nSaturday\n a\tb"), ["Saturday", "Sunday", "a b"]);
  assert.deepEqual(parseOptions(" \n"), []);
});

test("times are written as players show them", () => {
  for (const [text, seconds] of [
    ["0:09", 9],
    ["1:30", 90],
    ["1:02:05", 3725],
  ] as const) {
    assert.equal(parseTime(text), seconds);
    assert.equal(formatTime(seconds), text);
  }
  assert.equal(parseTime(" 90 "), 90);
  for (const other of ["", "a", "1:75", "1:2:3:4", "1.5", "-1"]) assert.equal(parseTime(other), undefined, other);
});
