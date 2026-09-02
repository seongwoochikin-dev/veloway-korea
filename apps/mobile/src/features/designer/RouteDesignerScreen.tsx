import type { Coordinate, MapMarker, MapPolyline, PlaceSearchResult, RouteCandidate, RoutePreset } from '@veloway/domain';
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

const PRESETS: Array<{ value: RoutePreset; label: string }> = [
  { value: 'balanced', label: '균형' },
  { value: 'safer', label: '안전' },
  { value: 'low_climb', label: '업힐 회피' },
  { value: 'paved', label: '포장 우선' },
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
  const [candidates, setCandidates] = useState<RouteCandidate[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [selectedWaypoint, setSelectedWaypoint] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [saveForm, setSaveForm] = useState<RouteSaveForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [gatewayState, setGatewayState] = useState<GatewayState>('checking');
  const { session } = useAuth();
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
  const selectedCandidate = candidates[selected];
  const selectedMockIsBlocked = selectedCandidate
    ? !canPersistCandidate(selectedCandidate, isE2ERouteFixtureEnabled)
    : false;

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
        setWaypoints((current) => {
          if (selectedWaypoint !== null && current[selectedWaypoint]) {
            return current.map((item, index) => (index === selectedWaypoint ? coordinate : item));
          }
          return current.length >= 12 ? current : [...current, coordinate];
        });
        setSelectedWaypoint(null);
        setCandidates([]);
      }),
    [adapter, selectedWaypoint],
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
    adapter.setPolylines(
      candidates.map((candidate, index) => ({
        id: candidate.id,
        coordinates: lineStringToCoordinates(candidate),
        color: index === selected ? colors.primary : '#8AA99A',
        width: index === selected ? 8 : 5,
      })),
    );
  }, [adapter, candidates, selected]);

  const calculateRoute = useCallback(async () => {
    if (gatewayState !== 'ready') return Alert.alert('라우팅 서버 연결 필요', '서버 상태를 확인하고 다시 시도해 주세요.');
    if (waypoints.length < 2) return Alert.alert('경유점 필요', '지도에서 출발점과 도착점을 찍어 주세요.');
    setLoading(true);
    try {
      const next = await provider.route({ waypoints, preset, alternatives: 3 });
      setCandidates(next);
      setSelected(0);
    } catch (error) {
      void checkGateway();
      Alert.alert('경로 계산 실패', error instanceof Error ? error.message : '다시 시도해 주세요.');
    } finally {
      setLoading(false);
    }
  }, [checkGateway, gatewayState, preset, provider, waypoints]);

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
    const candidate = candidates[selected];
    if (!candidate) return;
    if (!canPersistCandidate(candidate, isE2ERouteFixtureEnabled)) {
      return Alert.alert('개발용 경로', '모의 경로는 GPX로 공유할 수 없습니다.');
    }
    if (!(await Sharing.isAvailableAsync())) return Alert.alert('공유 불가', '이 기기에서는 파일 공유를 지원하지 않습니다.');
    const uri = `${FileSystem.cacheDirectory}${createGpxCacheFilename(candidate.id)}`;
    await FileSystem.writeAsStringAsync(uri, serializeGpx('RideKorea 코스', candidate));
    await Sharing.shareAsync(uri, { mimeType: 'application/gpx+xml', UTI: 'com.topografix.gpx' });
  }, [candidates, selected]);

  const openSaveRoute = useCallback(() => {
    const candidate = candidates[selected];
    if (!candidate) return;
    if (!canPersistCandidate(candidate, isE2ERouteFixtureEnabled)) {
      return Alert.alert('개발용 경로', '모의 경로는 내 코스로 저장할 수 없습니다.');
    }
    const presetLabel = PRESETS.find((item) => item.value === preset)?.label ?? '자전거';
    setSaveForm(createDefaultRouteSaveForm(presetLabel, candidate));
  }, [candidates, preset, selected]);

  const saveRoute = useCallback(async () => {
    const candidate = candidates[selected];
    if (!candidate || !saveForm || saving) return;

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
  }, [candidates, preset, saveForm, saving, selected, session, waypoints]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="route-designer-screen">
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>수도권 자전거 코스</Text>
          <Text style={styles.title}>어디로 달려볼까요?</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={locateMe} style={styles.roundButton} testID="route-locate">
          <Text style={styles.roundButtonText}>현위치</Text>
        </Pressable>
      </View>

      <View style={styles.searchArea}>
        <View style={styles.searchRow}>
          <TextInput
            accessibilityLabel="장소 검색"
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => void submitSearch()}
            placeholder="주소 또는 장소 검색"
            returnKeyType="search"
            style={styles.searchInput}
            testID="route-search-input"
          />
          <Pressable onPress={() => void submitSearch()} style={styles.searchButton} testID="route-search-submit"><Text style={styles.searchButtonText}>검색</Text></Pressable>
        </View>
        {searchResults.length > 0 && (
          <View style={styles.searchResults}>
            {searchResults.slice(0, 4).map((result) => (
              <Pressable key={result.id} onPress={() => chooseSearchResult(result)} style={styles.searchResult} testID={`route-search-result-${result.id}`}>
                <Text numberOfLines={1} style={styles.searchResultTitle}>{result.title}</Text>
                {!!result.subtitle && <Text numberOfLines={1} style={styles.searchResultSubtitle}>{result.subtitle}</Text>}
              </Pressable>
            ))}
          </View>
        )}
      </View>

      <View style={styles.map}>
        <NaverMapSurface
          ref={mapRef}
          markers={markers}
          polylines={polylines}
          onMapPress={(coordinate) => listeners.current.forEach((listener) => listener(coordinate))}
          testID="route-map"
        />
        <View style={styles.hint}><Text style={styles.hintText}>지도를 눌러 출발·경유·도착점을 추가하세요</Text></View>
        <View style={styles.mapActions}>
          <Pressable onPress={() => { setWaypoints((current) => current.slice(0, -1)); setCandidates([]); }} style={styles.mapAction} testID="route-undo">
            <Text>실행 취소</Text>
          </Pressable>
          <Pressable onPress={() => { setWaypoints([]); setCandidates([]); void secureStoreAdapter.removeItem(DRAFT_KEY); }} style={styles.mapAction} testID="route-reset">
            <Text>초기화</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.panel}>
        {waypoints.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.waypoints}>
            {waypoints.map((_waypoint, index) => (
              <Pressable key={index} onPress={() => setSelectedWaypoint(index)} style={[styles.waypoint, selectedWaypoint === index && styles.waypointActive]} testID={`route-waypoint-${index}`}>
                <Text style={selectedWaypoint === index ? styles.waypointTextActive : styles.waypointText}>{index === 0 ? '출발' : index === waypoints.length - 1 ? '도착' : `경유 ${index}`}</Text>
              </Pressable>
            ))}
            {selectedWaypoint !== null && (
              <Pressable onPress={() => { setWaypoints((current) => current.filter((_item, index) => index !== selectedWaypoint)); setSelectedWaypoint(null); setCandidates([]); }} style={styles.deleteWaypoint} testID="route-waypoint-delete">
                <Text style={{ color: colors.danger }}>선택 삭제</Text>
              </Pressable>
            )}
          </ScrollView>
        )}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presets}>
          {PRESETS.map((item) => (
            <Pressable
              key={item.value}
              onPress={() => setPreset(item.value)}
              style={[styles.chip, preset === item.value && styles.chipActive]}
              testID={`route-preset-${item.value}`}
            >
              <Text style={[styles.chipText, preset === item.value && styles.chipTextActive]}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {gatewayState !== 'ready' && (
          <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.gatewayBanner} testID="route-gateway-status">
            <View style={styles.gatewayTextArea}>
              <Text style={styles.gatewayTitle}>{gatewayState === 'checking' ? '라우팅 서버 확인 중' : '라우팅 서버 연결 필요'}</Text>
              <Text style={styles.gatewayMessage}>{gatewayState === 'checking' ? '경로 계산 기능을 준비하고 있습니다.' : '서버를 실행한 뒤 다시 시도해 주세요.'}</Text>
            </View>
            {gatewayState === 'unavailable' && (
              <Pressable accessibilityRole="button" onPress={() => void checkGateway()} style={styles.gatewayRetry} testID="route-gateway-retry">
                <Text style={styles.gatewayRetryText}>재시도</Text>
              </Pressable>
            )}
          </View>
        )}
        {!!selectedCandidate?.warnings.length && (
          <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={styles.warningBanner}>
            <Text style={styles.warningBannerText}>{selectedCandidate.warnings.join('\n')}</Text>
          </View>
        )}
        {candidates.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.candidates}>
            {candidates.map((candidate, index) => (
              <Pressable key={candidate.id} onPress={() => setSelected(index)} style={[styles.candidate, selected === index && styles.candidateActive]} testID={`route-candidate-${index}`}>
                <Text style={styles.candidateTitle}>대안 {index + 1}</Text>
                <Text style={styles.metric}>{formatDistance(candidate.distanceMeters)} · {formatDuration(candidate.durationSeconds)}</Text>
                <Text style={styles.meta}>상승 {candidate.ascentMeters}m · 안전 {candidate.safetyScore}점</Text>
                {candidate.dataConfidence === 'low' && (
                  <Text numberOfLines={2} style={styles.warning}>
                    {candidate.warnings[0] ?? '데이터 확인 필요'}
                  </Text>
                )}
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.count}>{waypoints.length}/12 지점 선택됨</Text>
        )}
        <View style={styles.bottomActions}>
          {candidates.length > 0 && <Pressable accessibilityHint={selectedMockIsBlocked ? '개발용 모의 경로는 공유할 수 없습니다.' : undefined} accessibilityState={{ disabled: selectedMockIsBlocked }} disabled={selectedMockIsBlocked} onPress={exportGpx} style={[styles.secondaryButton, selectedMockIsBlocked && styles.disabled]} testID="route-gpx-share"><Text style={styles.secondaryText}>GPX 공유</Text></Pressable>}
          {candidates.length > 0 && <Pressable accessibilityHint={selectedMockIsBlocked ? '개발용 모의 경로는 저장할 수 없습니다.' : undefined} accessibilityState={{ disabled: selectedMockIsBlocked }} disabled={selectedMockIsBlocked} onPress={openSaveRoute} style={[styles.secondaryButton, selectedMockIsBlocked && styles.disabled]} testID="route-save-open"><Text style={styles.secondaryText}>저장</Text></Pressable>}
          <Pressable accessibilityState={{ disabled: loading || waypoints.length < 2 || gatewayState !== 'ready' }} disabled={loading || waypoints.length < 2 || gatewayState !== 'ready'} onPress={calculateRoute} style={[styles.primaryButton, (loading || waypoints.length < 2 || gatewayState !== 'ready') && styles.disabled]} testID="route-calculate">
            {loading ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>추천 코스 보기</Text>}
          </Pressable>
        </View>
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
  header: { paddingHorizontal: 20, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  title: { color: colors.ink, fontSize: 24, fontWeight: '800', marginTop: 3 },
  roundButton: { backgroundColor: colors.primarySoft, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9 },
  roundButtonText: { color: colors.primary, fontWeight: '700' },
  searchArea: { zIndex: 3, paddingHorizontal: 16, paddingBottom: 10 },
  searchRow: { flexDirection: 'row', gap: 8 },
  searchInput: { flex: 1, backgroundColor: 'white', borderWidth: 1, borderColor: colors.border, borderRadius: 13, paddingHorizontal: 14, minHeight: 44, color: colors.ink },
  searchButton: { backgroundColor: colors.ink, borderRadius: 13, paddingHorizontal: 16, justifyContent: 'center' },
  searchButtonText: { color: 'white', fontWeight: '700' },
  searchResults: { position: 'absolute', top: 47, left: 16, right: 16, backgroundColor: 'white', borderRadius: 13, borderWidth: 1, borderColor: colors.border, paddingVertical: 4 },
  searchResult: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  searchResultTitle: { color: colors.ink, fontWeight: '700' },
  searchResultSubtitle: { color: colors.muted, fontSize: 11, marginTop: 2 },
  map: { flex: 1, minHeight: 300, overflow: 'hidden' },
  hint: { position: 'absolute', top: 12, alignSelf: 'center', backgroundColor: 'rgba(16,37,26,0.86)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  hintText: { color: 'white', fontSize: 12 },
  mapActions: { position: 'absolute', right: 12, bottom: 12, gap: 7 },
  mapAction: { backgroundColor: 'white', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 5 },
  panel: { backgroundColor: colors.card, paddingVertical: 12, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  waypoints: { gap: 7, paddingHorizontal: 16, paddingBottom: 10 },
  waypoint: { backgroundColor: colors.background, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 7 },
  waypointActive: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary },
  waypointText: { color: colors.muted, fontSize: 12 },
  waypointTextActive: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  deleteWaypoint: { borderRadius: 12, paddingHorizontal: 11, paddingVertical: 7, borderWidth: 1, borderColor: '#F3B4AD' },
  presets: { gap: 8, paddingHorizontal: 16 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.ink, fontWeight: '600' },
  chipTextActive: { color: 'white' },
  count: { color: colors.muted, paddingHorizontal: 18, paddingTop: 15 },
  candidates: { gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  candidate: { width: 176, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 12 },
  candidateActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  candidateTitle: { color: colors.ink, fontWeight: '800' },
  metric: { color: colors.ink, fontWeight: '700', marginTop: 7 },
  meta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  warning: { color: colors.warning, fontSize: 11, marginTop: 6 },
  warningBanner: { marginHorizontal: 16, marginTop: 10, borderRadius: 12, backgroundColor: '#FFF4D6', paddingHorizontal: 12, paddingVertical: 9 },
  warningBannerText: { color: '#8A5200', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  gatewayBanner: { marginHorizontal: 16, marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: '#E7C47A', backgroundColor: '#FFF8E7', paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  gatewayTextArea: { flex: 1 },
  gatewayTitle: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  gatewayMessage: { color: colors.muted, fontSize: 11, marginTop: 2 },
  gatewayRetry: { borderRadius: 10, backgroundColor: colors.ink, paddingHorizontal: 12, paddingVertical: 8 },
  gatewayRetryText: { color: 'white', fontSize: 12, fontWeight: '800' },
  bottomActions: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 13 },
  primaryButton: { flex: 2, minHeight: 48, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: 'white', fontWeight: '800' },
  secondaryButton: { flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.primary, fontWeight: '700' },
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
