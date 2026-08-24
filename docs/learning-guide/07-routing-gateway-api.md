# 07. 라우팅 게이트웨이와 API

## 학습 목표

- 모바일이 Valhalla를 직접 호출하지 않는 이유를 설명합니다.
- Fastify 요청이 인증·검증·제한·캐시·공급자를 통과하는 흐름을 이해합니다.
- 안전한 오류, 타임아웃, 취소, 관측성을 설계합니다.

## 게이트웨이의 역할

라우팅 게이트웨이는 단순 전달 프록시가 아닙니다. 외부 모바일 계약과 내부 Valhalla 계약 사이의 **안티코럽션 레이어**입니다.

- 내부 Valhalla URL과 그래프 구성을 숨김
- 로그인 JWT 검증
- 요청 크기와 좌표 개수/범위 검증
- 제품 프리셋을 공급자 옵션으로 변환
- 사용자별 사용량 제한
- 같은 요청의 캐시
- 응답 형식을 공급자 중립 `RouteCandidate`로 고정
- 내부 장애와 민감 정보를 숨긴 사용자 오류

Valhalla를 직접 노출하면 공격자가 큰 요청을 반복하고, 모바일이 공급자 형식에 묶이며, 내부 서비스를 독립적으로 교체하기 어렵습니다.

## 요청 생명주기

`services/routing-gateway/src/server.ts`를 다음 순서로 읽습니다.

```text
HTTP 요청
  → CORS 확인
  → Authorization Bearer JWT 추출
  → JWKS로 서명·issuer·audience·role 검증
  → 사용자 ID별 rate limit
  → Zod로 RouteRequest 검증
  → 정규화된 요청을 캐시 키로 사용
  → cache hit면 즉시 반환
  → RoutingProvider.route 호출
  → RouteCandidate 스키마 재검증
  → 캐시 저장
  → 안전한 JSON 응답
```

## Fastify 기본

Fastify는 Node.js HTTP 서버 프레임워크입니다.

- route: `GET /health`, `POST /v1/routes` 같은 진입점
- request: 헤더, 쿼리, 본문, IP, 취소 signal
- reply: 상태 코드와 응답
- plugin: CORS 같은 공통 기능
- logger: 구조화된 운영 로그

핸들러에 모든 로직을 넣지 않고 인증, 공급자, 캐시, 프리셋을 분리하면 단위 테스트와 교체가 쉬워집니다.

