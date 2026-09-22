# RideKorea 아키텍처

초기 클라우드 구성·무료 한도·비용 제한·유료 전환 기준은 [무료 운영 환경 설계](release/free-tier-operations-plan.md)를 참고합니다. 실제 배포 전 설계이며 계정별 가용성과 성능 검증이 필요합니다.

```text
Expo mobile ──publishable key/JWT──> Supabase Data API
     │                                  ├─ Postgres + PostGIS + RLS
     │                                  ├─ Auth (Google / Apple)
     │                                  └─ Storage (route-covers)
     │
     └──JWT──> routing-gateway ──private network──> Valhalla 3.8.3

Admin Next.js ──user JWT + admin app_metadata──> Supabase
```

## 신뢰 경계

- 모바일과 `NEXT_PUBLIC_` 환경에는 Supabase publishable 키만 둡니다.
- 데이터 접근 권한은 앱 코드가 아니라 RLS가 최종 결정합니다.
- 관리자 판정은 `auth.jwt().app_metadata.role = admin`만 사용합니다.
- 라우팅 게이트웨이는 Supabase JWKS로 JWT 서명을 검증하고 Valhalla를 숨깁니다.
- 네이버 SDK 타입은 `NaverMapSurface`에서 끝나며 도메인은 WGS84와 `MapAdapter`만 압니다.
- 경로 후보의 `low` 신뢰도는 노면·자전거도로 비율이 아직 산출되지 않았음을 숨기지 않습니다.

## 아직 운영 입력이 필요한 항목

- 네이버 Maps Client ID와 콘솔의 Android package/iOS bundle 등록
- Supabase 프로젝트, Google/Apple provider secret, 앱·관리자 redirect URL
- `app_metadata.role=admin`이 서버에서 부여된 최초 관리자 계정
- 수도권 OSM PBF 및 라이선스·출처 표시 문구 승인
- Valhalla 전용 VM과 그래프 아티팩트 저장소
