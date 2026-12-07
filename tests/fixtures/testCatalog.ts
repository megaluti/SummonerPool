import { buildCardIndex, type CatalogCard } from "../../src/lib/catalog";

/**
 * Synthetic catalog for unit tests. Names match the example decklists; codes,
 * costs, types and keywords are made up for testing and are NOT authoritative
 * Riftbound card data (the real catalog is synced from Riftcodex).
 */
type Row = [code: string, name: string, type: string, domains: string, energy: number | null, power: number | null, might: number | null, keywords?: string, supertype?: string, rarity?: string];

const rows: Row[] = [
  ["VEN-149", "Jayce, Defender of Tomorrow", "Legend", "Mind/Body", null, null, null, "", "", "Rare"],
  ["VEN-030", "Jayce, Brilliant Inventor", "Unit", "Mind", 5, 1, 5, "Accelerate", "Champion", "Epic"],
  ["VEN-031", "Acceleration Gate", "Gear", "Mind", 2, 0, null, "Reaction", "", "Uncommon"],
  ["VEN-032", "Catalyst of Aeons", "Spell", "Mind", 2, 1, null, "Action,Add", "", "Common"],
  ["UNL-040", "Cloud Drake", "Unit", "Mind", 5, 1, 4, "Hidden", "", "Common"],
  ["UNL-041", "Dredge Up", "Spell", "Body", 1, 1, null, "Action", "", "Common"],
  ["UNL-042", "Dune Drake", "Unit", "Body", 4, 1, 4, "", "", "Common"],
  ["UNL-118", "Elder Dragon", "Unit", "Mind/Body", 10, 2, 10, "Mighty", "", "Epic"],
  ["UNL-118A", "Elder Dragon", "Unit", "Mind/Body", 10, 2, 10, "Mighty", "", "Epic"],
  ["OGN-050", "Garbage Grabber", "Unit", "Body", 2, 0, 2, "", "", "Common"],
  ["UNL-051", "Gentle Gemdragon", "Unit", "Mind", 3, 1, 3, "Predict", "", "Uncommon"],
  ["UNL-052", "Herald of Scales", "Unit", "Body", 3, 0, 3, "Show Off", "", "Uncommon"],
  ["UNL-053", "Platewyrm Egg", "Unit", "Body", 1, 0, 1, "", "", "Common"],
  ["VEN-054", "Portal Rescue", "Spell", "Mind", 1, 1, null, "Reaction", "", "Common"],
  ["VEN-055", "Progress Day", "Spell", "Mind", 4, 2, null, "", "", "Rare"],
  ["OGN-056", "Retreat", "Spell", "Body", 1, 0, null, "Reaction", "", "Common"],
  ["OGN-057", "Sabotage", "Spell", "Mind", 2, 1, null, "Action", "", "Uncommon"],
  ["UNL-058", "Seraphic Wyvern", "Unit", "Mind/Body", 6, 2, 6, "Empower", "", "Rare"],
  ["OGN-059", "Show of Strength", "Spell", "Body", 2, 1, null, "Action", "", "Common"],
  ["UNL-060", "Temporal Breach", "Spell", "Mind", 3, 1, null, "Flow", "", "Uncommon"],
  ["UNL-061", "The Empyrean", "Gear", "Mind", 3, 0, null, "", "", "Rare"],
  ["VEN-062", "Time Warp", "Spell", "Mind", 10, 3, null, "", "", "Epic"],
  ["OGN-275", "Forgotten Monument", "Battlefield", "", null, null, null, "", "", "Uncommon"],
  ["OGN-276", "Sigil of the Storm", "Battlefield", "", null, null, null, "", "", "Uncommon"],
  ["VEN-277", "The Papertree", "Battlefield", "", null, null, null, "", "", "Uncommon"],
  ["OGN-007", "Body Rune", "Rune", "Body", null, null, null, "", "", "Common"],
  ["OGN-089", "Mind Rune", "Rune", "Mind", null, null, null, "", "", "Common"],
  ["OGN-126", "Chaos Rune", "Rune", "Chaos", null, null, null, "", "", "Common"],
  ["OGN-070", "Disposal Order", "Spell", "Body", 2, 1, null, "Reaction", "", "Common"],
  ["VEN-071", "Otterpus", "Unit", "Mind", 2, 0, 2, "", "", "Common"],
  ["VEN-072", "Renata Glasc, Mastermind", "Unit", "Chaos", 4, 1, 3, "", "Champion", "Epic"],
  ["OGN-073", "Unyielding Spirit", "Spell", "Body", 1, 1, null, "Reaction", "", "Common"],
  ["OGN-001", "Jinx, Loose Cannon", "Legend", "Fury/Chaos", null, null, null, "", "", "Rare"],
];

export const testCards: CatalogCard[] = rows.map(([code, name, type, domains, energy, power, might, keywords = "", supertype = "", rarity = "Common"]) => {
  const match = /^([A-Z]+)-(\d+)([A-Z]?)$/.exec(code)!;
  return {
    id: `id-${code.toLowerCase()}`, code, name, setId: match[1], setLabel: { OGN: "Origins", VEN: "Vendetta", UNL: "Unleashed" }[match[1]] ?? match[1],
    collectorNumber: Number(match[2]), variant: match[3], type, supertype, rarity,
    domains: domains ? domains.split("/") : [], energy, might, power,
    keywords: keywords ? keywords.split(",") : [], imageUrl: `https://example.test/${code}.png`, text: "",
  };
});

export const testIndex = buildCardIndex(testCards);
export const cardByName = (name: string) => testCards.find((card) => card.name === name && !card.variant)!;
