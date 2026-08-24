# 06. Supabase·Postgres·PostGIS·RLS

## 학습 목표

- 관계형 데이터베이스와 프로젝트 테이블 관계를 설명합니다.
- 인증과 RLS가 함께 작동하는 과정을 이해합니다.
- 소유권, 관리자 권한, 원자성, 중복 방지를 SQL 테스트로 검증합니다.

## Supabase가 맡는 것

Supabase Cloud는 이 프로젝트에서 다음 관리형 기능을 제공합니다.

- Auth: Google/Apple 로그인, 세션, JWT
- Postgres: 영속 데이터와 SQL 함수/트리거
- PostGIS: 점과 선 같은 공간 데이터
- Data API: 모바일과 관리자 웹의 데이터 접근
- Storage: 코스 대표 이미지
- Edge Function: 계정 삭제 같은 서버 작업

Supabase는 백엔드를 없애는 도구가 아닙니다. 데이터 모델, RLS, 트랜잭션, 비밀 키 관리, 장애 처리는 여전히 개발자가 설계해야 합니다.

## 관계형 데이터베이스의 최소 개념

- 테이블(table): 같은 종류의 행을 저장
- 행(row): 한 개의 프로필이나 코스
- 열(column): 이름, 소유자, 거리 같은 속성
- 기본 키(primary key): 행을 고유하게 식별
- 외래 키(foreign key): 다른 테이블의 행을 참조
- 제약 조건(constraint): 잘못된 데이터를 DB 수준에서 거절
- 인덱스(index): 읽기를 빠르게 하는 별도 자료 구조
- 트랜잭션(transaction): 여러 변경을 전부 성공하거나 전부 취소

## 프로젝트 데이터 모델

```text
auth.users 1 ── 1 profiles
profiles   1 ── N routes
routes     1 ── N route_waypoints
routes     1 ── 1 route_stats
profiles   N ── N routes (likes)
profiles   N ── N routes (bookmarks)
profiles   1 ── N reports ── N:1 routes
reports/routes ── moderation_actions
routes     N ── 0..1 source_route (복제 원본)
```

`routes` 한 행에 모든 것을 JSON으로 넣지 않고 경유점과 통계를 분리한 이유는 관계, 제약, 쿼리, 정책을 명확하게 만들기 위해서입니다. 반면 원본 GeoJSON도 함께 보관해 앱 응답 형태와 재현성을 유지합니다.

## PostGIS와 공간 타입

- `route_waypoints.coordinate`: `geography(point, 4326)`
- `routes.geometry`: `geography(linestring, 4326)`
- `routes.route_geojson`: 앱과 교환하는 JSON 표현

WGS84의 SRID는 4326입니다. `geography`는 지구 곡면을 고려한 미터 단위 거리 계산에 편리하고 GiST 공간 인덱스를 사용할 수 있습니다.

