# 수도권 Valhalla 운영

Valhalla는 모바일이나 인터넷에 직접 노출하지 않습니다. 외부 요청은 `routing-gateway`만 받으며 `/route`와 `/height`는 내부 네트워크에서 호출됩니다.

## 그래프 준비

1. OSM Korea/Geofabrik 원본에서 서울·경기·인천 경계에 버퍼를 둔 `capital-region.osm.pbf`를 생성합니다. 경계 바로 밖을 지나는 정상 경로가 끊기지 않도록 최소 20km 버퍼를 둡니다.
2. 파일을 `infra/valhalla/data/capital-region.osm.pbf`에 둡니다. 이 디렉터리는 Git에서 제외됩니다.
3. `use_tiles_ignore_pbf=False`, `force_rebuild=True`로 격리된 빌드 VM에서 첫 그래프와 고도 타일을 생성합니다.
4. 골든 코스 테스트가 통과하면 생성된 `valhalla_tiles.tar`, `valhalla.json`, `elevation_data`를 버전 디렉터리에 보관합니다.
5. 서비스 VM의 `data` 심볼릭 링크를 새 버전으로 바꾸고 컨테이너를 재시작합니다. 실패 시 이전 링크로 되돌립니다.

`GRAPH_VERSION`은 `YYYY-MM-DD-<osm-sequence>` 형식으로 지정하며 모든 API 응답에 포함됩니다.

## 필수 운영 점검

- `http://127.0.0.1:8002/status`가 정상인지 확인합니다.
- 한강 자전거도로, 서울 도심, 남산 업힐, 경기 외곽 골든 요청을 실행합니다.
- 자동차전용도로, 계단, 접근 제한 도로가 후보에 포함되지 않는지 검토합니다.
- 새 그래프가 실패하면 이전 그래프를 유지하며 모바일에는 변경이 노출되지 않아야 합니다.
- OSM 저작자 표시와 데이터 갱신일을 앱의 지도·코스 상세 화면에 표시합니다.
