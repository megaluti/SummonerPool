-- Deck sections (Legend, Champion, Main Deck, Battlefields, Runes, Sideboard,
-- Maybeboard), server-side deck validation, atomic list saves and public
-- read-only sharing. Existing deck requests become Main Deck entries.

alter table public.deck_requests
  add column section text not null default 'main'
  check (section in ('legend', 'champion', 'main', 'battlefield', 'rune', 'sideboard', 'maybe'));
alter table public.deck_requests drop constraint deck_requests_deck_id_card_id_key;
alter table public.deck_requests add constraint deck_requests_deck_card_section_key unique (deck_id, card_id, section);
create index deck_requests_deck_card_idx on public.deck_requests(deck_id, card_id);

alter table public.decks
  add column is_valid boolean not null default false,
  add column validation jsonb not null default '{}'::jsonb,
  add column share_token uuid unique,
  add column updated_at timestamptz not null default now();

-- is_valid, validation and share_token are computed or issued by the
-- functions below (which run as the table owner). Direct writes through the
-- API, allowed for other columns by decks_update_member, cannot set them.
create or replace function public.protect_deck_server_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.is_valid := false; new.validation := '{}'::jsonb; new.share_token := null;
    elsif new.is_valid is distinct from old.is_valid or new.validation is distinct from old.validation
       or new.share_token is distinct from old.share_token then
      raise exception 'Deck validation and sharing are managed by the server';
    end if;
  end if;
  return new;
end;
$$;
create trigger decks_protect_server_columns before insert or update on public.decks
for each row execute function public.protect_deck_server_columns();

