import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useRef, useState } from 'react';
import { Linking, Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, C, ErrorNote, IconBtn, messageOf, t, Txt } from '@manorg/app-native';
import { dropPhoto, keepPhoto } from '../lib/photo-file';

/** The longest side of the photo that is sent: sharp enough to see the work, quick to upload. */
const SIDE = 1600;

async function smaller(uri: string, width: number, height: number): Promise<string> {
  const edit = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > SIDE)
    edit.resize(width >= height ? { width: SIDE } : { height: SIDE });
  const made = await (
    await edit.renderAsync()
  ).saveAsync({
    compress: 0.75,
    format: SaveFormat.JPEG,
  });
  return made.uri;
}

/** The camera, one photo, then "Finish task" or again. There is no way to pick a saved picture. */
export function TaskCamera({
  title,
  onClose,
  onPhoto,
}: {
  /** The task being finished; null keeps the camera closed. */
  title: string | null;
  onClose: () => void;
  /** Sends or keeps the photo; gives back what went wrong. */
  onPhoto: (file: string) => Promise<unknown>;
}) {
  const inset = useSafeAreaInsets();
  const [allowed, ask] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = title !== null;
  useEffect(() => {
    if (open && allowed && !allowed.granted && allowed.canAskAgain) void ask();
    if (!open) {
      setPhoto(null);
      setError(null);
      setReady(false);
    }
  }, [open, allowed, ask]);

  const shoot = async () => {
    setBusy(true);
    setError(null);
    try {
      const p = await camera.current?.takePictureAsync({ quality: 0.8, exif: false });
      if (p)
        setPhoto(await keepPhoto(await smaller(p.uri, p.width, p.height), Crypto.randomUUID()));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const again = () => {
    if (photo) void dropPhoto(photo);
    setPhoto(null);
    setError(null);
  };
  const finish = async () => {
    if (!photo) return;
    setBusy(true);
    const problem = await onPhoto(photo);
    setBusy(false);
    if (problem) {
      setPhoto(null);
      setError(messageOf(problem));
    }
  };

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.black }} testID="task-camera">
        {photo ? (
          <Image source={{ uri: photo }} style={{ flex: 1 }} contentFit="contain" />
        ) : allowed?.granted ? (
          <CameraView
            ref={camera}
            style={{ flex: 1 }}
            facing="back"
            onCameraReady={() => setReady(true)}
          />
        ) : (
          <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 14 }}>
            <Txt color={C.white} center>
              {t('Allow the camera to finish tasks with a photo.')}
            </Txt>
            <Btn
              label={t('Allow the camera')}
              onPress={() => void (allowed?.canAskAgain ? ask() : Linking.openSettings())}
            />
          </View>
        )}
        <View
          style={{
            position: 'absolute',
            top: inset.top + 8,
            left: 14,
            right: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <IconBtn name="close" label={t('Close')} onPress={onClose} />
          <Txt w={700} color={C.white} numberOfLines={2} style={{ flex: 1 }}>
            {title}
          </Txt>
        </View>
        <View style={{ padding: 16, paddingBottom: inset.bottom + 16, gap: 10 }}>
          <ErrorNote error={error} />
          {photo ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn
                kind="ghost"
                label={t('Take again')}
                onPress={again}
                disabled={busy}
                style={{ flex: 1 }}
              />
              <Btn
                icon="check"
                label={t('Finish task')}
                testID="finish-task"
                busy={busy}
                onPress={() => void finish()}
                style={{ flex: 1 }}
              />
            </View>
          ) : allowed?.granted ? (
            <Btn
              icon="camera"
              label={t('Take photo')}
              testID="shoot"
              busy={busy}
              disabled={!ready}
              onPress={() => void shoot()}
              style={{ minHeight: 60 }}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
