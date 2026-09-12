# RideKorea 출시 준비 감사 (2026-09-12)

현재 저장소를 출시 관점에서 감사한 결과다. 기준: Google Play 비공개 테스트 → 공개 베타 → 정식 출시, iOS는 TestFlight.

판정: **스토어 업로드 가능한 상태가 아니다.** 앱 코드 품질 문제가 아니라, 스토어 심사와 한국 법령이 요구하는 산출물이 아직 저장소에 하나도 없기 때문이다.

`pnpm typecheck`는 2026-09-12 기준 전체 통과(4개 워크스페이스).

## 1. 현재 확보된 것

| 항목 | 상태 |
| --- | --- |
| 모노레포, 도메인 로직, 게이트웨이, Supabase 스키마·RLS | 있음 |
| Android 개발 빌드 실행 경로(`pnpm app:dev`) | 있음 |
| E2E(Maestro) 시나리오, 기능 매트릭스 | 있음 |
| CI(typecheck·test·build·Supabase 테스트) | 있음 |
| 계정 삭제 Edge Function + 앱 내 삭제 버튼 | 있음 (`apps/mobile/src/features/profile/ProfileScreen.tsx:23`) |
| 법무 게이트 문서 | 있음, 단 **전 항목 미승인** (`docs/legal-and-data-gate.md`) |

## 2. P0 — 이것이 없으면 스토어에 올릴 수 없다

### 2.1 빌드·서명 파이프라인 부재
- `eas.json`이 저장소에 없다. 스토어 제출용 빌드 프로필(`development` / `preview` / `production`)과 `eas submit` 설정이 전혀 정의되어 있지 않다.
- `apps/mobile/android/`는 Git에 추적되지 않는 prebuild 산출물이고, 생성된 `build.gradle`의 `release` 빌드 타입이 **debug 키스토어로 서명**된다(`signingConfig signingConfigs.debug`). 이 상태의 AAB는 Play에 업로드할 수 없다. → EAS 관리 서명으로 가거나, 릴리스 키스토어를 별도 보관해야 한다.
- `app.config.ts`에 `android.versionCode` / `ios.buildNumber`가 없다. 업로드마다 빌드 번호가 올라가야 하므로 `autoIncrement` 또는 명시적 관리 정책이 필요하다.
- iOS 네이티브 프로젝트가 없고 개발 환경이 Linux다. iOS는 **EAS Build 클라우드 + Apple Developer Program($99/년) 가입이 선행 조건**이다.

### 2.2 앱 아이덴티티 자산 부재
- `app.config.ts`에 `icon`, `splash`가 없고 `adaptiveIcon`은 `backgroundColor`만 있다(`foregroundImage` 없음). 지금 빌드하면 Expo 기본 아이콘이 박힌다 → 스토어 심사에서 브랜드 자산 누락으로 반려 사유가 된다.
- 필요한 것: 1024×1024 앱 아이콘, Android adaptive foreground, 스플래시, Play 피처 그래픽(1024×500), 스크린샷(폰 최소 2장, 권장 4~8장 / iOS는 6.9"·6.5" 세트).

### 2.3 법적 고지·표시 의무 미이행 (앱 내 화면 자체가 없음)
`apps/mobile/src` 전체에서 OpenStreetMap·ODbL·오픈소스 라이선스·저작자 표시 문자열이 **하나도 검색되지 않는다.**
- OSM 파생 경로를 표시하는 이상 `© OpenStreetMap contributors` 표시와 ODbL 파생 데이터 고지가 필요하다.
- 네이버 지도 SDK는 로고·법적 공지 노출 요건이 있다.
- 고도 데이터 제공자 저작자 표시.
→ **"정보/약관" 화면 1개**(라이선스, 데이터 출처, 개인정보처리방침 링크, 이용약관 링크, 앱 버전)가 반드시 필요하다.

### 2.4 개인정보·약관 문서 부재
- 개인정보처리방침, 이용약관이 저장소에 없고 공개 URL도 없다. Play 콘솔·App Store Connect 모두 **URL 입력이 필수 항목**이다.
- Play는 앱 내 계정 삭제와 별개로 **웹에서 접근 가능한 계정·데이터 삭제 요청 URL**을 요구한다. 지금은 앱 내 버튼만 있다.
- 위치정보를 다루므로 처리방침에 수집 항목·보유 기간·제3자 제공 여부를 명시해야 한다. 현재 설계는 "실시간 위치 기록을 보관하지 않음"이므로 그 사실을 그대로 쓰는 게 유리하다.

### 2.5 한국 규제 (법무 확인 필요, 코드로 해결 불가)
- **위치정보법**: 위치기반서비스사업 신고(방송통신위원회) 대상인지 확인 필요. 단말 자체 위치만 이용하고 개인위치정보를 수집·저장하지 않는 구조라면 면제 여지가 있으나, 판단은 법률 검토가 필요하다. 1인 창업·소상공인 특례도 함께 확인.
- **정보통신망법 접근권한 고지**: 한국 배포 앱은 최초 실행 시 필수/선택 접근 권한을 구분해 고지하고, 선택 권한은 거부해도 서비스 이용이 가능함을 안내해야 한다. 현재 앱에 해당 화면이 없다. 위치 권한은 "선택"으로 분류하는 것이 맞다.
- **안전 면책**: 실제 도로 주행을 유도하는 앱이다. 이용약관에 경로 안전성 비보증·법규 준수 책임 고지가 필요하고, 앱 내에도 최초 1회 고지가 바람직하다.