-- ---------------------------------------------------------------------------
-- Validation. Mirrors src/lib/deckRules.ts (same codes, messages and order).
create or replace function public.validate_deck_entries(p_entries jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_issues jsonb := '[]'::jsonb;
  v_sections jsonb := '{}'::jsonb;
  v_entry record;
  v_rule record;
  v_count integer;
  v_rune_domains text[];
  v_legend_domains text[] := '{}';
  v_titles constant jsonb := '{"legend":"Legend","champion":"Champion","main":"Main Deck","battlefield":"Battlefields","rune":"Runes","sideboard":"Sideboard","maybe":"Maybeboard"}';
begin
  -- Card-level checks, in entry order.
  for v_entry in
    select e.ord, e.card_id, e.section, e.quantity, c.id as known, c.name, c.type, c.supertype, c.domains
    from (
      select x.ord, x.value ->> 'card_id' as card_id, x.value ->> 'section' as section, (x.value ->> 'quantity')::integer as quantity
      from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) with ordinality as x(value, ord)
    ) e
    left join public.cards c on c.id = e.card_id
    where e.quantity > 0 and e.section <> 'maybe'
    order by e.ord
  loop
    if v_entry.known is null then
      v_issues := v_issues || jsonb_build_object('code', 'unknown_card', 'section', v_entry.section, 'cardId', v_entry.card_id,
        'message', format('Unknown card %s is not in the catalog.', v_entry.card_id));
    elsif not public.card_fits_section(v_entry.type, v_entry.supertype, v_entry.section) then
      v_issues := v_issues || jsonb_build_object('code', 'wrong_type', 'section', v_entry.section, 'cardId', v_entry.card_id,
        'message', format('%s (%s) cannot go in %s%s.', v_entry.name, coalesce(nullif(v_entry.type, ''), 'unknown type'),
          v_titles ->> v_entry.section, case when v_entry.section = 'champion' then ' (it must be a Champion Unit)' else '' end));
    elsif v_entry.section = 'legend' then
      v_legend_domains := coalesce(v_entry.domains, '{}');
    end if;
  end loop;

  -- Section sizes.
  for v_rule in
    select * from (values ('legend', 1, 1, 1), ('champion', 1, 1, 2), ('main', 39, 39, 3), ('battlefield', 3, 3, 4),
                          ('rune', 12, 12, 5), ('sideboard', 0, 10, 6)) as r(section, min_count, max_count, ord)
    order by ord
  loop
    select coalesce(sum((x ->> 'quantity')::integer), 0) into v_count
      from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) x
      where x ->> 'section' = v_rule.section and (x ->> 'quantity')::integer > 0;
    v_sections := v_sections || jsonb_build_object(v_rule.section, jsonb_build_object('count', v_count, 'min', v_rule.min_count, 'max', v_rule.max_count,
      'ok', v_count between v_rule.min_count and v_rule.max_count));
    if v_count > v_rule.max_count then
      v_issues := v_issues || jsonb_build_object('code', 'section_count', 'section', v_rule.section, 'cardId', null,
        'message', format('%s: %s/%s — remove %s.', v_titles ->> v_rule.section, v_count, v_rule.max_count, v_count - v_rule.max_count));
    elsif v_count < v_rule.min_count then
      v_issues := v_issues || jsonb_build_object('code', 'section_count', 'section', v_rule.section, 'cardId', null,
        'message', format('%s: %s/%s — add %s.', v_titles ->> v_rule.section, v_count, v_rule.max_count, v_rule.min_count - v_count));
    end if;
  end loop;
  select coalesce(sum((x ->> 'quantity')::integer), 0) into v_count
    from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) x where x ->> 'section' = 'maybe' and (x ->> 'quantity')::integer > 0;
  v_sections := v_sections || jsonb_build_object('maybe', jsonb_build_object('count', v_count, 'min', 0, 'max', null, 'ok', true));

  -- Rune domains: exactly two, and the Legend's.
  if ((v_sections -> 'rune' ->> 'count')::integer) > 0 then
    select coalesce(array_agg(distinct d order by d), '{}') into v_rune_domains
      from jsonb_array_elements(p_entries) x
      join public.cards c on c.id = x ->> 'card_id' and c.type = 'Rune'
      cross join lateral unnest(c.domains) d
      where x ->> 'section' = 'rune' and (x ->> 'quantity')::integer > 0;
    if cardinality(v_rune_domains) <> 2 then
      v_issues := v_issues || jsonb_build_object('code', 'rune_domains', 'section', 'rune', 'cardId', null,
        'message', format('Runes must come from exactly 2 domains; found %s%s.', cardinality(v_rune_domains),
          case when cardinality(v_rune_domains) > 0 then ': ' || array_to_string(v_rune_domains, ', ') else '' end));
    end if;
    if cardinality(v_legend_domains) > 0 and not (v_rune_domains <@ v_legend_domains) then
      v_issues := v_issues || jsonb_build_object('code', 'rune_legend_mismatch', 'section', 'rune', 'cardId', null,
        'message', format('Runes must match the Legend''s domains (%s).',
          (select string_agg(d, ' / ' order by d) from (select distinct unnest(v_legend_domains) d) s)));
    end if;
  end if;

  return jsonb_build_object('valid', jsonb_array_length(v_issues) = 0, 'sections', v_sections, 'issues', v_issues);
end;
$$;

create or replace function public.deck_entries(p_deck_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('card_id', card_id, 'section', section, 'quantity', quantity) order by section, card_name), '[]'::jsonb)
  from public.deck_requests where deck_id = p_deck_id;
$$;

