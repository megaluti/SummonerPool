import { isChampionUnit, type CardIndex, type CatalogCard } from "./catalog";
import type { DeckEntry } from "./deckList";

/**
 * Deck statistics over the Main Deck plus the Champion only (Sideboard,
 * Maybeboard, Legend and Battlefields are excluded; Runes are used only for the
 * rune-domain comparison).
 */
export const CURVE_TYPES = ["Unit", "Spell", "Gear"] as const;
export type CurveType = (typeof CURVE_TYPES)[number];
export const MAX_CURVE_COST = 12;

export interface CurveBucket { cost: number; label: string; Unit: number; Spell: number; Gear: number; champion: number; total: number }
export interface DomainShare { key: string; value: number; percent: number }
export interface DomainRow { key: string; multi: boolean; cards: number; power: number; runes: number }

export interface DeckStats {
  mainCount: number;
  championCount: number;
  averageEnergy: number | null;
  averageMight: number | null;
  powerCardCount: number;
  curve: CurveBucket[];
  typeTotals: Record<CurveType | "champion" | "other", number>;
  powerShares: DomainShare[];
  runeShares: DomainShare[];
  domainRows: DomainRow[];
  powerDistribution: { cost: number; count: number }[];
  might: { value: number; count: number }[];
  keywords: { keyword: string; count: number }[];
}

export const domainKey = (card: Pick<CatalogCard, "domains">) =>
  card.domains.length ? [...card.domains].sort((a, b) => a.localeCompare(b)).join(" / ") : "Colorless";

const round = (value: number) => Math.round(value * 100) / 100;
const shares = (totals: Map<string, number>): DomainShare[] => {
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals.entries()]
    .map(([key, value]) => ({ key, value, percent: sum ? Math.round((value / sum) * 1000) / 10 : 0 }))
    .sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
};

export function computeDeckStats(entries: DeckEntry[], index: CardIndex): DeckStats {
  const scope: { card: CatalogCard; quantity: number; champion: boolean }[] = [];
  const runes = new Map<string, number>();
  let mainCount = 0;
  let championCount = 0;
  for (const entry of entries) {
    const card = index.byId.get(entry.cardId);
    if (!card || entry.quantity <= 0) continue;
    if (entry.section === "main") { mainCount += entry.quantity; scope.push({ card, quantity: entry.quantity, champion: false }); }
    if (entry.section === "champion") { championCount += entry.quantity; scope.push({ card, quantity: entry.quantity, champion: true }); }
    if (entry.section === "rune") for (const domain of card.domains) runes.set(domain, (runes.get(domain) ?? 0) + entry.quantity);
  }

  let energySum = 0, energyCards = 0, mightSum = 0, mightCards = 0, powerCardCount = 0;
  const typeTotals = { Unit: 0, Spell: 0, Gear: 0, champion: 0, other: 0 };
  const maxCost = Math.min(MAX_CURVE_COST, Math.max(7, ...scope.map((item) => item.card.energy ?? 0)));
  const curve: CurveBucket[] = Array.from({ length: maxCost + 1 }, (_, cost) => ({
    cost, label: cost === MAX_CURVE_COST ? `${cost}+` : String(cost), Unit: 0, Spell: 0, Gear: 0, champion: 0, total: 0,
  }));
  const power = new Map<string, number>();
  const cardsByDomain = new Map<string, number>();
  const powerDistribution = new Map<number, number>();
  const might = new Map<number, number>();
  const keywords = new Map<string, number>();

  for (const { card, quantity, champion } of scope) {
    if (card.energy != null) {
      energySum += card.energy * quantity; energyCards += quantity;
      const bucket = curve[Math.min(card.energy, maxCost)];
      if (champion) bucket.champion += quantity;
      else if ((CURVE_TYPES as readonly string[]).includes(card.type)) bucket[card.type as CurveType] += quantity;
      bucket.total += quantity;
    }
    if (champion) typeTotals.champion += quantity;
    else if ((CURVE_TYPES as readonly string[]).includes(card.type)) typeTotals[card.type as CurveType] += quantity;
    else typeTotals.other += quantity;
    if (card.type === "Unit" && card.might != null) {
      mightSum += card.might * quantity; mightCards += quantity;
      might.set(card.might, (might.get(card.might) ?? 0) + quantity);
    }
    const key = domainKey(card);
    cardsByDomain.set(key, (cardsByDomain.get(key) ?? 0) + quantity);
    if ((card.power ?? 0) > 0) {
      powerCardCount += quantity;
      power.set(key, (power.get(key) ?? 0) + card.power! * quantity);
      powerDistribution.set(card.power!, (powerDistribution.get(card.power!) ?? 0) + quantity);
    }
    for (const keyword of card.keywords) keywords.set(keyword, (keywords.get(keyword) ?? 0) + quantity);
  }

  const singleDomains = new Set<string>([...runes.keys()]);
  for (const key of [...cardsByDomain.keys(), ...power.keys()]) if (!key.includes(" / ")) singleDomains.add(key);
  const multiKeys = [...new Set([...cardsByDomain.keys(), ...power.keys()])].filter((key) => key.includes(" / "));
  const row = (key: string, multi: boolean): DomainRow => ({ key, multi, cards: cardsByDomain.get(key) ?? 0, power: power.get(key) ?? 0, runes: multi ? 0 : runes.get(key) ?? 0 });
  const domainRows = [
    ...[...singleDomains].sort((a, b) => a.localeCompare(b)).map((key) => row(key, false)),
    ...multiKeys.sort((a, b) => a.localeCompare(b)).map((key) => row(key, true)),
  ];

  return {
    mainCount,
    championCount,
    averageEnergy: energyCards ? round(energySum / energyCards) : null,
    averageMight: mightCards ? round(mightSum / mightCards) : null,
    powerCardCount,
    curve,
    typeTotals,
    powerShares: shares(power),
    runeShares: shares(runes),
    domainRows,
    powerDistribution: [...powerDistribution.entries()].sort((a, b) => a[0] - b[0]).map(([cost, count]) => ({ cost, count })),
    might: [...might.entries()].sort((a, b) => a[0] - b[0]).map(([value, count]) => ({ value, count })),
    keywords: [...keywords.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([keyword, count]) => ({ keyword, count })),
  };
}

export { isChampionUnit };
