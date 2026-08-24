# 04. 지도·좌표·위치·네이티브 경계

## 학습 목표

- 좌표계, WGS84, 위도·경도, GeoJSON의 차이를 이해합니다.
- `MapAdapter`가 공급자 교체와 테스트에 주는 이점을 설명합니다.
- 위치 권한과 네이티브 지도 검증 절차를 이해합니다.

## 좌표의 기본

- **위도(latitude)**: 적도에서 남북 방향 위치, -90~90
- **경도(longitude)**: 본초자오선에서 동서 방향 위치, -180~180
- **WGS84 / EPSG:4326**: GPS와 GeoJSON에서 널리 쓰이는 지리 좌표 기준

프로젝트 도메인 객체는 이름을 명시합니다.

```ts
{ latitude: 37.5665, longitude: 126.9780 }
```

GeoJSON 좌표 배열은 순서가 반대입니다.

```json
{
  "type": "LineString",
  "coordinates": [
    [126.9780, 37.5665],
    [126.9240, 37.5250]
  ]
}
```

즉, GeoJSON은 `[longitude, latitude]`입니다. 서울에서 둘을 바꾸면 유효 범위 검사가 실패하거나 전혀 다른 위치가 됩니다. `contracts.ts`의 튜플 이름과 `lineStringToCoordinates`가 이 변환을 명시합니다.

## 좌표계와 거리

위도·경도는 각도이지 미터가 아닙니다. 짧은 두 점의 대략적인 지표면 거리는 `geo.ts`의 Haversine 공식으로 구합니다. 데이터베이스는 `geography(..., 4326)`를 사용해 구면 거리와 공간 인덱스를 다룹니다.

