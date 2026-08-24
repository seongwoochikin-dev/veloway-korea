# 10. 로컬 개발 실전

## 학습 목표

- 저장소를 안전하게 설치하고 각 서비스를 실행합니다.
- 환경 변수와 비밀의 경계를 이해합니다.
- 작은 기능 브랜치를 만들고 검증·리뷰까지 완료합니다.

## 필요한 도구

### 공통

- Git
- Node.js 22 이상
- pnpm 11
- 코드 편집기
- GitHub CLI `gh`(원격 작업 시)
- Claude CLI(리뷰 실행 시, 별도 계정/사용량 필요)

### 모바일

- Android: Android Studio, Android SDK, 에뮬레이터 또는 실제 기기
- iOS: macOS, Xcode, iOS Simulator 또는 실제 iPhone
- 선택: EAS CLI와 Expo 계정(클라우드 개발 빌드)

### 백엔드

- Supabase CLI
- Docker-compatible runtime(Supabase 로컬/Valhalla 컨테이너)
- 실제 Valhalla 검증용 OSM PBF와 고도 데이터

## 저장소 설치

```bash
node --version
pnpm --version
git status
pnpm install --frozen-lockfile
pnpm verify
```

lockfile이 있으므로 임의로 패키지 버전을 올리지 않습니다. 의존성 변경은 별도 브랜치에서 changelog, 네이티브 호환성, 빌드 결과를 검증합니다.

pnpm workspace 공식 자료: [pnpm Workspaces](https://pnpm.io/workspaces).

## 환경 변수

```bash
cp .env.example .env
```

`.env`의 자리표시자를 실제 개발 환경 값으로 채우되 Git에 커밋하지 않습니다.

### 공개 가능한 모바일 값

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `EXPO_PUBLIC_ROUTING_API_URL`
- `EXPO_PUBLIC_NAVER_MAP_CLIENT_ID`

공개 가능은 “아무 보호가 필요 없다”는 뜻이 아닙니다. publishable 키는 RLS와 허용 도메인/패키지 설정을 전제로 합니다.

### 서버에만 둘 값

- Supabase secret/service 역할 키
- 네이버 서버용 Client Secret
- 데이터베이스 비밀번호
- 배포/서명 자격 증명
- Claude/GitHub 개인 토큰

이 값은 `EXPO_PUBLIC_`, `NEXT_PUBLIC_`, 모바일 코드, 리뷰 prompt, 테스트 snapshot, 로그에 넣지 않습니다.

## 서비스 실행 순서

### 1. 외부 서비스 없이 공용 코드 학습

```bash
pnpm --filter @veloway/domain test
pnpm --filter @veloway/routing-gateway test
pnpm typecheck
```

지도 키와 Docker가 없어도 순수 로직과 fake provider 테스트를 실행할 수 있습니다.

### 2. Supabase 로컬

```bash
supabase start
supabase db reset
supabase test db
supabase status
```

로컬 URL과 publishable 키를 `.env`에 연결합니다. 테스트를 끝낸 뒤 데이터 초기화가 괜찮은지 확인하고 로컬 스택을 중지합니다.

### 3. Valhalla

`infra/valhalla/README.md`에 따라 PBF와 고도 타일을 Git 제외 경로에 준비합니다. 그래프 빌드는 CPU, 메모리, 디스크를 많이 쓸 수 있으므로 작은 샘플로 먼저 학습합니다.

상태 endpoint와 골든 요청을 확인한 뒤 게이트웨이의 `VALHALLA_URL`, `GRAPH_VERSION`을 설정합니다.

### 4. 라우팅 게이트웨이

```bash
pnpm --filter @veloway/routing-gateway dev
```

`GET http://localhost:4100/health`를 확인합니다. 모바일 실기기에서 `localhost`는 휴대폰 자신이므로 개발 PC의 LAN 주소나 안전한 개발 터널이 필요할 수 있습니다. 개발 게이트웨이를 인터넷에 무인증으로 노출하지 않습니다.

### 5. 관리자 웹

```bash
pnpm --filter @veloway/admin dev
```

`http://localhost:3000`에서 로그인 redirect와 관리자/비관리자 결과를 확인합니다. OAuth 공급자에도 callback URL을 정확히 등록합니다.

### 6. 모바일 개발 빌드

```bash
pnpm --filter @veloway/mobile android
# macOS에서만
pnpm --filter @veloway/mobile ios
```

이미 네이티브 빌드가 설치되었고 TypeScript만 바꿨다면:

```bash
pnpm --filter @veloway/mobile dev
```

네이티브 의존성, app config, Expo SDK를 바꾸면 개발 빌드를 다시 만듭니다.

## 첫날 체크리스트

- [ ] `pnpm verify` 통과
- [ ] `.env`가 Git 추적 대상이 아님
- [ ] domain 테스트 하나를 수정하고 실패→복구 경험
- [ ] 모바일 탭 파일과 실제 화면 연결 이해
- [ ] Supabase migration의 테이블 목록 읽기
- [ ] gateway `/health`와 route 테스트 읽기
- [ ] 네이버 지도는 개발 빌드가 필요함을 이해
- [ ] 원격 GitHub 저장소와 현재 브랜치 확인

## 기능 브랜치 작업 예시

```bash
git status
git switch -c codex/preset-description
# 테스트와 구현
pnpm verify
git diff --check
git status
git add <검토한 파일>
git commit -m "feat: explain routing presets"
REVIEW_INTENT="추천 프리셋 설명과 접근성" pnpm review:claude origin/main
```

Claude P0/P1을 해소하고 재검토한 뒤 사람이 PR을 승인합니다. `main`에 직접 기능 커밋을 쌓기보다 작은 브랜치와 PR을 사용합니다.

## 문제 발생 시 확인 순서

### 설치 실패

1. Node/pnpm 버전
2. 저장소 루트에서 실행했는지
3. lockfile과 package manager 일치
4. 첫 번째 실제 오류 줄

### 모바일이 서버에 연결되지 않음

1. 게이트웨이 `/health`
2. 실기기의 `localhost` 문제
3. 같은 네트워크와 방화벽
4. `EXPO_PUBLIC_ROUTING_API_URL`
5. CORS/인증과 서버 로그의 안전한 오류 코드

### 지도가 비어 있음

1. Expo Go가 아닌 개발 빌드인지
2. Client ID 존재
3. package/bundle identifier가 콘솔 등록값과 같은지
4. Dynamic Map API 활성화와 쿼터
5. Android Logcat/iOS console 인증 오류
6. 네이버 로고를 UI가 가리지 않는지

### 로그인 후 앱으로 안 돌아옴

1. 앱 URL scheme
2. `Linking.createURL` 결과
3. Supabase redirect allowlist
4. Google/Apple provider callback 설정
5. PKCE code 존재와 exchange 오류

## 완료 기준

- 외부 서비스 없이 테스트 가능한 범위와 실제 서비스가 필요한 범위를 구분합니다.
- 비밀을 노출하지 않고 환경 변수를 구성합니다.
- 브랜치→구현→검증→Claude 리뷰→사람 승인 흐름을 수행합니다.

