import { normalizeCode, normalizeName, type CardIndex, type CatalogCard } from "./catalog";

/**
 * Shared card-list parser (bulk card registration, deck import, want list) and
 * its inverse, the deck exporter. Pure functions over a card index.
 *
 * Line format: `<quantity> <card name> [OPTIONAL-CODE]`, e.g.
 *   3 Cloud Drake
 *   1 Jayce, Defender of Tomorrow [VEN-149]
 *   1 Elder Dragon [UNL-118A]
 */
export const SECTIONS = ["legend", "champion", "main", "battlefield", "rune", "sideboard", "maybe"] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<Section, string> = {
  legend: "Legend", champion: "Champion", main: "MainDeck", battlefield: "Battlefields",
  rune: "Runes", sideboard: "Sideboard", maybe: "Maybeboard",
};
export const SECTION_TITLES: Record<Section, string> = {
  legend: "Legend", champion: "Champion", main: "Main Deck", battlefield: "Battlefields",
  rune: "Runes", sideboard: "Sideboard", maybe: "Maybeboard",
};

const SECTION_ALIASES: Record<string, Section> = {
  legend: "legend", legends: "legend",
  champion: "champion", champions: "champion", chosenchampion: "champion",
  maindeck: "main", main: "main", deck: "main",
  battlefield: "battlefield", battlefields: "battlefield",
  rune: "rune", runes: "rune", runedeck: "rune",
  sideboard: "sideboard", side: "sideboard",
  maybeboard: "maybe", maybe: "maybe",
};

export function sectionFromHeader(line: string): Section | null {
  const key = line.trim().replace(/:$/, "").toLowerCase().replace(/[\s_-]+/g, "");
  return SECTION_ALIASES[key] ?? null;
}

export type ParseErrorReason = "invalid_format" | "invalid_quantity" | "card_not_found" | "unknown_section";
export interface ParseError { line: number; text: string; reason: ParseErrorReason; message: string; suggestions: string[] }
export interface ParseWarning { line: number; text: string; message: string }
export interface ParsedEntry { card: CatalogCard; quantity: number; section: Section; lines: number[] }
export interface ParseResult { entries: ParsedEntry[]; errors: ParseError[]; warnings: ParseWarning[] }

export interface ParseOptions {
  /** `sections` (deck lists, Formato B) keeps headers; `flat` (Formato A) merges everything. */
  mode: "flat" | "sections";
  /** Section for lines that appear before any header in `sections` mode. */
  defaultSection?: Section;
}

export const MAX_LINE_QUANTITY = 999;
const CODE_SUFFIX = /\s*\[([^\]]*)\]\s*$/;

