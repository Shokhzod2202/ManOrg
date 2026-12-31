import { Redirect } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { C } from '@manorg/app-native';
import { peekLink, takeLink } from '../src/lib/links';
import { useOpen } from '../src/lib/open';
import { useSession } from '../src/lib/session';

/** Sends a person where they belong: sign-in, their first organization, an opened link or Today. */
export default function Start() {
  const { me, org } = useSession();
  if (!me) return <Redirect href="/signin" />;
  if (!org) return <Redirect href="/start" />;
  return peekLink() ? <OpenLink /> : <Redirect href="/first" />;
}

/** A link opened the app: Today first, then the page over it, so Back works. */
function OpenLink() {
  const open = useOpen();
  useEffect(() => {
    const to = takeLink();
    open('/app');
    if (to) open(to.path, to.org);
    // Once, for the link that opened the app.
  }, []);
  return <View style={{ flex: 1, backgroundColor: C.paper }} />;
}
