/**
 * The server this app talks to. A test build sets EXPO_PUBLIC_API_ORIGIN in eas.json; people's
 * phones always use the public address. No key or password belongs in the app: anyone can read it.
 */
export const API_ORIGIN = process.env.EXPO_PUBLIC_API_ORIGIN || 'https://haydar.store';
export const PRIVACY_URL = `${API_ORIGIN}/client/privacy`;