공식 자료: [Fastify Getting Started](https://fastify.dev/docs/latest/Guides/Getting-Started/).

## 입력 검증

TypeScript는 서버가 받은 JSON을 보증하지 않습니다. `request.body`는 신뢰하지 않고 `routeRequestSchema.safeParse`로 검증합니다.

현재 제한:

- 좌표 범위: 위도 -90~90, 경도 -180~180
- 경유점: 2~12개
- 프리셋: 네 값 중 하나
- 대안: 1~3개 정수

추가 운영 방어로 수도권에서 너무 멀리 떨어진 좌표, 전체 요청 본문 크기, 경유점 간 비정상 거리도 검토할 수 있습니다. 다만 수도권 경계 버퍼와 정상 사용자 사례를 먼저 정의해야 합니다.

## JWT와 JWKS

JWT는 헤더·payload·서명으로 구성됩니다. 게이트웨이는 Supabase의 JWKS(JSON Web Key Set)에서 공개 키를 받아 서명을 검증합니다.

검사할 항목:

- 허용된 서명 알고리즘
- issuer가 해당 Supabase Auth인지
- audience가 `authenticated`인지
- role이 인증 사용자 역할인지
- `sub` 사용자 ID가 문자열인지
- 만료 시간은 JWT 검증기가 거절하는지

payload를 단순 Base64 decode만 하는 것은 검증이 아닙니다. 로그에는 Authorization 헤더를 남기지 않습니다.

## 요청 제한

현재 구현은 사용자별 고정 시간창에서 분당 30회를 제한하는 메모리 카운터입니다. 개발과 단일 인스턴스 베타에는 단순하지만 다음 한계가 있습니다.

- 서버를 재시작하면 카운터가 사라짐
- 여러 인스턴스가 각자 30회를 허용
- 짧은 경계 순간에 두 시간창의 요청이 몰릴 수 있음

다중 인스턴스 운영 전에는 Redis 같은 공유 저장소나 인프라 레벨 제한을 검토합니다. IP만 키로 사용하면 이동통신 NAT 사용자들이 서로 영향을 줄 수 있으므로 로그인 사용자 ID가 기본입니다.

## 캐시

같은 경유점과 프리셋 요청은 5분 TTL 캐시를 사용합니다. 캐시는 응답 속도와 Valhalla 부하를 줄입니다.

좋은 캐시 키는 결과에 영향을 주는 모든 입력을 포함해야 합니다.

- 경유점과 순서
- 프리셋
- 대안 수
- 그래프 버전 또는 그래프 교체 시 캐시 무효화
- 향후 자전거 유형/회피 설정

현재 메모리 캐시도 인스턴스 간 공유되지 않습니다. 그래프가 바뀌었는데 이전 후보가 남지 않도록 배포 전략과 캐시 키를 함께 설계합니다.

## 타임아웃과 취소

모바일의 화면 이탈, 서버 종료, Valhalla 지연을 무한히 기다리면 안 됩니다.

- 모바일은 `AbortSignal`로 요청을 취소할 수 있음
- Fastify request signal을 공급자에 전달
- Valhalla fetch에는 명시적 상한 시간 필요
- 타임아웃과 사용자의 취소는 운영 오류와 구분
- 안전하게 재시도 가능한 요청만 제한된 횟수로 재시도

재시도는 전체 장애 때 부하를 더 키울 수 있으므로 지수 백오프와 jitter를 사용하고, 모바일·게이트웨이·인프라가 모두 동시에 과도하게 재시도하지 않도록 책임을 정합니다.

## 오류 계약

모바일이 문자열을 분석하지 않도록 안정적인 오류 코드를 정의합니다.

```json
{
  "code": "ROUTING_UNAVAILABLE",
  "message": "경로를 계산하지 못했습니다. 잠시 후 다시 시도해 주세요."
}
```

서버 로그에는 요청 ID, route, duration, graph version, 안전한 오류 분류를 남기고 사용자 응답에는 stack trace, 내부 URL, 원본 위치 배열, 토큰을 넣지 않습니다.

권장 분류:

- `INVALID_ROUTE_REQUEST`: 사용자 입력 수정 필요
- `UNAUTHORIZED`: 재로그인 필요
- `RATE_LIMITED`: 잠시 후 재시도
- `NO_ROUTE`: 지점 수정 필요
- `ROUTING_TIMEOUT`: 제한된 재시도
- `ROUTING_UNAVAILABLE`: 서비스 장애
- `GRAPH_CHANGED`: 새 후보 재계산 안내

## 공급자 중립 계약

`RoutingProvider`는 `RouteRequest`를 받아 `RouteCandidate[]`를 반환합니다. Valhalla 구현은 encoded polyline, trip/leg 구조, costing 옵션을 이 경계 안에서만 처리합니다.

계약 테스트는 다음을 고정합니다.

- 좌표 순서와 polyline decode
- 거리/시간/상승고도 단위
- 최대 후보 수와 중복 제거
- 누락된 표면 통계의 `null`/신뢰도 처리
- graph version
- malformed upstream 응답 거절

## 관측성

운영에서 최소한 다음을 봅니다.

- 요청 수, 성공률, 4xx/5xx 비율
- p50/p95/p99 응답 시간
- 캐시 hit 비율
- Valhalla timeout과 no-route 비율
- 사용자별 제한 발생 수(식별자는 해시/집계)
- graph version별 오류 변화

위치 원문과 전체 경로는 개인정보가 될 수 있으므로 기본 로그에 남기지 않습니다. 디버깅용 샘플이 필요하면 별도 동의, 최소화, 접근 제한, 보유 기간을 정합니다.

## 실습

### 실습 1: 잘못된 요청 표

경유점 1개, 13개, 잘못된 프리셋, 문자열 위도, 대안 4개에 대한 상태 코드와 오류 코드를 테스트합니다.

### 실습 2: 공급자 지연

응답하지 않는 fake provider를 만들고 타임아웃 후 503과 안전한 메시지를 반환하는 테스트를 설계합니다. 열린 요청이 정리되는지도 확인합니다.

### 실습 3: 그래프 캐시

같은 요청이 그래프 버전 A와 B에서 같은 캐시 결과를 사용하면 안 되는 이유를 설명하고 캐시 키/배포 무효화 방법을 제안합니다.

## 완료 기준

- 한 요청의 모든 검증 단계를 순서대로 설명합니다.
- JWT decode와 서명 검증의 차이를 설명합니다.
- 캐시와 rate limit의 단일 인스턴스 한계를 말할 수 있습니다.

