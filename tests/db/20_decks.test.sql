-- Deck sections, validation (mirrors src/lib/deckRules.test.ts), atomic save,
-- allocation across sections, sharing and access control.

-- Legacy rows became Main Deck entries and the deck got a validation result.
do $$ begin
  if (select count(*) from public.deck_requests where deck_id = '00000000-0000-0000-0000-0000000000c3' and section = 'main') <> 2 then raise exception 'legacy requests not migrated to main'; end if;
  if (select is_valid from public.decks where id = '00000000-0000-0000-0000-0000000000c3') then raise exception 'legacy deck cannot be valid'; end if;
  if (select validation -> 'sections' -> 'main' ->> 'count' from public.decks where id = '00000000-0000-0000-0000-0000000000c3') <> '5' then raise exception 'legacy validation not computed'; end if;
end $$;

create function pg_temp.deck(p_list text) returns jsonb language sql as $$
  -- p_list: "section|qty|name;..." resolved against the test catalog (base printings)
  select jsonb_agg(jsonb_build_object('card_id', c.id, 'quantity', split_part(item, '|', 2)::int, 'section', split_part(item, '|', 1)) order by ord)
  from unnest(string_to_array(p_list, ';')) with ordinality as t(item, ord)
  join public.cards c on c.name = split_part(item, '|', 3) and c.variant = '';
$$;
create function pg_temp.jayce() returns text language sql as $$ select
  'legend|1|Jayce, Defender of Tomorrow;champion|1|Jayce, Brilliant Inventor;'
  || 'main|2|Acceleration Gate;main|2|Catalyst of Aeons;main|3|Cloud Drake;main|3|Dredge Up;main|3|Dune Drake;main|1|Elder Dragon;'
  || 'main|1|Garbage Grabber;main|3|Gentle Gemdragon;main|3|Herald of Scales;main|3|Platewyrm Egg;main|2|Portal Rescue;main|1|Progress Day;'
  || 'main|2|Retreat;main|1|Sabotage;main|1|Seraphic Wyvern;main|1|Show of Strength;main|3|Temporal Breach;main|3|The Empyrean;main|1|Time Warp;'
  || 'battlefield|1|Forgotten Monument;battlefield|1|Sigil of the Storm;battlefield|1|The Papertree;rune|6|Body Rune;rune|6|Mind Rune;'
  || 'sideboard|1|Catalyst of Aeons;sideboard|1|Disposal Order;sideboard|1|Garbage Grabber;sideboard|1|Otterpus;sideboard|1|Renata Glasc, Mastermind;'
  || 'sideboard|2|Sabotage;sideboard|1|Time Warp;sideboard|2|Unyielding Spirit' $$;
create function pg_temp.messages(p_result jsonb) returns text[] language sql as $$
  select coalesce(array_agg(i ->> 'message' order by ord), '{}') from jsonb_array_elements(p_result -> 'issues') with ordinality as t(i, ord) $$;

