import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardByName, testIndex } from "../../tests/fixtures/testCatalog";
import { entriesFromParse, parseCardList, type DeckEntry } from "./deckList";
import { defaultSectionFor, sectionAccepts, validateDeck } from "./deckRules";

const jayce = () => entriesFromParse(parseCardList(readFileSync(new URL("../../tests/fixtures/jayceDeck2.txt", import.meta.url), "utf8"), testIndex, { mode: "sections" }));
const codes = (entries: DeckEntry[]) => validateDeck(entries, testIndex).issues.map((issue) => `${issue.code}:${issue.section}`);
const id = (name: string) => cardByName(name).id;

describe("validateDeck", () => {
  it("accepts the jayceDeck2.txt list", () => {
    const result = validateDeck(jayce(), testIndex);
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.sections.main).toEqual({ count: 39, min: 39, max: 39, ok: true });
    expect(result.sections.sideboard.count).toBe(10);
  });

  it("reports what is missing in an incomplete deck", () => {
    const entries = jayce().filter((entry) => entry.section !== "legend" && entry.section !== "battlefield");
    entries.find((entry) => entry.cardId === id("Cloud Drake") && entry.section === "main")!.quantity = 1;
    const result = validateDeck(entries, testIndex);
    expect(result.valid).toBe(false);
    expect(result.issues.map((issue) => issue.message)).toEqual([
      "Legend: 0/1 — add 1.", "Main Deck: 37/39 — add 2.", "Battlefields: 0/3 — add 3.",
    ]);
  });

  it("rejects cards in the wrong section", () => {
    const entries = [...jayce(), { cardId: id("Forgotten Monument"), quantity: 1, section: "main" as const }, { cardId: id("Cloud Drake"), quantity: 1, section: "champion" as const }];
    expect(codes(entries)).toEqual(expect.arrayContaining(["wrong_type:main", "wrong_type:champion", "section_count:main", "section_count:champion"]));
    expect(sectionAccepts(cardByName("Jayce, Brilliant Inventor"), "main")).toBe(true);
    expect(sectionAccepts(cardByName("Body Rune"), "sideboard")).toBe(false);
  });

  it("enforces 0–10 sideboard cards", () => {
    const entries = [...jayce(), { cardId: id("Otterpus"), quantity: 1, section: "sideboard" as const }];
    expect(validateDeck(entries, testIndex).issues.map((issue) => issue.message)).toEqual(["Sideboard: 11/10 — remove 1."]);
  });

  it("requires exactly two rune domains, matching the Legend", () => {
    const oneDomain = jayce().filter((entry) => entry.cardId !== id("Body Rune")).map((entry) => entry.cardId === id("Mind Rune") ? { ...entry, quantity: 12 } : entry);
    expect(codes(oneDomain)).toEqual(["rune_domains:rune"]);
    const wrongDomain = jayce().map((entry) => entry.cardId === id("Body Rune") ? { ...entry, cardId: id("Chaos Rune") } : entry);
    expect(validateDeck(wrongDomain, testIndex).issues.map((issue) => issue.message)).toEqual(["Runes must match the Legend's domains (Body / Mind)."]);
  });

  it("ignores the maybeboard entirely", () => {
    const entries = [...jayce(), { cardId: id("Forgotten Monument"), quantity: 40, section: "maybe" as const }, { cardId: "missing", quantity: 2, section: "maybe" as const }];
    const result = validateDeck(entries, testIndex);
    expect(result.valid).toBe(true);
    expect(result.sections.maybe.count).toBe(42);
  });

  it("flags unknown cards", () => {
    expect(codes([...jayce(), { cardId: "missing", quantity: 1, section: "sideboard" }])).toContain("unknown_card:sideboard");
  });

  it("picks a default section from the card type", () => {
    expect(defaultSectionFor(cardByName("Jayce, Brilliant Inventor"), false)).toBe("champion");
    expect(defaultSectionFor(cardByName("Jayce, Brilliant Inventor"), true)).toBe("main");
    expect(defaultSectionFor(cardByName("The Papertree"), true)).toBe("battlefield");
    expect(defaultSectionFor(cardByName("Mind Rune"), true)).toBe("rune");
  });
});
