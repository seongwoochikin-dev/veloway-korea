drop policy profiles_read_public_authors on public.profiles;
drop policy profiles_read_own_or_admin on public.profiles;

create policy profiles_read_public_authors on public.profiles
for select to anon
using (
  exists (
    select 1
    from public.routes r
    where r.owner_id = profiles.id
      and r.visibility = 'public'
      and r.hidden_at is null
  )
);

create policy profiles_read_authenticated on public.profiles
for select to authenticated
using (
  id = (select auth.uid())
  or private.is_admin()
  or exists (
    select 1
    from public.routes r
    where r.owner_id = profiles.id
      and r.visibility = 'public'
      and r.hidden_at is null
  )
);

drop policy routes_read_public on public.routes;
drop policy routes_read_own_or_admin on public.routes;

create policy routes_read_public on public.routes
for select to anon
using (visibility = 'public' and hidden_at is null);

create policy routes_read_authenticated on public.routes
for select to authenticated
using (
  (visibility = 'public' and hidden_at is null)
  or owner_id = (select auth.uid())
  or private.is_admin()
);

drop policy reports_update_open_own on public.reports;
drop policy reports_update_admin on public.reports;

create policy reports_update_authenticated on public.reports
for update to authenticated
using (
  private.is_admin()
  or (reporter_id = (select auth.uid()) and status = 'open')
)
with check (
  private.is_admin()
  or (
    reporter_id = (select auth.uid())
    and status = 'open'
    and resolved_at is null
    and resolution_note is null
  )
);

create view public.my_routes with (security_invoker = true) as
select
  r.id, r.name, r.description, r.difficulty, r.visibility, r.preset, r.region,
  r.tags, r.cover_path, r.created_at, r.updated_at,
  jsonb_build_object(
    'display_name', p.display_name,
    'avatar_url', p.avatar_url
  ) as owner,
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
where r.owner_id = (select auth.uid());

revoke all on public.my_routes from public, anon;
grant select on public.my_routes to authenticated;
