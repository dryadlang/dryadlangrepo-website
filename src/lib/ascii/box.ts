// The ASCII frame as an HTML string, for places that build markup by hand
// (rendered markdown, the conventions blocks). AsciiBox.astro produces the
// same structure for templates; the styling lives in index.css under .abox.

import { escapeHtml } from "./render";

export interface BoxOptions {
  /** Shown in the top edge: +--[ title ]------+ */
  title?: string;
  /** Inner HTML, already safe to insert. */
  body: string;
  className?: string;
  /** HTML for a control at the right end of the top edge, e.g. a copy button. */
  action?: string;
}

const CORNER = '<span class="abox-corner" aria-hidden="true">+</span>';

export function asciiBoxHtml(options: BoxOptions): string {
  const { title, body, className, action } = options;
  const classes = ["abox", className].filter(Boolean).join(" ");
  const top = [
    `<span class="abox-corner" aria-hidden="true">+${title ? "--" : ""}</span>`,
    title
      ? `<span class="abox-title"><span aria-hidden="true">[ </span>${escapeHtml(title)}<span aria-hidden="true"> ]</span></span>`
      : "",
    '<span class="abox-fill" aria-hidden="true"></span>',
    action ? `${action}<span class="abox-corner" aria-hidden="true">--</span>` : "",
    CORNER,
  ].join("");
  const bottom = `${CORNER}<span class="abox-fill"></span>${CORNER}`;
  return (
    `<div class="${classes}">` +
    `<div class="abox-edge">${top}</div>` +
    `<div class="abox-body">${body}</div>` +
    `<div class="abox-edge" aria-hidden="true">${bottom}</div>` +
    `</div>`
  );
}

/** The copy control used in code frames; wired up once in BaseLayout. */
export const COPY_BUTTON = '<button type="button" class="abtn abtn--quiet" data-copy>copy</button>';
