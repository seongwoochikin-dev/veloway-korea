import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '@/theme';
import { Icon } from '@/ui/Icon';
import { normalizeSignInEmail } from './emailAuth';

type Props = { send: (email: string) => Promise<void>; disabled?: boolean };

export function EmailSignInForm({ send, disabled = false }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const remaining = Math.max(0, Math.ceil((retryAt - now) / 1000));

  useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= retryAt) setRetryAt(0);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  const submit = async () => {
    if (disabled || inFlight.current || Date.now() < retryAt) return;
    let address: string;
    try { address = normalizeSignInEmail(email); }
    catch { setError('이메일 주소를 확인해 주세요.'); return; }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await send(address);
      setSentTo(address);
      setNow(Date.now());
      setRetryAt(Date.now() + 60_000);
    } catch (failure) {
      setSentTo('');
      setError(failure instanceof Error ? failure.message : '메일을 보내지 못했어요.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (!expanded) return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }} onPress={() => setExpanded(true)} style={styles.button} testID="profile-sign-in-email"><Icon name="lock" size={18} color={colors.primary} /><Text style={styles.buttonText}>이메일로 계속</Text></Pressable>;

  return <View style={styles.form} testID="email-sign-in-form">
    <TextInput accessibilityLabel="로그인 이메일" placeholder="이메일 주소" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" value={email} editable={!busy && !disabled} onChangeText={(value) => { setEmail(value); setError(''); }} onSubmitEditing={() => void submit()} returnKeyType="send" style={styles.input} testID="email-sign-in-input" />
    {!!sentTo && <View accessibilityLiveRegion="polite" style={styles.sent} testID="email-sign-in-sent"><Icon name="check" color={colors.primary} /><View style={{ flex: 1 }}><Text style={styles.buttonText}>메일을 확인해 주세요</Text><Text numberOfLines={1} style={styles.hint}>{sentTo}</Text><Text style={styles.hint}>이 휴대폰에서 최신 메일의 링크를 열어 주세요.</Text></View></View>}
    {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error} testID="email-sign-in-error">{error}</Text>}
    <Pressable accessibilityRole="button" disabled={disabled || busy || remaining > 0} accessibilityState={{ disabled: disabled || busy || remaining > 0 }} onPress={() => void submit()} style={[styles.button, (disabled || busy || remaining > 0) && styles.disabled]} testID="email-sign-in-send">
      {busy ? <ActivityIndicator color={colors.primary} /> : <><Icon name={sentTo ? 'undo' : 'chevron'} size={18} color={colors.primary} /><Text style={styles.buttonText}>{remaining > 0 ? `${remaining}초 후 다시 보내기` : sentTo ? '다시 보내기' : '인증 링크 받기'}</Text></>}
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  form: { gap: 10 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 13, paddingHorizontal: 14, color: colors.ink, backgroundColor: colors.background },
  button: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 13, padding: 12, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: colors.primary, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  sent: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: colors.primarySoft, borderRadius: 13, padding: 12 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19 },
});