공식 자료: [PostGIS 입문](https://postgis.net/workshops/postgis-intro/), [Geography](https://postgis.net/workshops/postgis-intro/geography.html).

## Auth, 세션, JWT

1. 사용자가 Google 또는 Apple에서 로그인합니다.
2. Supabase Auth가 사용자 ID와 세션을 발급합니다.
3. 모바일은 액세스 토큰을 SecureStore에 보관합니다.
4. Data API 요청에 JWT가 포함됩니다.
5. Postgres의 `auth.uid()`와 `auth.jwt()`가 현재 사용자를 정책에서 식별합니다.

JWT의 내용은 서명으로 위조 여부를 확인하지만 암호화된 비밀 상자는 아닙니다. 개인정보나 비밀 키를 JWT claim에 넣지 않습니다.

## RLS의 정신 모델

RLS(Row Level Security)는 쿼리마다 자동으로 조건을 붙이는 데이터베이스 규칙입니다.

```sql
create policy routes_read_public
on public.routes for select
using (visibility = 'public' and hidden_at is null);
```

이는 공개 코스를 읽는 쿼리에 사실상 `WHERE visibility = 'public' AND hidden_at IS NULL`이 붙는 것과 비슷합니다.

- `USING`: 기존 행을 읽거나 수정 대상으로 삼을 수 있는 조건
- `WITH CHECK`: 새로 입력되거나 수정된 결과가 만족해야 하는 조건
- `TO authenticated`: 어느 DB 역할에 적용할지 지정

RLS와 `GRANT`는 서로 다른 층입니다. 권한 부여가 없으면 정책이 있어도 접근할 수 없고, 노출 스키마에 권한만 있고 RLS가 없으면 데이터가 과도하게 열릴 수 있습니다. 모든 공개 스키마 테이블을 둘 다 검토합니다.

공식 자료: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [RLS 성능](https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations).

## 소유권 규칙

프로젝트의 기본 규칙은 다음과 같습니다.

| 행위 | 익명 | 로그인 사용자 | 코스 소유자 | 관리자 |
|---|---:|---:|---:|---:|
| 공개·비숨김 코스 읽기 | 허용 | 허용 | 허용 | 허용 |
| 비공개/초안 읽기 | 금지 | 금지 | 허용 | 허용 |
| 코스 생성 | 금지 | 자기 소유로만 | 허용 | 정책에 따름 |
| 다른 사람 코스 수정 | 금지 | 금지 | 해당 없음 | 관리 기능만 |
| 북마크 목록 읽기 | 금지 | 자기 것만 | 자기 것만 | 기본적으로 불필요 |
| 신고 목록 읽기 | 금지 | 자기 것/정책 범위 | 정책 범위 | 허용 |
| 숨김·복구 | 금지 | 금지 | 금지 | 허용 |

표의 각 칸은 UI가 아니라 `supabase/tests/rls.sql`에서 실제 JWT 역할로 증명해야 합니다.

## 관리자 권한

사용자가 수정할 수 있는 `user_metadata`나 `profiles` 열로 관리자를 판단하면 권한 상승 위험이 있습니다. 프로젝트는 서버가 관리하는 JWT의 `app_metadata.role = 'admin'`만 사용합니다.

모바일/관리자 화면에서 관리자 버튼을 숨기는 것은 편의 기능일 뿐입니다. 최종 방어는 다음 세 곳에 있습니다.

1. Next.js Server Action에서 인증·관리자 확인
2. SQL 함수/RLS에서 `private.is_admin()` 확인
3. 감사용 `moderation_actions` 기록

최초 관리자 역할은 서비스 역할 키를 가진 안전한 서버 운영 절차에서만 부여합니다.

## 원자적 저장과 동시성

코스 저장은 `routes`, `route_waypoints`, `route_stats` 여러 테이블을 바꿉니다. 모바일이 세 요청을 따로 보내면 두 번째 요청 실패 시 반쪽 데이터가 남습니다. `save_route` RPC 안의 한 트랜잭션으로 처리해야 합니다.

좋아요·북마크·신고는 같은 요청이 두 번 도착할 수 있다고 가정합니다.

- 복합 기본 키 또는 `UNIQUE`로 중복을 DB가 막음
- 토글/처리는 서버 함수에서 원자적으로 수행
- 필요한 경우 같은 리소스에 대한 advisory lock으로 동시 실행 직렬화
- 클라이언트의 “버튼 비활성”만 믿지 않음

제약 조건은 마지막 방어선입니다. 예를 들어 `likes(user_id, route_id)` 기본 키는 두 기기에서 동시에 좋아요를 눌러도 중복 행을 막습니다.

## `SECURITY DEFINER` 주의

SQL 함수가 `SECURITY DEFINER`이면 호출자가 아니라 함수 소유자의 권한으로 실행됩니다. 강력한 만큼 다음을 지킵니다.

- 꼭 필요한 함수에만 사용
- `set search_path = ''`로 객체 바꿔치기 위험 감소
- 모든 객체를 `public.routes`처럼 스키마까지 명시
- 입력과 현재 사용자/관리자 권한을 함수 안에서 재검증
- 기본 `public` 실행 권한을 회수하고 필요한 역할에만 부여
- 실패 시 트랜잭션 전체가 롤백되는 테스트

## Storage 보안

코스 대표 이미지는 DB 열 `cover_path`와 Storage 객체가 연결됩니다.

- 사용자별 경로 예: `<owner_uuid>/<generated_name>.jpg`
- MIME type과 실제 파일 형식 검증
- 파일 크기, 개수, 이미지 크기 제한
- 공개/비공개 코스의 읽기 정책 분리
- 사용자가 다른 소유자의 경로를 덮어쓰지 못하게 함
- 코스 삭제와 이미지 정리의 실패/재시도 전략

서명 URL도 만료 전에는 전달받은 사람이 접근할 수 있으므로 민감한 이미지에는 짧은 수명과 권한 재검토가 필요합니다.

## 마이그레이션과 로컬 테스트

마이그레이션은 DB 변경 이력입니다. 이미 공유된 마이그레이션 파일을 뒤에서 수정하기보다 새 파일로 변경을 추가합니다.

```bash
supabase start
supabase db reset
supabase test db
supabase db advisors
```

Docker가 없으면 로컬 Supabase 스택을 실행할 수 없습니다. 이 경우 SQL이 작성되어 있다는 것과 실제 정책 테스트가 통과했다는 것을 구분해 기록합니다.

새 Supabase 프로젝트는 Data API 노출 기본값이 달라질 수 있습니다. 프로젝트 마이그레이션의 `GRANT`, 노출 스키마 설정, RLS를 함께 확인합니다. 변경 전에는 [Supabase Changelog](https://supabase.com/changelog)를 확인합니다.

## 쿼리와 인덱스

인덱스는 자주 필터링/정렬/조인하는 열에 둡니다. 현재 예시는 공개 피드의 `created_at`, 소유자 목록, `route_id`, 공간 `geometry`입니다.

모든 열에 인덱스를 만들면 쓰기와 저장 공간 비용이 늘어납니다. 실제 쿼리를 `EXPLAIN (ANALYZE, BUFFERS)`로 보고 결정합니다. RLS 정책에서 반복되는 `owner_id`, `user_id`, 외래 키도 인덱스 여부를 검토합니다.

## 실습

### 실습 1: 정책 행렬

익명, 사용자 A, 사용자 B, 관리자에 대해 공개/비공개/숨김 코스의 SELECT·UPDATE·DELETE 기대 결과를 표로 만든 뒤 pgTAP 테스트와 대조합니다.

### 실습 2: 악성 입력

사용자 A가 `owner_id`를 사용자 B로 지정해 코스를 만들고, `hidden_at`을 직접 설정하고, B의 cover path를 쓰려는 요청을 설계합니다. 어느 제약/정책/트리거가 막는지 찾습니다.

### 실습 3: 부분 실패

잘못된 경유점 13개를 넣어 `save_route`가 실패할 때 `routes` 행도 남지 않는지 테스트합니다.

## 흔한 실수

- publishable 키가 있으니 RLS 없이도 안전하다고 생각함
- RLS를 켰지만 필요한 `WITH CHECK`를 빠뜨림
- 관리자 역할을 `profiles.role`로 저장
- UI에서 숨겼으니 API도 보호되었다고 생각함
- 서비스 역할 키를 `EXPO_PUBLIC_` 또는 `NEXT_PUBLIC_`에 넣음
- 실패할 수 있는 여러 insert를 클라이언트에서 순서대로 호출
- 테이블을 추가하고 RLS/GRANT/테스트/인덱스를 빠뜨림

## 완료 기준

- 프로젝트 테이블 관계를 그릴 수 있습니다.
- RLS의 `USING`, `WITH CHECK`, `GRANT` 차이를 설명합니다.
- 소유자/비소유자/관리자 테스트를 직접 추가할 수 있습니다.

