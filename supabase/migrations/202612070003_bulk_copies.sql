-- Bulk card registration. One call is one transaction: either every listed
-- card is applied or nothing is. Cards are resolved against public.cards on
-- the server, so a client cannot register arbitrary card data.
--   p_entries: [{"card_id": "...", "quantity": 3}, ...]
--   p_mode:    'add'     - register `quantity` more copies owned by the caller
--              'replace' - make the caller own exactly `quantity` copies of each
--                          listed card in this pool (other cards are untouched).
--                          Surplus copies are removed only when they are held by
--                          the caller, not allocated to a deck and have no loan
--                          history; otherwise the whole call fails.
create or replace function public.bulk_add_card_copies(p_pool_id uuid, p_entries jsonb, p_mode text default 'add')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry record;
  v_current integer;
  v_removable integer;
  v_added integer := 0;
  v_removed integer := 0;
  v_rows integer;
  v_total integer;
begin
  if auth.uid() is null or not public.is_pool_member(p_pool_id) then raise exception 'Pool membership required'; end if;
  if p_mode not in ('add', 'replace') then raise exception 'Mode must be add or replace'; end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then raise exception 'Provide at least one card'; end if;
  if jsonb_array_length(p_entries) > 500 then raise exception 'At most 500 different cards per import'; end if;

  create temporary table if not exists pg_temp.bulk_entries (card_id text primary key, quantity integer not null) on commit drop;
  truncate pg_temp.bulk_entries;
  insert into pg_temp.bulk_entries (card_id, quantity)
    select e ->> 'card_id', sum((e ->> 'quantity')::integer)
    from jsonb_array_elements(p_entries) e
    group by e ->> 'card_id';
  if exists (select 1 from pg_temp.bulk_entries where card_id is null or quantity is null or quantity < (case when p_mode = 'replace' then 0 else 1 end) or quantity > 999) then
    raise exception 'Each entry needs a card_id and a quantity from 1 to 999';
  end if;
  if exists (select 1 from pg_temp.bulk_entries b where not exists (select 1 from public.cards c where c.id = b.card_id)) then
    raise exception 'Unknown card: %', (select b.card_id from pg_temp.bulk_entries b where not exists (select 1 from public.cards c where c.id = b.card_id) limit 1);
  end if;
  select sum(quantity) into v_total from pg_temp.bulk_entries;
  if v_total > 3000 then raise exception 'At most 3000 copies per import'; end if;

  for v_entry in select b.card_id, b.quantity, c.name, c.set_id, c.image_url, c.collector_number, c.rarity
                 from pg_temp.bulk_entries b join public.cards c on c.id = b.card_id order by c.name loop
    v_current := 0;
    if p_mode = 'replace' then
      -- Serialize concurrent replaces of the same card for this owner.
      perform 1 from public.copies where pool_id = p_pool_id and card_id = v_entry.card_id and owner_id = auth.uid() for update;
      select count(*) into v_current from public.copies where pool_id = p_pool_id and card_id = v_entry.card_id and owner_id = auth.uid();
    end if;
    if v_entry.quantity > v_current then
      insert into public.copies (pool_id, card_id, card_name, set_id, image_url, collector_number, rarity, owner_id, holder_id)
      select p_pool_id, v_entry.card_id, v_entry.name, v_entry.set_id, v_entry.image_url, v_entry.collector_number, v_entry.rarity, auth.uid(), auth.uid()
      from generate_series(1, v_entry.quantity - v_current);
      get diagnostics v_rows = row_count;
      v_added := v_added + v_rows;
    elsif v_entry.quantity < v_current then
      select count(*) into v_removable from public.copies c
        where c.pool_id = p_pool_id and c.card_id = v_entry.card_id and c.owner_id = auth.uid()
          and c.holder_id = auth.uid() and c.deck_id is null
          and not exists (select 1 from public.loan_requests l where l.copy_id = c.id);
      if v_removable < v_current - v_entry.quantity then
        raise exception 'Cannot reduce "%" to %: only % of your % copies are free to remove (others are lent out, allocated to a deck or have loan history)',
          v_entry.name, v_entry.quantity, v_removable, v_current;
      end if;
      with doomed as (
        select c.id from public.copies c
        where c.pool_id = p_pool_id and c.card_id = v_entry.card_id and c.owner_id = auth.uid()
          and c.holder_id = auth.uid() and c.deck_id is null
          and not exists (select 1 from public.loan_requests l where l.copy_id = c.id)
        order by c.created_at desc
        limit v_current - v_entry.quantity
      ), deleted as (
        delete from public.copies c using doomed where c.id = doomed.id returning c.id, c.pool_id, c.card_name
      )
      insert into public.audit_log (pool_id, actor_id, copy_id, event_type, details)
        select pool_id, auth.uid(), id, 'copy_removed', jsonb_build_object('card_name', card_name) from deleted;
      get diagnostics v_rows = row_count;
      v_removed := v_removed + v_rows;
    end if;
  end loop;
  return jsonb_build_object('added', v_added, 'removed', v_removed);
end;
$$;

revoke all on function public.bulk_add_card_copies(uuid, jsonb, text) from public, anon;
grant execute on function public.bulk_add_card_copies(uuid, jsonb, text) to authenticated;
