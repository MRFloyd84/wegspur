-- WEGSPUR – Reise-Kategorien (nur nötig, wenn schema.sql vor dieser Version ausgeführt wurde)
alter table public.trips add column if not exists category text;
