-- =====================================================================
--  WEGSPUR – Datenbank-Schema für Supabase
--  Einmal komplett im Supabase-Dashboard unter "SQL Editor" ausführen.
--
--  Sicherheitsmodell "Familie & Freunde":
--    * Öffentliche Registrierung ist im Dashboard AUS.
--    * Wer eingeladen wurde (Authentication → Users → Invite), ist Mitglied
--      des Kreises und darf alle Reisen mit Sichtbarkeit 'kreis' sehen.
--    * Reisen mit Sichtbarkeit 'privat' sieht nur der Besitzer.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
--  Profile (1:1 zu auth.users)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null default 'Neues Mitglied',
  avatar_path   text,
  bio           text,
  created_at    timestamptz not null default now()
);

-- Profil automatisch anlegen, sobald ein User existiert
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(split_part(new.email, '@', 1), 'Neues Mitglied'))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
--  Reisen
-- ---------------------------------------------------------------------
create table if not exists public.trips (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  title        text not null,
  category     text,
  description  text,
  start_date   date,
  end_date     date,
  visibility   text not null default 'kreis' check (visibility in ('privat','kreis')),
  cover_path   text,
  created_at   timestamptz not null default now()
);
create index if not exists trips_owner_idx on public.trips(owner_id);

-- ---------------------------------------------------------------------
--  Footprints (Beiträge mit Ort)
-- ---------------------------------------------------------------------
create table if not exists public.footprints (
  id            uuid primary key default gen_random_uuid(),
  trip_id       uuid not null references public.trips(id) on delete cascade,
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  title         text not null,
  body          text,
  lat           double precision,
  lng           double precision,
  place_name    text,
  country_code  text,
  taken_at      timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index if not exists footprints_trip_idx  on public.footprints(trip_id, taken_at);
create index if not exists footprints_taken_idx on public.footprints(taken_at desc);

create table if not exists public.footprint_photos (
  id            uuid primary key default gen_random_uuid(),
  footprint_id  uuid not null references public.footprints(id) on delete cascade,
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  path          text not null,
  sort          int  not null default 0
);
create index if not exists photos_fp_idx on public.footprint_photos(footprint_id, sort);

-- ---------------------------------------------------------------------
--  GPS-Track
-- ---------------------------------------------------------------------
create table if not exists public.track_points (
  id           bigint generated always as identity primary key,
  trip_id      uuid not null references public.trips(id) on delete cascade,
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  lat          double precision not null,
  lng          double precision not null,
  accuracy     real,
  recorded_at  timestamptz not null
);
create index if not exists track_trip_idx on public.track_points(trip_id, recorded_at);

-- ---------------------------------------------------------------------
--  Likes
-- ---------------------------------------------------------------------
create table if not exists public.likes (
  footprint_id  uuid not null references public.footprints(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (footprint_id, user_id)
);

-- ---------------------------------------------------------------------
--  Hilfsfunktion: darf der aktuelle User diese Reise sehen?
-- ---------------------------------------------------------------------
create or replace function public.can_see_trip(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trips
    where id = t and (owner_id = auth.uid() or visibility = 'kreis')
  );
$$;

-- ---------------------------------------------------------------------
--  Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.trips            enable row level security;
alter table public.footprints       enable row level security;
alter table public.footprint_photos enable row level security;
alter table public.track_points     enable row level security;
alter table public.likes            enable row level security;

-- Profile: alle Mitglieder sehen sich gegenseitig, jeder ändert nur sich
drop policy if exists "profiles_read"   on public.profiles;
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_read"   on public.profiles for select to authenticated using (true);
create policy "profiles_update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Reisen
drop policy if exists "trips_read"  on public.trips;
drop policy if exists "trips_write" on public.trips;
create policy "trips_read"  on public.trips for select to authenticated
  using (owner_id = auth.uid() or visibility = 'kreis');
create policy "trips_write" on public.trips for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Footprints
drop policy if exists "fp_read"  on public.footprints;
drop policy if exists "fp_write" on public.footprints;
create policy "fp_read"  on public.footprints for select to authenticated using (public.can_see_trip(trip_id));
create policy "fp_write" on public.footprints for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.trips where id = trip_id and owner_id = auth.uid()));

-- Fotos
drop policy if exists "photos_read"  on public.footprint_photos;
drop policy if exists "photos_write" on public.footprint_photos;
create policy "photos_read"  on public.footprint_photos for select to authenticated
  using (exists (select 1 from public.footprints f where f.id = footprint_id and public.can_see_trip(f.trip_id)));
create policy "photos_write" on public.footprint_photos for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Track
drop policy if exists "track_read"  on public.track_points;
drop policy if exists "track_write" on public.track_points;
create policy "track_read"  on public.track_points for select to authenticated using (public.can_see_trip(trip_id));
create policy "track_write" on public.track_points for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.trips where id = trip_id and owner_id = auth.uid()));

