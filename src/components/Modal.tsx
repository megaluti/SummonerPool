import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={wide ? "modal wide" : "modal"} role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={17} /></button></div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </div>
  </div>;
}

/** Replaces a line (1-based) of a text, keeping the other lines and their endings. */
export function replaceLine(text: string, line: number, replacement: string) {
  const lines = text.split(/(\r\n|\n|\r)/);
  const position = (line - 1) * 2;
  if (position < lines.length) lines[position] = replacement;
  return lines.join("");
}

/** The fixed version of a list line after choosing a suggested card name. */
export function applySuggestion(lineText: string, suggestion: string) {
  const quantity = /^\s*(\d+)/.exec(lineText)?.[1] ?? "1";
  return `${quantity} ${suggestion}`;
}
