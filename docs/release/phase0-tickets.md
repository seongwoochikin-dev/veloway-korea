# Phase 0 작업 티켓 — Android 우선 / 개인 개발자 계정

결정 사항(2026-09-12): **1차 출시 대상은 Android**, 개발자 계정은 **개인**. iOS는 Android 베타 안정화 후 EAS로 추가한다.

이 문서는 codex가 바로 착수할 수 있는 단위로 쪼갠 작업 목록이다. 각 티켓은 독립 브랜치 하나와 관련 테스트·`pnpm verify` 통과를 전제로 한다. Codex가 구현하고 Claude가 출시 업무에 필요한 결과를 인계받는다.

## 저장소 규칙 (모든 티켓 공통)

- `app.config.ts`나 네이티브 의존성을 바꾼 티켓만 `pnpm app:android:rebuild`를 쓴다. 나머지는 Fast Refresh 또는 `pnpm app:dev`로 확인한다 (`AGENTS.md`).
- 새 화면·기능은 `docs/testing/feature-matrix.json`에 항목을 추가하고 `pnpm test:matrix`를 통과시킨다.
- 비밀 값(Supabase secret/service-role, Naver Client Secret, 키스토어 비밀번호)은 저장소·로그·fixture·문서에 절대 남기지 않는다.

---

## T1. EAS 빌드·제출 파이프라인 도입 (최우선)

**왜**: 현재 `eas.json`이 없고, prebuild가 만드는 `release` 빌드 타입이 debug 키스토어로 서명된다. 이 상태로는 Play에 업로드 자체가 불가능하다.

**할 일**
- 루트 또는 `apps/mobile`에 `eas.json` 추가. 프로필 4종:
  - `development` — dev client, internal 배포
  - `preview` — 내부 공유용 APK, internal 배포
  - `e2e` — 기존 `RIDEKOREA_E2E=true` 경로와 충돌 없이 동작 (`app.config.ts`의 `EAS_BUILD_PROFILE` 가드가 `e2e`만 허용하므로 프로필 이름을 반드시 `e2e`로 맞출 것)
  - `production` — AAB, `autoIncrement: true`
- `eas submit` 설정(Android track: `internal`).
- 서명은 EAS 관리 키스토어를 사용하고, 발급 후 **SHA-1 지문을 기록**한다(T7에서 사용).
- `apps/mobile/.gitignore`와 `android/` 미추적 상태는 유지한다.

**완료 기준**
- `eas build --profile preview --platform android` 성공 로그.
- `production` 프로필 빌드 산출물이 AAB이고 debug 서명이 아님을 확인.
- `RIDEKOREA_E2E=true`가 `production` 프로필에서 여전히 차단되는지 테스트로 고정.

---

## T2. 앱 아이덴티티 자산

**왜**: `app.config.ts`에 `icon`·`splash`가 없고 `adaptiveIcon`에 `foregroundImage`가 없다. 지금 빌드하면 Expo 기본 아이콘이 나간다.

**할 일**
- `apps/mobile/assets/`에 아이콘 1024×1024, adaptive foreground, 스플래시 추가.
- `app.config.ts`에 `icon`, `splash`, `android.adaptiveIcon.foregroundImage`, `android.versionCode` 연결.
- 기존 `#DDF7E8` 배경색과 `apps/mobile/src/theme.ts`, `docs/ui-principles.md`의 톤을 따른다.

**완료 기준**: 에뮬레이터 런처와 스플래시에서 RideKorea 자산이 보인다. `pnpm app:android:rebuild` 필요.

---

## T3. "정보 / 법적 고지" 화면 (출시 차단 해제)

**왜**: `apps/mobile/src` 전체에 OSM·ODbL·라이선스·저작자 표시 문자열이 **0건**이다. OSM 파생 경로를 표시하는 이상 표시 의무 위반이고, 네이버 SDK도 법적 공지 노출 요건이 있다.

