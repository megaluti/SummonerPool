import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRightLeft, Check, ChevronDown, CircleAlert, CircleCheck, Copy, Download, Expand, Link2, Link2Off, Minus, Plus, Save, Search, Share2, Upload } from "lucide-react";
import { normalizeName, type CardIndex, type CatalogCard } from "../../lib/catalog";
import { exportDeckList, normalizeEntries, SECTION_TITLES, SECTIONS, type DeckEntry, type Section } from "../../lib/deckList";
import { defaultSectionFor, sectionAccepts, validateDeck, type DeckValidation } from "../../lib/deckRules";
import { encodeDeckCode } from "../../lib/deckCode";
import { downloadText } from "../../lib/textFile";
import { Modal } from "../Modal";
import { CardThumb, DomainIcon, PowerCost } from "./cardBits";
import { ImportDeckModal } from "./ImportDeckModal";
import { StatsView } from "./StatsView";

export interface DeckBuilderApi {
  save: (entries: DeckEntry[]) => Promise<DeckValidation>;
  rename: (name: string) => Promise<void>;
  setSharing: (enabled: boolean) => Promise<string | null>;
}

type Tab = "list" | "art" | "stats";
type SortKey = "name" | "cost" | "type";
type GroupKey = "none" | "type" | "domain" | "cost";
const MOVABLE: Section[] = ["main", "sideboard", "maybe"];
const SECTION_COLUMNS: Section[][] = [["legend", "main", "maybe"], ["champion", "battlefield", "sideboard", "rune"]];
const key = (entries: DeckEntry[]) => JSON.stringify(entries.map((e) => [e.section, e.cardId, e.quantity]));

