import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { t } from '../lib/i18n';
import { Btn, Field, Muted, Row, Txt } from '../ui/kit';
import { Icon } from '../ui/icon';
import { C } from '../ui/theme';

/** The screenshot or receipt of a transfer. The phone's own picker: no access to other photos. */
export interface Proof {
  uri: string;
  name: string;
  type: string;
}
export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const SHRINK_OVER = 3 * 1024 * 1024;
const LONGEST = 2000;

export function addProof(form: FormData, p: Proof): FormData {
  // React Native sends a file as { uri, name, type }; the types only know browser files.
  form.append('proof', { uri: p.uri, name: p.name, type: p.type } as unknown as Blob);
  return form;
}

/** A large or unusual picture (HEIC) becomes a JPEG of at most 2000 px a side. */
async function asJpeg(uri: string, width?: number, height?: number): Promise<Proof> {
  const ctx = ImageManipulator.manipulate(uri);
  if (width && height && Math.max(width, height) > LONGEST)
    ctx.resize(width >= height ? { width: LONGEST } : { height: LONGEST });
  const out = await (
    await ctx.renderAsync()
  ).saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  return { uri: out.uri, name: 'transfer-screenshot.jpg', type: 'image/jpeg' };
}

export function ProofPicker({
  value,
  onChange,
  hint,
  disabled,
}: {
  value: Proof | null;
  onChange: (p: Proof | null) => void;
  hint: string;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const take = async (pick: () => Promise<Proof | null>) => {
    setError(null);
    setBusy(true);
    try {
      const p = await pick();
      if (p) onChange(p);
    } catch {
      setError(t('Use a screenshot (picture) or a PDF receipt.'));
    } finally {
      setBusy(false);
    }
  };
  const photo = () =>
    take(async () => {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const a = r.canceled ? null : r.assets[0];
      if (!a) return null;
      const plain = /^image\/(jpeg|png|webp)$/.test(a.mimeType ?? '');
      if (plain && a.fileSize && a.fileSize <= SHRINK_OVER)
        return {
          uri: a.uri,
          name: a.fileName ?? 'transfer-screenshot',
          type: a.mimeType ?? 'image/jpeg',
        };
      return asJpeg(a.uri, a.width, a.height);
    });
  const paste = () =>
    take(async () => {
      const img = await Clipboard.getImageAsync({ format: 'png' }).catch(() => null);
      if (!img) {
        setError(t('No picture to paste. Take a screenshot in your bank app and copy it first.'));
        return null;
      }
      return asJpeg(img.data, img.size.width, img.size.height);
    });
  const pdf = () =>
    take(async () => {
      const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
      const a = r.canceled ? null : r.assets[0];
      if (!a) return null;
      if ((a.size ?? 0) > MAX_PROOF_BYTES) {
        setError(t('Use a file of at most 10 MB.'));
        return null;
      }
      return { uri: a.uri, name: a.name, type: 'application/pdf' };
    });

  if (value)
    return (
      <Row style={{ backgroundColor: C.okSoft, borderRadius: 14, padding: 10 }}>
        <View testID="proof-chosen">
          {value.type === 'application/pdf' ? (
            <Icon name="doc" size={40} color={C.ok} />
          ) : (
            <Image
              source={{ uri: value.uri }}
              style={{ width: 48, height: 64, borderRadius: 8 }}
              contentFit="cover"
              accessibilityLabel={t('Transfer screenshot')}
            />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Txt w={700} color={C.ok}>
            ✓ {t('Proof added')}
          </Txt>
          <Muted numberOfLines={1}>{value.name}</Muted>
        </View>
        <Btn
          small
          kind="ghost"
          label={t('Change')}
          disabled={disabled}
          onPress={() => onChange(null)}
        />
      </Row>
    );
  return (
    <View
      testID="proof-drop"
      style={{
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: '#b5cabf',
        borderRadius: 16,
        padding: 14,
        gap: 8,
      }}
    >
      <Txt w={700}>{t('Add a screenshot of the transfer')}</Txt>
      <Muted>{hint}</Muted>
      <Btn
        icon="image"
        label={t('Choose the screenshot')}
        busy={busy}
        disabled={disabled}
        onPress={() => void photo()}
        testID="proof-choose"
      />
      <Row>
        {Platform.OS === 'web' ? null : (
          <Btn
            small
            kind="ghost"
            style={{ flex: 1 }}
            label={t('Paste')}
            disabled={disabled || busy}
            onPress={() => void paste()}
          />
        )}
        <Btn
          small
          kind="ghost"
          style={{ flex: 1 }}
          label={t('PDF receipt')}
          disabled={disabled || busy}
          onPress={() => void pdf()}
        />
      </Row>
      {error ? (
        <Txt size={13} color={C.red}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

/** The name the bank shows on the transfer; opens on the one used last and says so. */
export function SenderName({
  value,
  onChange,
  remembered,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  remembered: string;
  disabled?: boolean;
}) {
  return (
    <Field
      label={t('Name on your transfer')}
      value={value}
      maxLength={60}
      autoComplete="name"
      autoCorrect={false}
      placeholder={t('e.g. KIM MINJUN')}
      editable={!disabled}
      onChangeText={onChange}
      testID="sender-name"
      hint={
        remembered && value === remembered
          ? t('From your last transfer. Change it if your bank shows another name.')
          : t('As your bank shows it to the store. We remember it for next time.')
      }
    />
  );
}
