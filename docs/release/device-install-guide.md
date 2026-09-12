# 실기기(USB) 개발 빌드 설치 절차 — 2026-09-12 환경 실측 기준

이 문서는 이 PC(`/home/swoo/Documents/ChatGPT/ride-kr`)의 실제 상태를 확인한 뒤 작성했다. 일반 안내가 아니라 이 머신에서 그대로 동작하는 순서다.

## 먼저: 일반 안내대로 하면 막히는 지점 3개

### 1. `cp .env.example apps/mobile/.env.local` 절대 실행 금지
`apps/mobile/.env.local`에는 **이미 실제 값이 채워져 있다**(Supabase URL, publishable key, 라우팅 URL, 네이버 Client ID 4개 모두). 예제 파일로 덮어쓰면 전부 `REPLACE_ME` 자리표시자로 날아가고, `AGENTS.md`가 명시적으로 금지하는 동작이다. 확인만 하려면:

```bash
pnpm app:env
```

이 명령은 파일 검사·복구만 하고 Docker나 개발 서버를 건드리지 않는다.

### 2. `pnpm app:dev`는 지금 실패한다
`scripts/app-runtime.mjs:574`의 `ensureValhalla()`가 `infra/valhalla/data/valhalla_tiles.tar`를 요구하는데 **이 파일이 없다**(`valhalla.json`과 PBF만 있음). 자동 재빌드는 하지 않도록 되어 있으므로 여기서 에러로 멈춘다.

`app:dev`는 실행 전에 `pnpm typecheck`, 전체 테스트, Valhalla·게이트웨이와 실제 경로 canary를 확인한다. 설치만 확인하는 작업과 전체 개발 환경 기동을 구분한다.

→ **첫 확인은 모의(mock) 게이트웨이 경로로 한다.** 아래 5단계.

### 3. 기존 APK는 에뮬레이터용이라 폰에서 못 쓴다
마지막 성공 빌드 기록(`.git/ridekorea-android-build-state.json`)의 architecture가 **`x86_64`**다. 실제 안드로이드 폰은 거의 전부 `arm64-v8a`이므로 이 APK는 설치 자체가 거부되거나(`INSTALL_FAILED_NO_MATCHING_ABIS`) 실행되지 않는다.

`scripts/android-build-guard.mjs:164`의 `detectBuildTarget()`은 **연결된 기기의 ABI를 읽어서** 빌드 대상을 정한다. 따라서 **폰을 먼저 연결하고 나서 빌드해야 한다.** 순서가 바뀌면 또 x86_64가 나온다.

---

## 사전 확인 (이미 통과한 항목)

| 항목 | 상태 |
| --- | --- |
| `adb`, `emulator`, Java 21, Node 22, pnpm 11 | 정상 |
| `ANDROID_HOME` (`~/.bashrc:129`) | 설정됨 |
| Docker 데몬 | 실행 중 |
| 로컬 Supabase 10개 컨테이너 | 실행 중 (healthy) |
| `apps/mobile/.env.local` 공개 값 4종 | 채워져 있음 |
| debug 빌드 cleartext HTTP | 허용됨 (`android/app/src/debug/AndroidManifest.xml`) → `http://localhost` 접근 가능 |
| 네이티브 지문 vs 마지막 성공 빌드 | **일치** → 증분 빌드 기준(4 GiB) 적용 |

## 디스크: 시작은 되지만 여유가 없다

현재 `/`에 **6.7 GiB** 여유(93% 사용). 빌드 가드 기준:
- 시작 기준: 지문이 일치하므로 **4 GiB** → 통과한다.
- 중단 기준: 빌드 중 **2 GiB** 밑으로 떨어지면 자동 중단(`MINIMUM_BUILD_RESERVE_BYTES`).

즉 실질 여유는 4.7 GiB다. arm64는 이 머신에서 처음 만드는 ABI라 네이티브 산출물이 새로 쌓인다. 아슬아슬하므로 **빌드 전에 여유를 확보하는 쪽을 권한다.**

안전하게 회수 가능한 후보(직접 판단해서 실행):

```bash
du -sh ~/.gradle ~/.android/avd ~/.cache
```

- `~/.gradle` 약 5.1 GiB — 지우면 의존성을 다시 받으므로 다음 빌드가 느려질 뿐, 안전하다.
- `~/.android/avd` 약 9.5 GiB — **실기기로 검증할 거면 가장 큰 회수처.** 단 에뮬레이터 AVD 사용자 데이터이므로 지우면 에뮬레이터 환경이 사라진다. `pnpm app:dev`는 연결된 기기가 없을 때만 에뮬레이터로 넘어간다.
- Docker는 회수 가능량이 75 MB뿐이라 의미 없다.

가드가 디스크 부족으로 멈추면 **자동 재시도하지 않는다**(`AGENTS.md` 규칙). `--force-clean`으로 우회하지 말고 공간을 확보한 뒤 같은 명령을 한 번만 다시 실행한다.

---

## 절차

### 1단계 — 폰 준비

1. 설정 → 휴대전화 정보 → 소프트웨어 정보 → `빌드 번호` 7번 탭
2. 개발자 옵션 → **USB 디버깅** 켜기
3. USB 연결 후 폰에 뜨는 "USB 디버깅 허용" 승인 (이 컴퓨터에서 항상 허용 체크)

```bash
adb devices -l
```

