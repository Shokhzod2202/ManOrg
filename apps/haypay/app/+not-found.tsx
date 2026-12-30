import { Redirect } from 'expo-router';

/** An address the app does not have opens the start. */
export default function NotFound() {
  return <Redirect href="/scan" />;
}
