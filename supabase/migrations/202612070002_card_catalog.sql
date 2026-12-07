-- Card catalog mirrored from Riftcodex (scripts/sync-cards.ts). Deck rules,
-- bulk imports and the want list resolve and validate cards against it on the
-- server. Public game data: readable by everyone, writable only by the service
-- role used by the sync script.
create table public.cards (
  id text primary key,
  code text not null check (code ~ '^[A-Z0-9]{2,5}-[0-9]{3,4}[A-Z]?$'),
  name text not null check (length(btrim(name)) > 0),
  set_id text not null default '',
  set_label text not null default '',
  collector_number integer,
  variant text not null default '',
  type text not null default '',
  supertype text not null default '',
  rarity text not null default '',
  domains text[] not null default '{}',
  energy integer,
  might integer,
  power integer,
  keywords text[] not null default '{}',
  image_url text not null default '',
  text_plain text not null default '',
  synced_at timestamptz not null default now()
);
create index cards_code_idx on public.cards(code);
create index cards_lower_name_idx on public.cards(lower(name));
create index cards_set_idx on public.cards(set_id);

alter table public.cards enable row level security;
create policy cards_select_all on public.cards for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.cards from anon, authenticated;
grant select on public.cards to anon, authenticated;

-- True when a card may be placed in a deck section; mirrors
-- src/lib/deckRules.ts (sectionAccepts).
create or replace function public.card_fits_section(p_type text, p_supertype text, p_section text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_section
    when 'legend' then p_type = 'Legend'
    when 'champion' then p_type = 'Unit' and p_supertype ~* 'champion'
    when 'battlefield' then p_type = 'Battlefield'
    when 'rune' then p_type = 'Rune'
    when 'main' then p_type in ('Unit', 'Spell', 'Gear')
    when 'sideboard' then p_type in ('Unit', 'Spell', 'Gear')
    when 'maybe' then true
    else false
  end;
$$;
