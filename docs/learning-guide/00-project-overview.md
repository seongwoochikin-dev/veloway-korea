# 00. 프로젝트 전체 그림

## 학습 목표

- VeloWay Korea가 해결하는 문제와 MVP 범위를 설명한다.
- 네 개의 실행 영역과 공용 도메인 패키지의 책임을 구분한다.
- 사용자 요청 한 번이 어떤 구성 요소를 통과하는지 추적한다.

## 제품을 한 문장으로 설명하기

VeloWay Korea는 서울·경기·인천의 자전거 라이더가 지도에 출발점·도착점·경유점을 찍고, 안전·오르막·포장 선호를 반영한 경로 대안을 비교해 저장·공유하는 앱입니다.

가장 중요한 제품 원칙은 다음 두 가지입니다.

1. **추천은 확정적인 안전 보증이 아니다.** OSM 태그가 부족하면 안전하다고 단정하지 않고 데이터 신뢰도가 낮다고 표시합니다.
2. **지도와 라우팅은 다른 역할이다.** 네이버 지도는 화면의 배경 지도와 상호작용을 담당하고, 실제 자전거 경로 계산은 OSM 기반 Valhalla가 담당합니다.

## MVP 사용자 흐름

```text
로그인
  ↓
지도에서 장소 검색 또는 좌표 선택
  ↓
출발점·경유점·도착점 편집
  ↓
균형 / 안전 / 업힐 회피 / 포장 우선 선택
  ↓
최대 3개 경로 후보 비교
  ↓
내 코스로 저장 또는 GPX 공유
  ↓
공개 코스로 게시
  ↓
다른 사용자가 좋아요·북마크·신고
  ↓
관리자가 신고를 검토하고 숨김·복구
```

MVP에서 하지 않는 일은 실시간 턴바이턴 내비게이션, 백그라운드 GPS 기록, GPX 가져오기, 댓글, 팔로우, 알림, 메시지입니다. 범위를 지키는 것은 기능을 덜 만드는 일이 아니라 베타 품질을 확보하는 개발 결정입니다.

## 시스템 구조

```text
┌──────────────── Expo 모바일 앱 ────────────────┐
│ 화면, 사용자 입력, 위치 권한, 지도 렌더링      │
└───────────────┬──────────────────┬─────────────┘
                │ 사용자 JWT       │ publishable key + JWT
                ▼                  ▼
      ┌─ 라우팅 게이트웨이 ─┐   ┌──── Supabase Cloud ────┐
      │ 검증·인증·제한·캐시 │   │ Auth                    │
      │ 응답 정규화         │   │ Postgres + PostGIS + RLS│
      └─────────┬───────────┘   │ Storage                 │
                │ 내부 통신      └──────────▲──────────────┘
                ▼                          │
          ┌─ Valhalla ─┐                  │ 사용자 JWT
          │ OSM 그래프 │        ┌─────────┴──────────┐
          │ 고도 데이터│        │ Next.js 관리자 웹 │
          └────────────┘        └────────────────────┘

공용 packages/domain: 위 구성 요소가 공유하는 좌표·경로 타입과 순수 로직
```

## 각 영역의 책임

### `apps/mobile`

사용자가 직접 만지는 iOS·Android 앱입니다. Expo Router가 파일 경로를 화면 경로로 만들고, React 상태가 경유점과 후보 선택을 관리합니다. 네이버 네이티브 지도 SDK는 `NaverMapSurface` 안에 가둡니다.

읽기 시작점:

1. `apps/mobile/app/(tabs)/design.tsx`
2. `apps/mobile/src/features/designer/RouteDesignerScreen.tsx`
3. `apps/mobile/src/maps/createMapAdapter.ts`
4. `apps/mobile/src/maps/NaverMapSurface.tsx`
5. `apps/mobile/src/routing/GatewayRoutingProvider.ts`

### `services/routing-gateway`

모바일과 Valhalla 사이의 서버입니다. 모바일이 Valhalla 내부 형식을 알지 못하게 하고 다음을 처리합니다.

- JWT 서명 검증
- Zod 입력 검증
- 사용자별 요청 제한
- 같은 요청의 짧은 캐시
- 프리셋을 Valhalla 옵션으로 변환
- 공급자 응답을 `RouteCandidate`로 정규화
- 내부 오류를 사용자가 이해할 오류로 변환

읽기 시작점: `services/routing-gateway/src/server.ts` → `presets.ts` → `valhalla.ts` → 테스트 파일.

### `supabase`

계정과 영속 데이터를 담당합니다. Postgres는 코스·프로필·신고를 저장하고, PostGIS는 선과 점 같은 공간 데이터를 저장합니다. RLS(Row Level Security)는 행마다 누가 읽고 쓸 수 있는지 데이터베이스 안에서 강제합니다.

읽기 시작점: `supabase/migrations/20260824010000_initial_schema.sql`과 `supabase/tests/rls.sql`.

### `apps/admin`

신고 처리용 보호된 웹 앱입니다. 일반 사용자가 입력 가능한 프로필 값이 아니라 Supabase JWT의 서버 관리 `app_metadata.role`로 관리자를 판단합니다.

