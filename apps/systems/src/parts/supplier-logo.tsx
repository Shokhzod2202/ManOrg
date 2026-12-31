import { Image } from 'expo-image';
import { useState } from 'react';
import { View } from 'react-native';
import { C, Icon } from '@manorg/app-native';

/** A supplier's own logo, round; without one, or when it fails, the truck or shop icon. */
export function SupplierLogo({
  type,
  url,
  size = 42,
}: {
  type: string;
  url?: string | null;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (url && !broken)
    return (
      <Image
        source={{ uri: url }}
        style={[box, { backgroundColor: C.greySoft }]}
        contentFit="cover"
        onError={() => setBroken(true)}
      />
    );
  return (
    <View
      style={[box, { backgroundColor: C.mainSoft, alignItems: 'center', justifyContent: 'center' }]}
    >
      <Icon
        name={type === 'distributor' ? 'truck' : 'store'}
        size={size * 0.52}
        color={C.mainDeep}
      />
    </View>
  );
}
