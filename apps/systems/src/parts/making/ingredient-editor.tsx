import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  ErrorNote,
  Field,
  good,
  H2,
  Muted,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { weekdayName } from '../../lib/shift-text';
import {
  ingredientChanges,
  ingredientForm,
  type IngredientForm,
  missingFields,
  newIngredient,
  PACK_UNITS,
} from '../../shared';
import { Chips } from '../chips';
import { TimeField } from '../time-field';
import { PlacePicker } from './places';

const EMPTY: IngredientForm = {
  name: '',
  sourceIds: [],
  packQuantity: 1,
  packUnit: 'kg',
  weekday: '',
  time: '18:00',
  price: '',
  waste: '',
};
/** Digits with one point; a phone's keyboard may offer a comma. */
const decimal = (v: string) =>
  v
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1');

/** One form for an ingredient: name, places, pack, price, order day and who orders it. */
export function IngredientEditor({
  ing,
  onClose,
  onDone,
  onPlaces,
}: {
  ing: Schemas['Ingredient'] | null;
  onClose: () => void;
  onDone: (text: string) => void;
  onPlaces: () => void;
}) {
  const [f, setF] = useState(ing ? ingredientForm(ing) : EMPTY);
  const [pack, setPack] = useState(String(f.packQuantity));
  const [people, setPeople] = useState((ing?.responsibleEmployees ?? []).map((p) => p.id));
  const members = useLoad<{ items: Schemas['Member'][] }>(ing ? '/members' : null);
  const act = useAction();
  const waste = Number(f.waste) || 0;
  const missing = missingFields(f);
  const tooMuch = waste > 0 && waste >= f.packQuantity;
  const save = () =>
    act.run(async () => {
      if (!ing) {
        await api.post('/ingredients', newIngredient(f));
        good();
        return onDone(`${t('Ingredient added')}: ${f.name.trim()}`);
      }
      const next = ingredientChanges(ing, f, people);
      if (next.details)
        await api.patch(`/ingredients/${ing.id}`, next.details, { ifMatch: ing.version });
      if (next.price !== null)
        await api.put(`/ingredients/${ing.id}/price`, { packPrice: next.price });
      if (next.people)
        await api.put(`/ingredients/${ing.id}/responsible`, { employeeIds: next.people });
      good();
      onDone(next.price !== null ? t('Saved. The new price applies from now on.') : t('Saved.'));
    });
  return (
    <View style={{ gap: 14 }}>
      <H2>{ing ? ing.name : t('New ingredient')}</H2>
      <Field
        label={`${t('Name')} *`}
        value={f.name}
        onChangeText={(name) => setF({ ...f, name })}
        maxLength={120}
        testID="ing-name"
      />
      <PlacePicker
        value={f.sourceIds}
        onChange={(sourceIds) => setF({ ...f, sourceIds })}
        onPlaces={onPlaces}
      />
      <Field
        label={`${t('Pack size')} *`}
        value={pack}
        onChangeText={(v) => {
          setPack(decimal(v));
          setF({ ...f, packQuantity: Number(decimal(v)) || 0 });
        }}
        keyboardType="decimal-pad"
        maxLength={10}
        testID="ing-pack"
      />
      <Chips
        slide
        items={PACK_UNITS.map((u) => ({ id: u, label: u }))}
        on={[f.packUnit]}
        onPress={(packUnit) => setF({ ...f, packUnit })}
      />
      <Field
        label={t('Thrown away per pack ({unit})', { unit: f.packUnit })}
        placeholder={t('e.g. peel, trimmings: 0 if none')}
        value={f.waste}
        onChangeText={(v) => setF({ ...f, waste: decimal(v) })}
        keyboardType="decimal-pad"
        maxLength={10}
        error={tooMuch ? t('Must be less than the pack.') : undefined}
        hint={
          waste > 0 && !tooMuch
            ? t('{usable} {unit} of each pack can be used; costs use that.', {
                usable: Math.round((f.packQuantity - waste) * 1000) / 1000,
                unit: f.packUnit,
              })
            : undefined
        }
        testID="ing-waste"
      />
      <Field
        label={t('Price per pack (won)')}
        placeholder={t('Set later')}
        value={f.price}
        onChangeText={(v) => setF({ ...f, price: v.replace(/\D/g, '') })}
        keyboardType="number-pad"
        maxLength={9}
        hint={ing ? t('A new price applies from now on.') : undefined}
        testID="ing-cost"
      />
      <View style={{ gap: 6 }}>
        <Txt w={600} size={14}>
          {t('Order day')}
        </Txt>
        <Chips
          slide
          items={[
            { id: '', label: t('No fixed day') },
            ...[1, 2, 3, 4, 5, 6, 0].map((d) => ({ id: String(d), label: weekdayName(d) })),
          ]}
          on={[f.weekday]}
          onPress={(weekday) => setF({ ...f, weekday })}
        />
      </View>
      {f.weekday !== '' ? (
        <TimeField label={t('Order by')} value={f.time} onChange={(time) => setF({ ...f, time })} />
      ) : null}
      {ing ? (
        <View style={{ gap: 6 }}>
          <Txt w={600} size={14}>
            {t('Who orders it')}
          </Txt>
          <Chips
            items={(members.data?.items ?? [])
              .filter((m) => m.role === 'employee' && m.status === 'active')
              .map((m) => ({ id: m.user.id, label: m.displayName || m.user.name }))}
            on={people}
            onPress={(id) =>
              setPeople(people.includes(id) ? people.filter((x) => x !== id) : [...people, id])
            }
          />
        </View>
      ) : null}
      {missing.length ? (
        <Muted color={C.red} testID="still-needed">
          {t('Still needed: {fields}', { fields: missing.map((k) => t(k)).join(', ') })}
        </Muted>
      ) : null}
      <ErrorNote error={act.error} />
      <Btn
        label={ing ? t('Save') : t('Add ingredient')}
        busy={act.busy}
        disabled={missing.length > 0 || tooMuch || (f.weekday !== '' && !f.time)}
        onPress={() => void save()}
        testID="ing-form-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onClose} />
    </View>
  );
}
