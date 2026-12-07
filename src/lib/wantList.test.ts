import { describe, expect, it } from "vitest";
import { cardByName, testIndex } from "../../tests/fixtures/testCatalog";
import { EMPTY_FILTERS, facetValues, filtersFromParams, filtersToParams, groupWantList, type WantItem } from "./wantList";

const want = (user: string, name: string, quantity = 1): WantItem => ({ id: `${user}-${name}`, pool_id: "p", user_id: user, card_id: cardByName(name).id, quantity, note: "" });
const items = [want("ana", "Cloud Drake", 2), want("bob", "Cloud Drake", 1), want("ana", "Sabotage", 3), want("bob", "Time Warp"), want("ana", "Body Rune", 4)];

describe("want list grouping and filters", () => {
  it("groups by set with totals and lists who wants each card", () => {
    const groups = groupWantList(items, testIndex, EMPTY_FILTERS);
    expect(groups.map((g) => [g.setId, g.setLabel, g.total])).toEqual([["OGN", "Origins", 7], ["UNL", "Unleashed", 3], ["VEN", "Vendetta", 1]]);
    const drake = groups[1].rows[0];
    expect(drake.card.name).toBe("Cloud Drake");
    expect(drake.wants.map((w) => [w.user_id, w.quantity])).toEqual([["ana", 2], ["bob", 1]]);
  });

  it("combines type, rarity, domain, name and member filters", () => {
    const names = (filters: Partial<typeof EMPTY_FILTERS>) => groupWantList(items, testIndex, { ...EMPTY_FILTERS, ...filters }).flatMap((g) => g.rows.map((r) => r.card.name));
    expect(names({ types: ["Spell"] })).toEqual(["Sabotage", "Time Warp"]);
    expect(names({ types: ["Spell", "Rune"], domains: ["Body"] })).toEqual(["Body Rune"]);
    expect(names({ rarities: ["Epic"] })).toEqual(["Time Warp"]);
    expect(names({ q: "drake" })).toEqual(["Cloud Drake"]);
    expect(names({ member: "bob" })).toEqual(["Cloud Drake", "Time Warp"]);
    expect(groupWantList(items, testIndex, { ...EMPTY_FILTERS, member: "bob" }).find((g) => g.setId === "UNL")!.total).toBe(1);
  });

  it("highlights copies owned by other members", () => {
    const copies = [{ card_id: cardByName("Cloud Drake").id, owner_id: "cara" }, { card_id: cardByName("Cloud Drake").id, owner_id: "cara" }, { card_id: cardByName("Cloud Drake").id, owner_id: "ana" }];
    const drake = groupWantList(items, testIndex, EMPTY_FILTERS, copies)[1].rows[0];
    expect(drake.ownedByOthers).toEqual([{ userId: "cara", copies: 2 }]);
  });

  it("round-trips filters through the query string", () => {
    const filters = { q: "drake", types: ["Unit", "Spell"], rarities: [], domains: ["Mind"], member: "ana" };
    const params = filtersToParams(filters, new URLSearchParams("tab=wants"));
    expect(params.toString()).toBe("tab=wants&q=drake&type=Unit%2CSpell&domain=Mind&member=ana");
    expect(filtersFromParams(params)).toEqual(filters);
  });

  it("lists facet values from the catalog", () => {
    expect(facetValues(testIndex).types).toEqual(["Battlefield", "Gear", "Legend", "Rune", "Spell", "Unit"]);
  });
});