export function DeckBuilder({ name, index, initialEntries, shareToken, readOnly, api, onBack }: {
  name: string;
  index: CardIndex;
  initialEntries: DeckEntry[];
  shareToken?: string | null;
  readOnly?: boolean;
  api?: DeckBuilderApi;
  onBack?: () => void;
}) {
  const [entries, setEntries] = useState(() => normalizeEntries(initialEntries, index));
  const [savedKey, setSavedKey] = useState(() => key(normalizeEntries(initialEntries, index)));
  const [serverValidation, setServerValidation] = useState<DeckValidation | null>(null);
  const [tab, setTab] = useState<Tab>("list");
  const [title, setTitle] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [art, setArt] = useState<CatalogCard | null>(null);
  const [token, setToken] = useState(shareToken ?? null);
  const dirty = key(entries) !== savedKey;
  const validation = useMemo(() => validateDeck(entries, index), [entries, index]);

  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 2500); return () => window.clearTimeout(t); }, [toast]);
  useEffect(() => {
    if (!dirty || readOnly) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, readOnly]);

  const update = (cardId: string, section: Section, delta: number) => setEntries((current) => {
    const existing = current.find((e) => e.cardId === cardId && e.section === section);
    const next = existing ? current.map((e) => e === existing ? { ...e, quantity: Math.min(200, e.quantity + delta) } : e) : [...current, { cardId, section, quantity: delta }];
    return normalizeEntries(next.filter((e) => e.quantity > 0), index);
  });
  const move = (cardId: string, from: Section, to: Section) => setEntries((current) => {
    const moving = current.find((e) => e.cardId === cardId && e.section === from);
    if (!moving) return current;
    return normalizeEntries([...current.filter((e) => e !== moving), { ...moving, section: to }], index);
  });

  const save = async (list = entries) => {
    if (!api) return;
    setSaving(true); setError("");
    try {
      const result = await api.save(list);
      setServerValidation(result);
      setSavedKey(key(list));
      setToast(result.valid ? "Deck saved — valid" : "Saved as draft");
    } catch (e) { setError(e instanceof Error ? e.message : "The deck could not be saved."); }
    finally { setSaving(false); }
  };

  const copy = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); setToast(`${label} copied`); } catch { setError("Clipboard access was blocked by the browser."); }
  };
  const shareUrl = token ? `${window.location.origin}${window.location.pathname}#/shared/${token}` : "";
  const status = readOnly ? null : saving ? "Saving…" : dirty ? "Unsaved changes" : "Saved";

  return <div className="deck-builder">
    <div className="builder-bar">
      {onBack && <button className="icon-button" onClick={() => { if (!dirty || window.confirm("Discard unsaved changes?")) onBack(); }} aria-label="Back to decks"><ArrowLeft size={17} /></button>}
      <div className="builder-title">
        {readOnly ? <h1>{title}</h1> : <input value={title} aria-label="Deck name" onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (api && title.trim() && title.trim() !== name) void api.rename(title.trim()).catch((e: unknown) => setError(e instanceof Error ? e.message : "Rename failed")); }} />}
        <div className="builder-meta">
          <span className={validation.valid ? "status-badge ok" : "status-badge warn"}>{validation.valid ? <><CircleCheck size={13} />Valid deck</> : <><CircleAlert size={13} />Invalid · {validation.issues.length} issue{validation.issues.length === 1 ? "" : "s"}</>}</span>
          {status && <span className={dirty ? "save-state dirty" : "save-state"}>{dirty ? <CircleAlert size={12} /> : <Check size={12} />}{status}</span>}
          {serverValidation && !dirty && serverValidation.valid !== validation.valid && <span className="save-state dirty">Server: {serverValidation.valid ? "valid" : "invalid"}</span>}
        </div>
      </div>
      <div className="builder-actions">
        {!readOnly && <button className="button secondary" onClick={() => setImportOpen(true)}><Upload size={15} />Import</button>}
        <ExportMenu
          onCopyList={() => void copy(exportDeckList(entries, index), "Decklist")}
          onCopyCode={() => void encodeDeckCode(entries, index).then((code) => copy(code, "Deck code")).catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not create a deck code"))}
          onDownload={() => downloadText(`${title.trim().replace(/[^\w-]+/g, "_") || "deck"}.txt`, exportDeckList(entries, index))}
          share={api && !readOnly ? {
            url: shareUrl,
            dirty,
            onToggle: async (enabled) => {
              try { const next = await api.setSharing(enabled); setToken(next); if (next) await copy(`${window.location.origin}${window.location.pathname}#/shared/${next}`, "Share link"); else setToast("Deck is private again"); }
              catch (e) { setError(e instanceof Error ? e.message : "Sharing failed"); }
            },
          } : undefined}
        />
        {!readOnly && <button className="button primary" disabled={!dirty || saving} onClick={() => void save()}><Save size={15} />{saving ? "Saving…" : "Save"}</button>}
      </div>
    </div>
    {error && <div className="alert error"><CircleAlert size={16} /><span>{error}</span></div>}
    {toast && <div className="toast" role="status">{toast}</div>}

    <div className="builder-tabs" role="tablist">
      {(["list", "art", "stats"] as Tab[]).map((item) => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{item === "list" ? "List" : item === "art" ? "Full Art" : "Stats"}</button>)}
    </div>

    {tab === "list" && <ListTab entries={entries} index={index} validation={validation} readOnly={readOnly} onChange={update} onMove={move} onArt={setArt} />}
    {tab === "art" && <FullArtTab entries={entries} index={index} onArt={setArt} />}
    {tab === "stats" && <StatsView entries={entries} index={index} />}

    {importOpen && <ImportDeckModal index={index} hasContent={entries.length > 0} onClose={() => setImportOpen(false)} onImport={async (imported) => {
      const list = normalizeEntries(imported, index);
      setEntries(list);
      await save(list);
    }} />}
    {art && <Modal title={art.name} onClose={() => setArt(null)}>
      <div className="art-view">{art.imageUrl ? <img src={art.imageUrl} alt={art.name} /> : <div className="empty-state">No image</div>}
        <div><strong>{art.code}</strong><span>{art.type}{art.supertype ? ` · ${art.supertype}` : ""} · {art.rarity}</span>{art.text && <p>{art.text}</p>}</div></div>
    </Modal>}
  </div>;
}

