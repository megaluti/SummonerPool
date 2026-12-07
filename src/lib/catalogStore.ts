import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { buildCardIndex, CARD_COLUMNS, fromRow, type CardIndex, type CardRow } from "./catalog";

let pending: Promise<CardIndex> | null = null;

/** Loads the whole card catalog once per page load (a few thousand rows at most). */
export function loadCatalog(): Promise<CardIndex> {
  if (!pending) {
    pending = (async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const rows: CardRow[] = [];
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase.from("cards").select(CARD_COLUMNS).order("id").range(from, from + pageSize - 1);
        if (error) throw error;
        rows.push(...(data as unknown as CardRow[]));
        if (!data || data.length < pageSize) break;
      }
      return buildCardIndex(rows.map(fromRow));
    })();
    pending.catch(() => { pending = null; });
  }
  return pending;
}

export function useCatalog() {
  const [state, setState] = useState<{ index: CardIndex | null; error: string }>({ index: null, error: "" });
  useEffect(() => {
    let active = true;
    loadCatalog()
      .then((index) => { if (active) setState({ index, error: index.cards.length ? "" : "The card catalog is empty. Run `npm run sync:cards` (see README)." }); })
      .catch((e: unknown) => { if (active) setState({ index: null, error: e instanceof Error ? e.message : "The card catalog could not be loaded." }); });
    return () => { active = false; };
  }, []);
  return state;
}
