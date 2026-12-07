/**
 * Local card catalog. Deck validation and stats need card types, domains and
 * costs on the server, so the Riftcodex catalog is mirrored into the
 * `public.cards` table (see scripts/sync-cards.ts) and read from there.
 * This module is pure: no network or Supabase access.
 */
export interface CatalogCard {
  id: string;
  /** Public code, `SET-NNN` plus an optional variant letter, e.g. `VEN-149`, `UNL-118A`. */
  code: string;
  name: string;
  setId: string;
  setLabel: string;
  collectorNumber: number | null;
  variant: string;
  type: string;
  supertype: string;
  rarity: string;
  domains: string[];
  energy: number | null;
  might: number | null;
  power: number | null;
  keywords: string[];
  imageUrl: string;
  text: string;
}

/** Row shape of `public.cards`. */
export interface CardRow {
  id: string; code: string; name: string; set_id: string; set_label: string;
  collector_number: number | null; variant: string; type: string; supertype: string;
  rarity: string; domains: string[]; energy: number | null; might: number | null;
  power: number | null; keywords: string[]; image_url: string; text_plain: string;
}

export const CARD_COLUMNS = "id,code,name,set_id,set_label,collector_number,variant,type,supertype,rarity,domains,energy,might,power,keywords,image_url,text_plain";

export function fromRow(row: CardRow): CatalogCard {
  return {
    id: row.id, code: row.code, name: row.name, setId: row.set_id, setLabel: row.set_label,
    collectorNumber: row.collector_number, variant: row.variant, type: row.type, supertype: row.supertype,
    rarity: row.rarity, domains: row.domains ?? [], energy: row.energy, might: row.might, power: row.power,
    keywords: row.keywords ?? [], imageUrl: row.image_url, text: row.text_plain,
  };
}

export function isChampionUnit(card: Pick<CatalogCard, "type" | "supertype">) {
  return card.type === "Unit" && /champion/i.test(card.supertype);
}

