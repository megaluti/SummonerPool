import { describe, expect, it } from "vitest";
import { buildCardIndex, deriveCardCode, extractKeywords, isChampionUnit, normalizeName, riftcodexToRow } from "./catalog";
import { testCards } from "../../tests/fixtures/testCatalog";

describe("catalog mapping", () => {
  it("derives SET-NNN codes with optional variant letters", () => {
    expect(deriveCardCode({ id: "1", name: "x", set: { set_id: "ogn" }, collector_number: 7 })).toEqual({ code: "OGN-007", variant: "" });
    expect(deriveCardCode({ id: "1", name: "x", riftbound_id: "unl-118a-219" })).toEqual({ code: "UNL-118A", variant: "A" });
    expect(deriveCardCode({ id: "1", name: "x", public_code: "VEN-149/221" })).toEqual({ code: "VEN-149", variant: "" });
  });

  it("extracts bracketed keywords and skips symbols", () => {
    expect(extractKeywords("[Accelerate] (You may pay [1][C]...) [Shield 2] When I attack, [show off].")).toEqual(["Accelerate", "Shield", "Show Off"]);
    expect(extractKeywords(null)).toEqual([]);
  });

  it("maps a Riftcodex card to a catalog row", () => {
    const row = riftcodexToRow({
      id: "abc", name: " Cloud Drake ", collector_number: 40, set: { set_id: "unl", label: "Unleashed" },
      classification: { type: "unit", supertype: null, rarity: "common", domain: ["mind"] },
      attributes: { energy: 5, might: 4, power: 1 }, text: { plain: "[Hidden]" }, media: { image_url: "https://img" },
    });
    expect(row).toMatchObject({ id: "abc", code: "UNL-040", name: "Cloud Drake", set_id: "UNL", type: "Unit", rarity: "Common", domains: ["Mind"], keywords: ["Hidden"], energy: 5 });
  });

  it("indexes cards by id, code and normalized name, preferring base printings", () => {
    const index = buildCardIndex(testCards);
    expect(index.byName.get(normalizeName("elder  DRAGON"))?.code).toBe("UNL-118");
    expect(index.byCode.get("UNL-118A")?.variant).toBe("A");
    expect(normalizeName("Kai’Sa  Daughter")).toBe("kai'sa daughter");
    expect(isChampionUnit(index.byName.get("jayce, brilliant inventor")!)).toBe(true);
  });
});
