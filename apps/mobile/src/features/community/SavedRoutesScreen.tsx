import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { colors } from '@/theme';
import { RideIllustration, Icon } from '@/ui/Icon';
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
          emptyMessage={section === 'mine' ? '첫 코스를 만들어 보세요' : '마음에 드는 코스를 담아 보세요'}
        />
      ) : (
        <View style={styles.loginCard}>
          <RideIllustration />
          <Text style={styles.loginTitle}>나만의 코스 모음</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/(tabs)/profile')} style={styles.loginButton} testID="saved-login-link">
            <Icon name="user" color="white" size={20} /><Text style={styles.loginButtonText}>로그인</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, gap: 14 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', marginTop: 2 },
  sections: { flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: '#E8EFEB', padding: 3, borderRadius: 11 },
  sectionButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 },
  sectionActive: { backgroundColor: colors.card },
  sectionText: { color: colors.muted, fontWeight: '600' },
  sectionTextActive: { color: colors.primary, fontWeight: '800' },
  loader: { flex: 1 },
  loginCard: { margin: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 20 },
  loginTitle: { color: colors.ink, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  loginButton: { backgroundColor: colors.primary, borderRadius: 13, padding: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 18 },
  loginButtonText: { color: 'white', fontWeight: '800' },
});
