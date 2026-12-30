<p align="center">
  <img src="docs/images/banner.svg" alt="InkRivet" width="100%" />
</p>

<p align="center">
  <strong>You build it. They edit it.</strong><br />
  A visual CMS for Astro: whoever owns a site edits it on top of the real design, and publishes without rebuilding.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-FF500B?labelColor=161618" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/status-early%20development-FFE4D5?labelColor=161618" alt="Status: early development" />
  <img src="https://img.shields.io/badge/Astro-7-FF500B?labelColor=161618&logo=astro&logoColor=FAFAF8" alt="Astro 7" />
  <img src="https://img.shields.io/badge/Rust-2024-FF500B?labelColor=161618&logo=rust&logoColor=FAFAF8" alt="Rust, 2024 edition" />
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/how-it-works.md">How it works</a> ·
  <a href="#deploy-to-a-vps">Deploy</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

![The InkRivet panel: the pages and sections on the left, the site in the middle and the fields of its hero on the right](docs/images/panel.png)

## Why InkRivet

- **The real design, always.** Texts are written on the page itself, and spaces and sizes are dragged between the options
  of the site, so whatever is built still fits it.
- **Developers decide what can change.** Blocks, pieces, styles and collections are declared in TypeScript. The panel
  builds its forms from them, and the backend checks every change with the same rules.
- **Safe to publish.** Everyone works on a draft. Publishing shows what changes first, and any version that is kept can be
  restored.
- **More than one language.** A site is translated in the panel, text by text, with one shared design.
- **Light for visitors.** They receive plain HTML from Astro, without the editor. The backend is one Rust program with
  SQLite.

It also has columns, image library, galleries, videos, forms with an inbox, saved sections and collections such as a
blog. [How it works](docs/how-it-works.md) explains each one.

## Status

InkRivet is in early development. It runs from this repository: its packages are not on npm yet, and the API and the
format of the content can change without notice. Each installation serves one site. The supported target is a VPS; on
Cloudflare Workers only the availability check works.

## Quick start

You need Node 22 or newer, pnpm 10 and [rustup](https://rustup.rs), which installs the right Rust version by itself.

```bash
git clone https://github.com/Khr0x/inkrivet.git
cd inkrivet
pnpm install
pnpm dev
```

`pnpm dev` starts Cronda, the example site, and prints the link to create your password for the panel. The data is
kept in `.inkrivet/cronda`; delete that folder to start over. `pnpm dev loma-cafe` starts the site the tests use, with
its data in `.inkrivet/`.

## Structure

| Folder | Contents |
| --- | --- |
| `crates/core` | Documents and domain rules, without network, clock or disk |
| `crates/application` | Use cases, and the ports each target implements |
| `crates/contracts` | What the API receives and returns |
| `crates/sqlite`, `crates/storage` | Database, and media files on disk or in S3 |
| `crates/api` | Server for a VPS, on Axum |
| `crates/worker` | Cloudflare Workers entry point. For now it only answers the availability check |
| `packages/sdk` | How a site declares its blocks, and the manifest |
| `packages/client` | Typed API client |
| `packages/editor` | Editor state, without interface |
| `packages/admin`, `packages/ui` | The panel, and its shadcn components |
| `packages/astro` | Astro integration: public pages, preview and forms |
| `apps/landing` | Cronda, the example site |
| `apps/playground` | Loma Café, the site the tests use |

Dependencies point inwards: `core` knows nothing about the rest, and `application` only knows its ports.

## Deploy to a VPS

Two processes behind a proxy: the API (`cargo build --release -p inkrivet-api`) and the Astro site.
[`deploy/vps/inkrivet.env.example`](deploy/vps/inkrivet.env.example) explains every variable, which routes the proxy
sends to each one, and how to store media in S3.

```bash
inkrivet-api import document.json
inkrivet-api add-image img_name photo.jpg
inkrivet-api publish
inkrivet-api invite ana@example.com owner
```

## Contributing

[`CONTRIBUTING.md`](CONTRIBUTING.md) explains how to prepare a change and which checks it must pass. Everyone who takes
part follows the [code of conduct](CODE_OF_CONDUCT.md). Vulnerabilities are reported in private, as
[`SECURITY.md`](SECURITY.md) says.

## License

[MIT](LICENSE) © 2026 Cristian Mendez