function ExportMenu({ onCopyList, onCopyCode, onDownload, share }: {
  onCopyList: () => void; onCopyCode: () => void; onDownload: () => void;
  share?: { url: string; dirty: boolean; onToggle: (enabled: boolean) => Promise<void> };
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const run = (action: () => void) => () => { action(); setOpen(false); };
  return <div className="menu-wrap" ref={ref}>
    <button className="button secondary" aria-expanded={open} onClick={() => setOpen(!open)}><Share2 size={15} />Export Deck<ChevronDown size={14} /></button>
    {open && <div className="menu" role="menu">
      <button role="menuitem" onClick={run(onCopyList)}><Copy size={14} />Copy decklist</button>
      <button role="menuitem" onClick={run(onCopyCode)}><Copy size={14} />Copy deck code</button>
      <button role="menuitem" onClick={run(onDownload)}><Download size={14} />Download .txt</button>
      {share && (share.url
        ? <><button role="menuitem" onClick={run(() => void navigator.clipboard.writeText(share.url))}><Link2 size={14} />Copy share link</button>
            <button role="menuitem" onClick={run(() => void share.onToggle(false))}><Link2Off size={14} />Make private</button></>
        : <button role="menuitem" onClick={run(() => void share.onToggle(true))}><Link2 size={14} />Share deck (public link)</button>)}
      {share?.url && share.dirty && <p className="menu-note">The shared link shows the last saved version.</p>}
    </div>}
  </div>;
}

function groupLabel(card: CatalogCard, group: GroupKey) {
  if (group === "type") return card.type || "Other";
  if (group === "domain") return card.domains.length ? [...card.domains].sort().join(" / ") : "Colorless";
  if (group === "cost") return card.energy == null ? "No cost" : `${card.energy} energy`;
  return "";
}

function ListTab({ entries, index, validation, readOnly, onChange, onMove, onArt }: {
  entries: DeckEntry[]; index: CardIndex; validation: DeckValidation; readOnly?: boolean;
  onChange: (cardId: string, section: Section, delta: number) => void;
  onMove: (cardId: string, from: Section, to: Section) => void;
  onArt: (card: CatalogCard) => void;
}) {
  const [sort, setSort] = useState<SortKey>("name");
  const [group, setGroup] = useState<GroupKey>("none");
  const compare = (a: CatalogCard, b: CatalogCard) =>
    sort === "cost" ? (a.energy ?? -1) - (b.energy ?? -1) || a.name.localeCompare(b.name)
    : sort === "type" ? a.type.localeCompare(b.type) || a.name.localeCompare(b.name)
    : a.name.localeCompare(b.name);
  const hasChampion = entries.some((e) => e.section === "champion");

  return <div className="list-tab">
    {!readOnly && <CardSearch index={index} onPick={(card) => onChange(card.id, defaultSectionFor(card, hasChampion), 1)} />}
    {validation.issues.length > 0 && <div className="issues-box">{validation.issues.map((issue, i) => <div key={i}><CircleAlert size={13} />{issue.message}</div>)}</div>}
    <div className="list-controls">
      <label>Sort<select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}><option value="name">Name</option><option value="cost">Cost</option><option value="type">Type</option></select></label>
      <label>Group<select value={group} onChange={(e) => setGroup(e.target.value as GroupKey)}><option value="none">None</option><option value="type">Type</option><option value="domain">Domain</option><option value="cost">Cost</option></select></label>
    </div>
    <div className="section-grid">{SECTION_COLUMNS.map((column) => <div className="section-column" key={column[0]}>
      {column.map((section) => {
        const status = validation.sections[section];
        const rows = entries.filter((e) => e.section === section).map((e) => ({ entry: e, card: index.byId.get(e.cardId) })).filter((r): r is { entry: DeckEntry; card: CatalogCard } => Boolean(r.card)).sort((a, b) => compare(a.card, b.card));
        const groups = new Map<string, typeof rows>();
        for (const row of rows) { const label = groupLabel(row.card, group); groups.set(label, [...(groups.get(label) ?? []), row]); }
        return <section key={section} className={`deck-block block-${section}`}>
          <header><h3>{SECTION_TITLES[section]}</h3><span className={status.ok ? "counter" : "counter bad"}>{status.max == null ? status.count : `${status.count}/${status.max}`}</span></header>
          {section === "maybe" && <p className="block-note">Not part of the deck: ignored by validation and stats.</p>}
          {rows.length > 0 && <div className="deck-card deck-card-head" aria-hidden="true"><span /><span /><span title="Energy">E</span><span title="Power">P</span><span title="Might">M</span><span /></div>}
          {rows.length === 0 ? <p className="block-empty">No cards.</p> : [...groups.entries()].map(([label, items]) => <div key={label || "all"}>
            {label && <div className="group-label">{label} · {items.reduce((s, r) => s + r.entry.quantity, 0)}</div>}
            {items.map(({ entry, card }) => <div className={sectionAccepts(card, section) ? "deck-card" : "deck-card invalid"} key={card.id}>
              <CardThumb card={card} onClick={() => onArt(card)} />
              <div className="deck-card-name"><strong>{card.name}</strong><span>{card.code} · {card.type}{card.supertype ? ` (${card.supertype})` : ""}</span></div>
              <span className="cost-cell energy" title="Energy cost">{card.energy ?? "—"}</span>
              <PowerCost card={card} />
              <span className="cost-cell might" title="Might">{card.type === "Unit" ? card.might ?? "—" : ""}</span>
              {readOnly ? <span className="qty-static">×{entry.quantity}</span> : <div className="qty-stepper">
                <button onClick={() => onChange(card.id, section, -1)} aria-label={`Remove one ${card.name}`}><Minus size={13} /></button>
                <span>{entry.quantity}</span>
                <button onClick={() => onChange(card.id, section, 1)} aria-label={`Add one ${card.name}`}><Plus size={13} /></button>
              </div>}
              {!readOnly && MOVABLE.includes(section) && <label className="move-select" title="Move to another section"><ArrowRightLeft size={13} /><span className="sr-only">Move {card.name}</span>
                <select value="" onChange={(e) => { if (e.target.value) onMove(card.id, section, e.target.value as Section); }}>
                  <option value="">Move…</option>
                  {MOVABLE.filter((to) => to !== section && sectionAccepts(card, to)).map((to) => <option key={to} value={to}>{SECTION_TITLES[to]}</option>)}
                </select></label>}
              <button className="icon-button" onClick={() => onArt(card)} aria-label={`Expand ${card.name}`}><Expand size={14} /></button>
            </div>)}
          </div>)}
        </section>;
      })}
    </div>)}</div>
  </div>;
}

