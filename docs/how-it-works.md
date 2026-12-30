# How it works

How each part of InkRivet behaves, and what a site has to declare to use it. To start it, see the
[README](../README.md).

- [Blocks](#blocks)
- [Text with format](#text-with-format)
- [Writing on the page](#writing-on-the-page)
- [Links](#links)
- [Columns and pieces](#columns-and-pieces)
- [Videos](#videos)
- [Galleries](#galleries)
- [Saved sections](#saved-sections)
- [Collections](#collections)
- [Style](#style)
- [Site style](#site-style)
- [Header and footer](#header-and-footer)
- [Sizes and spaces, by dragging](#sizes-and-spaces-by-dragging)
- [Languages](#languages)
- [Menu](#menu)
- [Draft and releases](#draft-and-releases)
- [One contract](#one-contract)

## Blocks

Each site declares its sections and their fields in code
([example](../apps/landing/src/cms/blocks)). The panel builds its forms from them, and the backend validates with the
same rules, exported to a manifest.
In the library each one has a sketch drawn from its fields, and a new one shows on the page the name of the texts it
lacks, which visitors never see.

## Text with format

A `richText` field accepts bold, italics, underline, strikethrough, links and line breaks; with
`levels`, a heading level, and with `colors`, those of the site for some of its words (`[data-tone="accent"]` in its
CSS). It is stored as a list of runs, never as HTML, and `@inkrivet/astro/Text.astro` renders it.

## Writing on the page

Any text is written right on the canvas if its element has `{...ctx.fieldAttrs("title")}` and
nothing else inside. The texts of a list are `items.0.title`. A form is the exception: its button and its questions are
edited in the panel.

## Links

A `link` leads to a page (`/pricing`), a section (`#start`), a web address, an email or a phone. The panel
completes what is written: `wa.me/525512345678`, `hello@example.com`, `+52 55 1234 5678`.

## Columns and pieces

A `columns` field is put together in the panel: one to four columns, with pieces that are
dragged, copied and hidden. The site declares which pieces there are and how each one can look
([example](../apps/landing/src/cms/pieces.ts)), and `@inkrivet/astro/Columns.astro` renders them with one component per
piece. Widths are twelfths that always add up, and on a phone the columns stack. There are no pixels, no CSS and no
columns inside columns: whatever is built still fits the site.

## Videos

A `video` field takes any address of a YouTube or Vimeo video and stores its canonical one.
`@inkrivet/astro/Video.astro` shows the cover the site draws, and asks nothing of YouTube or Vimeo until the visitor
plays it. Without JavaScript it is a link to the video. The address also keeps the second it starts at. With `loop` it
plays by itself when it comes into sight, muted and repeating; the visitor's browser then contacts YouTube or Vimeo
without having pressed anything. Whoever asks their system for less movement still has to press it.

## Galleries

Any `list` with a `media` field lets upload or choose several images at once.
`@inkrivet/astro/Lightbox.astro` enlarges over the page the images linked inside it; without JavaScript, the links open
them.

## Saved sections

Any section can be kept under a name and added to any page, always as an independent copy. They
live next to the image library, not in the draft: they are never published, and restoring a version keeps them. If the
site changes and no longer accepts one, it stays in the list but cannot be added.

## Collections

A blog, a team or a catalog is declared once with `defineCollection`
([example](../apps/landing/src/cms/collections.ts)): the block with the data of each entry, where its title, description
and date are, and what a new one starts with. In the panel each collection has its own list. An entry is a page: its
data goes in its first section, and below it takes any other. It starts as a draft: visitors get a 404, it is in no
listing, and what it still lacks does not stop the rest of the site from being published. An `entries` field lists them
on any page ([example](../apps/landing/src/cms/blocks/posts.ts)), the newest first if they have a date or else in the
order given in the panel. All of them live in the document of the site, which holds up to 512 KiB: about a hundred
short posts. Any other page can also wait as a draft, except the home page. There are no categories, no pages of results (a listing shows up to 100) and no scheduled publishing.

## Style

What is declared with `style` is edited in its own tab, among the options the site offers. The first one is
the default, so it can be added to a block already in use without changing its version. Options named as sizes
(`None`, `XS`, `SM`, `MD`, `LG`, `XL`, `2XL`) are shown from the smallest to the largest,
alignments (`left`, `center`, `right`) and the nine places of a photo (`top-left`, `center`…) are drawn, and three sizes
or more can be dragged on the canvas: the space around a section, a text, or how wide something is in its column.

## Site style

Colors, font and buttons of every page, chosen in the panel among the options in `style` of
[`defineSite`](../apps/landing/src/cms/site.ts). The layout writes them on `<html>` with `styleAttrs`
(`data-palette="forest"`) and [the CSS of the site](../apps/landing/src/styles/site.css) says what each one means. Only
what was chosen is stored, so a site can start offering them at any time.

## Header and footer

The site styles whose name starts with `header` or `footer` (`headerLayout`) are edited by
clicking on that part of the page. The layout writes them on it with `styleAttrs(style, "header")`
(`data-layout="center"`).

## Sizes and spaces, by dragging

A style written as `data-<its-name>` on the element it changes shows right away in
the panel. If its options give three or more sizes of padding, or of the text being written, it can also be dragged,
from one option of the site to the next. The panel measures them on the page: there is nothing else to declare.

## Languages

Each site chooses its own in the panel, under “Languages”: the one its texts are written in, which has no
prefix in its addresses (`/pricing`), and those it can be translated into, which do (`/es/pricing`). There is nothing
to declare in the code. The design is shared, and so are the sections and their order; each language can have its own
texts, links, images and videos. What is missing shows in the main one. A translation is stored next to its original,
as `"@es": { "title": "…" }`, so it follows it when it is sorted or copied. Visitors see a language once it is turned on
and published. `@inkrivet/astro/Languages.astro` links the page to its other languages, `Seo.astro` tells search
engines about them, and the words of the site's own code are up to it
([example](../apps/landing/src/cms/words.ts)). Nothing is translated automatically: in the panel each text is written
over its original, from the “Translate” button of its bar or after choosing the language above, and Enter goes to
the next one that is left. If an original changes after publishing, the panel points out its translation until it
changes too or the site is published.

## Menu

It leads to pages of the site, whose links follow them when their address changes, and to other sites, emails
or phones.

## Draft and releases

Saving creates a new revision of the draft. Publishing copies it into a release that never
changes, which is what visitors see. Two people saving at once is detected, never overwritten.

## One contract

[`contracts/openapi.yaml`](../contracts/openapi.yaml) describes the API. The TypeScript types are
generated from it, and both sides are tested against [the same fixtures](../contracts/fixtures).