/** Lowercase, NFKC, unified apostrophes/dashes and collapsed whitespace. */
export function normalizeName(value: string) {
  return value.normalize("NFKC").replace(/[‘’ʼ`´]/g, "'").replace(/[–—]/g, "-")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

export const CODE_PATTERN = /^([A-Z0-9]{2,5})-(\d{1,4})([A-Z]?)$/;

/** Canonical form of a card code: upper case, number padded to 3 digits. */
export function normalizeCode(value: string): string | null {
  const match = CODE_PATTERN.exec(value.trim().toUpperCase());
  if (!match) return null;
  return `${match[1]}-${match[2].padStart(3, "0")}${match[3]}`;
}

export interface CardIndex {
  cards: CatalogCard[];
  byId: Map<string, CatalogCard>;
  byCode: Map<string, CatalogCard>;
  byName: Map<string, CatalogCard>;
  names: { key: string; name: string }[];
}

/**
 * Several printings can share a name (alternate arts, reprints). A name-only
 * reference resolves to the base printing: no variant letter first, then the
 * lowest code; a `[CODE]` picks an exact printing.
 */
function preferred(a: CatalogCard, b: CatalogCard) {
  if (!a.variant !== !b.variant) return a.variant ? b : a;
  return a.code.localeCompare(b.code) <= 0 ? a : b;
}

export function buildCardIndex(cards: CatalogCard[]): CardIndex {
  const byId = new Map<string, CatalogCard>();
  const byCode = new Map<string, CatalogCard>();
  const byName = new Map<string, CatalogCard>();
  for (const card of cards) {
    byId.set(card.id, card);
    const code = normalizeCode(card.code);
    if (code) {
      const existing = byCode.get(code);
      byCode.set(code, existing ? preferred(existing, card) : card);
    }
    const key = normalizeName(card.name);
    const existing = byName.get(key);
    byName.set(key, existing ? preferred(existing, card) : card);
  }
  const names = [...byName.entries()].map(([key, card]) => ({ key, name: card.name }));
  return { cards, byId, byCode, byName, names };
}

// ---------------------------------------------------------------------------
// Mapping from the Riftcodex API (used by the catalog sync script).

export interface RiftcodexCard {
  id: string;
  name: string;
  riftbound_id?: string | null;
  public_code?: string | null;
  collector_number?: number | null;
  attributes?: { energy?: number | null; might?: number | null; power?: number | null } | null;
  classification?: { type?: string | null; supertype?: string | null; rarity?: string | null; domain?: string[] | null } | null;
  text?: { plain?: string | null } | null;
  set?: { set_id?: string | null; label?: string | null } | null;
  media?: { image_url?: string | null } | null;
  tags?: string[] | null;
}

/**
 * Derives the public `SET-NNN[V]` code. Riftcodex's documented fields include
 * `set.set_id` and `collector_number`; the variant letter is taken from
 * `public_code` or `riftbound_id` when those carry one (e.g. `unl-118a-219`).
 */
export function deriveCardCode(card: RiftcodexCard): { code: string; variant: string } {
  for (const candidate of [card.public_code, card.riftbound_id]) {
    const match = candidate ? /^([a-z0-9]{2,5})-(\d{1,4})([a-z]?)(?:[-/].*)?$/i.exec(candidate.trim()) : null;
    if (match) {
      const variant = match[3].toUpperCase();
      return { code: `${match[1].toUpperCase()}-${match[2].padStart(3, "0")}${variant}`, variant };
    }
  }
  const set = (card.set?.set_id ?? "").toUpperCase() || "UNK";
  const number = card.collector_number != null ? String(card.collector_number).padStart(3, "0") : "000";
  return { code: `${set}-${number}`, variant: "" };
}

const KNOWN_KEYWORDS = [
  "Accelerate", "Action", "Add", "Ambush", "Assault", "Backline", "Buff", "Deathknell", "Deflect", "Empower",
  "Equip", "Flow", "Ganking", "Hidden", "Hunt", "Legion", "Level", "Mighty", "Predict", "Quick-Draw",
  "Reaction", "Repeat", "Shield", "Show Off", "Stun", "Tank", "Temporary", "Unique", "Vision", "Weaponmaster",
];
const KEYWORD_LOOKUP = new Map(KNOWN_KEYWORDS.map((keyword) => [keyword.toLowerCase(), keyword]));

/**
 * Keywords appear in Riftbound rules text as bracketed terms, e.g.
 * `[Accelerate]`, `[Shield 2]`, `[Reaction]`. Known keywords are normalized;
 * other bracketed words are kept as written. Symbols/numbers are skipped.
 */
export function extractKeywords(text: string | null | undefined): string[] {
  const found = new Set<string>();
  for (const match of (text ?? "").matchAll(/\[([A-Za-z][A-Za-z' -]*?)(?:\s+\d+)?\]/g)) {
    const raw = match[1].trim();
    if (raw.length < 3) continue;
    found.add(KEYWORD_LOOKUP.get(raw.toLowerCase()) ?? raw.replace(/\b\w/g, (c) => c.toUpperCase()));
  }
  return [...found].sort();
}

const capitalize = (value: string | null | undefined) => {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed[0].toUpperCase() + trimmed.slice(1).toLowerCase() : "";
};

export function riftcodexToRow(card: RiftcodexCard): CardRow {
  const { code, variant } = deriveCardCode(card);
  return {
    id: card.id,
    code,
    name: card.name.trim(),
    set_id: (card.set?.set_id ?? "").toUpperCase(),
    set_label: card.set?.label ?? "",
    collector_number: card.collector_number ?? null,
    variant,
    type: capitalize(card.classification?.type),
    supertype: card.classification?.supertype ?? "",
    rarity: capitalize(card.classification?.rarity),
    domains: (card.classification?.domain ?? []).map(capitalize).filter(Boolean),
    energy: card.attributes?.energy ?? null,
    might: card.attributes?.might ?? null,
    power: card.attributes?.power ?? null,
    keywords: extractKeywords(card.text?.plain),
    image_url: card.media?.image_url ?? "",
    text_plain: card.text?.plain ?? "",
  };
}
