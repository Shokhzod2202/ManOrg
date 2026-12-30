import { Image } from 'expo-image';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, IconBtn, t, Txt, useLoad } from '@manorg/app-native';

interface Pictures {
  name: string;
  imageUrl?: string | null;
  moreImageUrls?: string[];
}

/** An item's pictures, read only when it is opened. Nothing shows when it has none. */
export function ItemPictures({ productId }: { productId: string }) {
  const p = useLoad<Pictures>(`/market/products/${productId}`).data;
  const [viewing, setViewing] = useState(false);
  if (!p?.imageUrl) return null;
  const urls = [p.imageUrl, ...(p.moreImageUrls ?? [])];
  return (
    <>
      <Pressable
        testID="item-picture"
        accessibilityRole="imagebutton"
        accessibilityLabel={t('Open the pictures of {name}', { name: p.name })}
        onPress={() => setViewing(true)}
        style={{ width: 132 }}
      >
        <Image
          source={{ uri: p.imageUrl }}
          style={{ width: 132, height: 132, borderRadius: 16, backgroundColor: C.greySoft }}
          contentFit="contain"
        />
        {urls.length > 1 ? (
          <View
            style={{
              position: 'absolute',
              right: 6,
              bottom: 6,
              borderRadius: 10,
              paddingHorizontal: 8,
              backgroundColor: 'rgba(16,24,40,.72)',
            }}
          >
            <Txt size={12} w={700} color={C.white}>
              +{urls.length - 1}
            </Txt>
          </View>
        ) : null}
      </Pressable>
      {viewing ? <Viewer urls={urls} name={p.name} onClose={() => setViewing(false)} /> : null}
    </>
  );
}

/** The pictures over the whole screen: swipe for the next, pinch to look closer on iPhone. */
export function Viewer({
  urls,
  name,
  onClose,
}: {
  urls: string[];
  name: string;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.black }}>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
          {urls.map((u) => (
            <ScrollView
              key={u}
              maximumZoomScale={4}
              minimumZoomScale={1}
              centerContent
              contentContainerStyle={{ width, height }}
            >
              <Image
                source={{ uri: u }}
                accessibilityLabel={name}
                style={{ width, height }}
                contentFit="contain"
              />
            </ScrollView>
          ))}
        </ScrollView>
        <View style={{ position: 'absolute', top: inset.top + 8, right: 12 }}>
          <IconBtn
            name="close"
            label={t('Close')}
            color={C.white}
            back="rgba(16,24,40,.6)"
            onPress={onClose}
          />
        </View>
      </View>
    </Modal>
  );
}
