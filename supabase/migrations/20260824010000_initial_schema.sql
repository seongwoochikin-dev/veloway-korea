create extension if not exists pgcrypto;
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create type public.route_preset as enum ('balanced', 'safer', 'low_climb', 'paved');
create type public.route_difficulty as enum ('easy', 'moderate', 'hard');
create type public.route_visibility as enum ('draft', 'private', 'public');
create type public.report_status as enum ('open', 'resolved', 'dismissed');
create type public.moderation_action_type as enum ('hide', 'restore', 'warn', 'suspend');

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create function private.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;
revoke execute on function private.is_admin() from public;
grant execute on function private.is_admin() to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) between 2 and 30),
  avatar_url text,
  bio text check (char_length(bio) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.routes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source_route_id uuid references public.routes(id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 2000),
  difficulty public.route_difficulty not null,
  visibility public.route_visibility not null default 'draft',
  preset public.route_preset not null,
  region text not null default '수도권' check (char_length(region) <= 40),
  tags text[] not null default '{}',
  cover_path text check (cover_path is null or cover_path like owner_id::text || '/%'),
  geometry extensions.geography(linestring, 4326) not null,
  route_geojson jsonb not null check (route_geojson ->> 'type' = 'LineString'),
  graph_version text not null,
  hidden_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.route_waypoints (
  route_id uuid not null references public.routes(id) on delete cascade,
  position smallint not null check (position between 0 and 11),
  coordinate extensions.geography(point, 4326) not null,
  primary key (route_id, position)
);

create table public.route_stats (
  route_id uuid primary key references public.routes(id) on delete cascade,
  distance_meters integer not null check (distance_meters >= 0),
  duration_seconds integer not null check (duration_seconds >= 0),
  ascent_meters integer not null check (ascent_meters >= 0),
  paved_ratio numeric(4,3) check (paved_ratio between 0 and 1),
  cycleway_ratio numeric(4,3) check (cycleway_ratio between 0 and 1),
  safety_score smallint not null check (safety_score between 0 and 100),
  data_confidence text not null check (data_confidence in ('high', 'medium', 'low')),
  warnings text[] not null default '{}',
  verified boolean not null default false
);

create table public.likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, route_id)
);

create table public.bookmarks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, route_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  route_id uuid not null references public.routes(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 120),
  status public.report_status not null default 'open',
  resolution_note text check (char_length(resolution_note) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (reporter_id, route_id)
);

create table public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid references public.profiles(id) on delete set null,
  route_id uuid references public.routes(id) on delete set null,
  report_id uuid references public.reports(id) on delete set null,
  action public.moderation_action_type not null,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index routes_public_feed_idx on public.routes (created_at desc)
where visibility = 'public' and hidden_at is null;
create index routes_owner_idx on public.routes (owner_id, updated_at desc);
create index routes_source_route_idx on public.routes (source_route_id) where source_route_id is not null;
create index routes_cover_path_idx on public.routes (cover_path) where cover_path is not null;
create index routes_geometry_gix on public.routes using gist (geometry);
create index likes_route_idx on public.likes (route_id);
create index bookmarks_route_idx on public.bookmarks (route_id);
create index reports_route_idx on public.reports (route_id);
create index reports_open_idx on public.reports (created_at) where status = 'open';
create index moderation_actions_route_idx on public.moderation_actions (route_id) where route_id is not null;
create index moderation_actions_report_idx on public.moderation_actions (report_id) where report_id is not null;

create function private.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke execute on function private.touch_updated_at() from public;

create function private.protect_moderation_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.hidden_at is distinct from old.hidden_at and not private.is_admin() then
    raise exception 'hidden_at is managed by moderators';
  end if;
  return new;
end;
$$;
revoke execute on function private.protect_moderation_fields() from public;

create function private.protect_reported_route_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
    and not private.is_admin()
    and (
      old.hidden_at is not null
      or exists (select 1 from public.reports where route_id = old.id)
    )
  then
    raise exception 'reported or moderated routes cannot be deleted by their owner';
  end if;
  return old;