`device` 상태여야 한다. `unauthorized`면 폰의 승인 팝업을 다시 확인한다. 아무것도 안 나오면 케이블을 바꿔본다(충전 전용 케이블이 흔한 원인이다).

ABI도 같이 확인해 둔다:

```bash
adb shell getprop ro.product.cpu.abi
```

`arm64-v8a`가 나오면 정상이다.

### 2단계 — 환경 확인 (덮어쓰지 않는다)

```bash
pnpm app:env
```

`✓ 모바일 환경 변수: 필수 공개 설정 존재 및 형식 정상`이 나오면 된다.

### 3단계 — 빌드 및 설치

**폰이 `device` 상태로 연결된 것을 확인한 뒤에** 실행한다.

```bash
pnpm app:android:build
```

`rebuild`가 아니라 `build`다. 네이티브 지문이 마지막 성공 빌드와 일치하므로 prebuild를 다시 돌릴 이유가 없고, `AGENTS.md`도 `app.config.ts`나 네이티브 의존성을 바꿨을 때만 `rebuild`를 허용한다.

진행 중 다음 로그를 확인한다:

```
✓ Android ABI 제한: arm64-v8a (<시리얼>)
```

여기에 `x86_64`나 `(연결 기기 없음)`이 뜨면 폰이 인식되지 않은 것이다. **중단하고 1단계로 돌아간다.** 그대로 두면 폰에서 못 쓰는 APK가 나온다.

빌드가 끝나면 `adb install -r`까지 자동으로 수행되고 폰에 `RideKorea` 아이콘이 생긴다. 전체 제한은 12분이다.

### 4단계 — 모의 라우팅으로 실행

터미널 3개를 쓴다.

**터미널 A — 모의 게이트웨이**

```bash
pnpm --filter @veloway/routing-gateway dev:mock
```

**터미널 B — Metro**

```bash
pnpm --filter @veloway/mobile dev
```

**터미널 C — 포트 연결**

```bash
adb reverse tcp:8081 tcp:8081 && adb reverse tcp:4100 tcp:4100 && adb reverse tcp:54321 tcp:54321 && adb reverse --list
```

`54321`은 로컬 Supabase용이다(지금 실행 중이고 `.env.local`이 이 주소를 가리킨다). USB를 뽑거나 adb 서버가 재시작되면 reverse 설정이 날아가므로 그때는 이 명령을 다시 실행한다.

그다음 폰에서 RideKorea를 연다. 터미널에서 열려면:

```bash
adb shell monkey -p kr.co.ridekr.app -c android.intent.category.LAUNCHER 1
```

### 5단계 — 확인할 것

우선순위 순이다. 위에서 막히면 아래는 볼 필요 없다.

1. **앱이 뜨고 네 개 탭이 보이는가** — 안 뜨면 Metro 연결 문제
2. **네이버 지도가 렌더링되는가** — 여기가 이번 검증의 핵심이다. 지도가 회색/백지면 NCP 콘솔에 `kr.co.ridekr.app` 패키지명이 등록되지 않았거나 Client ID가 틀린 것이다
3. 지도 탭으로 출발점·도착점 지정
4. 경로 후보 계산과 후보 전환 — 모의 공급자라 **직선 데이터**가 나오는 게 정상이다. 실제 주행용이 아니다
5. GPX 공유 창
6. 앱 재실행 후 경유점 복구
7. 로그인과 코스 저장 — 로컬 Supabase 대상이라 Google OAuth는 공급자 키 설정에 따라 실패할 수 있다. 이번 회차의 합격 조건이 아니다

## 문제 생겼을 때

```bash
pnpm app:status
adb devices -l
adb reverse --list
adb logcat -d -v time | grep -iE "ReactNativeJS|FATAL EXCEPTION|naver|route|network" | tail -200
```

증상별 원인:

| 증상 | 원인 |
| --- | --- |
| 설치 실패 `NO_MATCHING_ABIS` | 폰 연결 전에 빌드함 → 1단계 후 3단계 재실행 |
| 앱은 뜨는데 화면이 빨간 에러 | Metro 미연결 → `adb reverse tcp:8081` 확인 |
| 지도가 백지 | 네이버 Client ID / 패키지명 등록 문제 |
| 경로 계산이 타임아웃 | 모의 게이트웨이 미실행 또는 `adb reverse tcp:4100` 누락 |
| 로그인 화면에서 멈춤 | `adb reverse tcp:54321` 누락 또는 로컬 Supabase 중단 |
| 빌드가 디스크 부족으로 중단 | 공간 확보 후 같은 명령 1회 재실행. `--force-clean` 금지 |

## 이번 검증이 출시 계획에서 갖는 의미

2번 항목(네이버 지도 렌더링)이 `docs/release/phase0-tickets.md`의 **T7 선행 확인**에 해당한다. 디버그 빌드에서 지도가 뜨면, 네이버 NCP 등록이 패키지명 기준으로 정상이라는 뜻이다.

다만 앞서 T7에 적은 내용 중 **네이버 지도에 릴리스 SHA-1 등록이 필요하다는 부분은 정정한다.** NCP 지도 SDK는 Android 패키지 이름으로 앱을 식별하므로 debug/release 서명이 달라져도 동일하게 동작한다. **SHA-1 등록이 필요한 것은 Google OAuth 쪽**이다. 즉 릴리스 빌드에서 새로 깨질 위험이 있는 것은 지도가 아니라 **로그인**이다. T7의 확인 대상을 그쪽으로 옮겨야 한다.
