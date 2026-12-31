import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Choice,
  ErrorNote,
  everyWhileInFront,
  Field,
  H1,
  H2,
  List,
  ListRow,
  Muted,
  Pill,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { KIND, KINDS } from '../src/lib/kinds';
import { useSession } from '../src/lib/session';
import type { OrgType } from '../src/shared';
import { AuthFrame } from '../src/parts/auth-frame';
import { Chips } from '../src/parts/chips';

interface MyOrg {
  membershipId: string;
  status: 'active' | 'pending';
  organization: { id: string; name: string; type: OrgType };
}
interface FoundOrg {
  id: string;
  name: string;
  type: OrgType;
  address: string | null;
  myStatus: 'active' | 'pending' | null;
}

/** Create an organization, or ask to join the one a person works for. */
export default function Start() {
  const { me, org, reloadMe, signOut, chooseOrg } = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [had] = useState(Boolean(org));
  const waiting = useLoad<{ items: MyOrg[] }>(me ? '/me/organizations' : null);
  const act = useAction();
  const reloadWaiting = waiting.reload;
  // Opens by itself once an admin lets the person in.
  useEffect(() => {
    if (had) return;
    return everyWhileInFront(20_000, () => {
      void reloadMe();
      void reloadWaiting();
    });
  }, [had, reloadMe, reloadWaiting]);
  if (!me) return <Redirect href="/signin" />;
  if (org && !had) return <Redirect href="/" />;
  const pending = (waiting.data?.items ?? []).filter((m) => m.status === 'pending');
  const made = async (id: string) => {
    await reloadMe();
    chooseOrg(id);
    router.dismissTo('/');
  };
  return (
    <AuthFrame back={had}>
      {pending.length ? (
        <View style={{ gap: 10 }} testID="pending-requests">
          <H2>{t('Waiting for an answer')}</H2>
          <List>
            {pending.map((m, i) => (
              <ListRow key={m.membershipId} first={i === 0}>
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{m.organization.name}</Txt>
                  <Muted>{t('Waiting for its admins to approve your request.')}</Muted>
                </View>
                <Btn
                  small
                  kind="ghost"
                  label={t('Cancel')}
                  disabled={act.busy}
                  onPress={() =>
                    void act.run(async () => {
                      await api.post(`/organizations/${m.organization.id}/leave`, undefined, {
                        org: null,
                      });
                      await reloadWaiting();
                    })
                  }
                />
              </ListRow>
            ))}
          </List>
          <ErrorNote error={act.error} />
        </View>
      ) : null}
      <Choice
        label={t('Create or join an organization')}
        value={mode}
        onChange={setMode}
        options={[
          { id: 'create', label: t('Create') },
          { id: 'join', label: t('Join') },
        ]}
      />
      {mode === 'create' ? <Create onMade={made} /> : <Join onSent={() => void reloadWaiting()} />}
      {had ? null : (
        <Btn kind="ghost" label={t('Sign out')} onPress={() => void signOut()} testID="sign-out" />
      )}
    </AuthFrame>
  );
}

function Create({ onMade }: { onMade: (id: string) => Promise<void> }) {
  const [type, setType] = useState<OrgType>('contractor');
  const [name, setName] = useState('');
  const act = useAction();
  const kind = KINDS.find((k) => k.type === type)!;
  return (
    <>
      <H1>{t('Create an organization')}</H1>
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {KINDS.map((k) => {
          const on = k.type === type;
          return (
            <List key={k.type}>
              <ListRow
                first
                testID={`kind-${k.type}`}
                onPress={() => setType(k.type)}
                label={`${t(KIND[k.type])}. ${t(k.blurb)}`}
              >
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    borderWidth: on ? 7 : 2,
                    borderColor: on ? C.main : C.fieldLine,
                  }}
                />
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{t(KIND[k.type])}</Txt>
                  <Muted>{t(k.blurb)}</Muted>
                </View>
              </ListRow>
            </List>
          );
        })}
      </View>
      <Field
        label={t(kind.nameLabel)}
        value={name}
        onChangeText={setName}
        maxLength={120}
        error={act.fields.name?.[0]}
        testID="org-name"
      />
      <ErrorNote error={act.error} />
      <Btn
        label={t('Create organization')}
        busy={act.busy}
        disabled={!name.trim()}
        testID="create-org"
        onPress={() =>
          void act.run(async () => {
            const r = await api.post<{ organization: { id: string } }>(
              '/organizations',
              { name: name.trim(), type },
              { org: null },
            );
            await onMade(r.organization.id);
          })
        }
      />
    </>
  );
}

function Join({ onSent }: { onSent: () => void }) {
  const [type, setType] = useState<OrgType>('contractor');
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const act = useAction();
  useEffect(() => {
    const id = setTimeout(() => setAsked(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const found = useLoad<{ items: FoundOrg[] }>(
    asked.length < 2 ? null : `/organizations?limit=8&type=${type}&q=${encodeURIComponent(asked)}`,
  );
  return (
    <>
      <H1>{t('Join an organization')}</H1>
      <Chips
        items={KINDS.map((k) => ({ id: k.type, label: t(KIND[k.type]) }))}
        on={[type]}
        onPress={(v) => setType(v as OrgType)}
      />
      <Field
        label={t('Organization name')}
        value={q}
        onChangeText={setQ}
        autoCorrect={false}
        testID="org-search"
      />
      <ErrorNote error={act.error ?? found.error} />
      {asked.length >= 2 && found.data && !found.loading && !found.data.items.length ? (
        <Muted>{t('No organization with that name. Check the spelling or the kind.')}</Muted>
      ) : null}
      {asked.length >= 2 && found.data?.items.length ? (
        <List>
          {found.data.items.map((o, i) => (
            <ListRow key={o.id} first={i === 0}>
              <View style={{ flex: 1 }}>
                <Txt w={700}>{o.name}</Txt>
                {o.address ? <Muted>{o.address}</Muted> : null}
              </View>
              {o.myStatus === 'active' ? (
                <View>
                  <Pill kind="ok" label={t('Member')} />
                </View>
              ) : o.myStatus === 'pending' ? (
                <View>
                  <Pill label={t('Waiting')} />
                </View>
              ) : (
                <Btn
                  small
                  label={t('Ask to join')}
                  disabled={act.busy}
                  onPress={() =>
                    void act.run(async () => {
                      await api.post(`/organizations/${o.id}/applications`, undefined, {
                        org: null,
                      });
                      await found.reload();
                      onSent();
                    })
                  }
                />
              )}
            </ListRow>
          ))}
        </List>
      ) : null}
    </>
  );
}
