import type { ReactNode } from "react";

interface AsciiFrameProps {
  title?: string;
  className?: string;
  /** A control for the right end of the top edge. */
  action?: ReactNode;
  children: ReactNode;
}

/** The .abox frame (see src/index.css) for the React islands. */
export default function AsciiFrame({ title, className, action, children }: AsciiFrameProps) {
  return (
    <div className={["abox", className].filter(Boolean).join(" ")}>
      <div className="abox-edge">
        <span className="abox-corner" aria-hidden="true">
          +{title ? "--" : ""}
        </span>
        {title && (
          <span className="abox-title">
            <span aria-hidden="true">[ </span>
            {title}
            <span aria-hidden="true"> ]</span>
          </span>
        )}
        <span className="abox-fill" aria-hidden="true"></span>
        {action}
        {action && (
          <span className="abox-corner" aria-hidden="true">
            --
          </span>
        )}
        <span className="abox-corner" aria-hidden="true">
          +
        </span>
      </div>
      <div className="abox-body">{children}</div>
      <div className="abox-edge" aria-hidden="true">
        <span className="abox-corner">+</span>
        <span className="abox-fill"></span>
        <span className="abox-corner">+</span>
      </div>
    </div>
  );
}
