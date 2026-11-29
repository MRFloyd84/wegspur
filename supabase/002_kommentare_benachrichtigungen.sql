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
