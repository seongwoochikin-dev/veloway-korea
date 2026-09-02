begin;
select plan(14);

select has_table('public', 'routes', 'routes exists');
select has_table('public', 'reports', 'reports exists');
select has_view('public', 'community_routes', 'community feed view exists');
select has_view('public', 'my_routes', 'authenticated user route view exists');
select ok(
  not has_table_privilege('anon', 'public.my_routes', 'SELECT'),
  'anonymous users cannot read private route view'
);
select ok(
  has_table_privilege('authenticated', 'public.my_routes', 'SELECT'),
  'authenticated users may read their filtered route view'
);
select policies_are('public', 'routes', array[
  'routes_delete_own', 'routes_insert_own', 'routes_read_authenticated', 'routes_read_public', 'routes_update_own_or_admin'
], 'route policies are explicit');
select policies_are('public', 'reports', array[
  'reports_insert_own', 'reports_read_own_or_admin', 'reports_update_authenticated'
], 'report policies are explicit');
select policies_are('public', 'profiles', array[
  'profiles_insert_own', 'profiles_read_authenticated', 'profiles_read_public_authors', 'profiles_update_own'
], 'profile enumeration is restricted');
select function_privs_are('public', 'save_route', array['jsonb'], 'authenticated', array['EXECUTE'], 'authenticated may save atomically');
select function_privs_are('public', 'ensure_profile', array[]::text[], 'authenticated', array['EXECUTE'], 'authenticated user may repair a missing profile');
select function_privs_are('public', 'moderate_route', array['uuid', 'moderation_action_type', 'text'], 'anon', array[]::text[], 'anon cannot moderate');
select is(
  (select public from storage.buckets where id = 'route-covers'),
  false,
  'route covers bucket is private'
);
select is_empty(
  $$
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
  $$,
  'every public base table uses RLS'
);

select * from finish();
rollback;
