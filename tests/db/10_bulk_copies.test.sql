-- bulk_add_card_copies: add, replace, validation, atomicity, access control.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
do $$
declare v_pool uuid := (select pool_id from public.test_ctx); v_result jsonb;
begin
  -- Entries derived from tests/fixtures/jayceDeck.txt (duplicates merged server-side too).
  v_result := public.bulk_add_card_copies(v_pool, '[{"card_id":"id-ven-032","quantity":2},{"card_id":"id-unl-040","quantity":3},{"card_id":"id-ven-032","quantity":1},{"card_id":"id-ogn-057","quantity":3}]', 'add');
  if v_result <> '{"added": 9, "removed": 0}'::jsonb then raise exception 'unexpected add result %', v_result; end if;
  if (select count(*) from public.copies where pool_id = v_pool and card_id = 'id-ven-032') <> 3 then raise exception 'catalyst should have 3 copies'; end if;
  if (select card_name from public.copies where card_id = 'id-unl-040' limit 1) <> 'Cloud Drake' then raise exception 'snapshot not taken from catalog'; end if;

  -- add again: sums
  perform public.bulk_add_card_copies(v_pool, '[{"card_id":"id-unl-040","quantity":1}]', 'add');
  if (select count(*) from public.copies where card_id = 'id-unl-040') <> 4 then raise exception 'add should sum'; end if;

  -- replace: sets exact quantity (up and down), other cards untouched
  v_result := public.bulk_add_card_copies(v_pool, '[{"card_id":"id-unl-040","quantity":2},{"card_id":"id-ogn-056","quantity":2}]', 'replace');
  if v_result <> '{"added": 2, "removed": 2}'::jsonb then raise exception 'unexpected replace result %', v_result; end if;
  if (select count(*) from public.copies where card_id = 'id-unl-040') <> 2 then raise exception 'replace should reduce'; end if;
  if (select count(*) from public.copies where card_id = 'id-ogn-057') <> 3 then raise exception 'unlisted card changed'; end if;
  if not exists (select 1 from public.audit_log where event_type = 'copy_removed') then raise exception 'removal not audited'; end if;

  -- unknown card: whole call fails, nothing applied
  begin
    perform public.bulk_add_card_copies(v_pool, '[{"card_id":"id-ogn-059","quantity":1},{"card_id":"nope","quantity":1}]', 'add');
    raise exception 'unknown card accepted';
  exception when others then
    if sqlerrm not like 'Unknown card%' then raise; end if;
  end;
  if exists (select 1 from public.copies where card_id = 'id-ogn-059') then raise exception 'partial import was committed'; end if;

  begin
    perform public.bulk_add_card_copies(v_pool, '[{"card_id":"id-ogn-059","quantity":0}]', 'add');
    raise exception 'zero quantity accepted';
  exception when others then if sqlerrm not like 'Each entry%' then raise; end if; end;
end $$;
reset role;

-- A copy allocated to a deck cannot be removed by replace; the call fails atomically.
insert into public.decks (id, pool_id, name, created_by) select '00000000-0000-0000-0000-00000000d001', pool_id, 'Holder deck', '00000000-0000-0000-0000-0000000000b1' from public.test_ctx;
update public.copies set deck_id = '00000000-0000-0000-0000-00000000d001' where card_id = 'id-ogn-057';
set role authenticated;
do $$ begin
  perform public.bulk_add_card_copies((select pool_id from public.test_ctx), '[{"card_id":"id-unl-040","quantity":5},{"card_id":"id-ogn-057","quantity":0}]', 'replace');
  raise exception 'allocated copies were removed';
exception when others then
  if sqlerrm not like 'Cannot reduce%' then raise; end if;
end $$;
do $$ begin if (select count(*) from public.copies where card_id = 'id-unl-040') <> 2 then raise exception 'failed replace was not rolled back'; end if; end $$;
reset role;
update public.copies set deck_id = null where card_id = 'id-ogn-057';
delete from public.decks where id = '00000000-0000-0000-0000-00000000d001';

-- Outsiders cannot import into the pool.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', false);
set role authenticated;
do $$ begin
  perform public.bulk_add_card_copies((select pool_id from public.test_ctx), '[{"card_id":"id-unl-040","quantity":1}]', 'add');
  raise exception 'outsider imported cards';
exception when others then if sqlerrm <> 'Pool membership required' then raise; end if;
end $$;
reset role;
