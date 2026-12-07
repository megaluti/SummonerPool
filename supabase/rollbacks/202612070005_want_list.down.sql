-- Removes the want list (its rows are dropped with the table).
drop function if exists public.bulk_upsert_want_items(uuid, jsonb, text);
drop table if exists public.want_list_items;
drop function if exists public.touch_updated_at();
