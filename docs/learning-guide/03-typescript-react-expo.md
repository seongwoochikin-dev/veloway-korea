# 03. TypeScript·React·Expo

## 학습 목표

- TypeScript 타입과 런타임 검증의 차이를 이해합니다.
- React의 컴포넌트, props, state, effect를 실제 코드에서 찾습니다.
- Expo Router의 파일 기반 화면 구조와 개발 빌드를 이해합니다.

## 먼저 배울 JavaScript

TypeScript 전에 아래 JavaScript 문법을 익힙니다.

- `const`, `let`, 문자열, 숫자, 불리언, 배열, 객체
- 함수, 화살표 함수, 매개변수, 반환값
- 조건문, `map`, `filter`, `find`
- 구조 분해와 전개 문법 `...`
- 모듈 `import`/`export`
- `Promise`, `async`/`await`, `try`/`catch`
- `undefined`, `null`, 선택적 연결 `?.`, null 병합 `??`

공식 학습 순서: [MDN JavaScript Guide](https://developer.mozilla.org/ko/docs/Web/JavaScript/Guide) → [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html).

## TypeScript가 하는 일

TypeScript는 프로그램 실행 전에 값의 형태가 맞는지 검사합니다.

```ts
type Coordinate = {
  latitude: number;
  longitude: number;
};

function centerMap(coordinate: Coordinate) {
  // coordinate.latitude는 number라고 추론됨
}
```

`Coordinate` 타입은 빌드 후 사라집니다. 서버가 `{ latitude: "서울" }`을 보내도 타입 선언만으로는 실행 중 차단되지 않습니다. 그래서 RideKorea는 외부 입력에 Zod 스키마를 사용합니다.

```ts
const result = coordinateSchema.safeParse(unknownInput);
if (!result.success) {
  // 잘못된 입력을 안전하게 거절
}
```

정리하면:

- TypeScript 타입: 개발 중 실수를 빠르게 발견
- Zod/DB 제약: 실행 중 들어오는 실제 데이터를 검증
- 테스트: 특정 사례에서 기대 행동을 확인

셋 중 하나가 다른 둘을 대체하지 않습니다.

## 프로젝트에서 익힐 타입 문법

`packages/domain/src/contracts.ts`에서 아래를 찾으세요.

- `interface RouteCandidate`: 이름이 있는 객체 형태
- `type RoutePreset`: 스키마에서 추론한 문자열 집합
- `RouteCandidate[]`: 후보 배열
- `number | null`: 숫자가 아직 없을 수 있음
- `Promise<RouteCandidate[]>`: 미래에 후보 배열을 돌려주는 비동기 결과
- `readonly`: 함수가 입력 배열을 변경하지 않겠다는 계약
- `Pick<RouteCandidate, 'geometry'>`: 큰 타입에서 일부 필드만 선택
- `[longitude: number, latitude: number]`: 순서와 길이가 고정된 튜플

`any`는 타입 검사를 포기하므로 피하고, 아직 모르는 외부 값은 `unknown`으로 받은 뒤 검증합니다.

## React의 핵심 정신 모델

React 화면은 **현재 상태를 입력으로 받아 UI를 계산하는 함수**입니다.

```text
props + state ──렌더링──> 화면
     ▲                    │
     └──── 사용자 이벤트 ─┘
```

### 컴포넌트

컴포넌트는 UI의 재사용 가능한 함수입니다. React Native에서는 HTML의 `div`, `button` 대신 `View`, `Text`, `Pressable` 같은 네이티브 컴포넌트를 사용합니다.

공식 자료: [React Native 기본 학습](https://reactnative.dev/docs/tutorial), [Core Components](https://reactnative.dev/docs/components-and-apis).

### props

부모가 자식에게 전달하는 읽기 전용 입력입니다. `NaverMapSurface`는 `markers`, `polylines`, `onMapPress`를 props로 받습니다.

### state와 `useState`

사용자 행동으로 바뀌며 다시 렌더링되어야 하는 값입니다.

```ts
const [preset, setPreset] = useState<RoutePreset>('balanced');
```

상태를 직접 수정하지 말고 새 배열/객체를 만들어 setter에 전달합니다.

```ts
setWaypoints((current) => [...current, coordinate]);
```

### 파생 값

다른 상태로 계산 가능한 값은 별도 state로 중복 저장하지 않는 편이 안전합니다. 예를 들어 `waypoints.length`는 배열에서 바로 계산할 수 있습니다. 중복 상태는 서로 어긋날 수 있습니다.

### `useEffect`

렌더링 바깥 시스템과 동기화할 때 씁니다: 구독, 타이머, 기기 저장소, 네트워크 연결 등.

`RouteDesignerScreen`의 effect를 분류해 보세요.

- 초안 읽기/쓰기: SecureStore와 동기화
- 지도 탭 구독: 외부 이벤트 등록과 cleanup
- 마커/폴리라인: React 상태를 지도 어댑터에 반영

effect가 반환하는 함수는 구독과 타이머를 정리합니다. 정리하지 않으면 화면을 오갈 때 리스너가 중복되거나 오래된 상태가 실행될 수 있습니다.

### `useMemo`와 `useCallback`

- `useMemo`: 계산 결과나 객체 인스턴스를 의존성이 바뀔 때만 다시 만듭니다.
- `useCallback`: 함수 참조를 안정적으로 유지합니다.

성능 최적화 도구이지 모든 값에 붙이는 문법이 아닙니다. 먼저 정확한 의존성 배열을 이해하고, 실제 재생성 문제가 있을 때 사용합니다.

## 이벤트와 접근성

터치 가능한 요소에는 의미와 상태가 있어야 합니다.

- `Pressable`에 `accessibilityRole="button"`
- 아이콘만 있는 버튼에는 `accessibilityLabel`
- 비활성 상태에는 시각 표시와 `disabled`
- 충분한 터치 영역과 색 대비
- 글자를 키워도 정보가 잘리지 않는 레이아웃

지도처럼 복잡한 시각 UI에는 검색 목록이나 경유점 목록 같은 대체 조작 수단도 필요합니다.

## Expo Router

Expo Router는 `app` 폴더의 파일을 화면 경로로 사용합니다.

```text
apps/mobile/app/
├── _layout.tsx           앱 전체 레이아웃과 AuthProvider
├── index.tsx             첫 진입 경로
└── (tabs)/
    ├── _layout.tsx       하단 탭 구성
    ├── design.tsx        코스 설계 탭
    ├── community.tsx     커뮤니티 탭
    ├── saved.tsx         저장 목록 탭
    └── profile.tsx       프로필 탭
```

괄호가 있는 `(tabs)`는 화면 그룹이며 URL의 일부가 되지 않습니다. 파일 기반 라우팅 덕분에 딥링크도 화면 구조와 연결됩니다.

공식 자료: [Expo Router 소개](https://docs.expo.dev/router/introduction/), [Router 101](https://docs.expo.dev/router/basics/core-concepts/).

## 네이티브 설정과 환경 변수

`apps/mobile/app.config.ts`는 앱 이름, package/bundle identifier, URL scheme, 네이버 지도 플러그인, 위치 권한 설명을 구성합니다.

`EXPO_PUBLIC_` 접두사의 값은 앱 번들에 포함됩니다. 공개 가능한 URL과 publishable 키만 넣습니다. Client ID도 비밀번호처럼 믿고 보안 판단에 사용하면 안 됩니다. Supabase secret/service key와 네이버 서버용 Client Secret은 넣지 않습니다.

## 코드 읽기 순서

1. `apps/mobile/app/_layout.tsx`: 앱 전체 Provider
2. `apps/mobile/app/(tabs)/_layout.tsx`: 화면 이동 구조
3. `apps/mobile/app/(tabs)/design.tsx`: 얇은 라우트 컴포넌트
4. `RouteDesignerScreen.tsx`: 상태와 이벤트
5. `NaverMapSurface.tsx`: 네이티브 경계
6. `GatewayRoutingProvider.ts`: 서버 요청

각 파일에서 “입력(props/환경/네트워크), 내부 상태, 출력(UI/요청)”을 세 칸 표로 적어 보세요.

## 실습

### 실습 1: 프리셋 설명 추가

선택한 프리셋 아래에 한 줄 설명을 표시합니다. 설명 문자열은 `Record<RoutePreset, string>`으로 타입을 제한하고 네 프리셋이 모두 빠짐없이 정의되게 합니다. 타입 검사와 화면 읽기 테스트를 생각해 보세요.

### 실습 2: 오래된 검색 요청 막기

장소 검색을 연속 실행했을 때 이전 응답이 최신 결과를 덮지 않도록 `AbortController` 또는 요청 번호를 적용합니다. 취소는 오류 알림으로 표시하지 않습니다.

### 실습 3: effect 검토

`RouteDesignerScreen`의 모든 effect에서 의존성, 실행 시점, cleanup, 실패 시 행동을 표로 만듭니다.

## 흔한 실수

- 렌더링 중 `setState`를 호출해 무한 반복을 만듦
- 배열을 `push`로 직접 수정한 뒤 같은 참조를 다시 설정
- effect 의존성을 경고를 없애려고 임의로 삭제
- 서버 응답에 TypeScript `as RouteCandidate`만 붙이고 검증 생략
- 사용자에게 보이는 오류에 토큰이나 내부 응답 전체를 출력
- Expo Go에서 네이버 지도가 안 된다고 지도 코드를 계속 수정

## 완료 기준

- props, state, effect의 차이를 현재 코드 예로 설명합니다.
- `RouteRequest`와 `RouteCandidate` 타입을 읽고 샘플 객체를 작성합니다.
- 작은 React Native 화면을 만들고 로딩·성공·오류 상태를 표현합니다.
