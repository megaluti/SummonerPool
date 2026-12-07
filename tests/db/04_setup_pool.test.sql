-- Shared fixtures for the following test files: three users, one pool with
-- an admin (b1) and a member (b2); b3 is an outsider.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000b1', 'owner@example.com', '{"display_name":"Owner"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'member@example.com', '{"display_name":"Member"}'),
  ('00000000-0000-0000-0000-0000000000b3', 'outsider@example.com', '{"display_name":"Outsider"}');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
set role authenticated;
create temporary table ids as select public.create_pool('Test pool') as pool_id;
reset role;
-- keep the pool id somewhere every later session can read it
create table public.test_ctx as select pool_id from ids;
insert into public.pool_members (pool_id, user_id, role) select pool_id, '00000000-0000-0000-0000-0000000000b2', 'member' from public.test_ctx;
