import { useEffect, useRef, useState } from "react";
import { docsData } from "../data/docsData";
import type { DocSection } from "../types";
import AsciiFrame from "./AsciiFrame";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}

export default function SearchWidget() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DocSection[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsFocused(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      // "/" jumps to search, unless the reader is already typing somewhere.
      if (event.key === "/" && !isTypingTarget(event.target)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
      if (event.key === "Escape" && document.activeElement === inputRef.current) {
        inputRef.current?.blur();
        setIsFocused(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      setResults([]);
      return;
    }
    const filtered = docsData.filter((doc) => {
      const inCode = doc.codeSnippets?.some(
        (snippet) => snippet.code.toLowerCase().includes(needle) || snippet.title.toLowerCase().includes(needle)
      );
      return (
        doc.title.toLowerCase().includes(needle) ||
        doc.category.toLowerCase().includes(needle) ||
        doc.content.toLowerCase().includes(needle) ||
        inCode
      );
    });
    setResults(filtered.slice(0, 6));
  }, [query]);

  const open = isFocused && query.trim() !== "";

  return (
    <div ref={containerRef} className="search">
      <label className="afield">
        <span className="visually-hidden">Search the docs</span>
        <input
          ref={inputRef}
          type="search"
          placeholder="/ search docs"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setIsFocused(true)}
        />
      </label>

      {open && (
        <AsciiFrame className="search-results" title={results.length ? `${results.length} found` : "nothing found"}>
          {results.length === 0 ? (
            <p className="search-empty">No section mentions "{query}".</p>
          ) : (
            <ul>
              {results.map((result) => (
                <li key={result.id}>
                  <a className="search-result" href={`/docs/${result.id}`}>
                    <span>{result.title}</span>
                    <span className="search-category">{result.category}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </AsciiFrame>
      )}
    </div>
  );
}
