import type { ConfigContext, ExpoConfig } from 'expo/config';

const BACKGROUND = 'android.permission.ACCESS_BACKGROUND_LOCATION';
const WHY =
  'HAYDAR SYSTEMS notices that you came to work, even when the app is closed, to remind you to start your shift. Your place is not sent or kept.';

type Plugin = NonNullable<ExpoConfig['plugins']>[number];
const withArrival = (p: Plugin): Plugin =>
  Array.isArray(p) && p[0] === 'expo-location'
    ? [
        'expo-location',
        {
          ...(p[1] as object),
          locationAlwaysAndWhenInUsePermission: WHY,
          isAndroidBackgroundLocationEnabled: true,
        },
      ]
    : p;

/**
 * app.json holds everything that is the same in every build. From the build service (EAS) come:
 * Firebase's file for Android messages, which is not kept in this public repository; the project's
 * ID, until it is written into app.json; and ARRIVAL_REMINDER, which adds the arrival reminder and
 * the background location it needs (docs/native/systems-release.md).
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const firebase = process.env.GOOGLE_SERVICES_JSON;
  const extra = (config.extra ?? {}) as { eas?: { projectId?: string } };
  const projectId = extra.eas?.projectId ?? process.env.EAS_PROJECT_ID;
  const arrival = process.env.ARRIVAL_REMINDER === '1';
  return {
    ...config,
    name: config.name ?? 'HAYDAR SYSTEMS',
    slug: config.slug ?? 'haydar-systems',
    android: {
      ...config.android,
      ...(firebase ? { googleServicesFile: firebase } : {}),
      ...(arrival
        ? {
            permissions: [...(config.android?.permissions ?? []), BACKGROUND],
            blockedPermissions: config.android?.blockedPermissions?.filter((p) => p !== BACKGROUND),
          }
        : {}),
    },
    plugins: arrival ? config.plugins?.map(withArrival) : config.plugins,
    extra: {
      ...extra,
      ...(arrival ? { arrivalReminder: true } : {}),
      ...(projectId ? { eas: { projectId } } : {}),
    },
  };
};
