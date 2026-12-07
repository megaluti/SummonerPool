-- Want list: members manage their own rows, everyone in the pool reads all rows,
-- outsiders see and change nothing.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
do $$
declare v_pool uuid := (select pool_id from public.test_ctx);
begin
  insert into public.want_list_items (pool_id, card_id, quantity, note) values (v_pool, 'id-unl-040', 2, 'foil if possible');
  if public.bulk_upsert_want_items(v_pool, '[{"card_id":"id-unl-040","quantity":1},{"card_id":"id-ogn-057","quantity":2},{"card_id":"id-ogn-057","quantity":1}]', 'add') <> 2 then raise exception 'bulk count'; end if;
  if (select quantity from public.want_list_items where card_id = 'id-unl-040') <> 3 then raise exception 'add should sum'; end if;
  if (select quantity from public.want_list_items where card_id = 'id-ogn-057') <> 3 then raise exception 'duplicates should merge'; end if;
  perform public.bulk_upsert_want_items(v_pool, '[{"card_id":"id-unl-040","quantity":1}]', 'replace');
  if (select quantity from public.want_list_items where card_id = 'id-unl-040') <> 1 then raise exception 'replace should set'; end if;
  if (select note from public.want_list_items where card_id = 'id-unl-040') <> 'foil if possible' then raise exception 'note lost'; end if;
  begin perform public.bulk_upsert_want_items(v_pool, '[{"card_id":"nope","quantity":1}]', 'add'); raise exception 'unknown card accepted';
  exception when others then if sqlerrm not like 'Unknown card%' then raise; end if; end;
  begin insert into public.want_list_items (pool_id, user_id, card_id) values (v_pool, '00000000-0000-0000-0000-0000000000b2', 'id-ven-071'); raise exception 'inserted for another user';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
set role authenticated;
do $$
declare v_rows integer;
begin
  insert into public.want_list_items (pool_id, card_id) select pool_id, 'id-unl-040' from public.test_ctx;
  if (select count(*) from public.want_list_items) <> 3 then raise exception 'member should see every row in the pool'; end if;
  update public.want_list_items set quantity = 50 where user_id = '00000000-0000-0000-0000-0000000000b1';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'member edited someone else''s row'; end if;
  delete from public.want_list_items where user_id = '00000000-0000-0000-0000-0000000000b1';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then raise exception 'member deleted someone else''s row'; end if;
  update public.want_list_items set quantity = 4, note = 'trade?' where user_id = '00000000-0000-0000-0000-0000000000b2';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then raise exception 'member could not edit own row'; end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', false);
set role authenticated;
do $$ begin
  if exists (select 1 from public.want_list_items) then raise exception 'outsider reads the want list'; end if;
  begin insert into public.want_list_items (pool_id, card_id) select pool_id, 'id-unl-040' from public.test_ctx; raise exception 'outsider inserted';
  exception when insufficient_privilege then null; end;
  begin perform public.bulk_upsert_want_items((select pool_id from public.test_ctx), '[{"card_id":"id-unl-040","quantity":1}]', 'add'); raise exception 'outsider bulk insert';
  exception when others then if sqlerrm <> 'Pool membership required' then raise; end if; end;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.want_list_items; raise exception 'anon can query want list';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