do $$
declare v jsonb;
begin
  v := public.validate_deck_entries(pg_temp.deck(pg_temp.jayce()));
  if not (v ->> 'valid')::boolean then raise exception 'jayce deck should be valid: %', v -> 'issues'; end if;
  if v -> 'sections' -> 'main' <> '{"count": 39, "min": 39, "max": 39, "ok": true}'::jsonb then raise exception 'main section %', v -> 'sections' -> 'main'; end if;

  v := public.validate_deck_entries(pg_temp.deck(replace(replace(replace(replace(pg_temp.jayce(),
    'legend|1|Jayce, Defender of Tomorrow;', ''), 'battlefield|1|Forgotten Monument;battlefield|1|Sigil of the Storm;battlefield|1|The Papertree;', ''),
    'main|3|Cloud Drake', 'main|1|Cloud Drake'), 'x', 'x')));
  if pg_temp.messages(v) <> array['Legend: 0/1 — add 1.', 'Main Deck: 37/39 — add 2.', 'Battlefields: 0/3 — add 3.'] then raise exception 'incomplete deck messages %', pg_temp.messages(v); end if;

  v := public.validate_deck_entries(pg_temp.deck(pg_temp.jayce() || ';main|1|Forgotten Monument;champion|1|Cloud Drake'));
  if pg_temp.messages(v) <> array['Forgotten Monument (Battlefield) cannot go in Main Deck.', 'Cloud Drake (Unit) cannot go in Champion (it must be a Champion Unit).',
      'Champion: 2/1 — remove 1.', 'Main Deck: 40/39 — remove 1.'] then raise exception 'wrong type messages %', pg_temp.messages(v); end if;

  v := public.validate_deck_entries(pg_temp.deck(pg_temp.jayce() || ';sideboard|1|Otterpus'));
  if pg_temp.messages(v) <> array['Sideboard: 11/10 — remove 1.'] then raise exception 'sideboard %', pg_temp.messages(v); end if;

  v := public.validate_deck_entries(pg_temp.deck(replace(replace(pg_temp.jayce(), 'rune|6|Body Rune;', ''), 'rune|6|Mind Rune', 'rune|12|Mind Rune')));
  if pg_temp.messages(v) <> array['Runes must come from exactly 2 domains; found 1: Mind.'] then raise exception 'one domain %', pg_temp.messages(v); end if;

  v := public.validate_deck_entries(pg_temp.deck(replace(pg_temp.jayce(), 'rune|6|Body Rune', 'rune|6|Chaos Rune')));
  if pg_temp.messages(v) <> array['Runes must match the Legend''s domains (Body / Mind).'] then raise exception 'legend mismatch %', pg_temp.messages(v); end if;

  v := public.validate_deck_entries(pg_temp.deck(pg_temp.jayce() || ';maybe|40|Forgotten Monument') || '[{"card_id":"missing","quantity":2,"section":"maybe"}]');
  if not (v ->> 'valid')::boolean or (v -> 'sections' -> 'maybe' ->> 'count') <> '42' then raise exception 'maybeboard must be ignored %', v; end if;

  v := public.validate_deck_entries(pg_temp.deck(pg_temp.jayce()) || '[{"card_id":"missing","quantity":1,"section":"sideboard"}]');
  if (v -> 'issues' -> 0 ->> 'code') <> 'unknown_card' then raise exception 'unknown card %', v; end if;
end $$;

