# 수도권 Valhalla 로컬 실행과 운영

Valhalla는 자전거 경로를 계산하는 서버입니다. 모바일 앱이 Valhalla에 직접 연결하지 않고, `routing-gateway`가 입력 검증과 응답 정규화를 담당합니다.

로컬 기술 스파이크에서는 먼저 대한민국 전체 OSM 원본으로 동작을 검증합니다. 수도권 경계 + 20km 버퍼 추출과 정기 갱신 파이프라인은 운영 그래프 단계에서 추가합니다.

## 처음 실행하기

저장소 루트에서 아래 순서로 실행합니다.

### 1. 준비 상태 점검

필요한 것은 Docker Engine, Docker Compose 플러그인, 그리고 최소 15 GiB의 빈 디스크입니다. 고도 데이터를 함께 빌드할 때는 20 GiB 이상을 권장합니다.

```bash
pnpm valhalla:check
```

모든 줄이 `✓`가 될 때까지 실패 항목을 해결합니다. 첫 실행에서는 OSM PBF가 없다는 표시가 정상입니다.

### 2. OSM 원본 받기

```bash
pnpm valhalla:download
```

이 명령은 [Geofabrik 대한민국 추출물](https://download.geofabrik.de/asia/south-korea.html)을 `data/south-korea-latest.osm.pbf`로 내려받습니다. `.part` 임시 파일에 먼저 저장하고, 제공된 MD5 체크섬과 일치할 때만 실제 파일로 교체합니다. `data/`는 Git에 커밋되지 않습니다.

다운로드 후 다시 점검합니다.

```bash
pnpm valhalla:check
```

### 3. 그래프 생성과 서버 실행

첫 스파이크는 디스크 사용량을 줄이기 위해 고도 다운로드를 끕니다.

```bash
VALHALLA_FORCE_REBUILD=True \
  docker compose -f infra/valhalla/compose.local.yaml up -d
docker compose -f infra/valhalla/compose.local.yaml logs -f valhalla
```

첫 그래프 생성은 오래 걸릴 수 있습니다. 로그 추적은 `Ctrl+C`로 끝내도 컨테이너는 계속 실행됩니다. 그래프 빌드가 중단되거나 OOM으로 종료되면 부분 생성물을 그대로 사용하지 말고, 디스크와 메모리를 점검한 다음 반드시 같은 `VALHALLA_FORCE_REBUILD=True` 명령으로 처음부터 다시 생성합니다. 로컬 Compose의 메모리 상한은 8 GiB이므로 대한민국 전체 그래프 빌드에서 부족하면 수도권 PBF 추출을 먼저 적용하거나 호스트 자원을 확인한 뒤 상한을 조정합니다. 상태를 확인합니다.

```bash
curl http://127.0.0.1:8002/status
pnpm valhalla:smoke
```

스모크 테스트는 한강, 서울 도심, 남산 업힐, 경기 외곽의 고정 요청을 고정된 `Hybrid` 자전거 프로필로 계산합니다. 응답 거리·대한민국 좌표 범위·leg를 검증하고, 각 경로 shape를 `/trace_attributes`로 재검사해 `motorway`, `trunk`, `steps`, `ferry` 엣지가 있으면 실패시킵니다. 안내 문구의 자동차전용도로·계단 징후도 함께 검사합니다. 자동 검사를 통과해도 실제 도로 진입 여부는 지도 오버레이와 현장 검증으로 최종 확인합니다.

고도까지 다시 생성하려면 충분한 디스크를 확보한 다음 실행합니다.

```bash
VALHALLA_BUILD_ELEVATION=True VALHALLA_FORCE_REBUILD=True \
  docker compose -f infra/valhalla/compose.local.yaml up -d
```

그래프 빌드 옵션의 의미와 수동 빌드 과정은 [Valhalla Mjolnir 가이드](https://valhalla.github.io/valhalla/mjolnir/getting_started_guide/)와 [고도 데이터 문서](https://valhalla.github.io/valhalla/elevation/)에서 확인할 수 있습니다.

### 4. RideKorea 앱에 연결

기존 mock 게이트웨이를 종료한 뒤 터미널 1에서 실제 게이트웨이를 실행합니다.

```bash
pnpm --filter @veloway/routing-gateway dev:valhalla
```

터미널 2에서 Android 에뮬레이터가 호스트의 게이트웨이에 접근하도록 연결하고 Expo를 실행합니다.

```bash
adb reverse tcp:4100 tcp:4100
pnpm --filter @veloway/mobile start
```

앱에서 출발점과 도착점을 찍고 `추천 코스 찾기`를 누릅니다. 화면에 표시되는 후보는 `routing-gateway → Valhalla`를 거친 실제 OSM 경로입니다.

### 5. 종료하기

```bash
docker compose -f infra/valhalla/compose.local.yaml down
```

`down`은 컨테이너만 제거하고 `infra/valhalla/data`의 원본과 생성된 그래프는 보존합니다.

## 문제 해결

- `docker: command not found`: Docker Engine과 Compose 플러그인을 설치한 뒤 새 터미널을 엽니다.
- `permission denied /var/run/docker.sock`: 현재 사용자가 Docker를 실행할 권한이 있는지 확인합니다. 권한 변경 후에는 로그아웃/로그인이 필요할 수 있습니다.
- `no space left on device`: 그래프 빌드 전에 `pnpm valhalla:check`로 15 GiB 이상인지 확인합니다. 고도 빌드는 더 많은 공간이 필요합니다.
- `/status` 연결 실패: `docker compose ... ps`와 `logs`로 빌드 진행 또는 실패 원인을 확인합니다.
- 앱에서만 연결 실패: `adb reverse --list`에 `tcp:4100 tcp:4100`이 있는지 확인합니다.
- 기존 PBF가 바뀌었는데 재빌드하지 않음: `VALHALLA_FORCE_REBUILD=True`를 한 번만 지정해 다시 실행합니다.

## 운영 그래프 절차

1. OSM Korea/Geofabrik 원본에서 서울·경기·인천 경계에 최소 20km 버퍼를 둔 `capital-region.osm.pbf`를 생성합니다.
2. 격리된 빌드 VM에서 `use_tiles_ignore_pbf=False`, `force_rebuild=True`, `build_elevation=True`로 그래프를 생성합니다.
3. 자동차전용도로, 계단, 접근 제한 도로와 골든 코스 회귀 테스트를 통과시킵니다.
4. 생성된 `valhalla_tiles.tar`, `valhalla.json`, `elevation_data`를 버전 디렉터리에 보관합니다.
5. 서비스 VM의 `data` 심볼릭 링크를 원자적으로 새 버전으로 바꾸고 컨테이너를 재시작합니다. 실패하면 이전 링크로 되돌립니다.

`GRAPH_VERSION`은 `YYYY-MM-DD-<osm-sequence>` 형식으로 지정해 모든 게이트웨이 응답에 포함합니다. Valhalla 포트 `8002`는 loopback 또는 내부 네트워크에만 열고, 외부에는 인증·사용량 제한이 적용된 게이트웨이만 노출합니다.

## 필수 운영 점검

- `http://127.0.0.1:8002/status`가 정상인지 확인합니다.
- 한강 자전거도로, 서울 도심, 남산 업힐, 경기 외곽 골든 요청을 실행합니다.
- 자동차전용도로, 계단, 접근 제한 도로가 후보에 포함되지 않는지 검토합니다.
- 새 그래프가 실패하면 이전 그래프를 유지하며 모바일에는 변경이 노출되지 않아야 합니다.
- OSM 저작자 표시와 데이터 갱신일을 앱의 지도·코스 상세 화면에 표시합니다.
