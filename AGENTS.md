# RideKorea 저장소 지침

## 로컬 앱 실행 불변 조건

- Android 로컬 개발의 표준 진입점은 저장소 루트의 `pnpm app:dev`이다.
- `app:dev`는 `apps/mobile/.env.local`이 없거나 예제 자리표시자를 포함해도, 저장소와 로컬 도구에서 안전하게 복구 가능한 공개 값으로 먼저 복구해야 한다.
- 유효한 기존 환경 값은 자동 복구 과정에서 덮어쓰지 않는다. Naver Client ID는 셸의 공개 환경 값 또는 생성된 Android manifest에서만, Supabase URL과 publishable key는 셸 또는 로컬 `supabase status -o env`에서만 복구한다.
- Supabase secret/service-role 키, JWT secret, Naver Client Secret은 모바일 환경 파일, 로그, 테스트 fixture, 문서, Git에 절대 기록하지 않는다.
- 자리표시자를 유효한 값으로 간주하거나 가짜 자격 증명으로 검사를 우회하지 않는다. 안전한 원본이 없으면 필요한 공개 값과 복구 명령을 명시해 실패한다.
- `.env`, `.env.local`, `apps/mobile/.env.local`은 Git 제외 상태를 유지한다. 예제 파일을 로컬 파일 위에 덮어쓰지 않는다.
- 앱 실행 환경 로직을 바꾸면 `scripts/app-runtime.test.mjs`의 자동 복구·기존 값 보존·비밀 미복사 계약을 함께 유지하고 `pnpm test:app-runtime`과 `pnpm app:env`를 실행한다.
- `pnpm app:env`는 파일 검사·복구만 수행하고 Docker나 개발 서버를 시작하지 않는다. 로컬 Supabase 최초 기동은 `pnpm app:dev` 또는 명시적인 `pnpm supabase:start`에서만 수행한다.
- 에뮬레이터 부팅 전 여유 공간이 부족하면 Gradle `clean`으로 재생성 가능한 Android 빌드 산출물만 자동 정리한다. AVD 사용자 데이터, Valhalla 그래프, Docker 데이터는 자동 삭제하지 않는다.

## Android 빌드 시간 불변 조건

- TypeScript 화면·상태·문구 변경은 Fast Refresh 또는 `pnpm app:dev`로 확인하고 네이티브 빌드를 실행하지 않는다.
- 로컬 Android 빌드는 반드시 `pnpm app:android:build`를 사용한다. 네이티브 의존성, Expo plugin 또는 `app.config.ts`를 변경했을 때만 `pnpm app:android:rebuild`를 사용한다.
- `expo run:android`, `expo prebuild`, `gradlew assemble*`를 직접 호출해 빌드 가드를 우회하지 않는다.
- 빌드 가드가 시간·디스크·중복 실행 제한으로 중단한 빌드를 자동 재시도하거나 `--force-clean`으로 우회하지 않는다. 원인을 보고하고 사용자의 명시적 요청을 기다린다.
- 로컬 작업 중 `e2e:android:build` 또는 전체 ABI 빌드는 사용자가 명시적으로 요청한 경우에만 실행한다.
