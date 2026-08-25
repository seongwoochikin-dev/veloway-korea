begin;
select plan(10);

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111111',
    'authenticated', 'authenticated', 'owner@ridekorea.local', '', now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"코스 소유자"}', now(), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '22222222-2222-4222-8222-222222222222',
    'authenticated', 'authenticated', 'reader@ridekorea.local', '', now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"코스 독자"}', now(), now()
  );

select is(
  (select count(*)::integer from public.profiles where id in (
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222'
  )),
  2,
  'auth signup creates both profiles'
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',
  true
);

select lives_ok(
  $$
    select public.save_route(
      '{
        "name":"한강 테스트 코스",
        "description":"로컬 통합 테스트",
        "difficulty":"easy",
        "visibility":"private",
        "preset":"balanced",
        "tags":["한강","테스트"],
        "geometry":{"type":"LineString","coordinates":[[126.97,37.56],[127.04,37.54]]},
        "waypoints":[
          {"latitude":37.56,"longitude":126.97},
          {"latitude":37.54,"longitude":127.04}
        ],
        "stats":{
          "distanceMeters":10000,
          "durationSeconds":2400,
          "ascentMeters":120,
          "pavedRatio":0.9,
          "cyclewayRatio":0.7,
          "safetyScore":82,
          "dataConfidence":"high",
          "warnings":[],
          "graphVersion":"test-osm"
        }
      }'::jsonb
    )
  $$,
  'owner saves route atomically'
);

select is(
  (select owner_id from public.routes where name = '한강 테스트 코스'),
  '11111111-1111-4111-8111-111111111111'::uuid,
  'saved route belongs to authenticated user'
);
select is(
  (select count(*)::integer from public.route_waypoints where route_id = (
    select id from public.routes where name = '한강 테스트 코스'
  )),
  2,
  'save_route persists both waypoints'
);
select is(
  (select count(*)::integer from public.route_stats where route_id = (
    select id from public.routes where name = '한강 테스트 코스'
  )),
  1,
  'save_route persists route statistics'
);
select is(
  (select count(*)::integer from public.my_routes where name = '한강 테스트 코스'),
  1,
  'owner sees the saved route in my_routes'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',
  true
);

select is(
  (select count(*)::integer from public.routes where name = '한강 테스트 코스'),
  0,
  'another user cannot read a private route'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',
  true
);
update public.routes set visibility = 'public' where name = '한강 테스트 코스';

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',
  true
);

select is(
  (select count(*)::integer from public.community_routes where name = '한강 테스트 코스'),
  1,
  'another user sees the route after it becomes public'
);
select is(
  public.toggle_bookmark((select id from public.routes where name = '한강 테스트 코스')),
  true,
  'another user bookmarks the public route'
);
select is(
  (select count(*)::integer from public.saved_routes where name = '한강 테스트 코스'),
  1,
  'bookmark appears in saved_routes'
);

select * from finish();
rollback;
