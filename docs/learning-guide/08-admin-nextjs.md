# 08. Next.js 관리자 웹

## 학습 목표

- Next.js App Router의 서버·클라이언트 컴포넌트를 구분합니다.
- 관리자 인증, Server Action, RLS의 다중 방어를 이해합니다.
- 신고 처리에서 감사 이력과 데이터 보존이 중요한 이유를 설명합니다.

## 왜 관리자 기능은 별도 웹인가

관리자 도구는 일반 모바일 앱과 사용자가 다르고, 신고 목록과 운영 작업을 빠르게 처리해야 합니다. 별도 Next.js 앱으로 두면 다음이 쉬워집니다.

- 데스크톱 중심의 운영 UI
- 서버에서 세션과 권한 확인
- Vercel 독립 배포와 접근 제어
- 모바일 릴리스 없이 운영 기능 개선
- 일반 사용자 번들에 관리자 화면을 넣지 않음

별도 앱이라고 보안이 자동으로 생기는 것은 아닙니다. URL을 아는 일반 사용자가 직접 Server Action이나 Supabase API를 호출한다고 가정하고 서버와 DB가 권한을 검증해야 합니다.

## App Router 구조

```text
apps/admin/src/
├── app/
│   ├── layout.tsx             공통 HTML/스타일
│   ├── page.tsx               신고 대시보드
│   ├── actions.ts             숨김·복구 Server Action
│   ├── login/                 로그인 화면과 action
│   └── auth/callback/route.ts OAuth code 교환
├── lib/supabase/server.ts     서버 Supabase client와 requireAdmin
└── proxy.ts                   쿠키 기반 세션 갱신
```

Next.js App Router는 `app` 폴더 파일이 URL과 레이아웃이 되는 파일 기반 라우터입니다. 공식 자료: [Next.js App Router](https://nextjs.org/docs/app).

## Server Component와 Client Component

App Router의 page와 layout은 기본적으로 Server Component입니다.

- Server Component: 서버에서 데이터 읽기, 비밀/서버 환경 접근, 적은 브라우저 JavaScript
- Client Component: `useState`, 클릭 이벤트, 브라우저 API가 필요할 때 `'use client'`

`app/page.tsx`는 서버에서 `requireAdmin()`과 신고 쿼리를 수행합니다. 관리자 신고 데이터를 통째로 브라우저에서 다시 요청할 필요가 없습니다.

Client Component도 최초 렌더링 과정에서 서버에서 실행될 수 있지만 브라우저에 전달되는 코드로 취급해야 합니다. 비밀 키나 권한 있는 데이터를 import하지 않습니다.

공식 자료: [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components), [Data Security](https://nextjs.org/docs/app/guides/data-security).

## 쿠키와 Supabase SSR

OAuth 완료 후 Supabase 세션은 HTTP 쿠키에 저장됩니다.

1. 로그인 Server Action이 Google OAuth URL로 보냅니다.
2. Google이 `/auth/callback?code=...`로 되돌립니다.
3. Route Handler가 code를 세션으로 교환하고 쿠키를 설정합니다.
4. `proxy.ts`가 요청 중 필요한 세션 갱신 쿠키를 전달합니다.
5. Server Component가 `getClaims()`로 검증된 claim을 읽습니다.

쿠키를 읽는 것과 JWT를 신뢰하는 것은 다릅니다. 만료와 서명 검증을 수행하는 공식 SSR 흐름을 사용합니다.

## `requireAdmin` 경계

`requireAdmin()`은 다음을 반환합니다.

- 환경 설정 여부
- Supabase server client
- 검증된 claims
- `app_metadata.role === 'admin'` 결과

대시보드가 렌더링 전에 검사하고, `moderateRoute` Server Action도 **매 호출마다 다시 검사**합니다. 페이지를 이미 본 사용자의 역할이 이후 회수될 수 있기 때문입니다.

DB의 `moderate_route` RPC도 관리자 여부를 확인해야 합니다. 이것이 UI → Server Action → DB의 심층 방어입니다.

## Server Action

`'use server'`가 붙은 비동기 함수는 폼에서 호출할 수 있습니다. 숨김/복구 버튼은 `moderateRoute`에 report ID와 action을 보냅니다.

Server Action은 UI 안에서만 호출되는 내부 함수라고 가정하면 안 됩니다. 네트워크 POST 진입점이므로 매번 다음을 확인합니다.

- 인증과 관리자 권한
- 입력 형식과 허용 action
- 대상 신고/코스 존재와 현재 상태
- 중복 실행의 결과
- 감사 이력 저장
- 안전한 오류와 재시도

공식 자료: [Next.js 데이터 변경](https://nextjs.org/docs/app/getting-started/mutating-data).

## 신고 처리의 데이터 원칙

- 숨김은 원본 코스를 즉시 삭제하지 않습니다.
- 처리 전 신고 사유와 당시 대상 연결을 보존합니다.
- 누가, 언제, 어떤 action과 note로 처리했는지 기록합니다.
- 같은 신고를 두 관리자가 동시에 처리해도 상태와 이력이 모순되지 않아야 합니다.
- 작성자 계정/코스 삭제가 감사 이력을 파괴하지 않도록 보존 정책을 결정합니다.
- 복구와 이의 제기 절차를 운영 정책으로 정의합니다.

현재 `moderation_actions`는 골격입니다. 사용자 제재 이력, 처리 메모 편집, 이의 제기 등은 베타 운영 정책에 맞춰 확장해야 합니다.

## 배포 전 보안 체크

- `ADMIN_SITE_URL`은 정확한 HTTPS 운영 도메인
- Supabase OAuth redirect allowlist에 정확한 callback 등록
- preview 도메인을 무제한 redirect로 허용하지 않음
- `NEXT_PUBLIC_`에는 공개 가능한 URL/publishable 키만 사용
- 최초 관리자는 서버 운영 절차로 `app_metadata` 부여
- Vercel 프로젝트 접근 권한과 배포 로그 권한 제한
- 관리자 오류 화면에 신고자 개인정보나 내부 응답을 노출하지 않음
- mutation마다 인증·인가 재검사
- 관리자 작업 지표와 감사 로그 보관

## 실습

### 실습 1: 직접 호출 사고 실험

일반 사용자가 브라우저 UI를 거치지 않고 `moderateRoute` 요청을 보냈다고 가정합니다. Next.js와 DB의 어느 줄에서 막혀야 하는지 찾습니다.

### 실습 2: 동시 처리

두 관리자가 같은 신고를 각각 숨김과 복구로 거의 동시에 처리하면 원하는 최종 상태와 이력은 무엇인지 정의합니다. SQL 함수의 lock/상태 전이를 어떻게 테스트할지 적습니다.

### 실습 3: 읽기 경계

`page.tsx`를 Server Component로 두는 이유와 신고 목록을 Client Component에서 publishable 키로 직접 읽을 때의 차이를 설명합니다.

## 완료 기준

- Server/Client Component와 Server Action의 실행 위치를 설명합니다.
- 관리자 권한을 화면에서 한 번만 확인하면 안 되는 이유를 설명합니다.
- 신고 숨김·복구의 감사 가능성 요구사항을 작성합니다.

