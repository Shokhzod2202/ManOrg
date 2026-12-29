import { Image } from 'expo-image';
import MARK from '../../assets/mark.png';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { t } from '../lib/i18n';
import { LOCK_AFTER_MS, lockOn, unlock } from '../lib/lock';
import { Btn, Txt } from '../ui/kit';
import { C } from '../ui/theme';

/** Covers everything until the phone says it is its owner. Only when turned on in Settings. */
export function Lock({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(lockOn);
  const away = useRef<number | null>(null);
  const asking = useRef(false);

  const open = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    const ok = await unlock();
    asking.current = false;
    if (ok) setLocked(false);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') away.current = Date.now();
      if (s === 'active' && away.current !== null) {
        if (lockOn() && Date.now() - away.current > LOCK_AFTER_MS) setLocked(true);
        away.current = null;
      }
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (locked) void open();
  }, [locked, open]);

  if (locked)
    return (
      <View
        testID="locked"
        style={{
          flex: 1,
          backgroundColor: C.green,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          padding: 24,
        }}
      >
        <Image source={MARK} style={{ width: 96, height: 96 }} />
        <Txt size={18} w={700} color={C.white} center>
          {t('HayPay is locked')}
        </Txt>
        <Btn kind="gold" icon="lock" label={t('Open HayPay')} onPress={() => void open()} />
      </View>
    );
  return <>{children}</>;
}
