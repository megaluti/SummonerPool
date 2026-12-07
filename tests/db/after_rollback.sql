-- After every rollback script ran: the legacy deck is still intact.
do $$ begin
  if (select sum(quantity) from public.deck_requests where deck_id = '00000000-0000-0000-0000-0000000000c3') <> 5 then raise exception 'legacy deck requests lost by rollback'; end if;
  if exists (select 1 from information_schema.columns where table_name = 'deck_requests' and column_name = 'section') then raise exception 'section column still present'; end if;
  if to_regclass('public.want_list_items') is not null or to_regclass('public.cards') is not null then raise exception 'new tables not dropped'; end if;
end $$;
-- Sections were merged into one row per card and Maybeboard-only rows dropped.
do $$ begin
  if (select quantity from public.deck_requests r join public.decks d on d.id = r.deck_id where d.name = 'Jayce' and r.card_name = 'Catalyst of Aeons') <> 3 then raise exception 'sections not merged on rollback'; end if;
  if exists (select 1 from public.deck_requests where card_name = 'Chaos Rune') then raise exception 'maybeboard row kept on rollback'; end if;
end $$;
