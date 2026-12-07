-- Pool want list: each member lists cards they are looking for. Every pool
-- member can read the whole list; members add, edit and remove only their own
-- rows. Non-members see nothing (RLS).
create table public.want_list_items (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  card_id text not null references public.cards(id),
  quantity integer not null default 1 check (quantity between 1 and 99),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (pool_id, user_id, card_id),
  foreign key (pool_id, user_id) references public.pool_members(pool_id, user_id) on delete cascade
);
create index want_list_items_pool_card_idx on public.want_list_items(pool_id, card_id);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger want_list_items_touch before update on public.want_list_items
for each row execute function public.touch_updated_at();

alter table public.want_list_items enable row level security;
create policy wants_select_member on public.want_list_items for select to authenticated
  using (public.is_pool_member(pool_id));
create policy wants_insert_own on public.want_list_items for insert to authenticated
  with check (user_id = auth.uid() and public.is_pool_member(pool_id));
create policy wants_update_own on public.want_list_items for update to authenticated
  using (user_id = auth.uid() and public.is_pool_member(pool_id))
  with check (user_id = auth.uid() and public.is_pool_member(pool_id));
create policy wants_delete_own on public.want_list_items for delete to authenticated
  using (user_id = auth.uid() and public.is_pool_member(pool_id));
revoke all on public.want_list_items from anon;
grant select, insert, update, delete on public.want_list_items to authenticated;

-- Bulk add from a flat list in one transaction.
--   p_mode 'add' adds to the caller's existing quantities (capped at 99);
--   'replace' sets them. Cards not in the list are left alone.
create or replace function public.bulk_upsert_want_items(p_pool_id uuid, p_entries jsonb, p_mode text default 'add')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer; v_bad text;
begin
  if auth.uid() is null or not public.is_pool_member(p_pool_id) then raise exception 'Pool membership required'; end if;
  if p_mode not in ('add', 'replace') then raise exception 'Mode must be add or replace'; end if;
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then raise exception 'Provide at least one card'; end if;
  if jsonb_array_length(p_entries) > 500 then raise exception 'At most 500 different cards per import'; end if;
  if exists (select 1 from jsonb_array_elements(p_entries) e
             where nullif(e ->> 'card_id', '') is null or (e ->> 'quantity') is null or (e ->> 'quantity')::integer not between 1 and 999) then
    raise exception 'Each entry needs a card_id and a quantity from 1 to 999';
  end if;
  select e ->> 'card_id' into v_bad from jsonb_array_elements(p_entries) e
    where not exists (select 1 from public.cards c where c.id = e ->> 'card_id') limit 1;
  if v_bad is not null then raise exception 'Unknown card: %', v_bad; end if;

  insert into public.want_list_items as w (pool_id, user_id, card_id, quantity)
    select p_pool_id, auth.uid(), e ->> 'card_id', least(99, sum((e ->> 'quantity')::integer))
    from jsonb_array_elements(p_entries) e group by e ->> 'card_id'
  on conflict (pool_id, user_id, card_id) do update
    set quantity = case when p_mode = 'add' then least(99, w.quantity + excluded.quantity) else excluded.quantity end;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.bulk_upsert_want_items(uuid, jsonb, text) from public, anon;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.bulk_upsert_want_items(uuid, jsonb, text) to authenticated;
