import { View } from 'react-native';
import { Muted } from '@manorg/app-native';

/** Only for looking at the screens in a computer's browser while building. */
export function OfficeView({ path }: { path: string; bottom?: number; onCanGoBack?: unknown }) {
  return (
    <View testID="office-view" style={{ padding: 20 }}>
      <Muted>{path}</Muted>
    </View>
  );
}

export const ForgetWebsite = () => null;
