# Dryad Programming Language Website

Official documentation, blog, and specifications for the Dryad Programming Language.

Built with [Astro](https://astro.build) + React islands for interactive components.

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in `.env.local` to your Gemini API key (if needed)
3. Start the dev server:
   `npm run dev`

## Build & Preview

- `npm run build` — builds the static site to `dist/`
- `npm run preview` — previews the built site locally
- `npm test` — runs `public/install.sh` against a local release server
- `npm run test:unit` — unit tests for the ASCII generators, the highlighter and the site data
- `npm run test:coverage` — the same, with a coverage report

## Look and feel

The whole site is set in one monospace face on a dark ground, and its frames,
rules, buttons and bars are drawn with characters instead of CSS borders. The
pieces live in two places:

- `src/index.css` has the vocabulary: `.abox` (a `+--[ title ]--+` frame),
  `.arule` (a rule of dashes with an optional label), `.abtn` (`[ button ]`),
  `.afield` (`[ input ]`), `.atable`, `.acode`, `.twigs` (tree navigation) and
  `.prose` for rendered markdown. `AsciiBox.astro` and `AsciiFrame.tsx` wrap
  `.abox` for templates and React islands; `src/lib/ascii/box.ts` builds the
  same markup as a string.
- `src/lib/ascii/` has the generators: a seeded tree (`bonsai.ts`), ordered
  dithering with characters as pixels (`dither.ts`), value noise (`noise.ts`),
  the forest around the home page's tree (`forest.ts`), its five kinds of
  weather and what moves in each (`weather.ts`), and the two functions that
  turn all of that into a frame (`scene.ts`). They are plain functions of a
  seed and a clock, with no state, so any moment can be drawn and tested.
  `?seed=123456` on any page reproduces a tree; on the home page the seed
  picks the weather too, and `?mood=day|night|rain|fog|wind` overrides it.

`src/styles/ascii-strings.css` holds the long character runs the frames are
cut from. It is generated: `node scripts/gen-ascii-strings.mjs`.

Numbers on the home page come from `src/data/coverage.json`, and the code
sample there was run on the interpreter and the bytecode VM before it was
published. Keep it that way when editing the copy.

## Install scripts

`public/install.sh` and `public/install.ps1` are served as
`https://dryadlang.org/install.sh` and `/install.ps1`:

```sh
curl -fsSL https://dryadlang.org/install.sh | sh
```

They only fetch **dryadup** (the version manager, released from
[dryadlang/oak](https://github.com/dryadlang/oak/releases)), check it against the
release's `SHA256SUMS` and run `dryadup setup`. dryadup installs Dryad and Oak
and manages their versions: see `docs/dryadup.md` in the Oak repository.

- The whole script is one function called on the last line, so a truncated
  download runs nothing.
- `DRYADUP_RELEASES_URL` points the script at another place for the releases
  (a mirror, or our own infrastructure later); `DRYADUP_API` does the same for
  dryadup itself.
- Serve both files as `text/plain` and do not rewrite them: a checksum cannot
  protect a script that is itself the thing being piped into `sh`, so the
  scripts are kept short and are checked by `shellcheck` and `npm test` on every
  change (`.github/workflows/installer.yml`).
