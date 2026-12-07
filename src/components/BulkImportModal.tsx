import { useMemo, useState } from "react";
import { CircleAlert, FileUp, TriangleAlert } from "lucide-react";
import type { CardIndex, CatalogCard } from "../lib/catalog";
import { parseCardList, type ParseError, type ParseWarning } from "../lib/deckList";
import { readListFile } from "../lib/textFile";
import { applySuggestion, Modal, replaceLine } from "./Modal";

export type BulkMode = "add" | "replace";
export interface BulkEntry { card: CatalogCard; quantity: number }

/**
 * Bulk entry of a flat card list (Formato A): paste or upload a .txt, preview
 * the resolved cards and the problem lines, fix lines from suggestions, then
 * confirm. Used for pool copies and for the want list.
 */
export function BulkImportModal({ title, intro, index, catalogError, modes, onConfirm, onClose }: {
  title: string;
  intro: string;
  index: CardIndex | null;
  catalogError?: string;
  modes: { value: BulkMode; label: string; hint: string }[];
  onConfirm: (entries: BulkEntry[], mode: BulkMode) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<BulkMode>(modes[0].value);
  const [fileError, setFileError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const result = useMemo(() => index && text.trim() ? parseCardList(text, index, { mode: "flat" }) : null, [text, index]);
  const entries = result?.entries ?? [];
  const total = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  const errors = result?.errors ?? [];

  const confirm = async () => {
    setSaving(true); setSubmitError("");
    try {
      await onConfirm(entries.map((entry) => ({ card: entry.card, quantity: entry.quantity })), mode);
      onClose();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "The import failed.");
    } finally { setSaving(false); }
  };

  return <Modal title={title} onClose={onClose} wide footer={<>
    {errors.length > 0 && <span className="foot-note"><TriangleAlert size={14} /> {errors.length} line(s) with errors will be skipped</span>}
    <button className="button secondary" onClick={onClose}>Cancel</button>
    <button className="button primary" disabled={!entries.length || saving} onClick={() => void confirm()}>{saving ? "Saving…" : `Confirm ${total} card${total === 1 ? "" : "s"}`}</button>
  </>}>
    <p className="modal-intro">{intro}</p>
    {catalogError && <div className="alert error"><CircleAlert size={16} />{catalogError}</div>}
    {submitError && <div className="alert error"><CircleAlert size={16} />{submitError}</div>}
    <div className="import-grid">
      <div className="import-input">
        <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder={"3 Cloud Drake\n1 Jayce, Defender of Tomorrow [VEN-149]\n1 Elder Dragon [UNL-118A]"} aria-label="Card list" />
        <div className="import-tools">
          <FileButton onText={(value) => { setText(value); setFileError(""); }} onError={setFileError} />
          {fileError && <span className="error-text">{fileError}</span>}
        </div>
        <fieldset className="mode-choice"><legend>When a card is already there</legend>
          {modes.map((item) => <label key={item.value}><input type="radio" name="bulk-mode" checked={mode === item.value} onChange={() => setMode(item.value)} /><span><strong>{item.label}</strong><small>{item.hint}</small></span></label>)}
        </fieldset>
      </div>
      <div className="import-preview">
        {!result ? <div className="empty-state compact"><strong>Preview</strong><span>Paste a list or upload a .txt file.</span></div> : <>
          {entries.length > 0 && <div className="table-panel preview-table"><table><thead><tr><th>CARD</th><th>CODE</th><th>SET</th><th>QTY</th></tr></thead><tbody>
            {entries.map((entry) => <tr key={entry.card.id}><td>{entry.card.name}</td><td><code>{entry.card.code}</code></td><td>{entry.card.setLabel || entry.card.setId}</td><td>{entry.quantity}</td></tr>)}
          </tbody></table></div>}
          <IssueList errors={errors} warnings={result.warnings} onFix={(error, suggestion) => setText(replaceLine(text, error.line, applySuggestion(error.text, suggestion)))} />
        </>}
      </div>
    </div>
  </Modal>;
}

export function FileButton({ onText, onError }: { onText: (text: string) => void; onError: (message: string) => void }) {
  return <label className="button secondary file-button"><FileUp size={15} />Upload .txt
    <input type="file" accept=".txt,text/plain" className="sr-only" onChange={async (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try { onText(await readListFile(file)); } catch (error) { onError(error instanceof Error ? error.message : "The file could not be read."); }
    }} />
  </label>;
}

export function IssueList({ errors, warnings, onFix }: { errors: ParseError[]; warnings: ParseWarning[]; onFix: (error: ParseError, suggestion: string) => void }) {
  if (!errors.length && !warnings.length) return null;
  return <div className="issue-list">
    {errors.map((error) => <div className="issue error" key={`e${error.line}`}>
      <span className="issue-line">L{error.line}</span>
      <div><code>{error.text.trim()}</code><span>{error.message}</span>
        {error.suggestions.length > 0 && <div className="suggestions">Did you mean {error.suggestions.map((name) => <button key={name} type="button" onClick={() => onFix(error, name)}>{name}</button>)}</div>}
      </div>
    </div>)}
    {warnings.map((warning) => <div className="issue warning" key={`w${warning.line}`}><span className="issue-line">L{warning.line}</span><div><code>{warning.text.trim()}</code><span>{warning.message}</span></div></div>)}
  </div>;
}