**할 일** — 프로필 탭 하위에 화면 1개 신설:
- `© OpenStreetMap contributors` + ODbL 고지
- 네이버 지도 법적 공지 / 로고 요건 충족
- 고도 데이터 제공자 저작자 표시
- 오픈소스 라이선스 목록
- 개인정보처리방침 / 이용약관 외부 링크 (URL은 T8에서 확정, 우선 상수로 분리)
- 앱 버전 + `GRAPH_VERSION` 표시 (장애 신고 시 필수 정보)
- 문의 연락처

**완료 기준**: Maestro 시나리오 추가, `feature-matrix.json` 등록, 스크린리더 레이블 확인(`docs/ui-principles.md` 기준).

---

## T4. 한국 접근권한 고지 화면

**왜**: 정보통신망법상 국내 배포 앱은 최초 실행 시 접근 권한을 **필수/선택으로 구분 고지**하고, 선택 권한 거부 시에도 서비스 이용이 가능함을 안내해야 한다. 현재 이 화면이 없다.

**할 일**
- 최초 실행 1회 고지 화면. 위치 = **선택** 권한으로 분류(현 설계는 백그라운드 GPS·주행 기록 없음).
- 각 권한의 사용 목적을 한 줄로 명시. `expo-location` 플러그인의 `locationWhenInUsePermission` 문구와 일치시킨다.
- 거부해도 앱이 정상 동작하는지 확인 (경로 설계는 지도 탭으로 시작점 지정 가능해야 함).

**완료 기준**: 권한 거부 경로 Maestro 시나리오, `feature-matrix.json`의 `place-search-location` 실패 케이스에 연결.

---

## T5. 안전 면책 고지

**왜**: 실제 도로 주행을 유도하는 앱이다. 경로 안전성 비보증과 도로교통법 준수 책임을 명시해야 한다. 이미 `services/routing-gateway/src/roadSafety.ts`가 "보정된 사고 확률이 아님"을 코드 주석으로 밝히고 있는데, 이 사실이 사용자에게 전달되지 않는다.

**할 일**: 최초 1회 고지 + T3 정보 화면 상시 노출. 기존 `RouteSafetySummary.tsx`의 위험 배지 문구와 일관성 유지.

---

## T6. 커뮤니티 차단(block) 기능 점검

**왜**: UGC 앱 심사 요건은 신고 + **차단** + 24시간 내 조치 + 연락처를 모두 요구한다. 현재 신고·숨김은 있으나 사용자 차단이 확인되지 않았다.

**할 일**: 차단 기능 존재 여부 확인 → 없으면 추가(RLS 포함, 차단한 사용자의 코스가 목록에서 사라져야 함). 운영 SLA를 `docs/`에 문서화.

**주의**: RLS 변경은 Codex가 소유권과 접근 권한을 검증한다. `pnpm supabase:test`와 `pnpm supabase:advisors`를 반드시 통과시킨다.

---

## T7. 네이버 지도 릴리스 키 등록 (사용자 + codex 협업)

**왜**: NCP Android 앱 키는 `패키지명 + 서명 인증서 SHA-1`에 묶인다. T1에서 EAS 키스토어가 생기면 debug 지문과 달라지므로, 등록하지 않으면 **릴리스 빌드에서 지도가 백지로 뜬다.** 베타 배포 첫날 사고 1순위다.

**할 일**
- T1 완료 후 `eas credentials`로 릴리스 SHA-1 확인.
- NCP 콘솔에 `kr.co.ridekr.app` + 릴리스 SHA-1 등록 (사용자 작업).
- Google OAuth 클라이언트에도 동일 SHA-1 등록 → 릴리스 빌드 로그인 확인.
- `preview` 프로필 APK를 실기기에 설치해 **지도 렌더링 + 로그인**을 실제로 확인한 뒤에야 T8로 넘어간다.

---

## T8. 운영 가시성 — Sentry + OTA

**왜**: 크래시 모니터링이 없어 출시 후 원인 추적이 불가능하고, `expo-updates`가 없어 문구 수정 하나에도 스토어 심사를 기다려야 한다. 베타 기간에 비용이 가장 큰 항목이다.

