import type { Coordinate, MapMarker, MapPolyline, PlaceSearchResult, RoadPreference, RoutePreset } from '@veloway/domain';
import { lineStringToCoordinates, serializeGpx } from '@veloway/domain';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { isE2EFeatureEnabled } from '@/config/e2eBuild';
import { isSupabaseConfigured, secureStoreAdapter, supabase } from '@/lib/supabase';
import { createMapAdapter } from '@/maps/createMapAdapter';
import { NaverMapSurface, type NaverMapSurfaceRef } from '@/maps/NaverMapSurface';
import { searchPlaces } from '@/maps/placeSearch';
import { GatewayRoutingProvider } from '@/routing/GatewayRoutingProvider';
import { GatewayHealthMonitor, type GatewayState } from '@/routing/GatewayHealthMonitor';
import { colors } from '@/theme';
import { Icon, type IconName } from '@/ui/Icon';
import { RouteSafetySummary, SafetyBadge, SAFETY_LABELS } from './RouteSafetySummary';
import {
  buildSaveRoutePayload,
  createGpxCacheFilename,
  createDefaultRouteSaveForm,
  validateRouteSaveForm,
  type RouteDifficulty,
  type RouteSaveForm,
  type RouteVisibility,
} from './routeSave';
import { canPersistCandidate } from './routeSafety';
import { calculateSegments, courseActionState, courseRiskSummary, editWaypoint, recalculateSegment, type CourseSegment } from './courseEditor';

const PRESETS: Array<{ value: RoutePreset; label: string; icon: IconName }> = [
  { value: 'balanced', label: '균형', icon: 'compass' },
  { value: 'safer', label: '안전', icon: 'shield' },
  { value: 'low_climb', label: '완만하게', icon: 'mountain' },
  { value: 'paved', label: '포장길', icon: 'road' },
];

const ROAD_PREFERENCES: Array<{ value: RoadPreference; label: string; icon: IconName }> = [
  { value: 'recommended', label: '추천', icon: 'compass' },
  { value: 'cycleway', label: '자전거길', icon: 'bike' },
  { value: 'road', label: '공도', icon: 'road' },
  { value: 'walk', label: '끌바', icon: 'walk' },
];

const DIFFICULTIES: Array<{ value: RouteDifficulty; label: string }> = [
  { value: 'easy', label: '쉬움' },
  { value: 'moderate', label: '보통' },
  { value: 'hard', label: '어려움' },
];

const VISIBILITIES: Array<{ value: RouteVisibility; label: string }> = [
  { value: 'draft', label: '임시저장' },
  { value: 'private', label: '나만 보기' },
  { value: 'public', label: '공개' },
];