function CardSearch({ index, onPick }: { index: CardIndex; onPick: (card: CatalogCard) => void }) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const q = normalizeName(query);
    if (q.length < 2) return [];
    return index.cards.filter((card) => normalizeName(card.name).includes(q) || card.code.toLowerCase() === q).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code)).slice(0, 10);
  }, [query, index]);
  return <div className="deck-search">
    <label className="search-box"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Add a card by name or code…" /></label>
    {results.length > 0 && <div className="card-results">{results.map((card) => <button key={card.id} onClick={() => { onPick(card); setQuery(""); }}><span>{card.name} <small>[{card.code}]</small></span><small>{card.type}{card.supertype ? ` · ${card.supertype}` : ""} · {card.domains.join(" / ") || "Colorless"} · {card.setLabel || card.setId}</small></button>)}</div>}
  </div>;
}

function FullArtTab({ entries, index, onArt }: { entries: DeckEntry[]; index: CardIndex; onArt: (card: CatalogCard) => void }) {
  return <div className="art-tab">{SECTIONS.map((section) => {
    const items = entries.filter((e) => e.section === section).map((e) => ({ e, card: index.byId.get(e.cardId) })).filter((x): x is { e: DeckEntry; card: CatalogCard } => Boolean(x.card)).sort((a, b) => a.card.name.localeCompare(b.card.name));
    if (!items.length) return null;
    return <section key={section}><h3>{SECTION_TITLES[section]} <span>{items.reduce((s, x) => s + x.e.quantity, 0)}</span></h3>
      <div className="art-grid">{items.map(({ e, card }) => <button key={card.id} className="art-card" onClick={() => onArt(card)} title={card.name}>
        {card.imageUrl ? <img src={card.imageUrl} alt={card.name} loading="lazy" /> : <span className="art-fallback">{card.name}</span>}
        <span className="art-qty">×{e.quantity}</span>
        {card.domains.length > 0 && <span className="art-domains">{card.domains.map((d) => <DomainIcon key={d} domain={d} size={12} />)}</span>}
      </button>)}</div>
    </section>;
  })}</div>;
}
