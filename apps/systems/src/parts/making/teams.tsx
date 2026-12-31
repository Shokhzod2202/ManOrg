import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  Field,
  good,
  H2,
  LinkBtn,
  Muted,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { useSession } from '../../lib/session';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';

export interface Team {
  id: string;
  name: string;
  shared: boolean;
  version: number;
  members: { id: string; name: string; removed?: boolean }[];
}

/** The teams a person logs output with: their own to change, the admin's to use. */
export function MyTeams({ teams, onChange }: { teams: Team[] | null; onChange: () => void }) {
  const [editing, setEditing] = useState<Team | 'new' | null>(null);
  const [removing, setRemoving] = useState<Team | null>(null);
  const act = useAction();
  const remove = () =>
    act.run(async () => {
      await api.del(`/teams/${removing!.id}`, { ifMatch: removing!.version });
      good();
      setRemoving(null);
      onChange();
    });
  return (
    <Card testID="my-teams">
      <Row between>
        <H2>{t('My teams')}</H2>
        <Btn
          small
          kind="ghost"
          icon="plus"
          label={t('New team')}
          onPress={() => setEditing('new')}
          testID="new-team"
        />
      </Row>
      {teams && !teams.length ? (
        <Muted>
          {t('Make a team for people you often work with, then log output for it above.')}
        </Muted>
      ) : null}
      {(teams ?? []).map((tm) => (
        <View
          key={tm.id}
          style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}
        >
          <Row between>
            <Txt w={700} style={{ flex: 1 }}>
              {tm.name}
            </Txt>
            {tm.shared ? <Pill label={t('From admin')} /> : null}
          </Row>
          <Muted>
            {tm.members
              .map((m) => (m.removed ? t('{name} (removed)', { name: m.name }) : m.name))
              .join(', ')}
          </Muted>
          {tm.shared ? null : (
            <Row gap={20}>
              <LinkBtn label={t('Edit')} onPress={() => setEditing(tm)} />
              <LinkBtn label={t('Delete')} color={C.red} onPress={() => setRemoving(tm)} />
            </Row>
          )}
        </View>
      ))}
      <Sheet open={editing !== null} onClose={() => setEditing(null)} testID="team-sheet">
        {editing ? (
          <TeamForm
            key={editing === 'new' ? 'new' : editing.id}
            team={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onDone={() => {
              setEditing(null);
              onChange();
            }}
          />
        ) : null}
      </Sheet>
      <ConfirmSheet
        open={removing !== null}
        danger
        title={t('Delete')}
        text={t('Delete team {name}? Output already logged stays.', { name: removing?.name ?? '' })}
        ok={t('Delete')}
        busy={act.busy}
        error={act.error}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </Card>
  );
}

function TeamForm({
  team,
  onClose,
  onDone,
}: {
  team: Team | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { me } = useSession();
  const people = useLoad<{ items: { id: string; name: string }[] }>('/colleagues');
  const [name, setName] = useState(team?.name ?? '');
  const [chosen, setChosen] = useState<string[]>(
    (team?.members ?? []).map((m) => m.id).filter((id) => id !== me?.id),
  );
  const act = useAction();
  const others = (people.data?.items ?? []).filter((p) => p.id !== me?.id);
  // Left the organization: shown so that they can be taken off.
  const gone = people.data
    ? (team?.members ?? []).filter((m) => m.id !== me?.id && !others.some((p) => p.id === m.id))
    : [];
  const save = () =>
    act.run(async () => {
      const body = { name: name.trim(), memberIds: chosen };
      if (team) await api.patch(`/teams/${team.id}`, body, { ifMatch: team.version });
      else await api.post('/teams', body);
      good();
      onDone();
    });
  return (
    <View style={{ gap: 12 }}>
      <H2>{team ? team.name : t('New team')}</H2>
      <Field
        label={t('Team name')}
        value={name}
        onChangeText={setName}
        maxLength={80}
        testID="team-name"
      />
      <Muted>{t('You are in the team. Choose who works with you:')}</Muted>
      <Chips
        items={[
          ...others.map((p) => ({ id: p.id, label: p.name, testID: 'team-person' })),
          ...gone.map((p) => ({ id: p.id, label: t('{name} (removed)', { name: p.name }) })),
        ]}
        on={chosen}
        onPress={(id) =>
          setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id])
        }
      />
      <ErrorNote error={act.error} />
      <Btn
        label={t('Save team')}
        busy={act.busy}
        disabled={!name.trim() || !chosen.length}
        onPress={() => void save()}
        testID="team-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
    </View>
  );
}
