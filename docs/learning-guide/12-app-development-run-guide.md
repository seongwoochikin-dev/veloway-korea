# 12. RideKorea 앱 개발 실행 가이드

이 문서는 개발 PC를 켠 뒤 RideKorea를 오류 없이 실행하고, 문제가 생겼을 때 원인을 순서대로 찾기 위한 실전 안내서입니다. 명령은 저장소 루트에서 실행합니다.

```bash
cd "/home/swoo/Documents/ChatGPT/ride-kr"
```

## 가장 먼저 기억할 명령

일반적인 개발 시작은 다음 명령 하나로 통일합니다.

```bash
pnpm app:dev
```

이 명령은 타입·테스트와 도구 검사를 마친 뒤 복구 가능한 로컬 공개 환경 변수를 채우고, 에뮬레이터, Valhalla, 라우팅 게이트웨이, 실제 한강 경로, Android 포트 연결을 검사한 다음 Metro와 RideKorea를 엽니다. 결정적인 검사가 실패하면 고장 난 상태로 앱을 열지 않습니다.

## 최초 1회 준비

### 1. 도구 확인

```bash
node --version
pnpm --version
java -version
adb version
emulator -version
docker --version
docker compose version
claude --version
```

기준은 Node.js 22 이상, pnpm 11, Java 17 이상입니다. `command not found`가 나오면 해당 도구를 설치한 뒤 새 터미널을 엽니다. 프로젝트 의존성은 다음처럼 설치합니다.

```bash
pnpm install --frozen-lockfile
```

### 2. Android 에뮬레이터 준비

Android Studio의 Device Manager에서 안정 버전 Google APIs x86_64 이미지를 사용해 `Pixel_7` AVD를 만듭니다. Beta, Preview, `ps16k` 이미지는 저장소 URL이 사라져 404가 발생할 수 있으므로 개발 기본 이미지로 사용하지 않습니다.

설치된 AVD를 확인합니다.

```bash
emulator -list-avds
```

기본 이름이 다르면 `RIDEKOREA_ANDROID_AVD`로 지정할 수 있습니다.

```bash
RIDEKOREA_ANDROID_AVD=내_AVD_이름 pnpm app:dev
```

### 3. 모바일 환경 변수