공식 자료: [PostGIS 좌표 투영](https://postgis.net/workshops/postgis-intro/projection.html), [PostGIS Geography](https://postgis.net/workshops/postgis-intro/geography.html).

## 지도와 경로 데이터의 구분

네이버 지도 SDK는 화면 배경, 카메라, 탭 이벤트, 마커, 선 표시를 제공합니다. Valhalla는 OSM 그래프를 사용해 경로 좌표를 계산합니다. 경로 선은 네이버 배경 지도 위에 **오버레이**됩니다.

이 조합은 기술적으로 가능하다는 사실만으로 출시할 수 없습니다. 서로 다른 데이터의 오버레이 허용 조건, 네이버 로고, 법적 공지, OSM 표시 의무를 `docs/legal-and-data-gate.md`에서 승인해야 합니다.

공식 자료:

- [네이버 지도 Android SDK 시작하기](https://navermaps.github.io/android-map-sdk/guide-ko/1.html)
- [네이버 지도 iOS SDK 가이드](https://navermaps.github.io/ios-map-sdk/guide-ko/)
- [OpenStreetMap 저작권과 표시](https://www.openstreetmap.org/copyright)

## `MapAdapter`가 필요한 이유

화면이 네이버 SDK의 카메라나 마커 클래스를 직접 사용하면 다음 문제가 생깁니다.

- 지도 공급자를 바꿀 때 모든 화면을 수정해야 합니다.
- 네이티브 SDK 없이 단위 테스트하기 어렵습니다.
- 좌표 타입과 생명주기가 화면마다 달라집니다.

그래서 도메인은 작은 기능만 공개합니다.

```ts
interface MapAdapter {
  moveCamera(options: CameraOptions): void;
  setMarkers(markers: MapMarker[]): void;
  setPolylines(polylines: MapPolyline[]): void;
  getCurrentLocation(): Promise<Coordinate>;
  subscribeToMapPress(listener: (coordinate: Coordinate) => void): () => void;
}
```

화면은 이 계약만 알고, `NaverMapSurface`가 실제 네이버 타입과 이벤트를 변환합니다. 나중에 카카오 지도를 검토할 때 같은 계약을 구현하고 계약 테스트를 통과시키면 됩니다.

어댑터에 네이버의 모든 기능을 그대로 복제하지 않습니다. 제품 화면이 실제로 필요한 최소 기능만 공개해야 공급자 결합이 줄어듭니다.

## 지도 데이터 흐름

```text
네이버 지도 탭 이벤트
  → NaverMapSurface가 Coordinate로 변환
  → MapAdapter 구독자 호출
  → waypoints React state 변경
  → MapMarker[] 계산
  → MapAdapter.setMarkers
  → NaverMapSurface props
  → 네이티브 마커 렌더링
```

경로 선은 `RouteCandidate.geometry` → `lineStringToCoordinates` → `MapPolyline[]` → 네이티브 path 순서로 흐릅니다.

## 위치 권한

위치 권한은 기능을 쓰는 순간 설명하고 요청하는 것이 좋습니다.

1. 앱 설정에 사용 목적 문구를 선언합니다.
2. 현재 권한 상태를 확인합니다.
3. 필요한 시점에 foreground 권한을 요청합니다.
4. 거절하면 설정 이동을 강요하지 않고 검색/지도 탭 대안을 제공합니다.
5. 허용되면 한 번 위치를 읽어 카메라를 이동합니다.

MVP는 백그라운드 GPS와 주행 기록을 하지 않습니다. 필요하지 않은 권한을 미리 요청하면 사용자 신뢰와 스토어 심사에 불리합니다.

공식 자료: [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/), [Expo 권한 가이드](https://docs.expo.dev/guides/permissions/).

## 네이티브 개발 빌드 체크리스트

### Android

- 네이버 콘솔에 정확한 package name 등록
- Dynamic Map API 선택 및 Client ID 설정
- 위치 권한 설명 확인
- Android Studio/SDK, 에뮬레이터 또는 USB 기기 준비
- `pnpm --filter @veloway/mobile android`
- Logcat에서 401/429/800 인증 오류 확인

### iOS

- 네이버 콘솔에 정확한 bundle identifier 등록
- Xcode와 시뮬레이터 또는 실제 iPhone 준비
- 위치 사용 설명과 URL scheme 확인
- `pnpm --filter @veloway/mobile ios`
- OAuth가 앱으로 돌아오는 딥링크 확인

Linux에서는 Xcode를 실행할 수 없습니다. EAS Build나 macOS 빌드 환경을 사용해야 합니다.

## 기술 스파이크 시나리오

세 지역에서 같은 항목을 확인합니다.

| 지역 | 확인 목적 |
|---|---|
| 서울 도심 | 건물 밀집, 지도 제스처, 도로 위 경로 정렬 |
| 한강 자전거길 | 긴 폴리라인, 자전거도로 선택, 카메라 맞춤 |
| 경기 외곽 | 지도 데이터 공백, 비포장/고도, 경계 부근 경로 |

각 플랫폼에서 지도 로딩, 인증 실패, 탭 좌표, 마커 이동, 세 후보 선, 현재 위치, 화면 회전/백그라운드 복귀, 저사양 성능을 기록합니다.

## 흔한 실수

- 위도와 경도 순서를 섞음
- 화면에서 네이버 SDK 객체를 state에 저장
- 지도 컴포넌트가 준비되기 전에 ref 메서드를 호출
- 리스너 cleanup을 생략해 탭 한 번에 경유점이 여러 개 추가됨
- 네이버 로고 위에 하단 패널을 덮음
- 위치 권한 거절을 일반 네트워크 오류로 표시
- 배경 지도와 경로 데이터의 저작자 표시를 하나로 간주

## 실습

### 실습 1: 좌표 변환 계약

서울시청 GeoJSON `[126.9780, 37.5665]`를 `Coordinate`로 바꾸고 다시 GeoJSON으로 되돌리는 테스트를 작성합니다. 순서를 바꾼 입력이 스키마에서 거절되는지도 생각합니다.

### 실습 2: 가짜 지도 어댑터

네이티브 SDK 없이 호출을 배열에 기록하는 `FakeMapAdapter`를 만들고 `moveCamera`, marker, polyline, 탭 구독 계약을 테스트합니다.

### 실습 3: 권한 거절 UX

사용자가 위치 권한을 영구 거절한 화면을 설계합니다. “현재 위치 없이도 장소 검색과 지도 탭으로 코스를 만들 수 있다”는 대안이 보여야 합니다.

## 완료 기준

- WGS84와 GeoJSON 좌표 순서를 설명합니다.
- 화면이 네이버 SDK 타입을 직접 알지 않는 이유를 설명합니다.
- 실제 기기에서 검증해야 할 항목과 자동 계약 테스트 항목을 구분합니다.