**할 일**
- `@sentry/react-native` 도입. **위치 좌표·경로 전체·OAuth 토큰은 전송 전에 제거**한다(`docs/learning-guide/07-routing-gateway-api.md:168`의 로그 원칙을 클라이언트에도 적용).
- `expo-updates` 도입, 채널을 EAS 빌드 프로필과 맞춘다.
- 두 SDK 모두 네이티브 변경이므로 `pnpm app:android:rebuild` 필요.

---

# 사용자가 직접 해야 하는 것 (병렬, 오늘 시작)

## A. Play Console 개인 계정 — 크리티컬 패스

개인 계정이므로 **정식 출시 전 클로즈드 테스트에 12명이 14일 연속 참여**해야 한다(정책이 자주 바뀌므로 콘솔에서 현재 조건 확인). 코드보다 이 일정이 더 길다.

1. Play Console 등록(1회 $25) → 개인 신원 확인 완료까지 며칠 소요.
2. **테스터 12명 이상 모집 시작** — 수도권 라이더 커뮤니티·지인. Google 계정 이메일이 필요하다.
3. 앱 생성 → 클로즈드 테스트 트랙 생성. T1~T7이 끝나는 대로 첫 빌드를 올려 14일 카운트를 시작한다.

> 참고: Play는 개인 개발자도 스토어 등록정보에 개발자 이름과 주소를 공개한다. 실거주지 노출이 부담되면 등록 전에 대체 주소 수단을 정해두는 편이 낫다.

## B. 법적 문서 및 URL

- 개인정보처리방침, 이용약관 작성 → 공개 URL 호스팅(`apps/admin`의 Vercel 도메인 재사용 가능).
- **웹 계정 삭제 요청 페이지** — Play는 앱 내 삭제 버튼과 별개로 웹 URL을 요구한다.
- 처리방침에 "실시간 위치 기록을 저장하지 않는다"는 현재 설계를 그대로 명시하면 심사와 신뢰 양쪽에 유리하다.

## C. 법률 검토

- 위치정보법상 위치기반서비스사업 신고(방송통신위원회) 대상 여부. 단말 위치만 이용하고 개인위치정보를 저장하지 않는 구조라 면제 여지가 있으나 판단은 전문가 확인이 필요하다. 1인 창업·소상공인 특례도 함께 확인.
- 네이버 지도 SDK 위에 OSM/Valhalla 파생 경로를 오버레이하는 것이 현행 약관상 허용되는지 — `docs/legal-and-data-gate.md`의 첫 항목이자 **제품 구조 자체를 뒤집을 수 있는 유일한 항목**이다. 가장 먼저 답을 받아야 한다.
- 결과를 `docs/legal-and-data-gate.md`에 담당자·검토일·근거 링크와 함께 기록한다.

## D. 프로덕션 백엔드 (Phase 2와 병행 준비)

Supabase 프로덕션 프로젝트, routing-gateway 배포처, Valhalla 그래프 서버(사양·비용·그래프 교체 및 롤백 절차)를 결정한다. 게이트웨이는 프로덕션에서 `AUTH_REQUIRED=true`와 HTTPS가 강제되어야 한다.

---

# 권장 순서

```
오늘        A(계정·테스터 모집), C(네이버 약관 질의)  ← 리드타임이 가장 길다
1~2주차     T1 → T2 → T7  (릴리스 빌드가 실기기에서 지도·로그인까지 동작)
2~3주차     T3, T4, T5    (심사 차단 요소 해제)
3주차       T6, T8, B     (UGC 요건 + 운영 가시성 + 법적 URL)
그 다음     Phase 2 백엔드 → 클로즈드 테스트 업로드 → 14일 카운트
```

T7까지 끝나 **릴리스 서명 빌드에서 지도가 실제로 뜨는 것을 확인**하기 전에는 나머지 작업의 우선순위를 올리지 않는다. 여기서 막히면 제품 구조를 다시 봐야 하기 때문이다.