end;
$$;
revoke execute on function private.protect_reported_route_delete() from public, anon, authenticated;

create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function private.touch_updated_at();
create trigger routes_touch_updated_at before update on public.routes
for each row execute function private.touch_updated_at();
create trigger routes_protect_moderation before update on public.routes
for each row execute function private.protect_moderation_fields();
create trigger routes_protect_report_history before delete on public.routes
for each row execute function private.protect_reported_route_delete();

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare candidate_name text;
begin
  candidate_name := trim(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), '라이더'));
  if char_length(candidate_name) < 2 then candidate_name := '라이더'; end if;
  begin
    insert into public.profiles (id, display_name, avatar_url)
    values (new.id, left(candidate_name, 30), new.raw_user_meta_data ->> 'avatar_url');
  exception when others then
    -- Authentication must not fail because optional profile data is malformed.
    return new;
  end;
  return new;
end;
$$;
revoke execute on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();

create function public.ensure_profile()
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  insert into public.profiles (id, display_name)
  values (auth.uid(), '라이더')
  on conflict (id) do nothing;
  return found;
end;
$$;

alter table public.profiles enable row level security;
alter table public.routes enable row level security;
alter table public.route_waypoints enable row level security;
alter table public.route_stats enable row level security;
alter table public.likes enable row level security;
alter table public.bookmarks enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_actions enable row level security;

create policy profiles_read_public_authors on public.profiles for select to anon, authenticated
using (exists (select 1 from public.routes r where r.owner_id = profiles.id and r.visibility = 'public' and r.hidden_at is null));
create policy profiles_read_own_or_admin on public.profiles for select to authenticated
using (id = (select auth.uid()) or private.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy profiles_insert_own on public.profiles for insert to authenticated
with check ((select auth.uid()) = id);

create policy routes_read_public on public.routes for select to anon, authenticated
using (visibility = 'public' and hidden_at is null);
create policy routes_read_own_or_admin on public.routes for select to authenticated
using (owner_id = (select auth.uid()) or private.is_admin());
create policy routes_insert_own on public.routes for insert to authenticated
with check (owner_id = (select auth.uid()) and hidden_at is null);
create policy routes_update_own_or_admin on public.routes for update to authenticated
using (owner_id = (select auth.uid()) or private.is_admin())
with check (owner_id = (select auth.uid()) or private.is_admin());
create policy routes_delete_own on public.routes for delete to authenticated
using (owner_id = (select auth.uid()));

create policy waypoints_read_route on public.route_waypoints for select to anon, authenticated
using (exists (select 1 from public.routes r where r.id = route_id));
create policy waypoints_insert_owner on public.route_waypoints for insert to authenticated
with check (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())));
create policy waypoints_update_owner on public.route_waypoints for update to authenticated
using (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())))
with check (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())));
create policy waypoints_delete_owner on public.route_waypoints for delete to authenticated
using (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())));

create policy stats_read_route on public.route_stats for select to anon, authenticated
using (exists (select 1 from public.routes r where r.id = route_id));
create policy stats_insert_owner on public.route_stats for insert to authenticated
with check (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())));
create policy stats_update_owner on public.route_stats for update to authenticated
using (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())))
with check (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())));
create policy stats_delete_owner on public.route_stats for delete to authenticated
using (exists (select 1 from public.routes r where r.id = route_id and r.owner_id = (select auth.uid())));

create policy likes_read_public on public.likes for select to anon, authenticated
using (exists (select 1 from public.routes r where r.id = route_id and r.visibility = 'public' and r.hidden_at is null));
create policy likes_insert_own on public.likes for insert to authenticated
with check (user_id = (select auth.uid()) and exists (select 1 from public.routes r where r.id = route_id and r.visibility = 'public' and r.hidden_at is null));
create policy likes_delete_own on public.likes for delete to authenticated using (user_id = (select auth.uid()));