const formatDistance = (meters: number) => `${(meters / 1000).toFixed(1)} km`;
const formatDuration = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))}분`;
const DRAFT_KEY = 'veloway:route-draft:v1';
const isE2ERouteFixtureEnabled = isE2EFeatureEnabled(
  process.env.EXPO_PUBLIC_E2E_MODE,
  Constants.expoConfig?.extra?.e2e,
);

export function RouteDesignerScreen() {
  const mapRef = useRef<NaverMapSurfaceRef>(null);
  const listeners = useRef(new Set<(coordinate: Coordinate) => void>());
  const [markers, setMarkers] = useState<MapMarker[]>([]);
  const [polylines, setPolylines] = useState<MapPolyline[]>([]);
  const [waypoints, setWaypoints] = useState<Coordinate[]>([]);
  const [preset, setPreset] = useState<RoutePreset>('balanced');
  const [segments, setSegments] = useState<CourseSegment[]>([]);
  const [activeSegment, setActiveSegment] = useState(0);
  const routeRequest = useRef<AbortController | null>(null);
  const candidates = segments[activeSegment]?.candidates ?? [];
  const selected = segments[activeSegment]?.selected ?? 0;
  const [loading, setLoading] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [selectedWaypoint, setSelectedWaypoint] = useState<number | null>(null);
  const [insertAfterWaypoint, setInsertAfterWaypoint] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [saveForm, setSaveForm] = useState<RouteSaveForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [gatewayState, setGatewayState] = useState<GatewayState>('checking');
  const { session } = useAuth();
  const previousUserId = useRef(session?.user.id);

  useEffect(() => {
    const nextUserId = session?.user.id;
    const previous = previousUserId.current;
    previousUserId.current = nextUserId;
    if (!previous || previous === nextUserId) return;
    // Logging out must also clear the mounted editor, not only its disk draft.
    routeRequest.current?.abort();
    setWaypoints([]);
    setSegments([]);
    setActiveSegment(0);
    setPreset('balanced');
    setLoading(false);
    setSaveForm(null);
    setSearchQuery('');
    setSearchResults([]);
    setSelectedWaypoint(null);
    setInsertAfterWaypoint(null);
  }, [session?.user.id]);
  const provider = useMemo(() => new GatewayRoutingProvider(), []);
  const gatewayHealthMonitor = useMemo(() => new GatewayHealthMonitor(), []);
  const adapter = useMemo(
    () =>
      createMapAdapter(mapRef, setMarkers, setPolylines, (listener) => {
        listeners.current.add(listener);
        return () => listeners.current.delete(listener);
      }),
    [],
  );
  const { candidate: selectedCandidate, connectionError, repairWaypoint, courseUnavailable, selectedMockIsBlocked } = useMemo(
    () => courseActionState(segments, loading, isE2ERouteFixtureEnabled), [segments, loading],
  );
  const activeCandidate = candidates[selected];
  const pendingSegment = segments.findIndex((segment) => segment.error);
  const overallRisk = useMemo(() => courseRiskSummary(segments), [segments]);

  const checkGateway = useCallback(async () => {
    await gatewayHealthMonitor.check(provider, setGatewayState);
  }, [gatewayHealthMonitor, provider]);

  useEffect(() => {
    void checkGateway();
    return () => gatewayHealthMonitor.cancel();
  }, [checkGateway, gatewayHealthMonitor]);

  useEffect(() => {
    void secureStoreAdapter.getItem(DRAFT_KEY).then((value) => {
      if (value) {
        try {
          const draft = JSON.parse(value) as { waypoints?: Coordinate[]; preset?: RoutePreset };
          if (Array.isArray(draft.waypoints)) setWaypoints(draft.waypoints.slice(0, 12));
          if (PRESETS.some((item) => item.value === draft.preset)) setPreset(draft.preset as RoutePreset);
        } catch {
          void secureStoreAdapter.removeItem(DRAFT_KEY);
        }
      }
      setDraftHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!draftHydrated) return;
    const timeout = setTimeout(() => {
      void secureStoreAdapter.setItem(DRAFT_KEY, JSON.stringify({ waypoints, preset }));
    }, 350);
    return () => clearTimeout(timeout);
  }, [draftHydrated, preset, waypoints]);

  useEffect(
    () =>
      adapter.subscribeToMapPress((coordinate) => {
        setWaypoints((current) => editWaypoint(current, coordinate, selectedWaypoint, insertAfterWaypoint));
        setSelectedWaypoint(null);
        setInsertAfterWaypoint(null);
      }),
    [adapter, selectedWaypoint, insertAfterWaypoint],
  );

  useEffect(() => {
    adapter.setMarkers(
      waypoints.map((coordinate, index) => ({
        id: `waypoint-${index}`,
        coordinate,
        label: index === 0 ? '출발' : index === waypoints.length - 1 ? '도착' : `${index}`,
      })),
    );
  }, [adapter, waypoints]);

  useEffect(() => {
    routeRequest.current?.abort();
    setSegments([]);
    setActiveSegment(0);
    setLoading(false);
    setSaveForm(null);
    return () => routeRequest.current?.abort();
  }, [waypoints, preset]);

  useEffect(() => {
    const fixed = segments.flatMap((segment, index) => {
      const candidate = segment.candidates[segment.selected];
      return index === activeSegment || !candidate ? [] : [{
        id: `fixed-${index}-${candidate.id}`, coordinates: lineStringToCoordinates(candidate), color: colors.primary, width: 6,
      }];
    });
    const alternatives = candidates.map((candidate, index) => ({
      id: `active-${activeSegment}-${index}-${candidate.id}`, coordinates: lineStringToCoordinates(candidate),
      color: index === selected ? '#E78A24' : '#8AA99A', width: index === selected ? 8 : 4,
    })).sort((a, b) => a.width - b.width);
    adapter.setPolylines([...fixed, ...alternatives]);
  }, [adapter, segments, activeSegment]);

  const calculateRoute = useCallback(async () => {
    if (gatewayState !== 'ready') return Alert.alert('길찾기 연결 끊김', '연결 상태를 확인하고 다시 시도해 주세요.');
    if (waypoints.length < 2) return Alert.alert('경유점 필요', '지도에서 출발점과 도착점을 찍어 주세요.');
    routeRequest.current?.abort();
    const controller = new AbortController();
    routeRequest.current = controller;
    setLoading(true);
    try {
      const next = await calculateSegments(provider, waypoints, preset, controller.signal);
      if (controller.signal.aborted) return;
      setSegments(next);
      const failedIndex = next.findIndex((segment) => segment.error);
      setActiveSegment(failedIndex >= 0 ? failedIndex : 0);
    } catch (error) {
      if (controller.signal.aborted) return;
      void checkGateway();
      Alert.alert('경로 계산 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
    } finally {
      if (routeRequest.current === controller) setLoading(false);
    }
  }, [checkGateway, gatewayState, preset, provider, waypoints]);

  const changeRoadPreference = async (preference: RoadPreference) => {
    if (loading || !segments[activeSegment]) return;
    routeRequest.current?.abort();
    const controller = new AbortController();
    routeRequest.current = controller;
    const index = activeSegment;
    setLoading(true);
    try {
      const next = await recalculateSegment(provider, waypoints, preset, index, preference, controller.signal);
      if (controller.signal.aborted) return;
      setSegments((current) => current.map((segment, segmentIndex) => segmentIndex === index ? next : segment));
    } catch (error) {
      if (!controller.signal.aborted) Alert.alert('구간 계산 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
    } finally {
      if (routeRequest.current === controller) setLoading(false);
    }
  };

  const locateMe = useCallback(async () => {
    try {
      const coordinate = await adapter.getCurrentLocation();
      adapter.moveCamera({ center: coordinate, zoom: 16 });
    } catch (error) {
      Alert.alert('현재 위치', error instanceof Error ? error.message : '위치를 확인하지 못했습니다.');
    }
  }, [adapter]);

  const submitSearch = useCallback(async () => {
    if (searchQuery.trim().length < 2) return;
    try {
      setSearchResults(await searchPlaces(searchQuery.trim()));
    } catch (error) {
      Alert.alert('장소 검색 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
    }
  }, [searchQuery]);

  const chooseSearchResult = useCallback((result: PlaceSearchResult) => {
    adapter.moveCamera({ center: result.coordinate, zoom: 16 });
    setSearchResults([]);
    setSearchQuery(result.title);
  }, [adapter]);

  const exportGpx = useCallback(async () => {
    const candidate = selectedCandidate;
    if (!candidate || loading) return;
    if (!canPersistCandidate(candidate, isE2ERouteFixtureEnabled)) {
      return Alert.alert('개발용 경로', '모의 경로는 GPX로 공유할 수 없습니다.');
    }
    if (!(await Sharing.isAvailableAsync())) return Alert.alert('공유 불가', '이 기기에서는 파일 공유를 지원하지 않습니다.');
    const uri = `${FileSystem.cacheDirectory}${createGpxCacheFilename(candidate.id)}`;
    await FileSystem.writeAsStringAsync(uri, serializeGpx('RideKorea 코스', candidate));
    await Sharing.shareAsync(uri, { mimeType: 'application/gpx+xml', UTI: 'com.topografix.gpx' });
  }, [selectedCandidate, loading]);

  const openSaveRoute = useCallback(() => {
    const candidate = selectedCandidate;
    if (!candidate || loading) return;
    if (!canPersistCandidate(candidate, isE2ERouteFixtureEnabled)) {
      return Alert.alert('개발용 경로', '모의 경로는 내 코스로 저장할 수 없습니다.');
    }
    const presetLabel = PRESETS.find((item) => item.value === preset)?.label ?? '자전거';
    setSaveForm(createDefaultRouteSaveForm(presetLabel, candidate));
  }, [selectedCandidate, preset, loading]);

  const saveRoute = useCallback(async () => {
    const candidate = selectedCandidate;
    if (!candidate || !saveForm || saving || loading) return;

    const validation = validateRouteSaveForm(saveForm);
    if (!validation.ok) return Alert.alert('입력 확인', validation.message);
    if (!isSupabaseConfigured) {
      return Alert.alert('서버 설정 필요', 'Supabase 연결을 설정한 뒤 로그인해 주세요.');
    }
    if (!session) return Alert.alert('로그인 필요', '내 코스로 저장하려면 먼저 로그인해 주세요.');

    setSaving(true);
    try {
      const { error } = await supabase.rpc('save_route', {
        payload: buildSaveRoutePayload({
          form: validation.value,
          candidate,
          preset,
          waypoints,
        }),
      });
      if (error) return Alert.alert('저장 실패', '코스를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');

      await secureStoreAdapter.removeItem(DRAFT_KEY);
      setSaveForm(null);
      Alert.alert('저장 완료', validation.value.visibility === 'public' ? '공개 코스로 저장했습니다.' : '내 코스에 저장했습니다.');
    } catch {
      Alert.alert('저장 실패', '네트워크 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  }, [selectedCandidate, preset, saveForm, saving, loading, session, waypoints]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="route-designer-screen">
      <View style={styles.header}>
        <View style={styles.inline}><Icon name="bike" size={28} color={colors.primary} /><Text style={styles.title}>코스 만들기</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="현재 위치로 이동" onPress={locateMe} style={styles.iconButton} testID="route-locate"><Icon name="target" color={colors.primary} /></Pressable>
      </View>
      <View style={styles.searchArea}>
        <View style={styles.searchRow}>
          <TextInput accessibilityLabel="장소 검색" value={searchQuery} onChangeText={setSearchQuery} onSubmitEditing={() => void submitSearch()} placeholder="어디로 갈까요?" returnKeyType="search" style={styles.searchInput} testID="route-search-input" />
          <Pressable accessibilityRole="button" accessibilityLabel="검색" onPress={() => void submitSearch()} style={styles.searchButton} testID="route-search-submit"><Icon name="search" color="white" /></Pressable>
        </View>
        {searchResults.length > 0 && <View style={styles.searchResults}>
          {searchResults.slice(0, 4).map((result) => <Pressable accessibilityRole="button" key={result.id} onPress={() => chooseSearchResult(result)} style={styles.searchResult} testID={`route-search-result-${result.id}`}>
            <Text numberOfLines={1} style={styles.searchResultTitle}>{result.title}</Text>
            {!!result.subtitle && <Text numberOfLines={1} style={styles.searchResultSubtitle}>{result.subtitle}</Text>}
          </Pressable>)}
        </View>}
      </View>

      <View style={styles.map}>
        <NaverMapSurface ref={mapRef} markers={markers} polylines={polylines} onMapPress={(coordinate) => listeners.current.forEach((listener) => listener(coordinate))} testID="route-map" />
        {(segments.length === 0 || selectedWaypoint !== null || insertAfterWaypoint !== null) && <View pointerEvents="none" style={styles.hint}>
          <Icon name="plus" size={16} color="white" /><Text style={styles.hintText}>{insertAfterWaypoint !== null ? '경유점 찍기' : selectedWaypoint !== null ? '옮길 곳 찍기' : waypoints.length === 0 ? '출발점 찍기' : waypoints.length === 1 ? '도착점 찍기' : '경유점 추가 가능'}</Text>
        </View>}
        <View style={styles.mapActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="마지막 지점 실행 취소" onPress={() => { setWaypoints((current) => current.slice(0, -1)); setInsertAfterWaypoint(null); setSelectedWaypoint(null); }} style={styles.iconButton} testID="route-undo"><Icon name="undo" /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="코스 초기화" onPress={() => { setInsertAfterWaypoint(null); setSelectedWaypoint(null); setWaypoints([]); void secureStoreAdapter.removeItem(DRAFT_KEY); }} style={styles.iconButton} testID="route-reset"><Icon name="trash" color={colors.muted} /></Pressable>
        </View>
      </View>

      <ScrollView style={styles.panel} contentContainerStyle={{ paddingBottom: 12 }} keyboardShouldPersistTaps="handled" testID="route-controls-panel">
        {waypoints.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.waypoints}>
          {waypoints.map((_waypoint, index) => <View key={index} style={styles.inline}>
            {index > 0 && <View style={styles.connector} />}
            <Pressable accessibilityRole="button" accessibilityState={{ selected: selectedWaypoint === index }} accessibilityLabel={index === 0 ? '출발점 이동' : index === waypoints.length - 1 ? '도착점 이동' : `경유 ${index} 이동`} onPress={() => { setInsertAfterWaypoint(null); setSelectedWaypoint(index); }} style={[styles.waypoint, selectedWaypoint === index && styles.waypointActive]} testID={`route-waypoint-${index}`}>
              <View style={[styles.pointDot, index === waypoints.length - 1 && { backgroundColor: '#E78A24' }]}><Text style={styles.pointNumber}>{index + 1}</Text></View>
              <Text style={styles.waypointText}>{index === 0 ? '출발' : index === waypoints.length - 1 ? '도착' : '경유'}</Text>
            </Pressable>
          </View>)}
          {selectedWaypoint !== null && <Pressable accessibilityRole="button" accessibilityLabel="선택한 지점 삭제" onPress={() => { setWaypoints((current) => current.filter((_item, index) => index !== selectedWaypoint)); setSelectedWaypoint(null); setInsertAfterWaypoint(null); }} style={styles.iconButton} testID="route-waypoint-delete"><Icon name="trash" color={colors.danger} /></Pressable>}
        </ScrollView>}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presets}>
          {PRESETS.map((item) => <Pressable key={item.value} accessibilityRole="radio" accessibilityState={{ checked: preset === item.value }} onPress={() => setPreset(item.value)} style={[styles.chip, preset === item.value && styles.chipActive]} testID={`route-preset-${item.value}`}>
            <Icon name={item.icon} size={17} color={preset === item.value ? 'white' : colors.muted} /><Text style={[styles.chipText, preset === item.value && styles.chipTextActive]}>{item.label}</Text>
          </Pressable>)}
        </ScrollView>
        {gatewayState !== 'ready' && <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.gatewayBanner} testID="route-gateway-status">
          {gatewayState === 'checking' ? <ActivityIndicator color={colors.primary} /> : <Icon name="info" color={colors.warning} />}
          <Text style={[styles.gatewayTitle, { flex: 1 }]}>{gatewayState === 'checking' ? '길찾기 준비 중' : '길찾기 연결 끊김'}</Text>
          {gatewayState === 'unavailable' && <Pressable accessibilityRole="button" onPress={() => void checkGateway()} style={styles.gatewayRetry} testID="route-gateway-retry"><Text style={styles.gatewayRetryText}>재시도</Text></Pressable>}
        </View>}
        {candidates.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.candidates}>
          {candidates.map((candidate, index) => <Pressable key={candidate.id} disabled={loading} accessibilityRole="radio" accessibilityState={{ checked: selected === index, disabled: loading }} accessibilityLabel={`대안 ${index + 1}, ${formatDistance(candidate.distanceMeters)}, ${formatDuration(candidate.durationSeconds)}, ${SAFETY_LABELS[candidate.roadSafety?.level ?? 'unknown']}`} onPress={() => setSegments((current) => current.map((segment, segmentIndex) => segmentIndex === activeSegment ? { ...segment, selected: index } : segment))} style={[styles.candidate, selected === index && styles.candidateActive]} testID={`route-candidate-${index}`}>
            <View style={styles.candidateHeading}><Icon name={candidate.travelMode === 'walk' ? 'walk' : 'bike'} size={20} color={colors.primary} /><Text style={styles.meta}>{index + 1}</Text>{selected === index && <Icon name="check" size={16} color={colors.primary} />}</View>
            <Text style={styles.metric}>{formatDistance(candidate.distanceMeters)}</Text>
            <View style={styles.inline}><Icon name="clock" size={14} color={colors.muted} /><Text style={styles.meta}>{formatDuration(candidate.durationSeconds)}</Text><Icon name="mountain" size={14} color={colors.muted} /><Text style={styles.meta}>{candidate.ascentMeters}m</Text></View>
            <SafetyBadge candidate={candidate} />
          </Pressable>)}
        </ScrollView>}
        {segments.length > 0 && <View style={styles.editor}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentChips}>
            {segments.map((segment, index) => <Pressable key={index} accessibilityRole="button" accessibilityLabel={`${index + 1}구간, ${segment.error ? '재계산 필요' : SAFETY_LABELS[segment.candidates[segment.selected]?.roadSafety?.level ?? 'unknown']}`} accessibilityState={{ selected: index === activeSegment, disabled: loading }} disabled={loading} onPress={() => { setInsertAfterWaypoint(null); setActiveSegment(index); }} style={[styles.segmentChip, index === activeSegment && styles.segmentActive]} testID={`route-segment-${index}`}>
              <Text style={styles.chipText}>{index + 1}</Text><Icon name="chevron" size={13} color={colors.muted} /><Text style={styles.chipText}>{index + 2}</Text>
              <Icon name={segment.error ? 'warning' : ROAD_PREFERENCES.find((item) => item.value === segment.preference)?.icon ?? 'route'} size={18} color={index === activeSegment ? '#B66A12' : colors.muted} />
            </Pressable>)}
            <Pressable accessibilityRole="button" accessibilityLabel="선택 구간에 경유점 추가" accessibilityState={{ disabled: waypoints.length >= 12, selected: insertAfterWaypoint === activeSegment }} disabled={waypoints.length >= 12} onPress={() => { setSelectedWaypoint(null); setInsertAfterWaypoint(insertAfterWaypoint === activeSegment ? null : activeSegment); }} style={[styles.segmentChip, insertAfterWaypoint === activeSegment && styles.segmentActive]} testID="route-insert-waypoint"><Icon name={insertAfterWaypoint === activeSegment ? 'close' : 'plus'} color={colors.primary} /></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="도로 선택 도움말" style={styles.smallIconButton} onPress={() => Alert.alert('도로 선택', '주황색은 선택 구간, 초록색은 유지되는 코스입니다. 선택한 구간만 다시 계산합니다. 도로 유형은 선호 조건이며 해당 도로만 지나는 것은 아닙니다. 끌바는 전 구간 하차하는 보행 경로로, 인도만으로 연결되지 않을 수 있습니다.')}><Icon name="info" size={18} color={colors.muted} /></Pressable>
          </ScrollView>
          <View style={styles.roadOptions}>
            {ROAD_PREFERENCES.map((item) => <Pressable key={item.value} accessibilityRole="radio" accessibilityLabel={item.value === 'walk' ? '끌바, 전 구간 하차·도보' : `${item.label} 선호`} accessibilityState={{ checked: segments[activeSegment]?.preference === item.value, disabled: loading }} disabled={loading} onPress={() => void changeRoadPreference(item.value)} style={[styles.roadOption, segments[activeSegment]?.preference === item.value && styles.roadOptionActive]} testID={`route-road-${item.value}`}>
              <Icon name={item.icon} size={28} color={segments[activeSegment]?.preference === item.value ? colors.primary : colors.muted} /><Text style={styles.roadLabel}>{item.label}</Text>
            </Pressable>)}
          </View>
          {!!segments[activeSegment]?.error && <Pressable accessibilityRole="button" style={styles.compactAlert} onPress={() => Alert.alert('구간 재계산 필요', segments[activeSegment]?.error)}><Icon name="warning" color={colors.warning} size={18} /><Text style={styles.warningBannerText}>이 구간을 다시 계산해 주세요</Text><Icon name="info" size={16} /></Pressable>}
        </View>}
        {!!activeCandidate && <RouteSafetySummary key={activeCandidate.id} candidate={activeCandidate} segmentIndex={activeSegment} />}
        {selectedCandidate && <View style={styles.courseSummary} testID="route-course-summary"><Icon name="route" size={18} color={colors.primary} /><Text style={styles.candidateTitle}>{formatDistance(selectedCandidate.distanceMeters)}</Text><Icon name="clock" size={16} color={colors.muted} /><Text style={styles.meta}>{formatDuration(selectedCandidate.durationSeconds)}</Text></View>}
        {pendingSegment >= 0 && <Pressable accessibilityRole="button" onPress={() => setActiveSegment(pendingSegment)} style={styles.compactAlert} testID="route-pending-segments"><Icon name="warning" size={18} color={colors.warning} /><Text style={styles.warningBannerText}>{segments.filter((segment) => segment.error).length}개 구간 재계산</Text><Icon name="chevron" size={16} /></Pressable>}
        {overallRisk.length > 0 && <View accessibilityLiveRegion="polite" testID="route-course-risk"><Pressable accessibilityRole="button" accessibilityLabel={`전체 코스 주의사항. ${overallRisk.join('. ')}`} style={styles.compactAlert} onPress={() => Alert.alert('전체 코스 주의사항', [...overallRisk, ...(selectedCandidate?.warnings ?? [])].join('\n'))} testID="route-course-warnings"><Icon name="warning" size={18} color={colors.warning} /><Text numberOfLines={1} style={[styles.warningBannerText, { flex: 1 }]}>전체 · {overallRisk[0]}</Text><Icon name="chevron" size={16} color={colors.warning} /></Pressable></View>}
      </ScrollView>
      {!!connectionError && <View accessibilityLiveRegion="polite" style={styles.compactAlert} testID="route-connection-error"><Icon name="warning" size={18} color={colors.danger} /><Pressable accessibilityRole="button" accessibilityLabel={`저장 전 구간 연결 확인. ${connectionError}`} onPress={() => Alert.alert('연결점 확인', connectionError)} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}><Text style={styles.warningBannerText}>저장 전 연결점 조정</Text></Pressable>{repairWaypoint !== null && <Pressable accessibilityRole="button" accessibilityLabel="연결 경유점 위치 조정" style={styles.smallIconButton} onPress={() => { setInsertAfterWaypoint(null); setSelectedWaypoint(repairWaypoint); }} testID="route-fix-connection"><Icon name="target" color={colors.primary} /></Pressable>}</View>}
      <View style={styles.bottomActions}>
        {segments.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="GPX 공유" accessibilityHint={selectedMockIsBlocked ? '모의 경로는 공유할 수 없습니다.' : undefined} accessibilityState={{ disabled: selectedMockIsBlocked || courseUnavailable }} disabled={selectedMockIsBlocked || courseUnavailable} onPress={exportGpx} style={[styles.secondaryButton, (selectedMockIsBlocked || courseUnavailable) && styles.disabled]} testID="route-gpx-share"><Icon name="share" color={colors.primary} /></Pressable>}
        {segments.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="코스 저장" accessibilityHint={selectedMockIsBlocked ? '모의 경로는 저장할 수 없습니다.' : undefined} accessibilityState={{ disabled: selectedMockIsBlocked || courseUnavailable }} disabled={selectedMockIsBlocked || courseUnavailable} onPress={openSaveRoute} style={[styles.secondaryButton, (selectedMockIsBlocked || courseUnavailable) && styles.disabled]} testID="route-save-open"><Icon name="bookmark" color={colors.primary} /></Pressable>}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: loading || waypoints.length < 2 || gatewayState !== 'ready' }} disabled={loading || waypoints.length < 2 || gatewayState !== 'ready'} onPress={calculateRoute} style={[styles.primaryButton, (loading || waypoints.length < 2 || gatewayState !== 'ready') && styles.disabled]} testID="route-calculate">
          {loading ? <ActivityIndicator color="white" /> : <><Icon name={segments.length ? 'undo' : 'route'} color="white" size={20} /><Text style={styles.primaryText}>{segments.length ? '다시 찾기' : '코스 찾기'}</Text></>}
        </Pressable>
      </View>

      <Modal
        animationType="slide"
        onRequestClose={() => { if (!saving) setSaveForm(null); }}
        transparent
        visible={saveForm !== null}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
          <Pressable accessibilityLabel="저장 창 닫기" disabled={saving} onPress={() => setSaveForm(null)} style={styles.modalDismissArea} />
          {saveForm && (
            <View style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalEyebrow}>내 코스</Text>
                  <Text style={styles.modalTitle}>코스 저장</Text>
                </View>
                <Pressable accessibilityRole="button" disabled={saving} onPress={() => setSaveForm(null)} style={styles.closeButton}>
                  <Text style={styles.closeButtonText}>닫기</Text>
                </Pressable>
              </View>

              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text style={styles.fieldLabel}>코스 이름</Text>
                <TextInput
                  accessibilityLabel="코스 이름"
                  autoFocus
                  maxLength={80}
                  onChangeText={(name) => setSaveForm((current) => current ? { ...current, name } : current)}
                  placeholder="예: 한강 야간 라이딩"
                  style={styles.formInput}
                  testID="route-save-name"
                  value={saveForm.name}
                />

                <Text style={styles.fieldLabel}>설명</Text>
                <TextInput
                  accessibilityLabel="코스 설명"
                  maxLength={2_000}
                  multiline
                  onChangeText={(description) => setSaveForm((current) => current ? { ...current, description } : current)}
                  placeholder="코스 특징이나 주의할 점을 적어 주세요."
                  style={[styles.formInput, styles.descriptionInput]}
                  textAlignVertical="top"
                  value={saveForm.description}
                  testID="route-save-description"
                />

                <Text style={styles.fieldLabel}>난이도</Text>
                <View style={styles.formChips}>
                  {DIFFICULTIES.map((item) => (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: saveForm.difficulty === item.value }}
                      key={item.value}
                      onPress={() => setSaveForm((current) => current ? { ...current, difficulty: item.value } : current)}
                      style={[styles.formChip, saveForm.difficulty === item.value && styles.formChipActive]}
                    >
                      <Text style={[styles.formChipText, saveForm.difficulty === item.value && styles.formChipTextActive]}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>공개 범위</Text>
                <View style={styles.formChips}>
                  {VISIBILITIES.map((item) => (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: saveForm.visibility === item.value }}
                      key={item.value}
                      onPress={() => setSaveForm((current) => current ? { ...current, visibility: item.value } : current)}
                      style={[styles.formChip, saveForm.visibility === item.value && styles.formChipActive]}
                    >
                      <Text style={[styles.formChipText, saveForm.visibility === item.value && styles.formChipTextActive]}>{item.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.fieldHint}>
                  {saveForm.visibility === 'public' ? '모든 사용자가 볼 수 있으며 피드에 표시됩니다.' : saveForm.visibility === 'draft' ? '임시저장 목록에서 이어서 편집할 수 있습니다.' : '본인만 볼 수 있습니다.'}
                </Text>

                <Text style={styles.fieldLabel}>태그</Text>
                <TextInput
                  accessibilityLabel="코스 태그"
                  autoCapitalize="none"
                  onChangeText={(tagsText) => setSaveForm((current) => current ? { ...current, tagsText } : current)}
                  placeholder="한강, 야간, 초보 (쉼표로 구분)"
                  style={styles.formInput}
                  value={saveForm.tagsText}
                />
              </ScrollView>

              <View style={styles.modalActions}>
                <Pressable disabled={saving} onPress={() => setSaveForm(null)} style={styles.cancelButton}>
                  <Text style={styles.cancelButtonText}>취소</Text>
                </Pressable>
                <Pressable accessibilityState={{ disabled: saving }} disabled={saving} onPress={() => void saveRoute()} style={[styles.saveButton, saving && styles.disabled]} testID="route-save-submit">
                  {saving ? <ActivityIndicator color="white" /> : <Text style={styles.saveButtonText}>저장하기</Text>}
                </Pressable>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 18, paddingVertical: 6, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: 'white' },
  smallIconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  connector: { width: 12, height: 2, backgroundColor: colors.border },
  pointDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  pointNumber: { fontSize: 11, fontWeight: '800', color: 'white' },
  candidateHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  segmentChip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  segmentActive: { backgroundColor: '#FFF1DC', borderColor: '#D79743' },
  roadOptions: { flexDirection: 'row', gap: 8 },
  roadOption: { flex: 1, minHeight: 72, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 6 },
  roadOptionActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  roadLabel: { color: colors.ink, fontSize: 12, fontWeight: '700' },
  compactAlert: { marginHorizontal: 16, marginTop: 8, minHeight: 44, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF4D6', borderRadius: 12 },
  courseSummary: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingTop: 12 },
  title: { color: colors.ink, fontSize: 21, fontWeight: '800' },
  searchArea: { zIndex: 3, paddingHorizontal: 16, paddingBottom: 10 },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchInput: { flex: 1, backgroundColor: 'white', borderWidth: 1, borderColor: colors.border, borderRadius: 13, paddingHorizontal: 14, minHeight: 44, color: colors.ink },
  searchButton: { backgroundColor: colors.ink, borderRadius: 13, paddingHorizontal: 16, justifyContent: 'center' },
  searchResults: { position: 'absolute', top: 47, left: 16, right: 16, backgroundColor: 'white', borderRadius: 13, borderWidth: 1, borderColor: colors.border, paddingVertical: 4 },
  searchResult: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  searchResultTitle: { color: colors.ink, fontWeight: '700' },
  searchResultSubtitle: { color: colors.muted, fontSize: 11, marginTop: 2 },
  map: { flex: 1, minHeight: 180, overflow: 'hidden' },
  hint: { position: 'absolute', top: 12, alignSelf: 'center', backgroundColor: 'rgba(16,37,26,0.86)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintText: { color: 'white', fontSize: 12 },
  mapActions: { position: 'absolute', right: 12, bottom: 12, gap: 7 },
  panel: { maxHeight: '43%', flexGrow: 0, backgroundColor: colors.card, paddingTop: 10, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  editor: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  segmentChips: { gap: 8 },
  waypoints: { gap: 7, paddingHorizontal: 16, paddingBottom: 10 },
  waypoint: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.background, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 7 },
  waypointActive: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary },
  waypointText: { color: colors.muted, fontSize: 12 },
  presets: { gap: 8, paddingHorizontal: 16 },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.ink, fontWeight: '600' },
  chipTextActive: { color: 'white' },
  candidates: { gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  candidate: { width: 142, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12, gap: 6 },
  candidateActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  candidateTitle: { color: colors.ink, fontWeight: '800' },
  metric: { color: colors.ink, fontSize: 21, fontWeight: '800' },
  meta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  warningBannerText: { color: '#8A5200', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  gatewayBanner: { marginHorizontal: 16, marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: '#E7C47A', backgroundColor: '#FFF8E7', paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  gatewayTitle: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  gatewayRetry: { borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 12, paddingVertical: 8 },
  gatewayRetryText: { color: 'white', fontSize: 12, fontWeight: '800' },
  bottomActions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 16, backgroundColor: colors.card },
  primaryButton: { flex: 1, minHeight: 48, borderRadius: 14, backgroundColor: colors.primary, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: 'white', fontWeight: '800' },
  secondaryButton: { minWidth: 48, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.4 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(16, 37, 26, 0.42)' },
  modalDismissArea: { flex: 1 },
  modalSheet: { maxHeight: '88%', backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  modalEyebrow: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  modalTitle: { color: colors.ink, fontSize: 22, fontWeight: '800', marginTop: 2 },
  closeButton: { paddingHorizontal: 12, paddingVertical: 8 },
  closeButtonText: { color: colors.muted, fontWeight: '700' },
  fieldLabel: { color: colors.ink, fontSize: 13, fontWeight: '700', marginTop: 14, marginBottom: 7 },
  fieldHint: { color: colors.muted, fontSize: 12, marginTop: 7, lineHeight: 17 },
  formInput: { minHeight: 46, borderWidth: 1, borderColor: colors.border, borderRadius: 13, backgroundColor: colors.background, paddingHorizontal: 13, color: colors.ink },
  descriptionInput: { minHeight: 88, paddingTop: 12, paddingBottom: 12 },
  formChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  formChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  formChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  formChipText: { color: colors.muted, fontWeight: '600' },
  formChipTextActive: { color: colors.primary, fontWeight: '800' },
  modalActions: { flexDirection: 'row', gap: 10, paddingTop: 18 },
  cancelButton: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cancelButtonText: { color: colors.ink, fontWeight: '700' },
  saveButton: { flex: 2, minHeight: 48, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  saveButtonText: { color: 'white', fontWeight: '800' },
});
