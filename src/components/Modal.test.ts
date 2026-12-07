import { describe, expect, it } from "vitest";
import { applySuggestion, replaceLine } from "./Modal";

describe("list line fixes", () => {
  it("replaces one line keeping the line endings", () => {
    expect(replaceLine("1 A\r\n2 Clowd Drake\n3 C", 2, "2 Cloud Drake")).toBe("1 A\r\n2 Cloud Drake\n3 C");
  });
  it("keeps the quantity and drops a stale code", () => {
    expect(applySuggestion("  2 Clowd Drake [XX-1]", "Cloud Drake")).toBe("2 Cloud Drake");
  });
});