export function parseCardList(input: string, index: CardIndex, options: ParseOptions): ParseResult {
  const text = input.replace(/^\uFEFF/, "");
  const entries = new Map<string, ParsedEntry>();
  const order: string[] = [];
  const errors: ParseError[] = [];
  const warnings: ParseWarning[] = [];
  let section: Section = options.defaultSection ?? "main";

  text.split(/\r\n|\n|\r/).forEach((raw, position) => {
    const line = position + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    const fail = (reason: ParseErrorReason, message: string, suggestions: string[] = []) =>
      errors.push({ line, text: raw, reason, message, suggestions });

    const tokens = /^(\S+)\s+(.+)$/.exec(trimmed);
    const leadingQuantity = tokens && /^\d+x?$/i.test(tokens[1]);
    if (!leadingQuantity) {
      const header = sectionFromHeader(trimmed);
      if (header) { section = header; return; }
      if (/^[A-Za-z][A-Za-z _-]*:$/.test(trimmed)) return fail("unknown_section", `Unknown section "${trimmed.slice(0, -1)}".`);
      if (/^[-+]?\d/.test(trimmed)) return fail("invalid_quantity", "The quantity must be a whole number from 1 to 999.");
      return fail("invalid_format", 'Expected "<quantity> <card name> [CODE]".');
    }

    const quantity = Number.parseInt(tokens[1], 10);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
      return fail("invalid_quantity", "The quantity must be a whole number from 1 to 999.");
    }
    let name = tokens[2];
    let card: CatalogCard | undefined;
    const codeMatch = CODE_SUFFIX.exec(name);
    if (codeMatch) {
      name = name.slice(0, codeMatch.index);
      const code = normalizeCode(codeMatch[1]);
      if (!code) return fail("invalid_format", `"[${codeMatch[1]}]" is not a card code like [OGN-001] or [UNL-118A].`);
      card = index.byCode.get(code);
      if (!card) {
        warnings.push({ line, text: raw, message: `Code ${code} is not in the catalog; matched by name instead.` });
      } else if (name.trim() && normalizeName(name) !== normalizeName(card.name)) {
        warnings.push({ line, text: raw, message: `Code ${code} is "${card.name}"; the code takes priority over the name.` });
      }
    }
    if (!card) {
      if (!name.trim()) return fail("invalid_format", "The card name is missing.");
      card = index.byName.get(normalizeName(name));
    }
    if (!card) return fail("card_not_found", `Card "${name.trim()}" was not found.`, suggestCardNames(name, index));

    const target: Section = options.mode === "flat" ? "main" : section;
    const key = `${target}|${card.id}`;
    const existing = entries.get(key);
    if (existing) {
      existing.quantity += quantity;
      existing.lines.push(line);
    } else {
      entries.set(key, { card, quantity, section: target, lines: [line] });
      order.push(key);
    }
  });

  return { entries: order.map((key) => entries.get(key)!), errors, warnings };
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Up to `limit` catalog names close to `input` (edit distance, with a bonus for substring matches). */
export function suggestCardNames(input: string, index: CardIndex, limit = 3): string[] {
  const query = normalizeName(input);
  if (!query) return [];
  const threshold = Math.max(2, Math.floor(query.length * 0.4));
  return index.names
    .map(({ key, name }) => {
      let score = levenshtein(query, key);
      if (key.includes(query) || query.includes(key)) score = Math.min(score, 1 + Math.min(10, Math.abs(key.length - query.length)) / 20);
      else {
        // Compare against the part before a comma too ("Jayce" vs "Jayce, Brilliant Inventor").
        const head = key.split(",")[0];
        score = Math.min(score, levenshtein(query, head) + 0.5);
      }
      return { name, score };
    })
    .filter((item) => item.score <= threshold)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((item) => item.name);
}

// ---------------------------------------------------------------------------
// Deck entries and export.

export interface DeckEntry { cardId: string; quantity: number; section: Section }

export function entriesFromParse(result: ParseResult): DeckEntry[] {
  return result.entries.map((entry) => ({ cardId: entry.card.id, quantity: entry.quantity, section: entry.section }));
}

/** Merges duplicates and drops non-positive quantities; stable order by section, then name. */
export function normalizeEntries(entries: DeckEntry[], index?: CardIndex): DeckEntry[] {
  const merged = new Map<string, DeckEntry>();
  for (const entry of entries) {
    if (entry.quantity <= 0) continue;
    const key = `${entry.section}|${entry.cardId}`;
    const existing = merged.get(key);
    if (existing) existing.quantity += entry.quantity;
    else merged.set(key, { ...entry });
  }
  const name = (id: string) => index?.byId.get(id)?.name ?? id;
  return [...merged.values()].sort((a, b) =>
    SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || name(a.cardId).localeCompare(name(b.cardId)) || a.cardId.localeCompare(b.cardId));
}

/** Formato B: sections in canonical order, cards sorted by name, each with its `[SET-NNN]` code. */
export function exportDeckList(entries: DeckEntry[], index: CardIndex): string {
  const blocks: string[] = [];
  for (const section of SECTIONS) {
    const lines = normalizeEntries(entries.filter((entry) => entry.section === section), index)
      .map((entry) => {
        const card = index.byId.get(entry.cardId);
        return card ? `${entry.quantity} ${card.name} [${card.code}]` : null;
      })
      .filter((line): line is string => line !== null);
    if (lines.length) blocks.push(`${SECTION_LABELS[section]}:\n${lines.join("\n")}`);
  }
  return blocks.join("\n\n") + (blocks.length ? "\n" : "");
}
