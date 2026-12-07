import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, CircleAlert, Heart, ListPlus, Pencil, Plus, Search, Trash2, Users, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { normalizeName, type CardIndex, type CatalogCard } from "../lib/catalog";
import { facetValues, filtersFromParams, filtersToParams, groupWantList, type WantFilters, type WantItem } from "../lib/wantList";
import { BulkImportModal } from "./BulkImportModal";
import { CardThumb, DomainIcon } from "./deck/cardBits";

type Member = { user_id: string; display_name: string };

export function WantList({ poolId, members, currentUserId, copies, index, catalogError }: {
  poolId: string;
  members: Member[];
  currentUserId: string;
  copies: { card_id: string; owner_id: string }[];
  index: CardIndex | null;
  catalogError: string;
}) {
  const [params, setParams] = useSearchParams();
  const filters = filtersFromParams(params);
  const setFilters = (next: WantFilters) => setParams(filtersToParams(next, params), { replace: true });
  const [items, setItems] = useState<WantItem[]>([]);
  const [error, setError] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error: e } = await supabase.from("want_list_items").select("id,pool_id,user_id,card_id,quantity,note").eq("pool_id", poolId);
    if (e) throw e;
    setItems((data ?? []) as WantItem[]);
  }, [poolId]);
  useEffect(() => { load().catch((e: unknown) => setError(e instanceof Error ? e.message : "The want list could not be loaded.")); }, [load]);

  const act = async (action: () => Promise<unknown>) => {
    setError("");
    try { await action(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "The change could not be saved."); }
  };
  const memberName = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? "Former member";
  const groups = useMemo(() => index ? groupWantList(items, index, filters, copies) : [], [items, index, filters, copies]);
  const facets = useMemo(() => index ? facetValues(index) : { types: [], rarities: [], domains: [] }, [index]);
  const mine = new Map(items.filter((i) => i.user_id === currentUserId).map((i) => [i.card_id, i]));
  const activeFilters = filters.q || filters.types.length || filters.rarities.length || filters.domains.length || filters.member;

  const saveOwn = (card: CatalogCard, quantity: number, note: string) => act(async () => {
    if (!supabase) return;
    const { error: e } = await supabase.from("want_list_items").upsert({ pool_id: poolId, user_id: currentUserId, card_id: card.id, quantity, note }, { onConflict: "pool_id,user_id,card_id" });
    if (e) throw e;
  });

  return <section>
    <div className="page-header"><span className="eyebrow">POOL WANT LIST</span><h1>Cards the pool is looking for</h1><p>Every member can see who wants what; you manage your own entries. Cards another member already owns are highlighted for trades.</p></div>
    {(error || catalogError) && <div className="alert error"><CircleAlert size={17} /><span>{error || catalogError}</span></div>}
    {index && <div className="panel add-panel">
      <div className="panel-heading"><div><span className="eyebrow">ADD TO MY WANTS</span><h2>Search a card</h2></div><button className="button secondary" onClick={() => setBulkOpen(true)}><ListPlus size={15} /> Bulk add</button></div>
      <AddWant index={index} onAdd={(card, quantity, note) => saveOwn(card, Math.min(99, (mine.get(card.id)?.quantity ?? 0) + quantity), note || mine.get(card.id)?.note || "")} />
    </div>}

    <div className="want-filters">
      <label className="filter-search"><Search size={15} /><input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Search by name or code…" /></label>
      <select value={filters.member} onChange={(e) => setFilters({ ...filters, member: e.target.value })} aria-label="Filter by member"><option value="">All members</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === currentUserId ? `${m.display_name} (me)` : m.display_name}</option>)}</select>
      {activeFilters ? <button className="text-action" onClick={() => setFilters({ q: "", types: [], rarities: [], domains: [], member: "" })}><X size={13} /> Clear filters</button> : null}
    </div>
    <ChipFilter label="Type" values={facets.types} selected={filters.types} onChange={(types) => setFilters({ ...filters, types })} />
    <ChipFilter label="Rarity" values={facets.rarities} selected={filters.rarities} onChange={(rarities) => setFilters({ ...filters, rarities })} />
    <ChipFilter label="Domain" values={facets.domains} selected={filters.domains} onChange={(domains) => setFilters({ ...filters, domains })} renderIcon={(domain) => <DomainIcon domain={domain} size={11} />} />

    {groups.length === 0 ? <div className="empty-state"><Heart size={25} /><strong>{items.length ? "No wanted cards match these filters" : "Nobody has added wanted cards yet"}</strong><span>Search a card above or bulk add a list.</span></div>
      : groups.map((group) => {
        const isCollapsed = collapsed.has(group.setId);
        return <div className="panel want-group" key={group.setId}>
          <button className="want-group-head" aria-expanded={!isCollapsed} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(group.setId)) next.delete(group.setId); else next.add(group.setId); return next; })}>
            {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}<strong>{group.setLabel}</strong><code>{group.setId}</code><span>{group.total} wanted · {group.rows.length} card{group.rows.length === 1 ? "" : "s"}</span>
          </button>
          {!isCollapsed && group.rows.map((row) => <div className={row.ownedByOthers.length ? "want-row owned" : "want-row"} key={row.card.id}>
            <CardThumb card={row.card} />
            <div className="want-card"><strong>{row.card.name}</strong><span><code>{row.card.code}</code> · {row.card.type} · {row.card.rarity} {row.card.domains.map((d) => <DomainIcon key={d} domain={d} size={11} />)}</span>
              {row.ownedByOthers.length > 0 && <span className="owned-note"><Users size={12} />Owned by {row.ownedByOthers.map((o) => `${memberName(o.userId)} (${o.copies})`).join(", ")}</span>}
            </div>
            <div className="wanters">{row.wants.map((want) => want.user_id === currentUserId && editing === want.id
              ? <EditWant key={want.id} want={want} onCancel={() => setEditing(null)} onSave={(quantity, note) => { setEditing(null); void saveOwn(row.card, quantity, note); }} />
              : <div className={want.user_id === currentUserId ? "wanter mine" : "wanter"} key={want.id}>
                  <span className="wanter-name">{memberName(want.user_id)}</span><span className="wanter-qty">×{want.quantity}</span>
                  {want.note && <span className="wanter-note" title={want.note}>{want.note}</span>}
                  {want.user_id === currentUserId && <span className="wanter-actions">
                    <button className="icon-button" aria-label={`Edit my want for ${row.card.name}`} onClick={() => setEditing(want.id)}><Pencil size={13} /></button>
                    <button className="icon-button" aria-label={`Remove ${row.card.name} from my wants`} onClick={() => void act(async () => { if (!supabase) return; const { error: e } = await supabase.from("want_list_items").delete().eq("id", want.id); if (e) throw e; })}><Trash2 size={13} /></button>
                  </span>}
                </div>)}
            </div>
            <span className="want-total">{row.total}</span>
          </div>)}
        </div>;
      })}

    {bulkOpen && <BulkImportModal title="Bulk add to my want list" index={index} catalogError={catalogError}
      intro="Paste or upload a list (quantity, card name and an optional [SET-NNN] code per line). The cards are added to your own wants in this pool."
      modes={[{ value: "add", label: "Add to my wanted quantities", hint: "Quantities are summed with what you already want (max 99)." }, { value: "replace", label: "Replace my quantities", hint: "Listed cards get exactly the listed quantity; other wants stay." }]}
      onClose={() => setBulkOpen(false)}
      onConfirm={async (entries, mode) => {
        if (!supabase) return;
        const { error: e } = await supabase.rpc("bulk_upsert_want_items", { p_pool_id: poolId, p_entries: entries.map((entry) => ({ card_id: entry.card.id, quantity: entry.quantity })), p_mode: mode });
        if (e) throw e;
        await load();
      }} />}
  </section>;
}

