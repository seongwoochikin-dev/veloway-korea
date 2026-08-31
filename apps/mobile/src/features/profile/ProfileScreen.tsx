import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isE2EAuthEnabled, useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

export function ProfileScreen() {
  const { session, loading, signIn, signInForE2E, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    try { await operation(); } catch (error) { Alert.alert('인증 실패', error instanceof Error ? error.message : '다시 시도해 주세요.'); } finally { setBusy(false); }
  };
  const confirmDelete = () => {
    Alert.alert('계정을 삭제할까요?', '저장한 코스와 활동 데이터가 삭제되며 복구할 수 없습니다.', [
      { text: '취소', style: 'cancel' },
      {
        text: '영구 삭제',
        style: 'destructive',
        onPress: () => void run(async () => {
          const { error } = await supabase.functions.invoke('delete-account');
          if (error) throw error;
          await signOut();
        }),
      },
    ]);
  };
  return (
    <SafeAreaView style={styles.screen} edges={['top']} testID="profile-screen">
      <Text style={styles.title}>내 정보</Text>
      <View style={styles.card}>
        {loading || busy ? <ActivityIndicator color={colors.primary} /> : session ? (
          <>
            <Text style={styles.name}>{session.user.email ?? 'RideKorea 라이더'}</Text>
            <Text style={styles.description}>내 코스와 북마크가 안전하게 동기화됩니다.</Text>
            <Pressable onPress={() => void run(signOut)} style={styles.secondary} testID="profile-sign-out"><Text style={styles.secondaryText}>로그아웃</Text></Pressable>
            <Pressable onPress={confirmDelete} style={styles.delete} testID="profile-delete-account"><Text style={styles.deleteText}>계정 삭제</Text></Pressable>
          </>
        ) : (
          <>
            <Text style={styles.name}>라이딩 기록을 이어가세요</Text>
            <Text style={styles.description}>Google 또는 Apple 계정으로 로그인할 수 있습니다.</Text>
            <Pressable onPress={() => void run(() => signIn('google'))} style={styles.primary} testID="profile-sign-in-google"><Text style={styles.primaryText}>Google로 계속</Text></Pressable>
            <Pressable onPress={() => void run(() => signIn('apple'))} style={styles.apple} testID="profile-sign-in-apple"><Text style={styles.appleText}>Apple로 계속</Text></Pressable>
            {isE2EAuthEnabled && (
              <Pressable onPress={() => void run(signInForE2E)} style={styles.e2e} testID="profile-sign-in-e2e">
                <Text style={styles.e2eText}>로컬 테스트 계정으로 로그인</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
      <Text style={styles.notice}>위치 정보는 코스 생성에만 사용하며 실시간 추적은 하지 않습니다.</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 20 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', marginBottom: 20 },
  card: { backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 20, gap: 12 },
  name: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  description: { color: colors.muted, lineHeight: 21, marginBottom: 8 },
  primary: { backgroundColor: colors.primary, borderRadius: 13, padding: 14, alignItems: 'center' },
  primaryText: { color: 'white', fontWeight: '800' },
  apple: { backgroundColor: '#111', borderRadius: 13, padding: 14, alignItems: 'center' },
  appleText: { color: 'white', fontWeight: '800' },
  e2e: { borderWidth: 1, borderColor: colors.warning, borderRadius: 13, padding: 14, alignItems: 'center' },
  e2eText: { color: colors.warning, fontWeight: '800' },
  secondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 13, padding: 14, alignItems: 'center' },
  secondaryText: { color: colors.ink, fontWeight: '700' },
  delete: { padding: 10, alignItems: 'center' },
  deleteText: { color: colors.danger, fontSize: 13, fontWeight: '700' },
  notice: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 18 },
});