create policy bookmarks_read_own on public.bookmarks for select to authenticated using (user_id = (select auth.uid()));
create policy bookmarks_insert_own on public.bookmarks for insert to authenticated
with check (user_id = (select auth.uid()) and exists (select 1 from public.routes r where r.id = route_id and (r.visibility = 'public' or r.owner_id = (select auth.uid())) and r.hidden_at is null));
create policy bookmarks_delete_own on public.bookmarks for delete to authenticated using (user_id = (select auth.uid()));

create policy reports_read_own_or_admin on public.reports for select to authenticated
using (reporter_id = (select auth.uid()) or private.is_admin());
create policy reports_insert_own on public.reports for insert to authenticated
with check (reporter_id = (select auth.uid()) and exists (select 1 from public.routes r where r.id = route_id and r.visibility = 'public' and r.hidden_at is null));
create policy reports_update_open_own on public.reports for update to authenticated
using (reporter_id = (select auth.uid()) and status = 'open')
with check (reporter_id = (select auth.uid()) and status = 'open' and resolved_at is null and resolution_note is null);
create policy reports_update_admin on public.reports for update to authenticated
using (private.is_admin()) with check (private.is_admin());

create policy moderation_read_admin on public.moderation_actions for select to authenticated using (private.is_admin());
create policy moderation_insert_admin on public.moderation_actions for insert to authenticated
with check (private.is_admin() and moderator_id = (select auth.uid()));

create view public.community_routes with (security_invoker = true) as
select
  r.id, r.name, r.description, r.difficulty, r.preset, r.region, r.tags, r.cover_path,
  r.created_at,
  jsonb_build_object('display_name', p.display_name, 'avatar_url', p.avatar_url) as owner,
  jsonb_build_object(
    'distance_meters', s.distance_meters,
    'duration_seconds', s.duration_seconds,
    'ascent_meters', s.ascent_meters,
    'paved_ratio', case when s.verified then s.paved_ratio else null end,
    'cycleway_ratio', case when s.verified then s.cycleway_ratio else null end,
    'safety_score', case when s.verified then s.safety_score else null end,
    'data_confidence', case when s.verified then s.data_confidence else 'unverified' end,
    'verified', s.verified
  ) as stats,
  (select count(*)::integer from public.likes l where l.route_id = r.id) as like_count
from public.routes r
join public.profiles p on p.id = r.owner_id
join public.route_stats s on s.route_id = r.id
where r.visibility = 'public' and r.hidden_at is null;

create view public.saved_routes with (security_invoker = true) as
select
  r.id, r.name, r.description, r.difficulty, r.preset, r.region, r.tags, r.cover_path,
  r.created_at, b.created_at as saved_at,
  jsonb_build_object('display_name', p.display_name, 'avatar_url', p.avatar_url) as owner,
  jsonb_build_object(
    'distance_meters', s.distance_meters,
    'duration_seconds', s.duration_seconds,
    'ascent_meters', s.ascent_meters,
    'paved_ratio', case when s.verified then s.paved_ratio else null end,
    'cycleway_ratio', case when s.verified then s.cycleway_ratio else null end,
    'safety_score', case when s.verified then s.safety_score else null end,
    'data_confidence', case when s.verified then s.data_confidence else 'unverified' end,
    'verified', s.verified
  ) as stats,
  (select count(*)::integer from public.likes l where l.route_id = r.id) as like_count
from public.bookmarks b
join public.routes r on r.id = b.route_id
join public.profiles p on p.id = r.owner_id
join public.route_stats s on s.route_id = r.id
where b.user_id = (select auth.uid());

create view public.admin_reports with (security_invoker = true) as
select
  rp.id, rp.reason, rp.status, rp.created_at, rp.resolution_note,
  r.id as route_id, r.name as route_name, r.hidden_at,
  reporter.display_name as reporter_name,
  owner.display_name as owner_name
from public.reports rp
join public.routes r on r.id = rp.route_id
join public.profiles reporter on reporter.id = rp.reporter_id
join public.profiles owner on owner.id = r.owner_id
where private.is_admin();

