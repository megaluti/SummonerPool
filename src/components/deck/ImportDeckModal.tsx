import { useEffect, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, KeyRound, ListChecks, TriangleAlert } from "lucide-react";
import type { CardIndex } from "../../lib/catalog";
import { entriesFromParse, parseCardList, type DeckEntry } from "../../lib/deckList";
import { decodeDeckCode } from "../../lib/deckCode";
import { validateDeck } from "../../lib/deckRules";
import { FileButton, IssueList } from "../BulkImportModal";
import { applySuggestion, Modal, replaceLine } from "../Modal";

const SUMMARY: [key: "legend" | "champion" | "main" | "battlefield" | "rune" | "sideboard", label: string][] = [
  ["legend", "legend"], ["champion", "champion"], ["main", "main deck"], ["battlefield", "battlefields"], ["rune", "runes"], ["sideboard", "sideboard cards"],
];

export function ImportDeckModal({ index, hasContent, onImport, onClose }: {
  index: CardIndex;
  hasContent: boolean;
  onImport: (entries: DeckEntry[]) => Promise<void>;
  onClose: () => void;
}) {
  const [useCode, setUseCode] = useState(false);
  const [text, setText] = useState("");
  const [code, setCode] = useState("");
  const [codeResult, setCodeResult] = useState<{ entries: DeckEntry[]; errors: string[] } | null>(null);
  const [fileError, setFileError] = useState("");
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const parsed = useMemo(() => !useCode && text.trim() ? parseCardList(text, index, { mode: "sections" }) : null, [text, index, useCode]);
  useEffect(() => {
    if (!useCode || !code.trim()) { setCodeResult(null); return; }
    let active = true;
    void decodeDeckCode(code, index).then((result) => { if (active) setCodeResult(result); });
    return () => { active = false; };
  }, [code, index, useCode]);

  const entries = useCode ? codeResult?.entries ?? [] : parsed ? entriesFromParse(parsed) : [];
  const lineErrors = useCode ? codeResult?.errors.length ?? 0 : parsed?.errors.length ?? 0;
  const validation = validateDeck(entries, index);
  const hasInput = useCode ? Boolean(code.trim()) : Boolean(text.trim());
  const status = !hasInput ? null : lineErrors > 0 ? "errors" : validation.valid ? "ready" : "draft";

  const submit = async () => {
    if (hasContent && !window.confirm("Importing replaces every card currently in this deck. Continue?")) return;
    setSaving(true); setSubmitError("");
    try { await onImport(entries); onClose(); } catch (e) { setSubmitError(e instanceof Error ? e.message : "The import failed."); } finally { setSaving(false); }
  };

  return <Modal title="Import Deck" onClose={onClose} wide footer={<>
    <button className="button secondary" onClick={onClose}>Cancel</button>
    <button className="button primary" disabled={!entries.length || saving} onClick={() => void submit()}>{saving ? "Importing…" : "Import Deck"}</button>
  </>}>
    <div className="import-head">
      {status === "ready" && <span className="status-badge ok"><CircleCheck size={14} />Ready to import</span>}
      {status === "draft" && <span className="status-badge warn"><TriangleAlert size={14} />Incomplete deck — imports as a draft</span>}
      {status === "errors" && <span className="status-badge bad"><CircleAlert size={14} />{lineErrors} line{lineErrors === 1 ? "" : "s"} could not be read</span>}
      <button className="button secondary" onClick={() => setUseCode(!useCode)}>{useCode ? <><ListChecks size={15} />Use decklist</> : <><KeyRound size={15} />Use deck code</>}</button>
    </div>
    {submitError && <div className="alert error"><CircleAlert size={16} />{submitError}</div>}
    <div className="import-grid">
      <div className="import-input">
        {useCode ? <>
          <textarea className="code-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="RB1.…" spellCheck={false} aria-label="Deck code" />
          {codeResult?.errors.map((error) => <div className="issue error" key={error}><div><span>{error}</span></div></div>)}
        </> : <>
          <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Decklist"
            placeholder={"Legend:\n1 Jayce, Defender of Tomorrow\n\nChampion:\n1 Jayce, Brilliant Inventor\n\nMainDeck:\n3 Cloud Drake\n…\n\nBattlefields:\n…\n\nRunes:\n6 Body Rune\n6 Mind Rune\n\nSideboard:\n…\n\nMaybeboard:\n…"} />
          <div className="import-tools"><FileButton onText={(value) => { setText(value); setFileError(""); }} onError={setFileError} />{fileError && <span className="error-text">{fileError}</span>}</div>
        </>}
      </div>
      <aside className="validation-panel" aria-live="polite">
        <h3>Import Validation</h3>
        <ul className="check-list">
          {SUMMARY.map(([key, label]) => {
            const section = validation.sections[key];
            return <li key={key} className={section.ok ? "ok" : "bad"}>{section.ok ? <CircleCheck size={14} /> : <CircleAlert size={14} />}<span>{section.count}/{section.max} {label}</span></li>;
          })}
          {validation.sections.maybe.count > 0 && <li className="neutral"><span>{validation.sections.maybe.count} maybeboard (not validated)</span></li>}
        </ul>
        {validation.issues.filter((issue) => issue.code !== "section_count").map((issue, i) => <div className="issue warning" key={i}><div><span>{issue.message}</span></div></div>)}
        {parsed && <IssueList errors={parsed.errors} warnings={parsed.warnings} onFix={(error, suggestion) => setText(replaceLine(text, error.line, applySuggestion(error.text, suggestion)))} />}
      </aside>
    </div>
  </Modal>;
}
