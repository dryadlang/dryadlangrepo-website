import { describe, expect, it } from "vitest";
import { highlightCode, highlightDryadLine } from "../src/lib/highlight";
import { codeBoxHtml, inlineCode, keepInlineTags, renderCodeToken, renderMarkdown, wrapTables } from "../src/lib/markdown";

describe("highlightDryadLine", () => {
  it("marks keywords, types, literals and numbers", () => {
    const html = highlightDryadLine("let total: number = 0x1F + 2.5; return true;");
    expect(html).toContain('<span class="tok-k">let</span>');
    expect(html).toContain('<span class="tok-t">number</span>');
    expect(html).toContain('<span class="tok-n">0x1F</span>');
    expect(html).toContain('<span class="tok-n">2.5</span>');
    expect(html).toContain('<span class="tok-k">return</span>');
    expect(html).toContain('<span class="tok-b">true</span>');
  });

  it("leaves names that only contain a keyword alone", () => {
    const html = highlightDryadLine("letter = classy + x1;");
    expect(html).toBe("letter = classy + x1;");
  });

  it("treats the rest of a line after // as a comment", () => {
    expect(highlightDryadLine("grow(); // one more ring")).toBe('grow(); <span class="tok-c">// one more ring</span>');
  });

  it("does not start a comment inside a string", () => {
    const html = highlightDryadLine('let url = "http://dryadlang.org"; // home');
    expect(html).toContain('<span class="tok-s">&quot;http://dryadlang.org&quot;</span>');
    expect(html).toContain('<span class="tok-c">// home</span>');
  });

  it("handles single quotes, backticks, escapes and an unclosed string", () => {
    expect(highlightDryadLine("'a\\'b'")).toBe('<span class="tok-s">\'a\\\'b\'</span>');
    expect(highlightDryadLine("`n=${n}`")).toBe('<span class="tok-s">`n=${n}`</span>');
    expect(highlightDryadLine('"open')).toBe('<span class="tok-s">&quot;open</span>');
  });

  it("marks directives and decorators", () => {
    expect(highlightDryadLine('@compile("AOT")')).toContain('<span class="tok-d">@compile</span>');
    expect(highlightDryadLine("#native")).toBe('<span class="tok-d">#native</span>');
  });

  it("escapes angle brackets and ampersands in code", () => {
    expect(highlightDryadLine("a < b && c > d")).toBe("a &lt; b &amp;&amp; c &gt; d");
    expect(highlightDryadLine("ptr<u8>")).toBe("ptr&lt;u8&gt;");
  });
});

describe("highlightCode", () => {
  it("wraps every line and drops trailing blank lines", () => {
    const html = highlightCode("let a = 1;\n\nprint(a);\n\n", "dryad");
    const lines = html.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines.every((line) => line.startsWith('<span class="line">') && line.endsWith("</span>"))).toBe(true);
    expect(lines[1]).toBe('<span class="line"></span>');
  });

  it("treats an unlabelled block as Dryad", () => {
    expect(highlightCode("let a = 1;")).toContain('<span class="tok-k">let</span>');
  });

  it("marks the prompt and comments in shell blocks, and no keywords", () => {
    const html = highlightCode("$ dryad --vm app.dryad   # for a long run\nyew\n> irm x | iex", "sh");
    expect(html).toContain('<span class="tok-p">$</span> dryad --vm app.dryad   <span class="tok-c"># for a long run</span>');
    expect(html).toContain('<span class="line">yew</span>');
    expect(html).toContain('<span class="tok-p">&gt;</span> irm x | iex');
    expect(highlightCode("$ let it be", "bash")).not.toContain("tok-k");
    expect(highlightCode("echo a#b", "sh")).toBe('<span class="line">echo a#b</span>');
  });

  it("only escapes blocks in languages it does not know", () => {
    expect(highlightCode("mov x0, #1 // let", "arm")).toBe('<span class="line">mov x0, #1 // let</span>');
    expect(highlightCode("<program> ::= <statement>*", "bnf")).toBe(
      '<span class="line">&lt;program&gt; ::= &lt;statement&gt;*</span>',
    );
  });
});

describe("markdown helpers", () => {
  it("frames code with a title, a copy control and optional line numbers", () => {
    const plain = codeBoxHtml("let a = 1;");
    expect(plain).toContain('class="abox acode"');
    expect(plain).toContain("dryad");
    expect(plain).toContain("data-copy");
    expect(plain).toContain("<pre><code>");

    const titled = codeBoxHtml("$ dryad x", { lang: "sh", title: "run it", numbered: true });
    expect(titled).toContain('class="abox acode acode--numbered"');
    expect(titled).toContain("run it");
    expect(titled).toContain("tok-p");

    expect(codeBoxHtml("x", { lang: "bash" })).toContain("bash");
  });

  it("wraps tables so they can scroll", () => {
    expect(wrapTables("<p>a</p><table><tr><td>1</td></tr></table>")).toBe(
      '<p>a</p><div class="atable"><div class="atable-scroll"><table><tr><td>1</td></tr></table></div></div>',
    );
  });

  it("escapes plain text before turning backticks into code", () => {
    expect(inlineCode("form `#<name>` & more")).toBe("form <code>#&lt;name&gt;</code> &amp; more");
    expect(inlineCode("no code here")).toBe("no code here");
    expect(inlineCode("<<, >>")).toBe("&lt;&lt;, &gt;&gt;");
  });

  it("keeps inline tags and escapes any other opening angle", () => {
    expect(keepInlineTags("a <code>x</code> and <strong>y</strong><br>")).toBe("a <code>x</code> and <strong>y</strong><br>");
    expect(keepInlineTags('<a href="/docs">docs</a>')).toBe('<a href="/docs">docs</a>');
    expect(keepInlineTags("returns ptr<u8> when 1 < 2")).toBe("returns ptr&lt;u8> when 1 &lt; 2");
    expect(keepInlineTags("<bogus>")).toBe("&lt;bogus>");
  });

  it("renders fenced code through the frame and tables through the wrapper", () => {
    const html = renderMarkdown("Text.\n\n```dryad\nlet a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
    expect(html).toContain("<p>Text.</p>");
    expect(html).toContain('class="abox acode"');
    expect(html).toContain('<span class="tok-k">let</span>');
    expect(html).toContain('<div class="atable"><div class="atable-scroll"><table>');
    expect(html).not.toContain("<pre><code class=");
  });

  it("uses the fence language as the frame title", () => {
    const html = renderCodeToken({ type: "code", raw: "", text: "$ ls", lang: "bash" });
    expect(html).toContain("bash");
    expect(html).toContain("tok-p");
    expect(renderCodeToken({ type: "code", raw: "", text: "let a;" })).toContain("dryad");
  });
});
