insert into public.cards (id, code, name, type, supertype, domains) values ('t-1', 'OGN-001', 'Test Unit', 'Unit', 'Champion', '{Fury}');
do $$ begin
  if not public.card_fits_section('Unit', 'Champion', 'champion') then raise exception 'champion should fit'; end if;
  if public.card_fits_section('Battlefield', '', 'main') then raise exception 'battlefield must not fit main'; end if;
end $$;
-- Browsers can read but not write the catalog.
set role anon;
do $$ begin
  if (select count(*) from public.cards) <> 1 then raise exception 'anon cannot read cards'; end if;
  begin
    insert into public.cards (id, code, name) values ('t-2', 'OGN-002', 'Nope');
    raise exception 'anon inserted a card';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
delete from public.cards where id = 't-1';
