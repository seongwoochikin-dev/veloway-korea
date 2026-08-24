# 11. 용어집과 종합 실습

## 핵심 용어집

| 용어 | 쉬운 설명 | 프로젝트 예 |
|---|---|---|
| API | 프로그램끼리 약속된 형식으로 대화하는 접점 | `POST /v1/routes` |
| Adapter | 외부 도구의 형식을 우리 계약으로 바꾸는 층 | `MapAdapter` |
| Auth | 사용자가 누구인지 확인하는 기능 | Google/Apple 로그인 |
| Authorization | 그 사용자가 작업할 권한이 있는지 판단 | RLS, `requireAdmin` |
| Cache | 같은 계산 결과를 잠시 저장해 재사용 | 게이트웨이 TTL cache |
| Client | 사용자의 기기나 브라우저에서 실행되는 프로그램 | Expo 모바일 앱 |
| Component | UI를 만드는 재사용 가능한 React 함수 | `RouteDesignerScreen` |
| Contract test | 구현체가 공통 인터페이스 약속을 지키는지 보는 테스트 | Valhalla 응답 정규화 |
| CORS | 어느 웹 origin이 서버를 호출할지 정하는 브라우저 정책 | 게이트웨이 allowed origins |
| Deep link | URL이 앱의 특정 화면을 여는 기능 | OAuth callback, 코스 공유 |
| Dependency | 프로젝트가 사용하는 외부 패키지 | Expo, Fastify, Zod |
| Development build | 프로젝트 네이티브 라이브러리를 포함한 개발용 앱 | 네이버 지도 실행 |
| Domain | 제품의 핵심 개념과 규칙 | 좌표, 경로 후보, GPX |
| DTO/Schema | 시스템 사이에 오가는 데이터 형태 | `RouteRequest` |
| E2E | 사용자의 전체 흐름을 실제처럼 확인하는 테스트 | 로그인→저장→신고 |
| Effect | React가 외부 시스템과 동기화하는 로직 | 초안 저장, 지도 구독 |
| Environment variable | 환경별 설정을 코드 밖에서 주입하는 값 | API URL, publishable key |
| Expo | React Native 개발·빌드 도구와 SDK | Expo SDK 57 |
| Foreign key | 다른 테이블 행을 참조하는 제약 | `routes.owner_id` |
| GeoJSON | 점·선·면을 JSON으로 표현하는 표준 | 코스 `LineString` |
| GiST index | 공간 검색 등에 쓰는 Postgres 인덱스 | `routes_geometry_gix` |
| Golden test | 대표 입력의 중요한 결과가 퇴행하지 않는지 비교 | 한강/남산 고정 경로 |
| GPX | GPS 장치·앱 사이에 경로를 교환하는 XML 형식 | GPX 1.1 내보내기 |
| Graph | 노드와 연결(edge)로 도로망을 나타낸 구조 | Valhalla routing graph |
| HTTP | 클라이언트와 서버가 요청/응답하는 규약 | GET, POST, 상태 코드 |
| Idempotency | 같은 요청을 반복해도 결과가 중복되지 않는 성질 | 신고 중복 방지 |
| Index | 조회를 빠르게 하지만 쓰기 비용이 있는 DB 구조 | 공개 피드 인덱스 |
| Interface | 구현이 지켜야 하는 타입 수준 계약 | `RoutingProvider` |
| JWT | 서명된 인증 claim 묶음 | Supabase access token |
| JWKS | JWT 서명을 검증할 공개 키 모음 | 게이트웨이 인증 |
| Migration | 순서대로 적용하는 DB 변경 이력 | `supabase/migrations` |
| Monorepo | 여러 앱과 패키지를 한 저장소에서 관리 | pnpm workspace |
| Native module | Android/iOS 코드를 JS에 연결한 라이브러리 | 네이버 지도, SecureStore |
| OSM | 공동 편집 방식의 오픈 지도 데이터 | Valhalla 원천 도로 데이터 |
| PBF | OSM 대용량 데이터를 압축 저장하는 형식 | 수도권 `.osm.pbf` |
| PostGIS | Postgres의 공간 데이터 확장 | point/linestring geography |
| Preset | 복잡한 라우팅 옵션을 제품 언어로 묶은 설정 | `safer`, `low_climb` |
| Primary key | 행을 고유하게 식별하는 값/조합 | route UUID, like 복합 키 |
| Promise | 나중에 성공하거나 실패할 비동기 결과 | `fetch()` 결과 |
| Provider | 외부 기능을 공통 계약으로 제공하는 구현체 | `GatewayRoutingProvider` |
| Proxy | 요청 앞에서 세션/라우팅 처리를 하는 층 | Next.js `proxy.ts` |
| Rate limit | 일정 시간 요청 횟수를 제한 | 사용자당 분당 30회 |
| React state | 화면이 기억하고 변경 시 다시 그리는 값 | 경유점, 선택 프리셋 |
| RLS | DB 행별 접근 조건 | 자기 비공개 코스만 읽기 |
| RPC | 서버/DB 함수를 원격 호출 | `save_route`, `moderate_route` |
| Schema | 데이터 형태 또는 DB 객체의 이름 공간 | Zod schema, `public/private` |
| Server Action | Next.js 서버에서 실행되는 mutation 함수 | 숨김·복구 |
| Service role key | RLS를 우회할 수 있는 강력한 서버 키 | 모바일 금지 |
| SRID | 좌표가 어느 공간 기준인지 나타내는 ID | WGS84 = EPSG:4326 |
| Transaction | 여러 DB 변경을 전부 성공/전부 취소 | 코스+경유점+통계 저장 |
| TTL | 캐시가 유효한 시간 | 5분 cache |
| Valhalla | OSM 그래프로 경로를 계산하는 엔진 | 자전거 후보 생성 |
| WGS84 | GPS 위도·경도의 대표 기준 | 도메인 좌표계 |
| Zod | 실행 중 JSON 형태를 검사하는 라이브러리 | 요청/응답 검증 |

