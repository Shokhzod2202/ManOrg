import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from './i18n';
import { C } from './theme';

/** A sheet from the bottom. The dark area, the phone's Back and the buttons inside all close it. */
export function Sheet({
  open,
  onClose,
  children,
  foot,
  testID,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Stays in view under the scrolling part, e.g. the total and its button. */
  foot?: ReactNode;
  testID?: string;
}) {
  const inset = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1, justifyContent: 'flex-end' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable
          accessibilityLabel={t('Close')}
          accessibilityRole="button"
          onPress={onClose}
          style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(16,24,40,.45)' }}
        />
        <View
          testID={testID}
          accessibilityViewIsModal
          style={{
            backgroundColor: C.paper,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            maxHeight: '88%',
            width: '100%',
            maxWidth: 640,
            alignSelf: 'center',
          }}
        >
          <View
            style={{
              width: 40,
              height: 4,
              borderRadius: 2,
              backgroundColor: C.fieldLine,
              alignSelf: 'center',
              marginTop: 10,
            }}
          />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: 18,
              gap: 12,
              paddingBottom: 18 + (foot ? 0 : inset.bottom),
            }}
          >
            {children}
          </ScrollView>
          {foot ? (
            <View
              style={{
                padding: 14,
                paddingHorizontal: 18,
                gap: 10,
                paddingBottom: 14 + inset.bottom,
                borderTopWidth: 1,
                borderTopColor: C.line,
              }}
            >
              {foot}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
