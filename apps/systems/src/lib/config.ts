/**
 * The server this app talks to. A test build sets EXPO_PUBLIC_API_ORIGIN; people's phones always
 * use the public address. No key or password belongs in the app: anyone can read it.
 */
export const API_ORIGIN = process.env.EXPO_PUBLIC_API_ORIGIN || 'https://haydar.store';
/** The store and distributor website, and the producers' one: office pages open from them. */
export const STORE_WEB = API_ORIGIN;
export const BAKERY_WEB = `${API_ORIGIN}/bakery`;
export const PRIVACY_URL = `${API_ORIGIN}/client/privacy`;
