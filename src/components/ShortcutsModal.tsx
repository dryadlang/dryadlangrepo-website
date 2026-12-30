import { Fragment, useEffect, useState } from "react";
import AsciiFrame from "./AsciiFrame";

const SHORTCUTS = [
  { keys: ["/"], description: "search the docs" },
  { keys: ["g", "h"], description: "go to the home page" },
  { keys: ["g", "d"], description: "go to the docs" },
  { keys: ["g", "b"], description: "go to the blog" },
  { keys: ["?"], description: "show this list" },
  { keys: ["esc"], description: "close it" },
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
}

export default function ShortcutsModal() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    const handleKeyDown = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target);
      if ((event.key === "?" && !typing) || (event.key === "k" && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        setIsOpen(true);
      }
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("open-shortcuts", handleOpen);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("open-shortcuts", handleOpen);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={() => setIsOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={(event) => event.stopPropagation()}>
        <AsciiFrame
          className="modal"
          title="keyboard shortcuts"
          action={
            <button type="button" className="abtn abtn--quiet" onClick={() => setIsOpen(false)} autoFocus>
              close
            </button>
          }
        >
          <dl className="shortcut-list">
            {SHORTCUTS.map((shortcut) => (
              <div key={shortcut.description} className="shortcut-row">
                <dt>
                  {shortcut.keys.map((key, index) => (
                    <Fragment key={key}>
                      {index > 0 && <span className="shortcut-then"> then </span>}
                      <kbd>{key}</kbd>
                    </Fragment>
                  ))}
                </dt>
                <dd>{shortcut.description}</dd>
              </div>
            ))}
          </dl>
        </AsciiFrame>
      </div>
    </div>
  );
}
