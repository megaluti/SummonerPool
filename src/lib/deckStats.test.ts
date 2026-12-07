import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardByName, testIndex } from "../../tests/fixtures/testCatalog";
import { entriesFromParse, parseCardList } from "./deckList";
import { computeDeckStats } from "./deckStats";

// Expected values were computed independently from tests/fixtures/jayceDeck2.txt
// and the synthetic test catalog.
const entries = entriesFromParse(parseCardList(readFileSync(new URL("../../tests/fixtures/jayceDeck2.txt", import.meta.url), "utf8"), testIndex, { mode: "sections" }));

describe("computeDeckStats (jayceDeck2.txt)", () => {
  const stats = computeDeckStats(entries, testIndex);

  it("summarizes Main Deck + Champion only", () => {
    expect(stats.mainCount).toBe(39);
    expect(stats.championCount).toBe(1);
    expect(stats.averageEnergy).toBe(3.05);
    expect(stats.averageMight).toBe(3.58);
    expect(stats.powerCardCount).toBe(26);
  });

  it("builds the energy curve by type with the champion separate", () => {
    const at = (cost: number) => stats.curve[cost];
    expect(stats.curve).toHaveLength(11);
    expect(at(1)).toMatchObject({ Unit: 3, Spell: 7, Gear: 0, champion: 0, total: 10 });
    expect(at(5)).toMatchObject({ Unit: 3, champion: 1, total: 4 });
    expect(at(10)).toMatchObject({ Unit: 1, Spell: 1, total: 2 });
    expect(stats.typeTotals).toEqual({ Unit: 18, Spell: 16, Gear: 5, champion: 1, other: 0 });
    expect(stats.curve.reduce((sum, bucket) => sum + bucket.total, 0)).toBe(40);
  });

  it("compares power cost by domain with runes by domain", () => {
    expect(stats.powerShares).toEqual([
      { key: "Mind", value: 20, percent: 64.5 }, { key: "Body", value: 7, percent: 22.6 }, { key: "Body / Mind", value: 4, percent: 12.9 },
    ]);
    expect(stats.runeShares).toEqual([{ key: "Body", value: 6, percent: 50 }, { key: "Mind", value: 6, percent: 50 }]);
    expect(stats.domainRows).toEqual([
      { key: "Body", multi: false, cards: 16, power: 7, runes: 6 },
      { key: "Mind", multi: false, cards: 22, power: 20, runes: 6 },
      { key: "Body / Mind", multi: true, cards: 2, power: 4, runes: 0 },
    ]);
    expect(stats.powerDistribution).toEqual([{ cost: 1, count: 22 }, { cost: 2, count: 3 }, { cost: 3, count: 1 }]);
  });

  it("builds the might histogram and keyword counts", () => {
    expect(stats.might).toEqual([1, 2, 3, 4, 5, 6, 10].map((value, i) => ({ value, count: [3, 1, 6, 6, 1, 1, 1][i] })));
    expect(stats.keywords.slice(0, 3)).toEqual([{ keyword: "Action", count: 7 }, { keyword: "Reaction", count: 6 }, { keyword: "Flow", count: 3 }]);
    expect(stats.keywords.map((k) => k.keyword)).not.toContain("Weaponmaster");
  });

  it("ignores sideboard and maybeboard and reacts to edits", () => {
    const edited = computeDeckStats([...entries, { cardId: cardByName("Time Warp").id, quantity: 5, section: "maybe" }, { cardId: cardByName("Otterpus").id, quantity: 9, section: "sideboard" }], testIndex);
    expect(edited.averageEnergy).toBe(stats.averageEnergy);
    const moreDrakes = computeDeckStats(entries.map((e) => e.section === "main" && e.cardId === cardByName("Time Warp").id ? { ...e, quantity: 0 } : e), testIndex);
    expect(moreDrakes.mainCount).toBe(38);
    expect(moreDrakes.curve[10].Spell).toBe(0);
  });
});
