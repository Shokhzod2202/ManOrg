import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { Btn, C, face, H2, Icon, IconBtn, Row, Scanner, Sheet, t } from '@manorg/app-native';

/** A search box with the camera beside it: a read barcode goes into the box. */
export function SearchBox({
  value,
  onChange,
  onScan,
  placeholder,
  label,
  testID,
}: {
  value: string;
  onChange: (v: string) => void;
  onScan?: (code: string) => void;
  placeholder: string;
  label: string;
  testID?: string;
}) {
  const [scanning, setScanning] = useState(false);
  return (
    <Row>
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          height: 50,
          paddingLeft: 14,
          borderRadius: 25,
          borderWidth: 1,
          borderColor: C.fieldLine,
          backgroundColor: C.card,
        }}
      >
        <Icon name="search" size={18} color={C.muted} />
        <TextInput
          testID={testID}
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={C.muted}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          maxFontSizeMultiplier={1.3}
          style={[face(500), { flex: 1, height: 48, fontSize: 15, color: C.ink, minWidth: 0 }]}
        />
        {value ? (
          <IconBtn
            name="close"
            size={40}
            label={t('Clear search')}
            back="transparent"
            color={C.muted}
            onPress={() => onChange('')}
          />
        ) : null}
      </View>
      <IconBtn
        name="scan"
        size={50}
        label={t('Scan a barcode')}
        back={C.mainSoft}
        color={C.main}
        onPress={() => setScanning(true)}
        testID="search-scan"
      />
      <Sheet open={scanning} onClose={() => setScanning(false)}>
        <H2>{t('Scan a barcode')}</H2>
        {scanning ? (
          <Scanner
            onCode={(code) => {
              setScanning(false);
              if (onScan) onScan(code);
              else onChange(code);
            }}
          />
        ) : null}
        <Btn kind="ghost" label={t('Close')} onPress={() => setScanning(false)} />
      </Sheet>
    </Row>
  );
}
