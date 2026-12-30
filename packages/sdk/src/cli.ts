#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { toManifest } from "./manifest.ts";
import type { Site } from "./site.ts";

const [command, source, target, option] = process.argv.slice(2);
if (command !== "manifest" || !source || !target || (option && option !== "--check")) {
  console.error(`usage: inkrivet manifest <site.ts> <manifest.json> [--check]

Generates the rules the backend validates. With --check, only checks that they are up to date.`);
  process.exit(2);
}

const site: Site = (await import(pathToFileURL(resolve(source)).href)).default;
const manifest = `${JSON.stringify(toManifest(site), null, 2)}\n`;
if (option) {
  const current = await readFile(target, "utf8").catch(() => "");
  if (current !== manifest) {
    console.error(`${target} does not match ${source}: generate it again`);
    process.exit(1);
  }
} else {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, manifest);
}