-- Likes
drop policy if exists "likes_read"   on public.likes;
drop policy if exists "likes_insert" on public.likes;
drop policy if exists "likes_delete" on public.likes;
create policy "likes_read"   on public.likes for select to authenticated using (true);
create policy "likes_insert" on public.likes for insert to authenticated with check (user_id = auth.uid());
create policy "likes_delete" on public.likes for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------
--  Storage-Bucket für Fotos (privat, Zugriff nur für Mitglieder)
--  Pfadschema: <user-id>/<datei>.jpg
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "photos_bucket_read"   on storage.objects;
drop policy if exists "photos_bucket_insert" on storage.objects;
drop policy if exists "photos_bucket_delete" on storage.objects;
create policy "photos_bucket_read" on storage.objects for select to authenticated
  using (bucket_id = 'photos');
create policy "photos_bucket_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos_bucket_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);


-- =====================================================================
--  WEGSPUR – Erweiterung: Kommentare & Benachrichtigungen
--  Wer schema.sql schon ausgeführt hat: nur diese Datei ausführen.
--  (In schema.sql ist sie bereits enthalten.)
-- =====================================================================

-- ---------------------------------------------------------------------
--  Kommentare
-- ---------------------------------------------------------------------
create table if not exists public.comments (
  id            uuid primary key default gen_random_uuid(),
  footprint_id  uuid not null references public.footprints(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  body          text not null check (char_length(body) between 1 and 2000),
  created_at    timestamptz not null default now()
);
create index if not exists comments_fp_idx on public.comments(footprint_id, created_at);

alter table public.comments enable row level security;

create or replace function public.can_see_footprint(f uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.footprints fp where fp.id = f and public.can_see_trip(fp.trip_id));
$$;

drop policy if exists "comments_read"   on public.comments;
drop policy if exists "comments_insert" on public.comments;
drop policy if exists "comments_delete" on public.comments;
create policy "comments_read" on public.comments for select to authenticated
  using (public.can_see_footprint(footprint_id));
create policy "comments_insert" on public.comments for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_footprint(footprint_id));
-- Löschen: eigener Kommentar ODER Kommentar unter eigenem Footprint
create policy "comments_delete" on public.comments for delete to authenticated
  using (user_id = auth.uid()
         or exists (select 1 from public.footprints fp where fp.id = footprint_id and fp.owner_id = auth.uid()));

-- ---------------------------------------------------------------------
--  Benachrichtigungen (werden ausschließlich per Trigger erzeugt)
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,  -- Empfänger
  actor_id      uuid not null references public.profiles(id) on delete cascade,  -- Auslöser
  type          text not null check (type in ('like','comment','comment_reply','footprint')),
  footprint_id  uuid references public.footprints(id) on delete cascade,
  comment_id    uuid references public.comments(id) on delete cascade,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists notif_user_idx on public.notifications(user_id, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists "notif_read"   on public.notifications;
drop policy if exists "notif_update" on public.notifications;
drop policy if exists "notif_delete" on public.notifications;
create policy "notif_read"   on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notif_update" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notif_delete" on public.notifications for delete to authenticated using (user_id = auth.uid());

-- Like → Besitzer des Footprints
create or replace function public.notify_like()
returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select owner_id into owner from public.footprints where id = new.footprint_id;
  if owner is not null and owner <> new.user_id then
    -- kein Spam beim Like/Unlike-Wechsel: alte ungelesene Like-Meldung ersetzen
    delete from public.notifications
      where user_id = owner and actor_id = new.user_id and type = 'like'
        and footprint_id = new.footprint_id;
    insert into public.notifications (user_id, actor_id, type, footprint_id)
    values (owner, new.user_id, 'like', new.footprint_id);
  end if;
  return new;
end $$;
drop trigger if exists on_like_notify on public.likes;
create trigger on_like_notify after insert on public.likes
  for each row execute function public.notify_like();

-- Kommentar → Besitzer + alle, die vorher dort kommentiert haben
create or replace function public.notify_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select owner_id into owner from public.footprints where id = new.footprint_id;
  if owner is not null and owner <> new.user_id then
    insert into public.notifications (user_id, actor_id, type, footprint_id, comment_id)
    values (owner, new.user_id, 'comment', new.footprint_id, new.id);
  end if;
  insert into public.notifications (user_id, actor_id, type, footprint_id, comment_id)
  select distinct c.user_id, new.user_id, 'comment_reply', new.footprint_id, new.id
  from public.comments c
  where c.footprint_id = new.footprint_id
    and c.user_id <> new.user_id
    and c.user_id is distinct from owner;
  return new;
end $$;
drop trigger if exists on_comment_notify on public.comments;
create trigger on_comment_notify after insert on public.comments
  for each row execute function public.notify_comment();

-- Neuer Footprint auf einer Kreis-Reise → alle anderen Mitglieder
create or replace function public.notify_footprint()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.trips where id = new.trip_id and visibility = 'kreis') then
    insert into public.notifications (user_id, actor_id, type, footprint_id)
    select p.id, new.owner_id, 'footprint', new.id
    from public.profiles p where p.id <> new.owner_id;
  end if;
  return new;
end $$;
drop trigger if exists on_footprint_notify on public.footprints;
create trigger on_footprint_notify after insert on public.footprints
  for each row execute function public.notify_footprint();

-- Alte Meldungen aufräumen (älter als 90 Tage) – optional per Cron:
-- select cron.schedule('notif-cleanup', '0 4 * * *', $$delete from public.notifications where created_at < now() - interval '90 days'$$);
