import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  Field,
  good,
  LinkBtn,
  Muted,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { matchesSearch, PLACE_COLORS } from '../../shared';
import { ConfirmSheet } from '../confirm-sheet';

type Place = Schemas['IngredientSource'];

/** A place with its colour as a dot, so its name stays readable in every look. */
export function PlaceChip({
  s,
  on,
  onPress,
}: {
  s: { name: string; color: string };
  on?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={onPress ? { selected: on } : undefined}
      onPress={onPress}
      testID={onPress ? 'place' : undefined}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: onPress ? 44 : 26,
        paddingHorizontal: onPress ? 14 : 10,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: on ? C.main : C.line,
        backgroundColor: on ? C.mainSoft : C.card,
      }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: s.color }} />
      <Txt w={700} size={onPress ? 14 : 13}>
        {s.name}
      </Txt>
    </Pressable>
  );
}

/** Where it is bought: one place or more; a new one is added by typing it. */
export function PlacePicker({
  value,
  onChange,
  onPlaces,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  /** A place was renamed, recoloured or deleted. */
  onPlaces: () => void;
}) {
  const list = useLoad<{ items: Place[] }>('/ingredient-sources');
  const [q, setQ] = useState('');
  const [managing, setManaging] = useState(false);
  const act = useAction();
  const all = list.data?.items ?? [];
  const name = q.trim();
  const isNew = Boolean(name) && !all.some((s) => s.name.toLowerCase() === name.toLowerCase());
  const add = () =>
    act.run(async () => {
      const s = await api.post<Place>('/ingredient-sources', { name });
      await list.reload();
      onChange([...value, s.id]);
      setQ('');
    });
  return (
    <View style={{ gap: 8 }}>
      <Field
        label={`${t('Where it is bought')} *`}
        placeholder={t('Search or add a place…')}
        value={q}
        onChangeText={setQ}
        maxLength={80}
        autoCorrect={false}
        testID="place-search"
      />
      <Row gap={8} wrap>
        {all
          .filter((s) => value.includes(s.id) || matchesSearch(q, [s.name]))
          .map((s) => (
            <PlaceChip
              key={s.id}
              s={s}
              on={value.includes(s.id)}
              onPress={() =>
                onChange(value.includes(s.id) ? value.filter((x) => x !== s.id) : [...value, s.id])
              }
            />
          ))}
      </Row>
      {isNew ? (
        <Btn
          small
          kind="ghost"
          label={t('+ Add “{name}”', { name })}
          busy={act.busy}
          onPress={() => void add()}
          testID="place-add"
        />
      ) : null}
      {list.data && !all.length ? <Muted>{t('No places yet.')}</Muted> : null}
      <ErrorNote error={act.error} />
      {all.length ? (
        <LinkBtn
          label={managing ? t('Done managing places') : t('Manage places')}
          onPress={() => setManaging(!managing)}
        />
      ) : null}
      {managing
        ? all.map((s) => (
            <ManagePlace
              key={`${s.id}${s.name}${s.color}`}
              s={s}
              onChanged={() => {
                void list.reload();
                onPlaces();
              }}
              onGone={() => onChange(value.filter((x) => x !== s.id))}
            />
          ))
        : null}
    </View>
  );
}

function ManagePlace({
  s,
  onChanged,
  onGone,
}: {
  s: Place;
  onChanged: () => void;
  onGone: () => void;
}) {
  const [name, setName] = useState(s.name);
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const save = (body: { name?: string; color?: string }) =>
    act.run(async () => {
      await api.patch(`/ingredient-sources/${s.id}`, body);
      good();
      onChanged();
    });
  const next = name.trim();
  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
      <Field
        label={t('Name of {name}', { name: s.name })}
        value={name}
        onChangeText={setName}
        maxLength={80}
      />
      <Row gap={8} wrap>
        {PLACE_COLORS.map((c) => (
          <Pressable
            key={c}
            accessibilityRole="button"
            accessibilityLabel={`${t('Colour of {name}', { name: s.name })} ${c}`}
            accessibilityState={{ selected: c === s.color }}
            onPress={() => void save({ color: c })}
            hitSlop={6}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: c,
              borderWidth: c === s.color ? 3 : 0,
              borderColor: C.ink,
            }}
          />
        ))}
      </Row>
      <ErrorNote error={act.error} />
      <Row gap={20}>
        {next && next !== s.name ? (
          <LinkBtn label={t('Save')} onPress={() => void save({ name: next })} />
        ) : null}
        <LinkBtn color={C.red} label={t('Delete place')} onPress={() => setAsking(true)} />
      </Row>
      <ConfirmSheet
        open={asking}
        danger
        title={t('Delete the place “{name}”?', { name: s.name })}
        text={t('It is taken off every ingredient bought there.')}
        ok={t('Delete place')}
        busy={act.busy}
        error={act.error}
        onConfirm={() =>
          void act.run(async () => {
            await api.del(`/ingredient-sources/${s.id}`);
            good();
            setAsking(false);
            onGone();
            onChanged();
          })
        }
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
