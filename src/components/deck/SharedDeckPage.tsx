import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CircleAlert } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useCatalog } from "../../lib/catalogStore";
import type { DeckEntry, Section } from "../../lib/deckList";
import { DeckBuilder } from "./DeckBuilder";

/** Public, read-only view of a deck shared by link (#/shared/<token>). */
export function SharedDeckPage() {
  const { token = "" } = useParams();
  const catalog = useCatalog();
  const [deck, setDeck] = useState<{ name: string; entries: DeckEntry[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase) return;
    if (!/^[0-9a-f-]{36}$/i.test(token)) { setError("This share link is not valid."); return; }
    void supabase.rpc("get_shared_deck", { p_token: token }).then(({ data, error: e }) => {
      if (e) { setError(e.message); return; }
      if (!data) { setError("This deck is not shared (anymore)."); return; }
      const payload = data as { name: string; entries: { card_id: string; section: Section; quantity: number }[] };
      setDeck({ name: payload.name, entries: payload.entries.map((entry) => ({ cardId: entry.card_id, section: entry.section, quantity: entry.quantity })) });
    });
  }, [token]);
  const problem = error || catalog.error;
  return <div className="app-shell">
    <header className="topbar"><Link to="/" className="brand"><span className="brand-mark">R</span><span>RIFTBOUND<span className="brand-sub">SHARED DECK</span></span></Link></header>
    <main className="main-content">
      {problem ? <div className="alert error"><CircleAlert size={17} />{problem}</div>
        : !deck || !catalog.index ? <div className="busy-line"><span className="spinner small" /> Loading deck…</div>
        : <DeckBuilder name={deck.name} index={catalog.index} initialEntries={deck.entries} readOnly />}
    </main>
  </div>;
}