create function public.save_route(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  route_id uuid;
  waypoint jsonb;
  waypoint_position integer := 0;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if jsonb_array_length(payload -> 'waypoints') < 2 or jsonb_array_length(payload -> 'waypoints') > 12 then
    raise exception 'waypoints must contain 2 to 12 points';
  end if;

  insert into public.routes (
    owner_id, name, description, difficulty, visibility, preset, region, tags,
    geometry, route_geojson, graph_version
  ) values (
    auth.uid(), payload ->> 'name', coalesce(payload ->> 'description', ''),
    (payload ->> 'difficulty')::public.route_difficulty,
    (payload ->> 'visibility')::public.route_visibility,
    (payload ->> 'preset')::public.route_preset,
    coalesce(payload ->> 'region', '수도권'),
    coalesce(array(select jsonb_array_elements_text(payload -> 'tags')), '{}'),
    extensions.st_setsrid(extensions.st_geomfromgeojson((payload -> 'geometry')::text), 4326)::extensions.geography,
    payload -> 'geometry', payload -> 'stats' ->> 'graphVersion'
  ) returning id into route_id;

  for waypoint in select * from jsonb_array_elements(payload -> 'waypoints') loop
    insert into public.route_waypoints (route_id, position, coordinate)
    values (
      route_id, waypoint_position,
      extensions.st_setsrid(
        extensions.st_makepoint(
          (waypoint ->> 'longitude')::double precision,
          (waypoint ->> 'latitude')::double precision
        ),
        4326
      )::extensions.geography
    );
    waypoint_position := waypoint_position + 1;
  end loop;

  insert into public.route_stats (
    route_id, distance_meters, duration_seconds, ascent_meters, paved_ratio,
    cycleway_ratio, safety_score, data_confidence, warnings
  ) values (
    route_id,
    (payload -> 'stats' ->> 'distanceMeters')::integer,
    (payload -> 'stats' ->> 'durationSeconds')::integer,
    (payload -> 'stats' ->> 'ascentMeters')::integer,
    nullif(payload -> 'stats' ->> 'pavedRatio', '')::numeric,
    nullif(payload -> 'stats' ->> 'cyclewayRatio', '')::numeric,
    (payload -> 'stats' ->> 'safetyScore')::smallint,
    payload -> 'stats' ->> 'dataConfidence',
    coalesce(array(select jsonb_array_elements_text(payload -> 'stats' -> 'warnings')), '{}')
  );
  return route_id;
end;
$$;

create function public.toggle_like(target_route_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('like:' || auth.uid()::text || ':' || target_route_id::text, 0)
  );
  delete from public.likes where user_id = auth.uid() and route_id = target_route_id;
  if found then return false; end if;
  insert into public.likes (user_id, route_id) values (auth.uid(), target_route_id);
  return true;
end;
$$;

create function public.toggle_bookmark(target_route_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('bookmark:' || auth.uid()::text || ':' || target_route_id::text, 0)
  );
  delete from public.bookmarks where user_id = auth.uid() and route_id = target_route_id;
  if found then return false; end if;
  insert into public.bookmarks (user_id, route_id) values (auth.uid(), target_route_id);
  return true;
end;
$$;

create function public.report_route(target_route_id uuid, report_reason text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare report_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  insert into public.reports (reporter_id, route_id, reason)
  values (auth.uid(), target_route_id, report_reason)
  on conflict (reporter_id, route_id) do update set reason = excluded.reason
    where public.reports.status = 'open'
  returning id into report_id;
  if report_id is null then
    select id into report_id from public.reports
    where reporter_id = auth.uid() and route_id = target_route_id;
  end if;
  return report_id;
end;
$$;

create function public.clone_route(source_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare cloned_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  insert into public.routes (
    owner_id, source_route_id, name, description, difficulty, visibility, preset, region,
    tags, geometry, route_geojson, graph_version
  )
  select auth.uid(), r.id, left(r.name || ' 복사본', 80), r.description, r.difficulty, 'private',
    r.preset, r.region, r.tags, r.geometry, r.route_geojson, r.graph_version
  from public.routes r where r.id = source_id and r.hidden_at is null
  returning id into cloned_id;
  if cloned_id is null then raise exception 'source route not found'; end if;

  insert into public.route_waypoints (route_id, position, coordinate)
  select cloned_id, position, coordinate from public.route_waypoints where route_id = source_id;
  insert into public.route_stats (
    route_id, distance_meters, duration_seconds, ascent_meters, paved_ratio,
    cycleway_ratio, safety_score, data_confidence, warnings
  )
  select cloned_id, distance_meters, duration_seconds, ascent_meters, paved_ratio,
    cycleway_ratio, safety_score, data_confidence, warnings
  from public.route_stats where route_id = source_id;
  return cloned_id;
end;
$$;

create function public.moderate_route(target_report_id uuid, target_action public.moderation_action_type, action_note text default '')
returns void language plpgsql security invoker set search_path = '' as $$
declare target_route uuid;
begin
  if not private.is_admin() then raise exception 'admin required'; end if;
  select route_id into target_route from public.reports where id = target_report_id for update;
  if target_route is null then raise exception 'report not found'; end if;
  if target_action = 'hide' then update public.routes set hidden_at = now() where id = target_route;
  elsif target_action = 'restore' then update public.routes set hidden_at = null where id = target_route;
  end if;
  update public.reports set status = 'resolved', resolution_note = action_note, resolved_at = now() where id = target_report_id;
  insert into public.moderation_actions (moderator_id, route_id, report_id, action, note)
  values (auth.uid(), target_route, target_report_id, target_action, action_note);
end;
$$;

revoke all on function public.save_route(jsonb) from public, anon;
revoke all on function public.ensure_profile() from public, anon;
revoke all on function public.toggle_like(uuid) from public, anon;
revoke all on function public.toggle_bookmark(uuid) from public, anon;
revoke all on function public.report_route(uuid, text) from public, anon;
revoke all on function public.clone_route(uuid) from public, anon;
revoke all on function public.moderate_route(uuid, public.moderation_action_type, text) from public, anon;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.routes, public.route_waypoints, public.route_stats, public.likes, public.community_routes to anon;
grant select, update on public.profiles to authenticated;
grant insert (id, display_name) on public.profiles to authenticated;
grant select, insert, update, delete on public.routes, public.route_waypoints, public.likes, public.bookmarks to authenticated;
grant select, delete on public.route_stats to authenticated;
grant insert (
  route_id, distance_meters, duration_seconds, ascent_meters, paved_ratio,
  cycleway_ratio, safety_score, data_confidence, warnings
) on public.route_stats to authenticated;
grant update (
  distance_meters, duration_seconds, ascent_meters, paved_ratio,
  cycleway_ratio, safety_score, data_confidence, warnings
) on public.route_stats to authenticated;
grant select, insert on public.reports to authenticated;
grant update (reason, status, resolution_note, resolved_at) on public.reports to authenticated;
grant select, insert on public.moderation_actions to authenticated;
grant select on public.community_routes, public.saved_routes, public.admin_reports to authenticated;
grant execute on function public.save_route(jsonb) to authenticated;
grant execute on function public.ensure_profile() to authenticated;
grant execute on function public.toggle_like(uuid) to authenticated;
grant execute on function public.toggle_bookmark(uuid) to authenticated;
grant execute on function public.report_route(uuid, text) to authenticated;
grant execute on function public.clone_route(uuid) to authenticated;
grant execute on function public.moderate_route(uuid, public.moderation_action_type, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('route-covers', 'route-covers', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy route_covers_read_public on storage.objects for select to anon, authenticated
using (
  bucket_id = 'route-covers'
  and exists (
    select 1 from public.routes r
    where r.cover_path = storage.objects.name
      and r.visibility = 'public'
      and r.hidden_at is null
      and (storage.foldername(storage.objects.name))[1] = r.owner_id::text
  )
);
create policy route_covers_read_own_or_admin on storage.objects for select to authenticated
using (
  bucket_id = 'route-covers'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or private.is_admin()
  )
);
create policy route_covers_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'route-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy route_covers_update_own on storage.objects for update to authenticated
using (bucket_id = 'route-covers' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'route-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy route_covers_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'route-covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
