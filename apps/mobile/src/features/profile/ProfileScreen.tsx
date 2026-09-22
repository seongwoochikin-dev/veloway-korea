import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { isE2EAuthEnabled, useAuth } from '@/auth/AuthProvider';
import { EmailSignInForm } from '@/auth/EmailSignInForm';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { Icon, RideIllustration } from '@/ui/Icon';

export function ProfileScreen() {
  const { session, loading, signIn, sendSignInEmail, signInForE2E, signOut } = useAuth();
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
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        {loading || busy ? <ActivityIndicator color={colors.primary} /> : session ? (
          <>
            <View style={styles.avatar}><Icon name="user" size={36} color={colors.primary} /></View>
            <Text style={styles.name}>{session.user.email ?? 'RideKorea 라이더'}</Text>
            <Pressable accessibilityRole="button" onPress={() => void run(signOut)} style={styles.secondary} testID="profile-sign-out"><Text style={styles.secondaryText}>로그아웃</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={confirmDelete} style={styles.delete} testID="profile-delete-account"><Text style={styles.deleteText}>계정 삭제</Text></Pressable>
          </>
        ) : (
          <>
            <RideIllustration />
            <Text style={styles.name}>나의 라이딩, 한곳에</Text>
            <Pressable accessibilityRole="button" onPress={() => void run(() => signIn('google'))} style={styles.primary} testID="profile-sign-in-google"><Text style={styles.primaryText}>Google로 계속</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => void run(() => signIn('apple'))} style={styles.apple} testID="profile-sign-in-apple"><Text style={styles.appleText}>Apple로 계속</Text></Pressable>
            <EmailSignInForm send={sendSignInEmail} />
            {isE2EAuthEnabled && (
              <Pressable onPress={() => void run(signInForE2E)} style={styles.e2e} testID="profile-sign-in-e2e">
                <Text style={styles.e2eText}>로컬 테스트 계정으로 로그인</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
      <Pressable accessibilityRole="button" style={styles.privacy} onPress={() => Alert.alert('위치 정보', '위치 정보는 코스 생성에만 사용하며 실시간 추적은 하지 않습니다.')}><Icon name="lock" size={16} color={colors.muted} /><Text style={styles.notice}>위치 정보 안내</Text></Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: 20 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '800', marginBottom: 20 },
  card: { backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 20, gap: 12 },
  name: { color: colors.ink, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  avatar: { alignSelf: 'center', width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  privacy: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 },
  primary: { backgroundColor: colors.primary, borderRadius: 13, padding: 14, alignItems: 'center' },
  primaryText: { color: 'white', fontWeight: '800' },
  apple: { backgroundColor: '#111', borderRadius: 13, padding: 14, alignItems: 'center' },
  appleText: { color: 'white', fontWeight: '800' },
  e2e: { borderWidth: 1, borderColor: colors.warning, borderRadius: 13, padding: 14, alignItems: 'center' },
  e2eText: { color: colors.warning, fontWeight: '800' },
  secondary: { borderWidth: 1, borderColor: colors.border, borderRadius: 13, padding: 14, alignItems: 'center' },
  secondaryText: { color: colors.ink, fontWeight: '700' },
  delete: { minHeight: 44, padding: 10, alignItems: 'center', justifyContent: 'center' },
  deleteText: { color: colors.danger, fontSize: 13, fontWeight: '700' },
  notice: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
