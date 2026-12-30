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
- `src/lib/ascii/` has the generators: a seeded tree for the header of the
  inner pages (`bonsai.ts`), ordered dithering (`dither.ts`), value noise
  (`noise.ts`), and the home page's scene: the tree in the middle (`tree.ts`),
  the forest around it (`forest.ts`), its five kinds of weather and what moves
  in each (`weather.ts`), and the functions that turn all of that into a frame
  (`scene.ts`). They are plain functions of a seed and a clock, with no state,
  so any moment can be drawn and tested. `?seed=123456` on any page reproduces
  a tree; on the home page the seed picks the weather too, and
  `?mood=day|night|rain|fog|wind` overrides it.
- Each weather answers the visitor in its own way. A click sends the fairies
  of a clear day flying off, makes the frogs near it leap in the rain, and
  shakes leaves off the middle tree in the wind. These are still plain
  functions: the page keeps a list of recent clicks (`clicks.ts`) and hands
  it to every frame, so a reaction depends only on where a click was and how
  long ago. Fog is the exception. The pointer parts it like a fluid, and a
  fluid has to remember where it was, so it has a small solver with state of
  its own (`flow.ts`). With reduced motion none of this runs.
- On a few dates the scene keeps the day (`occasions.ts`). An occasion adds
  decorations and changes nothing else; the date is the visitor's own, read
  when the page loads.

  | occasion | days | what is added |
  |---|---|---|
  | New Year | 31 December, 1 January | fireworks; a click sends up one more |
  | Easter | Good Friday to Easter Monday | painted eggs in the grass, a hare hopping by |
  | Halloween | 29 to 31 October | carved lanterns on the ground, bats overhead |
  | Christmas | 20 to 26 December | snow, lights on the middle tree, a star on top |

  `?event=newyear|easter|halloween|christmas` shows one on any day, and
  `?event=none` turns the day's one off. To add an occasion: a name and its
  days in `occasionOn`, the weather that suits it, and what it draws in
  `celebrate`.
- The home page's scene is drawn in two kinds of text on one grid. Leaves and
  creatures are ordinary characters. Wood, light, soil and rain are Braille
  patterns (U+2800 to U+28FF): each is a 2x4 block of dots, so those layers
  have eight times the resolution of the letters and are still text.
  `dots.ts` is the bitmap that prints itself as Braille, and `timber.ts` draws
  trunks and limbs into it.

The dots only join into an even matrix in a font made for it, so the site
ships one: `public/fonts/dryad-dots-{regular,bold}.woff2`, 1.4 KB each, 256
Braille patterns as wide as a JetBrains Mono character. It is generated, and
only needs rebuilding to change the size or spacing of the dots:
`uv run --with fonttools --with brotli python scripts/gen-dots-font.py`.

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
