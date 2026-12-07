-- Runs right after the original migration: a deck in the old one-row-per-card shape.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'legacy@example.com', '{"display_name":"Legacy"}');
insert into public.pools (id, name, created_by) values ('00000000-0000-0000-0000-0000000000c2', 'Legacy pool', '00000000-0000-0000-0000-0000000000c1');
insert into public.pool_members (pool_id, user_id, role) values ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'admin');
insert into public.decks (id, pool_id, name, created_by) values ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000c2', 'Legacy deck', '00000000-0000-0000-0000-0000000000c1');
insert into public.deck_requests (pool_id, deck_id, card_id, card_name, quantity) values
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3', 'riftcodex-legacy-1', 'Legacy Card', 3),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3', 'riftcodex-legacy-2', 'Other Card', 2);
