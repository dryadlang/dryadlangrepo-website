// Shared pieces for everything on the site that starts life as markdown or as
// hand-built HTML: code blocks get the ASCII frame and the highlighter, tables
// get the ruled wrapper.

import { marked, type Tokens } from "marked";
import { asciiBoxHtml, COPY_BUTTON } from "./ascii/box";
import { escapeHtml } from "./ascii/render";
import { highlightCode } from "./highlight";

export interface CodeBoxOptions {
  /** Label in the frame's top edge. Defaults to the language. */
  title?: string;
  lang?: string;
  numbered?: boolean;
}

/** A framed, highlighted code block with a copy control. */
export function codeBoxHtml(code: string, options: CodeBoxOptions = {}): string {
  const lang = options.lang ?? "";
  const title = options.title ?? (lang || "dryad");
  const classes = ["acode", options.numbered ? "acode--numbered" : ""].filter(Boolean).join(" ");
  return asciiBoxHtml({
    title,
    className: classes,
    action: COPY_BUTTON,
    body: `<pre><code>${highlightCode(code, lang)}</code></pre>`,
  });
}

/** Wraps every table in the ruled, horizontally scrollable frame. */
export function wrapTables(html: string): string {
  return html
    .replace(/<table>/g, '<div class="atable"><div class="atable-scroll"><table>')
    .replace(/<\/table>/g, "</table></div></div>");
}

/**
 * Plain text with `backticked` spans to safe HTML. The docs data is written
 * as plain strings, so everything is escaped first: a cell that says
 * `#<name>` must show the angle brackets, not lose them to the HTML parser.
 */
export function inlineCode(text: string): string {
  return escapeHtml(text)
    .split("`")
    .map((part, index) => (index % 2 === 1 ? `<code>${part}</code>` : part))
    .join("");
}

const INLINE_TAGS = "code|strong|em|b|i|br|sub|sup|a";
const STRAY_ANGLE = new RegExp(`<(?!/?(?:${INLINE_TAGS})\\b[^<>]*>)`, "g");

/**
 * For data that is written as HTML with a few inline tags. Anything else that
 * opens with "<" is text someone forgot to escape (`ptr<u8>`), and the browser
 * would swallow it as an unknown element. Those angles are escaped here.
 */
export function keepInlineTags(html: string): string {
  return html.replace(STRAY_ANGLE, "&lt;");
}

/** A marked renderer hook: fenced code becomes a framed code box. */
export function renderCodeToken(token: Tokens.Code): string {
  return codeBoxHtml(token.text, { lang: token.lang ?? "" }) + "\n";
}

/** Plain markdown to site-styled HTML (blog posts). */
export function renderMarkdown(markdown: string): string {
  const renderer = new marked.Renderer();
  renderer.code = renderCodeToken;
  return wrapTables(marked.parse(markdown, { renderer, async: false }) as string);
}