읽기 시작점: `apps/admin/src/app/page.tsx` → `actions.ts` → `src/lib/supabase/server.ts` → `src/proxy.ts`.

### `packages/domain`

특정 지도나 라우팅 공급자를 모르는 공용 계약입니다. 이 패키지 덕분에 네이버 SDK 객체가 화면 밖으로 새지 않고, Valhalla를 바꾸더라도 앱 전체를 고치지 않아도 됩니다.

- `contracts.ts`: 좌표, 요청, 후보, `MapAdapter`, `RoutingProvider`
- `geo.ts`: 거리, 상승고도, 후보 중복 제거
- `gpx.ts`: GPX 1.1 직렬화

## 한 번의 경로 요청 추적

1. 사용자가 지도 탭을 누르면 `RouteDesignerScreen`이 WGS84 좌표를 `waypoints` 상태에 넣습니다.
2. “추천 코스 보기”를 누르면 `GatewayRoutingProvider`가 `RouteRequest` JSON과 로그인 JWT를 전송합니다.
3. 게이트웨이가 JWT를 검증하고 요청을 `routeRequestSchema`로 파싱합니다.
4. 프리셋을 Valhalla 자전거 costing 옵션으로 변환합니다.
5. Valhalla가 OSM 그래프와 고도 데이터를 사용해 경로를 계산합니다.
6. 게이트웨이가 결과를 GeoJSON `LineString`과 통계로 정규화하고 중복 후보를 제거합니다.
7. 모바일이 `routeResponseSchema`로 응답을 다시 검증합니다.
8. 선택 후보는 `MapAdapter.setPolylines`를 통해 네이버 지도 위에 그려집니다.
9. 저장 시 Supabase RPC가 코스, 경유점, 통계를 하나의 트랜잭션으로 기록합니다.

이 흐름의 어느 단계에서든 실패할 수 있습니다. 좋은 앱은 오류가 없다고 가정하지 않고, 어느 단계가 실패했는지 사용자에게 안전하게 설명하고 재시도 경로를 줍니다.

## 신뢰 경계

“신뢰 경계”는 데이터가 들어올 때 다시 검증해야 하는 선입니다.

- 모바일 입력은 조작될 수 있으므로 게이트웨이와 DB가 다시 검증합니다.
- `EXPO_PUBLIC_`와 `NEXT_PUBLIC_` 값은 공개된다고 가정합니다.
- Supabase publishable 키는 공개 가능하지만 RLS 없이 안전하지 않습니다.
- 서버 비밀 키와 서비스 역할 키는 모바일에 절대 넣지 않습니다.
- 관리자 UI가 버튼을 숨기는 것만으로는 권한 보호가 되지 않습니다. 서버와 DB에서 확인합니다.
- Valhalla 응답도 외부 입력이므로 스키마 검증 후 사용합니다.
- 위치 좌표와 사용자 토큰은 로그와 AI 리뷰 입력에서 제거합니다.

## 현재 상태를 정확히 읽는 법

| 영역 | 현재 코드 있음 | 아직 필요한 검증·설정 |
|---|---|---|
| 모노레포·타입·테스트 | 있음 | CI와 실제 팀 운영 검증 |
| 모바일 기본 화면·코스 편집 | 있음 | iOS·Android 실기기 UX와 접근성 |
| 네이버 지도 래퍼 | 있음 | Client ID 등록, 개발 빌드, 약관 게이트 |
| 게이트웨이·Valhalla 어댑터 | 있음 | 실제 수도권 그래프, VM, 부하·장애 테스트 |
| Supabase 스키마·RLS | 있음 | 로컬 Docker DB 테스트와 Cloud 연결 |
| Google·Apple 로그인 골격 | 있음 | 공급자 콘솔, 리디렉션 URL, 실제 기기 검증 |
| 관리자 웹 골격 | 있음 | Vercel 배포, 최초 관리자 부여, 운영 감사 |
| 실측 품질 | 없음 | 대표 20개 코스 라이더 검증 |
| 법률·데이터 조건 | 체크리스트 있음 | 담당자 검토와 승인 |

“코드 있음”은 “출시 가능”과 다릅니다. 네이티브 SDK, 외부 계정, 실제 도로 안전성은 타입 검사만으로 보증할 수 없습니다.

## 확인 문제

1. 네이버 지도와 Valhalla가 분리된 이유는 무엇인가요?
2. 모바일이 Valhalla에 직접 요청하지 않는 이유 세 가지를 말해 보세요.
3. RLS가 있는데도 게이트웨이 인증이 필요한 이유는 무엇인가요?
4. `packages/domain`이 네이버 SDK 타입을 import하면 어떤 문제가 생기나요?
5. 추천 경로의 `dataConfidence: low`를 숨기면 왜 위험한가요?

## 완료 기준

- 위 구조를 보지 않고 다시 그릴 수 있습니다.
- 경로 요청과 코스 저장의 데이터 흐름을 각각 설명할 수 있습니다.
- 외부에 공개 가능한 키와 서버에만 있어야 하는 키를 구분할 수 있습니다.

