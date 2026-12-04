import { useEffect } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import type { DialogRequest } from './dialogs';

export default function CustomDialog({ request, onClose }: { request: DialogRequest | null; onClose: () => void }) {
  useEffect(() => {
    if (!request) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [request, onClose]);

  if (!request) return null;
  const dismissOnBackdrop = request.buttons.length <= 1;
  return <View style={styles.overlay} accessibilityViewIsModal>
    <Pressable style={StyleSheet.absoluteFill} onPress={dismissOnBackdrop ? onClose : undefined} accessibilityLabel="Закрити діалог" />
    <View style={styles.card} accessibilityRole="alert">
      <View style={styles.accent}/>
      <Text style={styles.kicker}>B4Bill · ПОВІДОМЛЕННЯ</Text>
      <Text style={styles.title}>{request.title}</Text>
      <Text style={styles.message}>{request.message}</Text>
      <View style={styles.actions}>
        {request.buttons.map((button, index) => {
          const destructive = button.style === 'destructive';
          const cancel = button.style === 'cancel';
          return <Pressable key={`${button.text}-${index}`} style={[styles.button, cancel && styles.cancelButton, destructive && styles.destructiveButton]} onPress={() => { onClose(); button.onPress?.(); }}>
            <Text style={[styles.buttonText, cancel && styles.cancelText, destructive && styles.destructiveText]}>{button.text}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1000, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, backgroundColor: 'rgba(13, 19, 12, 0.48)' },
  card: { width: '100%', maxWidth: 390, padding: 21, borderRadius: 26, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e4e9df' },
  accent: { width: 36, height: 5, borderRadius: 4, backgroundColor: '#b9f353', marginBottom: 16 },
  kicker: { color: '#718064', fontSize: 8, fontWeight: '900', letterSpacing: 1.4, marginBottom: 7 },
  title: { color: '#172014', fontSize: 19, lineHeight: 24, fontWeight: '900', letterSpacing: -0.4 },
  message: { color: '#697365', fontSize: 13, lineHeight: 20, marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
  button: { minHeight: 44, minWidth: 104, flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 13, borderRadius: 14, backgroundColor: '#b9f353' },
  buttonText: { color: '#172014', fontSize: 11, fontWeight: '900', textAlign: 'center' },
  cancelButton: { backgroundColor: '#f1f3ee', borderWidth: 1, borderColor: '#e4e9df' },
  cancelText: { color: '#596452' },
  destructiveButton: { backgroundColor: '#fff0ed', borderWidth: 1, borderColor: '#f1d8d3' },
  destructiveText: { color: '#a43f34' },
});
