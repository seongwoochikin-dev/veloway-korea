import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { colors } from '@/theme';
import { listMyRoutes, listSavedRoutes } from './communityApi';
import { RouteList } from './RouteList';

export function SavedRoutesScreen() {
  const [section, setSection] = useState<'mine' | 'bookmarks'>('mine');
  const [focusVersion, setFocusVersion] = useState(0);
  const hasFocused = useRef(false);
  const { session, loading } = useAuth();
  const router = useRouter();
  const loader = useCallback(
    () => section === 'mine' ? listMyRoutes() : listSavedRoutes(),
    // focusVersion intentionally refreshes the list whenever this tab regains focus.
    [focusVersion, section],
  );

  useFocusEffect(useCallback(() => {
    if (!hasFocused.current) {
      hasFocused.current = true;
      return;
    }
    setFocusVersion((current) => current + 1);
  }, []));

  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="saved-routes-screen">
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>MY RIDES</Text>
          <Text style={styles.title}>저장한 코스</Text>
        </View>
        <View accessibilityRole="tablist" style={styles.sections}>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: section === 'mine' }}
            onPress={() => setSection('mine')}
            style={[styles.sectionButton, section === 'mine' && styles.sectionActive]}
            testID="saved-section-mine"
          >
            <Text style={section === 'mine' ? styles.sectionTextActive : styles.sectionText}>내 코스</Text>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: section === 'bookmarks' }}
            onPress={() => setSection('bookmarks')}
            style={[styles.sectionButton, section === 'bookmarks' && styles.sectionActive]}
            testID="saved-section-bookmarks"
          >
            <Text style={section === 'bookmarks' ? styles.sectionTextActive : styles.sectionText}>북마크</Text>
          </Pressable>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator style={styles.loader} color={colors.primary} />
      ) : session ? (
        <RouteList
          loader={loader}
          emptyMessage={section === 'mine' ? '아직 만든 코스가 없습니다.' : '북마크한 코스가 없습니다.'}
        />
      ) : (
        <View style={styles.loginCard}>
          <Text style={styles.loginTitle}>로그인이 필요합니다</Text>
          <Text style={styles.loginDescription}>로그인하면 직접 만든 코스와 북마크를 모든 기기에서 확인할 수 있습니다.</Text>
          <Pressable onPress={() => router.push('/(tabs)/profile')} style={styles.loginButton} testID="saved-login-link">
            <Text style={styles.loginButtonText}>로그인하러 가기</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, gap: 14 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.3 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', marginTop: 2 },
  sections: { flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: '#E8EFEB', padding: 3, borderRadius: 11 },
  sectionButton: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 },
  sectionActive: { backgroundColor: colors.card },
  sectionText: { color: colors.muted, fontWeight: '600' },
  sectionTextActive: { color: colors.primary, fontWeight: '800' },
  loader: { flex: 1 },
  loginCard: { margin: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 20 },
  loginTitle: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  loginDescription: { color: colors.muted, lineHeight: 21, marginTop: 8 },
  loginButton: { backgroundColor: colors.primary, borderRadius: 13, padding: 14, alignItems: 'center', marginTop: 18 },
  loginButtonText: { color: 'white', fontWeight: '800' },
});