-- Saving, drafts, allocation and sharing as a pool member.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
set role authenticated;
create temporary table deck_ids as select public.create_deck((select pool_id from public.test_ctx), 'Jayce') as id;
do $$
declare v_deck uuid := (select id from deck_ids); v jsonb; v_token uuid; v_copy uuid;
begin
  -- Draft: incomplete lists are saved and flagged invalid.
  v := public.save_deck_list(v_deck, pg_temp.deck('legend|1|Jayce, Defender of Tomorrow;main|3|Cloud Drake'));
  if (v ->> 'valid')::boolean or (select is_valid from public.decks where id = v_deck) then raise exception 'draft must be invalid'; end if;
  if (select count(*) from public.deck_requests where deck_id = v_deck) <> 2 then raise exception 'draft not saved'; end if;

  v := public.save_deck_list(v_deck, pg_temp.deck(pg_temp.jayce() || ';maybe|2|Chaos Rune'));
  if not (v ->> 'valid')::boolean or not (select is_valid from public.decks where id = v_deck) then raise exception 'full deck should be valid %', v; end if;
  if (select quantity from public.deck_requests where deck_id = v_deck and section = 'sideboard' and card_name = 'Sabotage') <> 2 then raise exception 'sideboard row missing'; end if;
  if public.validate_deck(v_deck) <> v then raise exception 'validate_deck differs from save result'; end if;

  -- Row edits revalidate too.
  update public.deck_requests set quantity = 2 where deck_id = v_deck and section = 'main' and card_name = 'Cloud Drake';
  if (select is_valid from public.decks where id = v_deck) then raise exception 'row edit did not revalidate'; end if;
  update public.deck_requests set quantity = 3 where deck_id = v_deck and section = 'main' and card_name = 'Cloud Drake';

  -- Allocation counts main + sideboard (1 + 2 Sabotage = 3) but never the maybeboard.
  perform public.bulk_add_card_copies((select pool_id from public.test_ctx), pg_temp.deck('main|4|Sabotage;main|1|Chaos Rune') - 'section', 'add');
  for v_copy in select id from public.copies where card_name = 'Sabotage' and deck_id is null order by created_at limit 3 loop
    perform public.allocate_copy(v_copy, v_deck);
  end loop;
  begin
    perform public.allocate_copy((select id from public.copies where card_name = 'Sabotage' and deck_id is null limit 1), v_deck);
    raise exception 'over-allocation allowed';
  exception when others then if sqlerrm <> 'Requested quantity is already fully allocated' then raise; end if; end;
  begin
    perform public.allocate_copy((select id from public.copies where card_name = 'Chaos Rune' and deck_id is null limit 1), v_deck);
    raise exception 'maybeboard card allocated';
  exception when others then if sqlerrm <> 'Deck has not requested this card' then raise; end if; end;
  begin
    update public.deck_requests set section = 'maybe' where deck_id = v_deck and section = 'sideboard' and card_name = 'Sabotage';
    raise exception 'moving allocated copies to the maybeboard allowed';
  exception when others then if sqlerrm not like 'Requested quantity cannot be less%' then raise; end if; end;

  -- Saving a smaller list releases surplus allocated copies.
  perform public.save_deck_list(v_deck, pg_temp.deck(replace(pg_temp.jayce(), 'sideboard|2|Sabotage;', '')));
  if (select count(*) from public.copies where deck_id = v_deck and card_name = 'Sabotage') <> 1 then raise exception 'surplus copies not released'; end if;

  -- Computed/issued columns cannot be written directly through the API.
  begin
    update public.decks set share_token = gen_random_uuid() where id = v_deck;
    raise exception 'share_token written directly';
  exception when others then if sqlerrm <> 'Deck validation and sharing are managed by the server' then raise; end if; end;
  begin
    update public.decks set is_valid = not is_valid where id = v_deck;
    raise exception 'is_valid written directly';
  exception when others then if sqlerrm <> 'Deck validation and sharing are managed by the server' then raise; end if; end;
  update public.decks set name = 'Jayce' where id = v_deck;

  -- Sharing.
  v_token := public.set_deck_sharing(v_deck, true);
  if v_token is null or public.set_deck_sharing(v_deck, true) <> v_token then raise exception 'share token not stable'; end if;
  create temporary table share_token as select v_token as token;
end $$;
reset role;
grant select on share_token to anon;
set role anon;
do $$ begin
  if (public.get_shared_deck((select token from share_token)) ->> 'name') <> 'Jayce' then raise exception 'anon cannot read shared deck'; end if;
  if public.get_shared_deck(gen_random_uuid()) is not null then raise exception 'random token returned a deck'; end if;
  begin perform public.save_deck_list((select id from deck_ids), '[]'); raise exception 'anon saved a deck';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
set role authenticated;
do $$ begin
  if public.set_deck_sharing((select id from deck_ids), false) is not null then raise exception 'unshare failed'; end if;
  if public.get_shared_deck((select token from share_token)) is not null then raise exception 'unshared deck still readable'; end if;
end $$;
reset role;

-- Outsiders can neither read nor change the deck.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', false);
set role authenticated;
do $$ begin
  begin perform public.save_deck_list((select id from deck_ids), '[]'); raise exception 'outsider saved';
  exception when others then if sqlerrm <> 'Deck not found in an accessible pool' then raise; end if; end;
  begin perform public.validate_deck((select id from deck_ids)); raise exception 'outsider validated';
  exception when others then if sqlerrm <> 'Deck not found in an accessible pool' then raise; end if; end;
  if exists (select 1 from public.deck_requests where deck_id = (select id from deck_ids)) then raise exception 'outsider reads requests'; end if;
end $$;
reset role;