## 종합 실습 1 — 프리셋 도움말 수직 기능

초보자가 처음 완성하기 좋은 작은 기능입니다.

### 사용자 이야기

라이더로서 네 프리셋의 차이를 선택 전에 알고 싶습니다. 그래야 예상과 다른 경로를 줄일 수 있습니다.

### 수용 기준

- 프리셋마다 1문장 설명이 있습니다.
- 선택한 프리셋 설명이 화면 읽기 도구에도 전달됩니다.
- 네 프리셋 중 하나가 빠지면 TypeScript 또는 테스트가 실패합니다.
- 문구는 “안전을 보장”한다고 표현하지 않습니다.
- 작은 화면과 큰 글자에서도 주요 버튼을 가리지 않습니다.

### 구현 경계

- domain의 `RoutePreset` 타입 재사용
- 모바일 화면과 테스트만 변경
- Valhalla 수치는 변경하지 않음

### 학습 결과

TypeScript `Record`, React 파생 UI, 접근성, 단위 테스트, standard Claude 리뷰를 경험합니다.

## 종합 실습 2 — 경로 요청 취소

### 사용자 이야기

경로 계산 중 지점을 바꾸거나 화면을 나가면 이전 계산이 새 화면을 덮지 않아야 합니다.

### 수용 기준

- 새 요청 시작 시 이전 요청을 취소합니다.
- 취소는 사용자 오류 알림을 띄우지 않습니다.
- 실제 네트워크 오류는 재시도 가능한 메시지를 보여줍니다.
- 화면 unmount 시 진행 요청을 정리합니다.
- 늦은 이전 응답이 최신 후보를 덮지 않습니다.

### 관련 파일

- `RouteDesignerScreen.tsx`
- `GatewayRoutingProvider.ts`
- gateway provider 테스트

### 학습 결과

Promise, AbortSignal, effect cleanup, 경쟁 상태, 통합 테스트를 익힙니다. 라우팅 경계 변경이므로 critical/Opus 5 리뷰 대상이 될 수 있습니다.

