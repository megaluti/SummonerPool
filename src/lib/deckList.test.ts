import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardByName, testIndex } from "../../tests/fixtures/testCatalog";
import { entriesFromParse, exportDeckList, normalizeEntries, parseCardList, sectionFromHeader, suggestCardNames } from "./deckList";
import { normalizeCode } from "./catalog";

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/${name}`, import.meta.url), "utf8");
const quantities = (text: string, mode: "flat" | "sections") =>
  Object.fromEntries(parseCardList(text, testIndex, { mode }).entries.map((e) => [`${e.section}:${e.card.name}`, e.quantity]));

describe("parseCardList: flat list (Formato A)", () => {
  it("parses jayceDeck.txt and sums repeated cards", () => {
    const result = parseCardList(fixture("jayceDeck.txt"), testIndex, { mode: "flat" });
    expect(result.errors).toEqual([]);
    const q = quantities(fixture("jayceDeck.txt"), "flat");
    expect(q["main:Catalyst of Aeons"]).toBe(3);
    expect(q["main:Garbage Grabber"]).toBe(2);
    expect(q["main:Sabotage"]).toBe(3);
    expect(q["main:Time Warp"]).toBe(2);
    expect(result.entries.find((e) => e.card.name === "Catalyst of Aeons")?.lines).toEqual([4, 25]);
    expect(result.entries.reduce((sum, e) => sum + e.quantity, 0)).toBe(54);
    expect(new Set(result.entries.map((e) => e.card.id)).size).toBe(result.entries.length);
  });

  it("ignores section headers when flattening", () => {
    const result = parseCardList(fixture("jayceDeck2.txt"), testIndex, { mode: "flat" });
    expect(result.errors).toEqual([]);
    expect(result.entries.every((e) => e.section === "main")).toBe(true);
    expect(quantities(fixture("jayceDeck2.txt"), "flat")["main:Body Rune"]).toBe(6);
  });
});

describe("parseCardList: sectioned deck (Formato B)", () => {
  it("parses jayceDeck2.txt into sections", () => {
    const result = parseCardList(fixture("jayceDeck2.txt"), testIndex, { mode: "sections" });
    expect(result.errors).toEqual([]);
    const total = (section: string) => result.entries.filter((e) => e.section === section).reduce((sum, e) => sum + e.quantity, 0);
    expect([total("legend"), total("champion"), total("main"), total("battlefield"), total("rune"), total("sideboard"), total("maybe")])
      .toEqual([1, 1, 39, 3, 12, 10, 0]);
    // The same card in main deck and sideboard stays separate.
    const q = quantities(fixture("jayceDeck2.txt"), "sections");
    expect(q["main:Sabotage"]).toBe(1);
    expect(q["sideboard:Sabotage"]).toBe(2);
  });

  it("accepts header variations, Maybeboard, CRLF, BOM, extra spaces and case differences", () => {
    const text = "\uFEFFlegend\r\n1   JAYCE,  defender of tomorrow \r\n\r\nMain Deck:\r\n2 cloud drake\r\nmaybe board:\r\n1 Otterpus\r\n";
    const result = parseCardList(text, testIndex, { mode: "sections" });
    expect(result.errors).toEqual([]);
    expect(result.entries.map((e) => [e.section, e.card.name, e.quantity])).toEqual([
      ["legend", "Jayce, Defender of Tomorrow", 1], ["main", "Cloud Drake", 2], ["maybe", "Otterpus", 1],
    ]);
    expect(sectionFromHeader("main deck:")).toBe("main");
    expect(sectionFromHeader("Battlefields")).toBe("battlefield");
  });

  it("puts lines before any header in the main deck and leaves missing sections empty", () => {
    const result = parseCardList("3 Cloud Drake", testIndex, { mode: "sections" });
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].section).toBe("main");
  });
});

describe("parseCardList: codes", () => {
  it("prefers the code over the name and keeps variant suffixes", () => {
    const result = parseCardList("1 Elder Dragon [UNL-118A]\n1 Elder Dragon\n1 Something Else [VEN-149]", testIndex, { mode: "flat" });
    expect(result.errors).toEqual([]);
    expect(result.entries.map((e) => e.card.code)).toEqual(["UNL-118A", "UNL-118", "VEN-149"]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].message).toContain("code takes priority");
  });

  it("falls back to the name, with a warning, when the code is unknown", () => {
    const result = parseCardList("1 Cloud Drake [XYZ-999]", testIndex, { mode: "flat" });
    expect(result.entries[0].card.name).toBe("Cloud Drake");
    expect(result.warnings[0].message).toContain("XYZ-999");
  });

  it("normalizes codes", () => {
    expect(normalizeCode("ven-1")).toBe("VEN-001");
    expect(normalizeCode("UNL-118a")).toBe("UNL-118A");
    expect(normalizeCode("nope")).toBeNull();
  });
});

describe("parseCardList: errors", () => {
  it("reports every bad line with its number, text and reason", () => {
    const text = ["Legend:", "Cloud Drake", "0 Cloud Drake", "-1 Cloud Drake", "1000 Cloud Drake", "2 Clowd Drake", "1 Cloud Drake [bad code]", "Commanders:", "1 Zzzzzzzzzzzzzz"].join("\n");
    const result = parseCardList(text, testIndex, { mode: "sections" });
    expect(result.entries).toEqual([]);
    expect(result.errors.map((e) => [e.line, e.reason])).toEqual([
      [2, "invalid_format"], [3, "invalid_quantity"], [4, "invalid_quantity"], [5, "invalid_quantity"],
      [6, "card_not_found"], [7, "invalid_format"], [8, "unknown_section"], [9, "card_not_found"],
    ]);
    expect(result.errors[4]).toMatchObject({ text: "2 Clowd Drake", suggestions: expect.arrayContaining(["Cloud Drake"]) });
    expect(result.errors[4].suggestions.length).toBeLessThanOrEqual(3);
    expect(result.errors[7].suggestions).toEqual([]);
  });

  it("suggests close names", () => {
    expect(suggestCardNames("Jayce Brilliant Inventer", testIndex)[0]).toBe("Jayce, Brilliant Inventor");
    expect(suggestCardNames("sabotag", testIndex)).toContain("Sabotage");
    expect(suggestCardNames("Jayce", testIndex)).toEqual(expect.arrayContaining(["Jayce, Brilliant Inventor", "Jayce, Defender of Tomorrow"]));
  });
});

describe("exportDeckList", () => {
  it("writes Formato B with sections in order, sorted names and codes", () => {
    const entries = entriesFromParse(parseCardList(fixture("jayceDeck2.txt"), testIndex, { mode: "sections" }));
    const text = exportDeckList(entries, testIndex);
    expect(text.split("\n").slice(0, 6)).toEqual([
      "Legend:", "1 Jayce, Defender of Tomorrow [VEN-149]", "", "Champion:", "1 Jayce, Brilliant Inventor [VEN-030]", "",
    ]);
    expect(text).toContain("MainDeck:\n2 Acceleration Gate [VEN-031]\n2 Catalyst of Aeons [VEN-032]");
    expect(text.indexOf("Battlefields:")).toBeLessThan(text.indexOf("Runes:"));
    expect(text.indexOf("Runes:")).toBeLessThan(text.indexOf("Sideboard:"));
    expect(text).not.toContain("Maybeboard:");
  });

  it("round-trips: parse(export(deck)) is the same deck, variants included", () => {
    const original = normalizeEntries([
      ...entriesFromParse(parseCardList(fixture("jayceDeck2.txt"), testIndex, { mode: "sections" })),
      { cardId: cardByName("Otterpus").id, quantity: 2, section: "maybe" },
      { cardId: "id-unl-118a", quantity: 1, section: "sideboard" },
    ], testIndex);
    const reparsed = parseCardList(exportDeckList(original, testIndex), testIndex, { mode: "sections" });
    expect(reparsed.errors).toEqual([]);
    expect(reparsed.warnings).toEqual([]);
    expect(normalizeEntries(entriesFromParse(reparsed), testIndex)).toEqual(original);
  });
});
