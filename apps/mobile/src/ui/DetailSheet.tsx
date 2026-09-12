import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/theme';
import { Icon } from './Icon';

export function DetailSheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="상세 닫기" accessibilityRole="button" style={styles.dismiss} onPress={onClose} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: Math.max(16, insets.bottom), maxHeight: '85%' }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="상세 닫기" testID="detail-sheet-close" style={styles.close} onPress={onClose}><Icon name="close" /></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(16,37,26,0.4)' },
  dismiss: { flex: 1 }, sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: 'white' },
  header: { paddingLeft: 20, paddingRight: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { flex: 1, fontSize: 19, fontWeight: '800', color: colors.ink }, close: { minWidth: 48, minHeight: 56, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 20, paddingTop: 8, gap: 12 },
});