`apps/mobile/.env.local`에 다음 공개 설정만 둡니다.

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://프로젝트.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=publishable_key
EXPO_PUBLIC_ROUTING_API_URL=http://localhost:4100
EXPO_PUBLIC_NAVER_MAP_CLIENT_ID=네이버_클라이언트_ID
```

Supabase 모바일 키는 현재 형식인 `sb_publishable_...`만 사용합니다. 기존 `anon` JWT나 `sb_secret_...`/service-role 키를 이 변수에 넣으면 안전 검사에서 거부합니다.

`pnpm app:dev`와 `pnpm app:env`는 자리표시자나 누락 값을 발견하면 셸의 유효한 `EXPO_PUBLIC_*` 값, 기존 Android 개발 빌드의 공개 Naver Client ID, 로컬 `supabase status -o env`의 URL과 publishable key 순서로 복구합니다. 유효한 기존 값은 덮어쓰지 않으며 secret/service-role 키는 읽거나 복사하지 않습니다. `app:dev`는 로컬 Supabase 설정이 아직 생성되지 않았다면 개발 스택을 시작할 수 있지만, 환경만 검사하는 `app:env`는 서비스를 시작하지 않습니다.

환경만 미리 복구하고 검사할 수 있습니다.

```bash
pnpm app:env
```

복구할 원본이 없는 Naver Client ID는 Naver Cloud Console에서 발급받아 직접 입력해야 합니다. 이 경우 `pnpm app:env`가 계속 실패하도록 두어 잘못된 ID로 네이티브 빌드를 만들지 않습니다.

다음 값은 절대 모바일 환경 파일에 넣지 않습니다.

- Supabase secret 또는 service-role 키
- 네이버 Client Secret
- 데이터베이스 비밀번호
- OAuth 사용자 토큰과 JWT
- Android/iOS 서명 키

### 4. Naver 지도 등록

- 애플리케이션 이름: `RideKorea`
- Android 패키지: `kr.co.ridekr.app`
- 테스트 전용 패키지: `kr.co.ridekr.app.e2e`
- Client ID가 `apps/mobile/.env.local`과 일치해야 합니다.

패키지 등록이나 네이티브 설정을 바꾼 뒤에는 개발 빌드를 다시 만듭니다.

```bash
pnpm app:android:rebuild
```

### 5. Valhalla 그래프

그래프 준비 상태를 확인합니다.

```bash
pnpm valhalla:check
```

처음 한 번만 OSM 원본을 내려받고 그래프를 생성합니다. 자세한 절차는 `infra/valhalla/README.md`를 따릅니다. `app:dev`는 기존 그래프를 자동으로 시작하지만 그래프를 자동 재생성하지는 않습니다.

필수 파일은 다음 두 개입니다.

```text
infra/valhalla/data/valhalla.json
infra/valhalla/data/valhalla_tiles.tar
```

## 매일 앱 실행

### 1. 표준 실행

```bash
cd "/home/swoo/Documents/ChatGPT/ride-kr"
pnpm app:dev
```

정상이라면 다음 단계가 차례대로 표시됩니다.

```text
✓ 타입 검사와 단위·통합 테스트
✓ 개발 도구
✓ 모바일 환경 자동 복구 (필요한 경우에만 표시)
✓ 모바일 환경 변수
✓ Android 기기 또는 에뮬레이터
✓ Valhalla healthy
✓ 라우팅 게이트웨이 healthy
✓ 실제 경로 canary
✓ adb reverse
✓ Metro
✓ RideKorea 실행 완료
```

Claude는 diff가 변경된 경우에만 실행됩니다. 같은 diff는 캐시를 사용합니다. Claude 토큰이나 로그인이 만료되면 앱 개발은 계속할 수 있지만 `review_pending`으로 남아 병합 전 재검토가 필요합니다.

### 2. 상태만 확인

```bash
pnpm app:status
```

정상 상태의 예시는 다음과 같습니다.

```text
Android: emulator-5554:device
Metro: healthy
Gateway: healthy
Valhalla: healthy
tcp:8081, tcp:4100
```

### 3. 검사만 실행

앱을 열지 않고 환경과 실제 경로까지 확인하려면 다음을 사용합니다. 복구 가능한 공개 환경 값이 누락된 경우 `.env.local`은 갱신될 수 있지만 Docker 서비스는 새로 시작하지 않습니다.

```bash
pnpm app:check
```

## 앱 실행 후 5분 스모크 체크

1. `코스 설계` 탭에서 Naver 지도가 표시되는지 확인합니다.
2. 지도 두 곳을 눌러 출발점과 도착점을 만듭니다.
3. `균형`, `안전`, `업힐 회피`, `포장 우선`을 각각 선택합니다.
4. `추천 코스 보기`를 눌러 거리·시간·안전 점수가 표시되는지 확인합니다.
5. 경로선을 다른 후보로 바꿔 지도 오버레이가 바뀌는지 확인합니다.
6. `GPX 공유`를 눌러 운영체제 공유 창이 열리는지 확인합니다.
7. 앱을 닫았다 열어 경유점 초안이 복구되는지 확인합니다.
8. `둘러보기`, `저장`, `내 정보` 탭이 열리는지 확인합니다.
9. 로그인 화면에서 Google·Apple 버튼이 보이는지 확인합니다.

자동 Android UI 검증은 Maestro가 설치된 환경에서 실행합니다.

```bash
pnpm test:e2e:android
```

## 변경 종류별 실행 방법

| 변경 | 필요한 작업 |
|---|---|
| TypeScript 화면·상태·문구 | Fast Refresh 또는 `pnpm app:dev` |
| 네이티브 패키지, Expo plugin, `app.config.ts` | `pnpm app:android:rebuild` |
| 개발 APK만 다시 컴파일·설치 | `pnpm app:android:build` |
| 라우팅 게이트웨이 코드 | `pnpm app:stop` 후 `pnpm app:dev` |
| DB migration·RLS·RPC | `pnpm supabase:reset`, `pnpm supabase:test`, `pnpm supabase:advisors` |
| OSM PBF·Valhalla 설정 | 그래프 재생성 후 `pnpm valhalla:smoke` |
| PR 제출 전 전체 검증 | `pnpm verify:full`, `pnpm review:claude:required` |

`pnpm verify:full`은 로컬 Supabase DB를 초기화합니다. 보존할 로컬 데이터가 없는 테스트 환경에서만 실행합니다.

### Android 빌드 시간 가드

`app:android:build`와 `app:android:rebuild`는 모든 로컬 세션에서 같은 빌드 가드를 사용합니다. 가드는 다음 조건을 강제합니다.

- 전체 실행 시간이 12분을 넘으면 빌드 프로세스 그룹을 종료합니다.
- 새/clean 빌드는 시작 전 여유 공간이 8 GiB 미만이면 즉시 실패합니다. 같은 네이티브 설정의 캐시된 증분 빌드는 4 GiB부터 허용하고, 실행 중 2 GiB 미만으로 줄면 모두 중단합니다.
- 연결된 Android 기기에 필요한 ABI 하나만 빌드합니다. 연결 기기가 없으면 `x86_64` 에뮬레이터용으로 제한합니다.
- 동시에 두 Android 빌드를 실행하지 않습니다.
- 성공한 네이티브 설정의 지문을 `.git`에 보관합니다. 다른 대화 세션이 같은 설정으로 `rebuild`를 다시 요청해도 clean 단계를 생략합니다.
- APK만 빌드·설치하고 Metro를 장시간 붙잡지 않습니다. 실행은 `pnpm app:dev`가 담당합니다.

`app:android:rebuild`는 Git에서 제외된 `apps/mobile/android` 생성 폴더를 일반 앱 설정으로 다시 만들 수 있습니다. `--force-clean`은 자동으로 사용하지 말고, 가드가 생략한 clean 빌드를 사람이 명시적으로 요구한 경우에만 사용합니다. `e2e:android:build`는 별도의 CI/E2E 명령이므로 일상 개발 빌드로 사용하지 않습니다.

## E2E 전용 앱

인증 자동 테스트는 운영 앱을 우회하지 않고 별도 패키지를 사용합니다.

```bash
pnpm app:check
pnpm e2e:android:build
pnpm test:e2e:android:auth
```

- 앱 이름: `RideKorea E2E`
- 패키지 ID: `kr.co.ridekr.app.e2e`
- 데이터: 로컬 Supabase에 자동 생성되는 테스트 사용자와 공개 코스
- 운영 제한: 로컬 실행과 명시적인 `e2e` 프로필 외의 모든 원격 빌드에서 E2E 플래그를 켜면 빌드가 실패합니다.

## 안전하게 종료하기

Codex 실행 관리자가 시작한 Metro와 게이트웨이를 종료합니다.

```bash
pnpm app:stop
```

Valhalla는 다음 실행을 빠르게 하기 위해 유지됩니다. 컨테이너까지 멈추려면 다음을 사용합니다.

```bash
docker compose -f infra/valhalla/compose.local.yaml stop
```

컨테이너를 제거하되 그래프 파일을 보존하려면 다음을 사용합니다.

```bash
docker compose -f infra/valhalla/compose.local.yaml down
```

Android 에뮬레이터는 창의 닫기 버튼이나 Android Studio Device Manager의 Stop으로 종료합니다.

## 문제 해결 결정표

### `command not found`

확인:

```bash
command -v pnpm
command -v adb
command -v emulator
command -v docker
```

도구를 설치했는데도 보이지 않으면 새 터미널을 열고 Android SDK의 `platform-tools`와 `emulator`가 PATH에 포함됐는지 확인합니다.

### `adb devices`가 비어 있음

```bash
adb devices -l
emulator -list-avds
```

AVD가 꺼져 있으면 `pnpm app:dev`가 `Pixel_7`을 자동 부팅합니다. `offline`이면 에뮬레이터를 정상 종료한 뒤 다시 시작합니다. `unauthorized`인 실제 기기는 USB 디버깅 승인 창을 확인합니다.

에뮬레이터 시작에 필요한 여유 공간이 5 GiB보다 적으면 `app:dev`가 먼저 Gradle의 재생성 가능한 Android 빌드 산출물을 정리합니다. 정리 후에도 부족하면 소스나 AVD 데이터를 임의로 지우지 않고 현재 여유 공간을 표시해 중단합니다.

### 시스템 이미지 다운로드 404

Android Studio SDK Manager에서 Beta/Preview/16KB 실험 이미지를 해제하고 안정 API의 `Google APIs x86_64` 이미지를 선택합니다. 실패한 beta URL을 반복 다운로드하지 않습니다.

### RideKorea 아이콘이 없거나 앱이 열리지 않음

```bash
adb shell pm list packages | rg ridekr
pnpm app:android:build
```

이미 설치됐다면 다음처럼 직접 엽니다.

```bash
adb shell monkey -p kr.co.ridekr.app -c android.intent.category.LAUNCHER 1
```

### Chrome OAuth 창이 앱을 가림

Android 뒤로 가기 버튼을 눌러 Chrome Custom Tab을 닫은 뒤 홈 화면의 `RideKorea` 아이콘을 누릅니다. OAuth 화면을 강제 종료하기 전에 로그인 callback을 기다리는 중인지 확인합니다.

### Metro 또는 WebSocket 연결 실패

```bash
curl http://127.0.0.1:8081/status
adb reverse tcp:8081 tcp:8081
pnpm app:status
```

`packager-status:running`이 아니면 `pnpm app:stop` 후 `pnpm app:dev`를 실행합니다.

### SecureStore 키 오류

오류 예:

```text
Invalid key provided to SecureStore
```

현재 코드는 Android 호환 키만 사용합니다. 오래된 개발 빌드라면 재빌드하고 앱 데이터를 한 번 지웁니다. 앱 데이터 삭제는 저장된 로컬 초안과 로그인 세션을 제거하므로 먼저 사용자에게 알립니다.

### `경로 계산 실패`

```bash
pnpm app:status
curl http://127.0.0.1:8002/status
curl http://127.0.0.1:4100/health
adb reverse --list
```

- `8002` 실패: Valhalla 중단
- `4100` 실패: 게이트웨이 중단
- 둘 다 정상인데 앱만 실패: `adb reverse tcp:4100 tcp:4100`

가장 안전한 복구는 다음입니다.

```bash
pnpm app:stop
pnpm app:dev
```

### Valhalla Exit 137

```bash
docker compose -f infra/valhalla/compose.local.yaml ps
docker compose -f infra/valhalla/compose.local.yaml logs --tail 200 valhalla
free -h
df -h .
```

완성된 `valhalla_tiles.tar`가 있고 종료 전 health가 정상이었다면 기존 그래프로 다시 시작할 수 있습니다. 그래프 생성 도중 Exit 137이 발생했다면 부분 결과를 사용하지 말고 메모리·디스크를 확보한 후 강제 재빌드합니다.

### Naver 지도 빈 화면

다음을 확인합니다.

- `EXPO_PUBLIC_NAVER_MAP_CLIENT_ID`
- Naver Console의 Android 패키지 `kr.co.ridekr.app`
- E2E라면 `kr.co.ridekr.app.e2e`
- Expo Go가 아니라 개발 빌드를 사용했는지
- 네트워크와 에뮬레이터 날짜·시간

### Google OAuth callback 실패

- Supabase callback URL과 Google OAuth redirect URI가 일치하는지 확인합니다.
- 앱 scheme이 `veloway`인지 확인합니다.
- Google 테스트 사용자에 현재 계정이 포함됐는지 확인합니다.
- 오류 화면이나 URL에 포함된 code/token을 로그 또는 리뷰 프롬프트에 복사하지 않습니다.

### Supabase 세션 또는 RLS 오류

```bash
pnpm supabase:start
pnpm supabase:reset
pnpm supabase:test
pnpm supabase:advisors
```

모바일에는 publishable key만 사용합니다. 관리자 판정은 `app_metadata`를 사용하며 `user_metadata`로 권한을 부여하지 않습니다.

## 로그 수집

문제를 보고할 때 다음 정보만 모읍니다.

```bash
date --iso-8601=seconds
git status --short --branch
pnpm app:status
adb logcat -d -v time | rg -i "ReactNativeJS|FATAL EXCEPTION|route|network" | tail -200
docker compose -f infra/valhalla/compose.local.yaml logs --tail 200 valhalla
```

실행 관리자가 시작한 프로세스 로그는 `.git/ridekorea-logs`에 있어 Git에 커밋되지 않습니다.

보고 내용에는 다음을 포함합니다.

- 오류가 발생한 정확한 시각
- 실행한 명령
- 기대한 결과와 실제 결과
- 재현 순서
- 민감정보를 가린 관련 로그

전체 `.env`, JWT, OAuth code, Supabase secret/service-role 키, Naver Client Secret은 공유하지 않습니다.