function ChipFilter({ label, values, selected, onChange, renderIcon }: { label: string; values: string[]; selected: string[]; onChange: (next: string[]) => void; renderIcon?: (value: string) => JSX.Element }) {
  if (!values.length) return null;
  return <div className="chip-row" role="group" aria-label={`${label} filter`}><span className="chip-label">{label}</span>
    {values.map((value) => {
      const on = selected.includes(value);
      return <button key={value} className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => onChange(on ? selected.filter((v) => v !== value) : [...selected, value])}>{renderIcon?.(value)}{value}</button>;
    })}
  </div>;
}

function AddWant({ index, onAdd }: { index: CardIndex; onAdd: (card: CatalogCard, quantity: number, note: string) => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [card, setCard] = useState<CatalogCard | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const results = useMemo(() => {
    const q = normalizeName(query);
    if (card || q.length < 2) return [];
    return index.cards.filter((c) => normalizeName(c.name).includes(q) || c.code.toLowerCase() === q).sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code)).slice(0, 8);
  }, [query, index, card]);
  return <div>
    <label className="search-box"><Search size={17} /><input value={query} onChange={(e) => { setQuery(e.target.value); setCard(null); }} placeholder="Search a card by name or code…" /></label>
    {results.length > 0 && <div className="card-results">{results.map((c) => <button key={c.id} onClick={() => { setCard(c); setQuery(c.name); }}><span>{c.name} <small>[{c.code}]</small></span><small>{c.type} · {c.rarity} · {c.setLabel || c.setId}</small></button>)}</div>}
    {card && <form className="register-row" onSubmit={(e) => { e.preventDefault(); void onAdd(card, quantity, note.trim()).then(() => { setCard(null); setQuery(""); setQuantity(1); setNote(""); }); }}>
      {card.imageUrl && <img src={card.imageUrl} alt="" />}
      <div className="selected-info"><strong>{card.name}</strong><span>{card.code} · {card.type} · {card.rarity}</span></div>
      <label className="qty-input"><span>Wanted</span><input type="number" min={1} max={99} value={quantity} onChange={(e) => setQuantity(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} /></label>
      <label className="qty-input note-input"><span>Note (optional)</span><input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. any art, foil preferred" /></label>
      <button className="button primary"><Plus size={15} /> Add</button>
    </form>}
  </div>;
}

function EditWant({ want, onSave, onCancel }: { want: WantItem; onSave: (quantity: number, note: string) => void; onCancel: () => void }) {
  const [quantity, setQuantity] = useState(want.quantity);
  const [note, setNote] = useState(want.note);
  return <form className="wanter editing" onSubmit={(e) => { e.preventDefault(); onSave(quantity, note.trim()); }}>
    <input type="number" min={1} max={99} value={quantity} onChange={(e) => setQuantity(Math.max(1, Math.min(99, Number(e.target.value) || 1)))} aria-label="Wanted quantity" />
    <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" aria-label="Note" />
    <button className="text-action">Save</button><button type="button" className="text-action muted-action" onClick={onCancel}>Cancel</button>
  </form>;
}
