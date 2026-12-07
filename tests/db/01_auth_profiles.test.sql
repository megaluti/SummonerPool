-- Profiles created through Google sign-in pick up the Google name.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'google@example.com', '{"full_name":"Gina Google","iss":"https://accounts.google.com"}'),
  ('00000000-0000-0000-0000-0000000000a2', 'form@example.com', '{"display_name":"Form Name","full_name":"Ignored"}');
do $$ begin
  if (select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1') <> 'Gina Google' then raise exception 'google name not synced'; end if;
  if (select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a2') <> 'Form Name' then raise exception 'display_name should win'; end if;
end $$;
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2');
-- Linking Google later must not overwrite a chosen display name.
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a3', 'link@example.com', '{"display_name":"Chosen"}');
update auth.users set raw_user_meta_data = '{"full_name":"From Google"}' where id = '00000000-0000-0000-0000-0000000000a3';
do $$ begin
  if (select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a3') <> 'Chosen' then raise exception 'linked identity overwrote display name'; end if;
end $$;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a3';