create or replace function public.refresh_deck_validation(p_deck_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  v_result := public.validate_deck_entries(public.deck_entries(p_deck_id));
  update public.decks set is_valid = (v_result ->> 'valid')::boolean, validation = v_result, updated_at = now() where id = p_deck_id;
  return v_result;
end;
$$;

create or replace function public.validate_deck(p_deck_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_pool uuid;
begin
  select pool_id into v_pool from public.decks where id = p_deck_id;
  if not found or not public.is_pool_member(v_pool) then raise exception 'Deck not found in an accessible pool'; end if;
  return public.validate_deck_entries(public.deck_entries(p_deck_id));
end;
$$;

-- Keep decks.is_valid current when requests are edited row by row.
create or replace function public.deck_requests_revalidate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('app.deck_bulk_save', true), '') <> 'on' then
    perform public.refresh_deck_validation(coalesce(new.deck_id, old.deck_id));
  end if;
  return null;
end;
$$;
create trigger deck_requests_revalidate after insert or update or delete on public.deck_requests
for each row execute function public.deck_requests_revalidate();

-- ---------------------------------------------------------------------------
-- Physical allocation counts every section except the Maybeboard.
create or replace function public.prevent_request_below_allocated()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_allocated integer; v_total integer;
begin
  if new.quantity < old.quantity or new.section is distinct from old.section then
    select count(*) into v_allocated from public.copies where deck_id = old.deck_id and card_id = old.card_id;
    select coalesce(sum(quantity), 0) into v_total from public.deck_requests
      where deck_id = old.deck_id and card_id = old.card_id and id <> old.id and section <> 'maybe';
    if new.section <> 'maybe' then v_total := v_total + new.quantity; end if;
    if v_total < v_allocated then
      raise exception 'Requested quantity cannot be less than the number of allocated copies (%).', v_allocated;
    end if;
  end if;
  return new;
end;
$$;
drop trigger deck_requests_quantity_guard on public.deck_requests;
create trigger deck_requests_quantity_guard before update of quantity, section on public.deck_requests
for each row execute function public.prevent_request_below_allocated();

create or replace function public.allocate_copy(p_copy_id uuid, p_deck_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_copy public.copies%rowtype; v_pool_id uuid; v_requested integer; v_allocated integer;
begin
  select * into v_copy from public.copies where id = p_copy_id for update;
  if not found or not public.is_pool_member(v_copy.pool_id) then raise exception 'Copy not found in an accessible pool'; end if;
  if v_copy.deck_id is not null then raise exception 'Copy is already allocated'; end if;
  select pool_id into v_pool_id from public.decks where id = p_deck_id and status = 'active';
  if not found or v_pool_id <> v_copy.pool_id then raise exception 'Active deck must belong to the same pool'; end if;
  perform 1 from public.deck_requests where deck_id = p_deck_id and card_id = v_copy.card_id for update;
  select coalesce(sum(quantity), 0) into v_requested from public.deck_requests
    where deck_id = p_deck_id and card_id = v_copy.card_id and section <> 'maybe';
  if v_requested = 0 then raise exception 'Deck has not requested this card'; end if;
  select count(*) into v_allocated from public.copies where deck_id = p_deck_id and card_id = v_copy.card_id;
  if v_allocated >= v_requested then raise exception 'Requested quantity is already fully allocated'; end if;
  update public.copies set deck_id = p_deck_id where id = p_copy_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Replace a deck's whole list in one transaction (editor save and import).
-- Drafts are allowed: the list is saved even when invalid, and the returned
-- validation says what is missing. Copies allocated beyond the new requested
-- quantity are released back to the pool.
create or replace function public.save_deck_list(p_deck_id uuid, p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_deck public.decks%rowtype; v_bad text;
begin
  select * into v_deck from public.decks where id = p_deck_id for update;
  if not found or not public.is_pool_member(v_deck.pool_id) then raise exception 'Deck not found in an accessible pool'; end if;
  if v_deck.status <> 'active' then raise exception 'Archived decks cannot be edited'; end if;
  if jsonb_typeof(coalesce(p_entries, '[]'::jsonb)) <> 'array' then raise exception 'Entries must be an array'; end if;
  if jsonb_array_length(coalesce(p_entries, '[]'::jsonb)) > 400 then raise exception 'Too many entries'; end if;

  create temporary table if not exists pg_temp.deck_save (card_id text, section text, quantity integer) on commit drop;
  truncate pg_temp.deck_save;
  insert into pg_temp.deck_save
    select x ->> 'card_id', x ->> 'section', sum((x ->> 'quantity')::integer)
    from jsonb_array_elements(coalesce(p_entries, '[]'::jsonb)) x
    group by 1, 2;
  if exists (select 1 from pg_temp.deck_save where quantity is null or quantity < 1 or quantity > 200) then
    raise exception 'Quantities must be between 1 and 200';
  end if;
  if exists (select 1 from pg_temp.deck_save where section is null or section not in ('legend', 'champion', 'main', 'battlefield', 'rune', 'sideboard', 'maybe')) then
    raise exception 'Unknown deck section';
  end if;
  select s.card_id into v_bad from pg_temp.deck_save s where not exists (select 1 from public.cards c where c.id = s.card_id) limit 1;
  if v_bad is not null then raise exception 'Unknown card: %', v_bad; end if;

  -- Release allocated copies beyond the new totals (Maybeboard needs no copies).
  update public.copies c set deck_id = null
  where c.id in (
    select a.id from (
      select cp.id, cp.card_id, row_number() over (partition by cp.card_id order by cp.created_at desc) as rn
      from public.copies cp where cp.deck_id = p_deck_id
    ) a
    where a.rn > coalesce((select sum(s.quantity) from pg_temp.deck_save s where s.card_id = a.card_id and s.section <> 'maybe'), 0)
  );

  perform set_config('app.deck_bulk_save', 'on', true);
  delete from public.deck_requests where deck_id = p_deck_id;
  insert into public.deck_requests (pool_id, deck_id, card_id, card_name, quantity, section)
    select v_deck.pool_id, p_deck_id, s.card_id, c.name, s.quantity, s.section
    from pg_temp.deck_save s join public.cards c on c.id = s.card_id;
  perform set_config('app.deck_bulk_save', 'off', true);
  return public.refresh_deck_validation(p_deck_id);
end;
$$;

create or replace function public.rename_deck(p_deck_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_pool uuid;
begin
  select pool_id into v_pool from public.decks where id = p_deck_id;
  if not found or not public.is_pool_member(v_pool) then raise exception 'Deck not found in an accessible pool'; end if;
  if length(btrim(p_name)) not between 1 and 100 then raise exception 'Deck name must be 1–100 characters'; end if;
  update public.decks set name = btrim(p_name), updated_at = now() where id = p_deck_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public read-only sharing through an unguessable token.
create or replace function public.set_deck_sharing(p_deck_id uuid, p_enabled boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_pool uuid; v_token uuid;
begin
  select pool_id, share_token into v_pool, v_token from public.decks where id = p_deck_id for update;
  if not found or not public.is_pool_member(v_pool) then raise exception 'Deck not found in an accessible pool'; end if;
  if p_enabled then
    v_token := coalesce(v_token, gen_random_uuid());
  else
    v_token := null;
  end if;
  update public.decks set share_token = v_token where id = p_deck_id;
  return v_token;
end;
$$;

create or replace function public.get_shared_deck(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', d.name, 'updated_at', d.updated_at, 'entries', public.deck_entries(d.id),
    'validation', public.validate_deck_entries(public.deck_entries(d.id)))
  from public.decks d
  where p_token is not null and d.share_token = p_token and d.status = 'active';
$$;

-- Existing decks get their validation computed once.
do $$ declare v_id uuid; begin
  for v_id in select id from public.decks loop perform public.refresh_deck_validation(v_id); end loop;
end $$;

revoke all on function public.protect_deck_server_columns() from public, anon, authenticated;
revoke all on function public.validate_deck_entries(jsonb) from public, anon;
revoke all on function public.deck_entries(uuid) from public, anon, authenticated;
revoke all on function public.refresh_deck_validation(uuid) from public, anon, authenticated;
revoke all on function public.deck_requests_revalidate() from public, anon, authenticated;
revoke all on function public.validate_deck(uuid) from public, anon;
revoke all on function public.save_deck_list(uuid, jsonb) from public, anon;
revoke all on function public.rename_deck(uuid, text) from public, anon;
revoke all on function public.set_deck_sharing(uuid, boolean) from public, anon;
revoke all on function public.get_shared_deck(uuid) from public;
grant execute on function public.validate_deck_entries(jsonb), public.validate_deck(uuid), public.save_deck_list(uuid, jsonb),
  public.rename_deck(uuid, text), public.set_deck_sharing(uuid, boolean) to authenticated;
grant execute on function public.get_shared_deck(uuid) to anon, authenticated;