### 2.6 UGC(커뮤니티) 심사 요건
커뮤니티·신고 기능이 있으므로 Apple 심사 기준(1.2 User-Generated Content)상 다음이 모두 필요하다: 부적절 콘텐츠 필터링, **신고 수단**, **사용자 차단 기능**, 신고 후 24시간 내 조치 약속, 운영자 연락처. 현재 신고·숨김은 있으나 **차단(block)** 기능과 운영 SLA 문서를 확인해야 한다.

## 3. P1 — 출시는 가능하나 운영이 불가능해지는 항목

- **크래시/에러 모니터링 없음.** `@sentry/react-native` 등 미도입. 출시 후 크래시 원인을 알 수 없다.
- **OTA 업데이트 없음.** `expo-updates` 미도입. 문구 하나 고치는 데도 스토어 심사를 기다려야 한다. 베타 단계에서 특히 비용이 크다.
- **프로덕션 백엔드 미정.** `routing-gateway` 배포처, Valhalla 그래프 서버(사양·비용·그래프 재빌드 주기·`GRAPH_VERSION` 롤백), Supabase 프로덕션 프로젝트가 모두 로컬 전제다. 게이트웨이는 프로덕션에서 `AUTH_REQUIRED=true` + HTTPS + rate limit가 강제되는지 확인 필요.
- **네이버 지도 릴리스 키 등록.** NCP 콘솔의 Android 앱 키는 패키지명 + **서명 인증서 SHA-1** 조합에 묶인다. 릴리스 서명키(EAS 관리 키 포함)의 SHA-1을 등록하지 않으면 **릴리스 빌드에서 지도가 백지로 뜬다.** 베타 배포 사고 1순위.
- **Google OAuth 릴리스 SHA-1** 동일 문제. Apple 로그인은 iOS에서 소셜 로그인 제공 시 필수 제공.
- **Play 개인 개발자 계정 요건.** 신규 개인 계정은 정식 출시 전 클로즈드 테스트에 일정 인원(현행 12명)이 14일 연속 참여해야 한다. 정책이 자주 바뀌므로 콘솔에서 현재 조건을 확인하고 **테스터 모집을 지금부터 시작**해야 한다. 이게 실질적으로 가장 긴 리드타임이다.

## 4. 단계별 계획

### Phase 0 — 릴리스 인프라 구축 (코드 작업, codex)
1. `eas.json` 추가: `development`(dev client) / `preview`(내부 APK) / `production`(AAB·IPA) 프로필, `autoIncrement: true`, `e2e` 프로필과의 충돌 없음 확인.
2. `app.config.ts`에 `icon`, `splash`, `adaptiveIcon.foregroundImage`, `android.versionCode`, `ios.buildNumber` 추가.
3. "정보/약관" 화면 신설: OSM·네이버·고도 데이터 저작자 표시, 오픈소스 라이선스 목록, 처리방침·약관 링크, 앱 버전, 문의 연락처.
4. 한국 접근권한 고지 화면(최초 실행 1회, 필수/선택 구분).
5. 안전 면책 고지(최초 1회 + 정보 화면 상시 노출).
6. 커뮤니티 차단(block) 기능 유무 확인, 없으면 추가.
7. Sentry 도입(위치 좌표·토큰 마스킹 전제), `expo-updates` 도입.

### Phase 1 — 계정·문서 (사용자 직접, 병렬 진행)
8. Google Play Console 계정($25, 개인/사업자 결정), Apple Developer Program($99/년).
9. 개인정보처리방침·이용약관 작성 → 공개 URL 호스팅(admin Vercel 도메인 재사용 가능) + 계정 삭제 요청 웹 페이지.
10. `docs/legal-and-data-gate.md` 6개 항목 실제 승인 기록(담당자·검토일·근거 링크).
11. 위치정보법 신고 필요 여부 법률 검토.
12. NCP 네이버 지도: 릴리스 SHA-1 등록, 상용 이용 조건·쿼터 확인.

### Phase 2 — 프로덕션 백엔드
13. Supabase 프로덕션 프로젝트 + migration 적용 + `supabase db advisors` 무경고 + 백업 정책.
14. routing-gateway 배포(HTTPS, JWT 검증 ON, rate limit, 캐시 키에 `GRAPH_VERSION` 포함).
15. Valhalla 그래프 서버 배포 + 그래프 버전 교체·롤백 절차 문서화 + 헬스체크.
16. 수도권 대표 코스 20개 실측(README의 출시 차단 조건).

### Phase 3 — 비공개 베타
17. 내부 테스트 트랙 업로드 → 실기기 스모크(지도 렌더링, 로그인, 경로 생성, GPX 공유, 계정 삭제).
18. 클로즈드 테스트 트랙 + 테스터 12명 이상 모집, 14일 연속 참여 카운트 시작.
19. TestFlight 병행.

### Phase 4 — 정식 출시
20. Data Safety 양식(Play) / Privacy Nutrition Label(Apple) 작성 — 위치·계정 데이터 항목 정확히 기재.
21. 스토어 등록정보(설명, 스크린샷, 피처 그래픽), 콘텐츠 등급 설문.
22. 단계적 출시(5% → 100%) + 크래시율 모니터링 + 롤백 기준 사전 합의.

## 5. 리드타임이 긴 것부터 지금 시작할 것

1. Play 개인 계정 클로즈드 테스트 14일 요건 → **테스터 모집이 가장 오래 걸린다.**
2. Apple Developer Program 가입 심사(개인 며칠, 사업자 D-U-N-S 필요 시 수 주).
3. 법률 검토(위치정보법, 네이버 약관).
4. Valhalla 그래프 서버 구축·실측 20개 코스.
