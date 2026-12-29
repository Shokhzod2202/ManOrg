import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json holds everything that is the same in every build. Only two things come from the build
 * service (EAS): Firebase's file for Android messages, which is not kept in this public
 * repository, and the project's ID, until it is written into app.json.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const firebase = process.env.GOOGLE_SERVICES_JSON;
  const extra = (config.extra ?? {}) as { eas?: { projectId?: string } };
  const projectId = extra.eas?.projectId ?? process.env.EAS_PROJECT_ID;
  return {
    ...config,
    name: config.name ?? 'HAYDAR SYSTEMS',
    slug: config.slug ?? 'haydar-systems',
    android: { ...config.android, ...(firebase ? { googleServicesFile: firebase } : {}) },
    extra: { ...extra, ...(projectId ? { eas: { projectId } } : {}) },
  };
};
