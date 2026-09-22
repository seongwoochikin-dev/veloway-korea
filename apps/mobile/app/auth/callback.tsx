import { useLinkingURL } from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { colors } from '@/theme';
import { Icon } from '@/ui/Icon';

export default function AuthCallbackScreen() {
  const url = useLinkingURL();
  const router = useRouter();
  const { completeSignIn } = useAuth();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!url) { setFailed(true); return; }
    void completeSignIn(url).then(() => {
      if (active) router.replace('/(tabs)/profile');
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [completeSignIn, router, url]);

  return <SafeAreaView style={styles.screen} testID="auth-callback-screen">
    <View style={styles.card}>
      {failed ? <>
        <Icon name="info" size={38} color={colors.warning} />
        <Text style={styles.title}>로그인 링크를 확인해 주세요</Text>
        <Text style={styles.hint}>메일을 요청한 휴대폰에서 최신 링크를 열어 주세요.{"\n"}만료된 링크는 다시 받을 수 있어요.</Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.replace('/(tabs)/profile')} testID="auth-callback-retry"><Text style={styles.buttonText}>로그인으로 돌아가기</Text></Pressable>
      </> : <><ActivityIndicator color={colors.primary} size="large" /><Text style={styles.title}>로그인 확인 중</Text></>}
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.background },
  card: { alignItems: 'center', gap: 18, backgroundColor: colors.card, borderRadius: 20, padding: 24 },
  title: { color: colors.ink, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: 'center' },
  button: { minHeight: 48, backgroundColor: colors.primary, borderRadius: 13, padding: 14, justifyContent: 'center' },
  buttonText: { color: 'white', fontWeight: '700' },
});
