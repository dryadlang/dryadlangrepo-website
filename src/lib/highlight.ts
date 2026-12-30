// A small highlighter for Dryad snippets. It marks keywords, types, literals,
// strings and comments and leaves everything else alone, which is as much
// colour as a two-tone page wants. Every line becomes its own span so line
// numbers can come from a CSS counter and stay out of copied text.

import { escapeHtml } from "./ascii/render";

const KEYWORDS = new Set([
  "let", "const", "function", "fn", "class", "extends", "implements", "interface", "abstract", "constructor",
  "super", "this", "new", "static", "public", "private", "protected", "readonly", "import", "export", "from",
  "match", "if", "else", "for", "while", "in", "break", "continue", "return", "try", "catch", "finally", "throw",
  "async", "await",
]);
const TYPES = new Set(["number", "string", "bool", "any", "void", "extern"]);
const LITERALS = new Set(["true", "false", "null"]);

const SHELL = new Set(["sh", "bash", "shell", "console", "zsh"]);
const PLAIN = new Set(["text", "txt", "arm", "asm", "llvm", "json", "toml", "bnf", "ebnf"]);

function token(kind: string, text: string): string {
  return `<span class="tok-${kind}">${escapeHtml(text)}</span>`;
}

const STRING = /^(?:"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)/;
const WORD = /^[A-Za-z_][A-Za-z0-9_]*/;
const DIRECTIVE = /^[#@][A-Za-z_][A-Za-z0-9_]*/;
const NUMBER = /^(?:0x[0-9A-Fa-f]+|0b[01]+|0o[0-7]+|\d+(?:\.\d+)?)/;

export function highlightDryadLine(line: string): string {
  let out = "";
  let index = 0;
  while (index < line.length) {
    const rest = line.slice(index);
    if (rest.startsWith("//")) {
      out += token("c", rest);
      break;
    }
    const text = STRING.exec(rest);
    if (text) {
      out += token("s", text[0]);
      index += text[0].length;
      continue;
    }
    const directive = DIRECTIVE.exec(rest);
    if (directive) {
      out += token("d", directive[0]);
      index += directive[0].length;
      continue;
    }
    const word = WORD.exec(rest);
    if (word) {
      const value = word[0];
      if (KEYWORDS.has(value)) out += token("k", value);
      else if (TYPES.has(value)) out += token("t", value);
      else if (LITERALS.has(value)) out += token("b", value);
      else out += escapeHtml(value);
      index += value.length;
      continue;
    }
    const number = NUMBER.exec(rest);
    if (number) {
      out += token("n", number[0]);
      index += number[0].length;
      continue;
    }
    out += escapeHtml(rest[0]);
    index += 1;
  }
  return out;
}

function highlightShellLine(line: string): string {
  const prompt = /^(\s*)([$>])(\s+)(.*)$/.exec(line);
  const body = prompt ? prompt[4] : line;
  // A "#" starts a comment only at the start of a word.
  const comment = /(^|\s)#/.exec(body);
  const at = comment ? comment.index + comment[1].length : -1;
  const code = at >= 0 ? body.slice(0, at) : body;
  const note = at >= 0 ? token("c", body.slice(at)) : "";
  const lead = prompt ? `${prompt[1]}${token("p", prompt[2])}${prompt[3]}` : "";
  return lead + escapeHtml(code) + note;
}

/**
 * HTML for the inside of a <pre>. Unlabelled blocks are treated as Dryad,
 * because that is what almost every snippet on the site is.
 */
export function highlightCode(code: string, lang = ""): string {
  const language = lang.trim().toLowerCase();
  const lines = code.replace(/\n+$/, "").split("\n");
  let render: (line: string) => string;
  if (SHELL.has(language)) render = highlightShellLine;
  else if (PLAIN.has(language)) render = escapeHtml;
  else render = highlightDryadLine;
  return lines.map((line) => `<span class="line">${render(line)}</span>`).join("\n");
}
