import { normalizeName, type CardIndex, type CatalogCard } from "./catalog";

export interface WantItem { id: string; pool_id: string; user_id: string; card_id: string; quantity: number; note: string }

export interface WantFilters { q: string; types: string[]; rarities: string[]; domains: string[]; member: string }
export const EMPTY_FILTERS: WantFilters = { q: "", types: [], rarities: [], domains: [], member: "" };

const list = (params: URLSearchParams, key: string) => (params.get(key) ?? "").split(",").map((v) => v.trim()).filter(Boolean);

/** Filters live in the URL so a filtered view can be shared: ?q=&type=Unit,Spell&rarity=&domain=&member= */
export function filtersFromParams(params: URLSearchParams): WantFilters {
  return { q: params.get("q") ?? "", types: list(params, "type"), rarities: list(params, "rarity"), domains: list(params, "domain"), member: params.get("member") ?? "" };
}

export function filtersToParams(filters: WantFilters, base: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(base);
  const set = (key: string, value: string) => { if (value) next.set(key, value); else next.delete(key); };
  set("q", filters.q.trim());
  set("type", filters.types.join(","));
  set("rarity", filters.rarities.join(","));
  set("domain", filters.domains.join(","));
  set("member", filters.member);
  return next;
}

export interface WantCardRow { card: CatalogCard; total: number; wants: WantItem[]; ownedByOthers: { userId: string; copies: number }[] }
export interface WantSetGroup { setId: string; setLabel: string; total: number; rows: WantCardRow[] }

/** copies owned per card per member, from the pool inventory */
export function ownershipIndex(copies: { card_id: string; owner_id: string }[]) {
  const owners = new Map<string, Map<string, number>>();
  for (const copy of copies) {
    const byOwner = owners.get(copy.card_id) ?? new Map<string, number>();
    byOwner.set(copy.owner_id, (byOwner.get(copy.owner_id) ?? 0) + 1);
    owners.set(copy.card_id, byOwner);
  }
  return owners;
}

export function matchesFilters(card: CatalogCard, wants: WantItem[], filters: WantFilters) {
  if (filters.q && !normalizeName(card.name).includes(normalizeName(filters.q)) && card.code.toLowerCase() !== filters.q.trim().toLowerCase()) return false;
  if (filters.types.length && !filters.types.includes(card.type)) return false;
  if (filters.rarities.length && !filters.rarities.includes(card.rarity)) return false;
  if (filters.domains.length && !card.domains.some((domain) => filters.domains.includes(domain))) return false;
  if (filters.member && !wants.some((want) => want.user_id === filters.member)) return false;
  return true;
}

/**
 * One row per wanted card (with everyone who wants it), grouped by set and
 * sorted by set then card name. "Owned by others" lists members other than the
 * wanters who own copies, which is useful for trades.
 */
export function groupWantList(items: WantItem[], index: CardIndex, filters: WantFilters, copies: { card_id: string; owner_id: string }[] = []): WantSetGroup[] {
  const owners = ownershipIndex(copies);
  const byCard = new Map<string, WantItem[]>();
  for (const item of items) byCard.set(item.card_id, [...(byCard.get(item.card_id) ?? []), item]);
  const groups = new Map<string, WantSetGroup>();
  for (const [cardId, allWants] of byCard) {
    const card = index.byId.get(cardId);
    if (!card || !matchesFilters(card, allWants, filters)) continue;
    const wants = filters.member ? allWants.filter((want) => want.user_id === filters.member) : allWants;
    const wanters = new Set(allWants.map((want) => want.user_id));
    const ownedByOthers = [...(owners.get(cardId) ?? new Map<string, number>()).entries()]
      .filter(([userId]) => !wanters.has(userId)).map(([userId, count]) => ({ userId, copies: count }));
    const row: WantCardRow = { card, total: wants.reduce((sum, want) => sum + want.quantity, 0), wants, ownedByOthers };
    const key = card.setId || "?";
    const group = groups.get(key) ?? { setId: key, setLabel: card.setLabel || key, total: 0, rows: [] };
    group.rows.push(row);
    group.total += row.total;
    groups.set(key, group);
  }
  for (const group of groups.values()) group.rows.sort((a, b) => a.card.name.localeCompare(b.card.name) || a.card.code.localeCompare(b.card.code));
  return [...groups.values()].sort((a, b) => a.setId.localeCompare(b.setId));
}

/** Distinct values present in the catalog, for the filter chips. */
export function facetValues(index: CardIndex) {
  const types = new Set<string>(), rarities = new Set<string>(), domains = new Set<string>();
  for (const card of index.cards) {
    if (card.type) types.add(card.type);
    if (card.rarity) rarities.add(card.rarity);
    for (const domain of card.domains) domains.add(domain);
  }
  const sort = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b));
  return { types: sort(types), rarities: sort(rarities), domains: sort(domains) };
}
