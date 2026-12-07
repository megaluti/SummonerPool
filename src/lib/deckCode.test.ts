import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testIndex } from "../../tests/fixtures/testCatalog";
import { entriesFromParse, normalizeEntries, parseCardList } from "./deckList";
import { decodeDeckCode, encodeDeckCode } from "./deckCode";

const entries = entriesFromParse(parseCardList(readFileSync(new URL("../../tests/fixtures/jayceDeck2.txt", import.meta.url), "utf8"), testIndex, { mode: "sections" }));

describe("deck code", () => {
  it("round-trips a deck, including variants and the maybeboard", async () => {
    const deck = normalizeEntries([...entries, { cardId: "id-unl-118a", quantity: 1, section: "maybe" }], testIndex);
    const code = await encodeDeckCode(deck, testIndex);
    expect(code).toMatch(/^RB1\.[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(400);
    expect(await decodeDeckCode(code, testIndex)).toEqual({ entries: deck, errors: [] });
  });

  it("rejects malformed and damaged codes", async () => {
    expect((await decodeDeckCode("hello", testIndex)).errors[0]).toContain("RB1.");
    expect((await decodeDeckCode("RB1.AAAA", testIndex)).errors[0]).toContain("damaged");
  });
});
