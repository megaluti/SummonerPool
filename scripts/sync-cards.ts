// Mirrors the Riftcodex card catalog into public.cards.
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run sync:cards
// Runs with Node 22's built-in TypeScript support. The service-role key is
// needed to write the catalog: keep it in your shell or a CI secret only.
import { createClient } from "@supabase/supabase-js";
import { riftcodexToRow, type RiftcodexCard } from "../src/lib/catalog.ts";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const RIFTCODEX_API = (process.env.RIFTCODEX_API_URL ?? "https://api.riftcodex.com").replace(/\/$/, "");
const PAGE_SIZE = 100;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

async function fetchPage(page: number): Promise<{ items: RiftcodexCard[]; pages?: number }> {
  // Riftcodex returns paginated envelopes ({ items, page, size, pages, total }).
  const response = await fetch(`${RIFTCODEX_API}/cards?${new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) })}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Riftcodex /cards page ${page} returned HTTP ${response.status}`);
  const body = await response.json() as { items?: unknown; pages?: number };
  if (!Array.isArray(body.items)) throw new Error("Riftcodex returned an unexpected response; expected an items array.");
  return { items: body.items as RiftcodexCard[], pages: body.pages };
}

const rows = new Map<string, ReturnType<typeof riftcodexToRow>>();
for (let page = 1; ; page++) {
  const { items, pages } = await fetchPage(page);
  for (const card of items) if (card?.id && card?.name) rows.set(card.id, riftcodexToRow(card));
  if (!items.length || (pages != null && page >= pages)) break;
}
if (!rows.size) throw new Error("Riftcodex returned no cards; refusing to sync an empty catalog.");

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const all = [...rows.values()].map((row) => ({ ...row, synced_at: new Date().toISOString() }));
for (let i = 0; i < all.length; i += 500) {
  const { error } = await admin.from("cards").upsert(all.slice(i, i + 500), { onConflict: "id" });
  if (error) throw new Error(`Upsert failed: ${error.message}`);
}
console.log(`Synced ${all.length} cards into public.cards.`);