## 종합 실습 3 — 공개 코스 북마크

### 사용자 이야기

로그인한 사용자는 공개 코스를 북마크하고 내 저장 목록에서 다시 볼 수 있어야 합니다.

### 수용 기준

- 공개·비숨김 코스만 북마크할 수 있습니다.
- 같은 사용자의 중복 북마크 행이 생기지 않습니다.
- 다른 사용자의 북마크 목록은 읽을 수 없습니다.
- 빠른 두 번 탭과 두 기기 동시 요청 결과가 일관됩니다.
- 코스가 숨겨지면 공개 상세에서는 접근할 수 없습니다.
- 실패 시 UI가 실제 서버 상태로 복구됩니다.

### 필요한 테스트

- DB/RLS: 자기 목록만 SELECT
- DB/RPC: 중복 요청과 숨김 코스
- 모바일: 로딩, 성공, 실패, 재시도
- 통합: 공개 코스→북마크→저장 목록

### 학습 결과

서버 상태, 낙관적 UI, 복합 키, RLS, 동시성, Opus 5 보안 리뷰를 경험합니다.

## 종합 실습 4 — 라우팅 골든 케이스 추가

### 목표

서울시청에서 한강 자전거길 진입까지 고정 케이스를 추가합니다.

### 기록할 것

- 정확한 좌표는 private test fixture 또는 합의된 공개 장소만 사용
- preset과 graph version
- 자동차전용도로/계단 진입 0
- 허용 거리·상승고도 범위
- 예상 자전거도로 포함 여부
- 후보 수와 중복률
- 데이터 신뢰도 경고

### 학습 결과

OSM 태그, Valhalla 응답, 회귀 허용 범위, 현장 검증의 차이를 익힙니다.

## 스스로 답해야 할 최종 질문

1. 사용자가 지도에 점을 찍은 순간부터 경로 선이 나타날 때까지 데이터가 어떻게 흐르나요?
2. 모바일 코드의 타입 검사가 통과해도 서버가 Zod 검증을 해야 하는 이유는 무엇인가요?
3. publishable 키가 공개 가능해도 RLS가 필수인 이유는 무엇인가요?
4. 왜 관리자 여부를 `app_metadata`에서 판단하나요?
5. `pavedRatio = null`과 `pavedRatio = 0`은 제품에서 어떻게 다른가요?
6. 같은 좋아요/신고 요청이 두 번 도착해도 DB가 안전해야 하는 이유는 무엇인가요?
7. 지도 계약 테스트가 통과해도 실기기 스파이크가 필요한 이유는 무엇인가요?
8. 골든 테스트와 실제 라이더 20개 코스 검증이 서로 대체되지 않는 이유는 무엇인가요?
9. 문서만 바뀐 PR과 RLS가 바뀐 PR이 다른 Claude 모델을 쓰는 이유는 무엇인가요?
10. 베타를 중단하고 롤백해야 하는 신호는 무엇인가요?

## 학습 완료 체크리스트

- [ ] 전체 아키텍처를 보지 않고 그릴 수 있음
- [ ] 작은 TypeScript 함수와 테스트를 작성할 수 있음
- [ ] React state/effect와 Expo Router 화면을 수정할 수 있음
- [ ] 좌표 순서와 지도 어댑터 경계를 설명할 수 있음
- [ ] OSM→Valhalla→후보 정규화 흐름을 설명할 수 있음
- [ ] SQL migration과 RLS 정책 테스트를 읽고 추가할 수 있음
- [ ] 게이트웨이 인증·검증·캐시·제한을 설명할 수 있음
- [ ] Next.js 관리자 Server Action의 권한 경계를 설명할 수 있음
- [ ] `pnpm verify`와 관련 외부 테스트를 실행할 수 있음
- [ ] Claude 결과를 자동 수용하지 않고 근거로 판단할 수 있음
- [ ] 실기기·현장·법률 검증이 코드 테스트와 다른 완료 조건임을 이해함

