import { isChampionUnit, type CardIndex, type CatalogCard } from "./catalog";
import { SECTION_TITLES, SECTIONS, type DeckEntry, type Section } from "./deckList";

/**
 * Riftbound deck construction rules. The database function
 * `public.validate_deck_entries` (supabase/migrations/202612070004_deck_sections.sql)
 * is the source of truth and mirrors this module rule for rule, with the same
 * issue codes and messages; this copy gives instant feedback while editing.
 * The Maybeboard is not part of the deck and is never validated or counted.
 */
export const SECTION_RULES: Record<Exclude<Section, "maybe">, { min: number; max: number }> = {
  legend: { min: 1, max: 1 },
  champion: { min: 1, max: 1 },
  main: { min: 39, max: 39 },
  battlefield: { min: 3, max: 3 },
  rune: { min: 12, max: 12 },
  sideboard: { min: 0, max: 10 },
};
export const RUNE_DOMAIN_COUNT = 2;
const DECK_TYPES = ["Unit", "Spell", "Gear"];

export function sectionAccepts(card: Pick<CatalogCard, "type" | "supertype">, section: Section): boolean {
  switch (section) {
    case "legend": return card.type === "Legend";
    case "champion": return isChampionUnit(card);
    case "battlefield": return card.type === "Battlefield";
    case "rune": return card.type === "Rune";
    case "main":
    case "sideboard": return DECK_TYPES.includes(card.type);
    case "maybe": return true;
  }
}

/** Section a newly added card goes to by default. */
export function defaultSectionFor(card: Pick<CatalogCard, "type" | "supertype">, hasChampion: boolean): Section {
  if (card.type === "Legend") return "legend";
  if (card.type === "Battlefield") return "battlefield";
  if (card.type === "Rune") return "rune";
  if (isChampionUnit(card) && !hasChampion) return "champion";
  return DECK_TYPES.includes(card.type) ? "main" : "maybe";
}

export type DeckIssueCode = "section_count" | "wrong_type" | "unknown_card" | "rune_domains" | "rune_legend_mismatch";
export interface DeckIssue { code: DeckIssueCode; section: Section | null; cardId: string | null; message: string }
export interface SectionStatus { count: number; min: number; max: number | null; ok: boolean }
export interface DeckValidation { valid: boolean; sections: Record<Section, SectionStatus>; issues: DeckIssue[] }

export function sectionCountMessage(section: Section, count: number, min: number, max: number) {
  const title = SECTION_TITLES[section];
  if (count > max) return `${title}: ${count}/${max} — remove ${count - max}.`;
  return `${title}: ${count}/${max} — add ${min - count}.`;
}

const sortedDomains = (values: Iterable<string>) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

export function validateDeck(entries: DeckEntry[], index: CardIndex): DeckValidation {
  const issues: DeckIssue[] = [];
  const counts = Object.fromEntries(SECTIONS.map((section) => [section, 0])) as Record<Section, number>;
  const runeDomains: string[] = [];
  let legend: CatalogCard | undefined;

  for (const entry of entries) {
    if (entry.quantity <= 0) continue;
    counts[entry.section] += entry.quantity;
    if (entry.section === "maybe") continue;
    const card = index.byId.get(entry.cardId);
    if (!card) {
      issues.push({ code: "unknown_card", section: entry.section, cardId: entry.cardId, message: `Unknown card ${entry.cardId} is not in the catalog.` });
      continue;
    }
    if (!sectionAccepts(card, entry.section)) {
      const expected = entry.section === "champion" ? " (it must be a Champion Unit)" : "";
      issues.push({ code: "wrong_type", section: entry.section, cardId: card.id, message: `${card.name} (${card.type || "unknown type"}) cannot go in ${SECTION_TITLES[entry.section]}${expected}.` });
      continue;
    }
    if (entry.section === "legend") legend = card;
    if (entry.section === "rune") runeDomains.push(...card.domains);
  }

  const sections = {} as Record<Section, SectionStatus>;
  for (const section of SECTIONS) {
    if (section === "maybe") { sections.maybe = { count: counts.maybe, min: 0, max: null, ok: true }; continue; }
    const { min, max } = SECTION_RULES[section];
    const ok = counts[section] >= min && counts[section] <= max;
    sections[section] = { count: counts[section], min, max, ok };
    if (!ok) issues.push({ code: "section_count", section, cardId: null, message: sectionCountMessage(section, counts[section], min, max) });
  }

  if (counts.rune > 0) {
    const domains = sortedDomains(runeDomains);
    if (domains.length !== RUNE_DOMAIN_COUNT) {
      issues.push({ code: "rune_domains", section: "rune", cardId: null, message: `Runes must come from exactly ${RUNE_DOMAIN_COUNT} domains; found ${domains.length}${domains.length ? `: ${domains.join(", ")}` : ""}.` });
    }
    const legendDomains = legend ? sortedDomains(legend.domains) : [];
    if (legendDomains.length && domains.some((domain) => !legendDomains.includes(domain))) {
      issues.push({ code: "rune_legend_mismatch", section: "rune", cardId: null, message: `Runes must match the Legend's domains (${legendDomains.join(" / ")}).` });
    }
  }

  return { valid: issues.length === 0, sections, issues };
}
