import { normalizeCode, type CardIndex } from "./catalog";
import { normalizeEntries, SECTIONS, type DeckEntry } from "./deckList";

/**
 * Compact share code: `RB1.` + base64url(deflate-raw("CODE:QTY:S;...")), where S
 * is the section index in SECTIONS. Codes (not database ids) are used so a code
 * works on any installation with the same catalog.
 */
const PREFIX = "RB1.";

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function transform(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const output = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

export async function encodeDeckCode(entries: DeckEntry[], index: CardIndex): Promise<string> {
  const parts = normalizeEntries(entries, index).map((entry) => {
    const card = index.byId.get(entry.cardId);
    if (!card) throw new Error(`Card ${entry.cardId} is not in the catalog.`);
    return `${card.code}:${entry.quantity}:${SECTIONS.indexOf(entry.section)}`;
  });
  const compressed = await transform(new TextEncoder().encode(parts.join(";")), new CompressionStream("deflate-raw"));
  return PREFIX + toBase64Url(compressed);
}

export async function decodeDeckCode(code: string, index: CardIndex): Promise<{ entries: DeckEntry[]; errors: string[] }> {
  const trimmed = code.trim();
  if (!trimmed.startsWith(PREFIX) || !/^[A-Za-z0-9_-]+$/.test(trimmed.slice(PREFIX.length))) {
    return { entries: [], errors: ["This is not a deck code (it should start with RB1.)."] };
  }
  let text: string;
  try {
    const bytes = await transform(fromBase64Url(trimmed.slice(PREFIX.length)), new DecompressionStream("deflate-raw"));
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { entries: [], errors: ["The deck code is damaged or incomplete."] };
  }
  const entries: DeckEntry[] = [];
  const errors: string[] = [];
  for (const part of text ? text.split(";") : []) {
    const [rawCode, rawQuantity, rawSection] = part.split(":");
    const cardCode = normalizeCode(rawCode ?? "");
    const quantity = Number(rawQuantity);
    const section = SECTIONS[Number(rawSection)];
    if (!cardCode || !Number.isInteger(quantity) || quantity < 1 || !section) { errors.push(`Invalid entry "${part}".`); continue; }
    const card = index.byCode.get(cardCode);
    if (!card) { errors.push(`Card ${cardCode} is not in the catalog.`); continue; }
    entries.push({ cardId: card.id, quantity, section });
  }
  return { entries: normalizeEntries(entries, index), errors };
}
