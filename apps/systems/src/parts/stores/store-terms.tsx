import { Switch, View } from 'react-native';
import {
  api,
  C,
  Card,
  ErrorNote,
  good,
  H2,
  Icon,
  List,
  ListRow,
  Loaded,
  type LoadState,
  Muted,
  Row,
  t,
  Txt,
  useAction,
} from '@manorg/app-native';
import { useOpen } from '../../lib/open';
import type { Customer, TierOption } from '../../shared';
import { type TermsAnswer, TermsForm } from './terms-form';

/** What was agreed with one store: delivery approval, price tier, days, cut-off, minimum order. */
export function StoreTerms({
  c,
  tiers,
  onSaved,
}: {
  c: Customer;
  tiers: LoadState<{ items: TierOption[] }>;
  onSaved: () => Promise<void>;
}) {
  const go = useOpen();
  const act = useAction();
  const save = (v: TermsAnswer) =>
    act.run(async () => {
      await api.put(`/market/customers/${c.linkId}/terms`, v);
      good();
      await onSaved();
    });
  const approval = (on: boolean) =>
    act.run(async () => {
      await api.put(`/contractors/${c.organization.id}/store-approval`, { on });
      await onSaved();
    });
  return (
    <>
      <Card testID="store-terms">
        <H2>{t('Store settings')}</H2>
        <Row between gap={12}>
          <View style={{ flex: 1 }}>
            <Txt w={700}>{t('Store approves each delivery')}</Txt>
            <Muted>
              {c.storeApproval
                ? t('A delivery counts as confirmed once the store taps Approve.')
                : t('Off: a delivery is confirmed as soon as you complete it.')}
            </Muted>
          </View>
          <Switch
            accessibilityLabel={t('Store approves each delivery')}
            value={c.storeApproval}
            disabled={act.busy}
            onValueChange={(on) => void approval(on)}
            trackColor={{ true: C.main, false: C.fieldLine }}
            thumbColor={C.white}
            testID="store-approval"
          />
        </Row>
        <ErrorNote error={act.error} />
        <Loaded state={tiers}>
          {(d) => (
            <TermsForm
              tiers={d.items}
              tierId={c.tier?.id ?? null}
              terms={c.terms}
              submit={t('Save')}
              busy={act.busy}
              onSubmit={(v) => void save(v)}
            />
          )}
        </Loaded>
      </Card>
      {/* Connecting a chat needs Telegram itself, so it stays on the website's page. */}
      <List>
        <ListRow
          first
          onPress={() => go(`/app/customers/${c.organization.id}?tab=terms&on=web`)}
          testID="store-telegram"
        >
          <Txt w={600} style={{ flex: 1 }}>
            {t('Connect Telegram group or channel')}
          </Txt>
          <Icon name="right" size={18} color={C.muted} />
        </ListRow>
      </List>
    </>
  );
}
