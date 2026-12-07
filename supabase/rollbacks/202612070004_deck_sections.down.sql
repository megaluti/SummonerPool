-- Reverses 202612070004_deck_sections.sql. The original schema holds one
-- request per card and has no sections, so before the column is dropped:
--   * Maybeboard rows are removed (the Maybeboard is not part of a deck and
--     had no equivalent before), and
--   * the same card in several sections is merged into one row whose quantity
--     is the sum (capped at the old limit of 200).
-- Section placement is the only information lost; requested totals are kept.
drop trigger if exists deck_requests_revalidate on public.deck_requests;
drop trigger if exists deck_requests_quantity_guard on public.deck_requests;
delete from public.deck_requests where section = 'maybe';
with merged as (
  select deck_id, card_id, min(id::text)::uuid as keep_id, least(200, sum(quantity)) as total
  from public.deck_requests group by deck_id, card_id having count(*) > 1
)
update public.deck_requests r set quantity = m.total from merged m where r.id = m.keep_id;
delete from public.deck_requests r using (
  select deck_id, card_id, min(id::text)::uuid as keep_id from public.deck_requests group by deck_id, card_id having count(*) > 1
) m where r.deck_id = m.deck_id and r.card_id = m.card_id and r.id <> m.keep_id;

drop trigger if exists decks_protect_server_columns on public.decks;
drop function if exists public.protect_deck_server_columns();
drop function if exists public.get_shared_deck(uuid);
drop function if exists public.set_deck_sharing(uuid, boolean);
drop function if exists public.rename_deck(uuid, text);
drop function if exists public.save_deck_list(uuid, jsonb);
drop function if exists public.validate_deck(uuid);
drop function if exists public.deck_requests_revalidate();
drop function if exists public.refresh_deck_validation(uuid);
drop function if exists public.deck_entries(uuid);
drop function if exists public.validate_deck_entries(jsonb);

create or replace function public.prevent_request_below_allocated()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_allocated integer;
begin
  if new.quantity < old.quantity then
    select count(*) into v_allocated from public.copies
      where deck_id = old.deck_id and card_id = old.card_id;
    if new.quantity < v_allocated then
      raise exception 'Requested quantity cannot be less than the number of allocated copies (%).', v_allocated;
    end if;
  end if;
  return new;
end;
$$;
create trigger deck_requests_quantity_guard before update of quantity on public.deck_requests
for each row execute function public.prevent_request_below_allocated();

create or replace function public.allocate_copy(p_copy_id uuid, p_deck_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_copy public.copies%rowtype; v_pool_id uuid; v_card_id text; v_requested integer; v_allocated integer;
begin
  select * into v_copy from public.copies where id = p_copy_id for update;
  if not found or not public.is_pool_member(v_copy.pool_id) then raise exception 'Copy not found in an accessible pool'; end if;
  if v_copy.deck_id is not null then raise exception 'Copy is already allocated'; end if;
  select pool_id into v_pool_id from public.decks where id = p_deck_id and status = 'active';
  if not found or v_pool_id <> v_copy.pool_id then raise exception 'Active deck must belong to the same pool'; end if;
  select card_id, quantity into v_card_id, v_requested from public.deck_requests
    where deck_id = p_deck_id and card_id = v_copy.card_id for update;
  if not found then raise exception 'Deck has not requested this card'; end if;
  select count(*) into v_allocated from public.copies where deck_id = p_deck_id and card_id = v_copy.card_id;
  if v_allocated >= v_requested then raise exception 'Requested quantity is already fully allocated'; end if;
  update public.copies set deck_id = p_deck_id where id = p_copy_id;
end;
$$;

alter table public.decks drop column if exists updated_at, drop column if exists share_token,
  drop column if exists validation, drop column if exists is_valid;
drop index if exists public.deck_requests_deck_card_idx;
alter table public.deck_requests drop constraint if exists deck_requests_deck_card_section_key;
alter table public.deck_requests add constraint deck_requests_deck_id_card_id_key unique (deck_id, card_id);
alter table public.deck_requests drop column if exists section;
