# RideKorea

수도권 자전거 라이더를 위한 코스 설계·추천·공유 앱의 모노레포입니다.

앱 개발을 처음부터 공부하며 진행하려면 [프로젝트 학습 가이드](docs/learning-guide/README.md)에서 전체 그림과 단계별 실습 순서부터 시작하세요.

## 구성

- `apps/mobile`: Expo SDK 57 + Expo Router 모바일 앱
- `apps/admin`: 신고 검토용 Next.js 16 관리자 웹
- `packages/domain`: 공급자 중립 지도·라우팅 계약, 지리/GPX 로직
- `services/routing-gateway`: JWT 검증, 요청 제한, 캐시, Valhalla 정규화
- `supabase`: PostGIS 스키마, RLS, 원자적 RPC, DB 테스트
- `infra/valhalla`: Valhalla 3.8.3 운영 구성

## 로컬 시작

Node.js 22 이상, pnpm 11, Android SDK와 Docker가 필요합니다. 최초 설정과 장애 복구는 [앱 개발 실행 가이드](docs/learning-guide/12-app-development-run-guide.md)를 따르세요.

```bash
pnpm install
pnpm app:dev
```

`app:dev`는 타입·테스트와 도구 검사를 마친 뒤 복구 가능한 로컬 공개 환경 설정을 채우고, 에뮬레이터, Valhalla, 게이트웨이와 실제 경로 canary를 통과한 다음 RideKorea를 엽니다. 환경만 확인하려면 `pnpm app:env`, 상태만 보려면 `pnpm app:status`, 종료하려면 `pnpm app:stop`을 사용합니다.

Android 개발 APK가 필요하면 `pnpm app:android:build`를 사용합니다. 이 명령은 중복·전체 ABI·무제한 빌드를 막는 로컬 가드를 거치며, 네이티브 설정을 실제로 바꾼 경우에만 `pnpm app:android:rebuild`가 필요합니다.

Valhalla 그래프를 준비하기 전에는 개발 전용 모의 공급자로 앱→게이트웨이→지도 경로선 흐름을 확인할 수 있습니다. 반환 경로는 직선 기반 시각 테스트 데이터이며 실제 주행에 사용하면 안 됩니다.

```bash
pnpm --filter @veloway/routing-gateway dev:mock
adb reverse tcp:4100 tcp:4100
```

네이버 지도는 Expo Go에서 실행되지 않습니다. Client ID를 설정한 후 Expo 개발 빌드를 사용하세요. 키가 없는 상태에서도 도메인과 게이트웨이 테스트는 실행할 수 있습니다.

Supabase CLI와 Docker가 설치된 환경에서는 다음 순서로 로컬 DB를 검증합니다.

```bash
# 최초 1회: 로컬 Supabase 포트를 127.0.0.1에만 바인딩하는 전용 네트워크
docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 ridekorea-local

pnpm supabase:start
pnpm supabase:reset
pnpm supabase:test
pnpm supabase:advisors
```

Android 에뮬레이터가 로컬 API에 접근하도록 `adb reverse tcp:54321 tcp:54321`을 실행하고,
`apps/mobile/.env.local`에는 `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`과
`supabase status -o env`에 표시되는 `PUBLISHABLE_KEY`만 설정합니다. `SECRET_KEY`나
`SERVICE_ROLE_KEY`는 모바일 환경 파일에 넣지 않습니다.

계정 삭제 Edge Function에는 서버 전용 `SUPABASE_SECRET_KEY`와 `SUPABASE_PUBLISHABLE_KEY`를 설정하고 JWT 검증을 켠 상태로 배포합니다. 두 값은 모바일이나 `NEXT_PUBLIC_` 환경에 넣지 않습니다.

새 Supabase 프로젝트는 Data API 자동 노출이 꺼져 있을 수 있습니다. 초기 migration이 필요한 `GRANT`와 RLS를 모두 선언하므로 둘을 분리해 제거하지 마세요.

## Claude 리뷰

변경을 커밋하고 다음을 실행합니다.

```bash
REVIEW_INTENT="코스 생성 수직 슬라이스" pnpm review:claude origin/main
```

스크립트는 diff의 일반적인 비밀 패턴을 가린 뒤 Claude를 읽기 전용 plan 모드로 호출합니다. 보안·RLS·인증·라우팅·데이터 손실 가능성이 있는 변경은 Claude Opus 5, 일반 앱 코드는 Sonnet, 문서 전용 변경은 Haiku로 자동 라우팅합니다. 위험 변경이 하나라도 섞이면 전체를 Opus 5로 검토합니다.

수동으로 검토 등급을 올릴 수도 있습니다.

```bash
REVIEW_TIER=critical REVIEW_INTENT="계정 삭제 경계 재검토" pnpm review:claude origin/main
```

P0/P1은 수정 또는 근거 있는 반박 후 재검토해야 합니다. 최종 병합은 사람이 승인합니다.

개발 실행 시에는 변경된 diff만 자동 검토하며 같은 diff는 캐시합니다. 병합 전 필수 검토는 다음 명령을 사용합니다.

```bash
pnpm review:claude:required
```

## 출시 차단 조건

[지도·데이터 게이트](docs/legal-and-data-gate.md)를 승인하고, 수도권 대표 코스 20개 실측 및 RLS 보안 검증을 마치기 전에는 외부 베타를 배포하지 않습니다.
