import { type ReactNode, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import {
  addFile,
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  Field,
  good,
  H2,
  Icon,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  type Picked,
  pickPdf,
  pickPicture,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { recentDay, dayText, seoulDate } from '../../lib/days';
import { useOrg } from '../../lib/session';
import {
  type BusinessDetails,
  contactOf,
  DETAIL_FIELDS,
  type DetailChange,
  detailsToEdit,
  detailsToSend,
  DOC_KINDS,
  type PartnerDoc,
  type SharedWithPartner,
} from '../../shared';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';
import { DateField } from '../date-field';
import { Viewer } from '../pictures';

const kindLabel = (k: PartnerDoc['kind']) => t(DOC_KINDS.find(([v]) => v === k)?.[1] ?? k);

/** One line per detail that is filled in; a phone number calls, an address of a mailbox writes. */
function DetailLines({ d }: { d: Partial<BusinessDetails> }) {
  const rows = DETAIL_FIELDS.filter(([k]) => d[k]);
  if (!rows.length) return <Muted>{t('Nothing filled in yet.')}</Muted>;
  return (
    <View style={{ gap: 8 }}>
      {rows.map(([k, label]) => (
        <View key={k}>
          <Muted>{t(label)}</Muted>
          {k === 'phone' || k === 'invoiceEmail' ? (
            <LinkBtn
              label={d[k]!}
              onPress={() =>
                void Linking.openURL(
                  k === 'phone' ? `tel:${d[k]!.replace(/[^\d+]/g, '')}` : `mailto:${d[k]}`,
                )
              }
            />
          ) : (
            <Txt w={600} selectable>
              {d[k]}
            </Txt>
          )}
        </View>
      ))}
    </View>
  );
}

/** Shared files: a picture opens here, a PDF in the phone's own reader. */
function DocRows({ docs, extra }: { docs: PartnerDoc[]; extra?: (d: PartnerDoc) => ReactNode }) {
  const [viewing, setViewing] = useState<PartnerDoc | null>(null);
  const today = seoulDate();
  return (
    <View>
      {docs.map((d, n) => {
        const expired = d.validUntil !== null && d.validUntil < today;
        const kind = kindLabel(d.kind);
        return (
          <View
            key={d.id}
            testID="document"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              borderTopWidth: n ? 1 : 0,
              borderTopColor: C.line,
            }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                d.fileType === 'pdf' ? void Linking.openURL(d.fileUrl) : setViewing(d)
              }
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                minHeight: 56,
                paddingVertical: 8,
              }}
            >
              <Icon name="doc" color={C.main} />
              <View style={{ flex: 1 }}>
                <Txt w={700}>{d.title}</Txt>
                <Txt size={13} color={expired ? C.red : C.muted}>
                  {d.title === kind ? t('Open file') : kind}
                  {d.validUntil
                    ? ` · ${
                        expired
                          ? t('Expired {date}', { date: dayText(d.validUntil) })
                          : t('Valid until {date}', { date: dayText(d.validUntil) })
                      }`
                    : ''}
                </Txt>
              </View>
            </Pressable>
            {extra?.(d)}
          </View>
        );
      })}
      {viewing ? (
        <Viewer urls={[viewing.fileUrl]} name={viewing.title} onClose={() => setViewing(null)} />
      ) : null}
    </View>
  );
}

/** Adds a file every partner sees: what it is, the file, and until when it is valid. */
function AddDocument({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<PartnerDoc['kind']>('business_registration');
  const [title, setTitle] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [file, setFile] = useState<{ fileKey: string; name: string } | null>(null);
  const act = useAction();
  const up = useAction();
  const choose = (pick: () => Promise<Picked | null>) =>
    up.run(async () => {
      const p = await pick();
      if (!p) return;
      const r = await api.post<{ fileKey: string }>(
        '/market/document-files',
        addFile(new FormData(), 'file', p),
      );
      setFile({ fileKey: r.fileKey, name: p.name });
      if (!title) setTitle(kindLabel(kind));
    });
  const save = () =>
    act.run(async () => {
      await api.post('/market/documents', {
        kind,
        title: title.trim(),
        fileKey: file!.fileKey,
        validUntil: validUntil || null,
      });
      good();
      setFile(null);
      setTitle('');
      setValidUntil('');
      onDone();
    });
  return (
    <Sheet
      open={open}
      onClose={() => !act.busy && !up.busy && onClose()}
      testID="add-document"
      foot={
        <>
          <ErrorNote error={act.error} />
          <Btn
            label={t('Share document')}
            busy={act.busy}
            disabled={!file || !title.trim() || up.busy}
            onPress={() => void save()}
            testID="document-share"
          />
        </>
      }
    >
      <H2>{t('Add document')}</H2>
      <Chips
        items={DOC_KINDS.map(([id]) => ({ id, label: kindLabel(id) }))}
        on={[kind]}
        onPress={(id) => {
          const k = id as PartnerDoc['kind'];
          // A title the person typed stays; the suggested one follows the type.
          if (title === kindLabel(kind)) setTitle(kindLabel(k));
          setKind(k);
        }}
      />
      {file ? (
        <Row between style={{ backgroundColor: C.okSoft, borderRadius: 14, padding: 12 }}>
          <Icon name="doc" color={C.ok} />
          <Txt style={{ flex: 1 }} numberOfLines={1}>
            {file.name}
          </Txt>
          <LinkBtn label={t('Change')} onPress={() => setFile(null)} />
        </Row>
      ) : (
        <Row>
          <Btn
            style={{ flex: 1 }}
            kind="ghost"
            icon="image"
            label={up.busy ? t('Uploading…') : t('Photo')}
            disabled={up.busy}
            onPress={() => void choose(() => pickPicture('document'))}
          />
          <Btn
            style={{ flex: 1 }}
            kind="ghost"
            icon="doc"
            label="PDF"
            disabled={up.busy}
            onPress={() => void choose(pickPdf)}
          />
        </Row>
      )}
      <ErrorNote error={up.error} />
      <Field
        label={t('Title')}
        value={title}
        onChangeText={setTitle}
        maxLength={120}
        error={act.fields.title?.[0]}
      />
      <DateField label={t('Valid until (optional)')} value={validUntil} onChange={setValidUntil} />
    </Sheet>
  );
}

/** This organization's own documents, which every trading partner sees. */
export function MyDocuments() {
  const state = useLoad<{ items: PartnerDoc[] }>('/market/documents');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<PartnerDoc | null>(null);
  const act = useAction();
  return (
    <Card testID="my-documents">
      <H2>{t('Your documents')}</H2>
      <Muted>{t('Every supplier and store you trade with sees these.')}</Muted>
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No documents yet. Add your business registration so partners can check it.')}
      >
        {(d) => (
          <DocRows
            docs={d.items}
            extra={(doc) => <LinkBtn label={t('Remove')} onPress={() => setRemoving(doc)} />}
          />
        )}
      </Loaded>
      <Btn
        kind="ghost"
        icon="plus"
        label={t('Add document')}
        onPress={() => setAdding(true)}
        testID="document-add"
      />
      <AddDocument
        open={adding}
        onClose={() => setAdding(false)}
        onDone={() => {
          setAdding(false);
          void state.reload();
        }}
      />
      <ConfirmSheet
        open={removing !== null}
        danger
        title={t('Remove')}
        text={t('Stop sharing {title}? Your partners will no longer see it.', {
          title: removing?.title ?? '',
        })}
        ok={t('Remove')}
        busy={act.busy}
        error={act.error}
        onCancel={() => setRemoving(null)}
        onConfirm={() =>
          void act.run(async () => {
            await api.post(`/market/documents/${removing!.id}/remove`);
            setRemoving(null);
            await state.reload();
          })
        }
      />
    </Card>
  );
}

/** The store asks its supplier to change the details used on its invoices. */
function ChangeSheet({
  partnerId,
  current,
  open,
  onClose,
  onDone,
}: {
  partnerId: string;
  current: BusinessDetails;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState(() => detailsToEdit(current));
  const act = useAction();
  const send = () =>
    act.run(async () => {
      await api.post(`/market/partners/${partnerId}/detail-changes`, { details: detailsToSend(f) });
      good();
      onDone();
    });
  return (
    <Sheet
      open={open}
      onClose={() => !act.busy && onClose()}
      testID="change-form"
      foot={
        <>
          <ErrorNote error={act.error} />
          <Btn
            label={t('Send for approval')}
            busy={act.busy}
            disabled={!f.businessName.trim()}
            onPress={() => void send()}
            testID="change-details-send"
          />
        </>
      }
    >
      <H2>{t('Apply for a change')}</H2>
      {DETAIL_FIELDS.map(([k, label]) => (
        <Field
          key={k}
          label={t(label)}
          value={f[k]}
          onChangeText={(v) => setF({ ...f, [k]: v })}
          keyboardType={
            k === 'invoiceEmail' ? 'email-address' : k === 'phone' ? 'phone-pad' : 'default'
          }
          autoCapitalize={k === 'invoiceEmail' ? 'none' : undefined}
          error={act.fields[`details.${k}`]?.[0]}
        />
      ))}
    </Sheet>
  );
}

/** The supplier answers a store's request; the old details stay until it accepts. */
function Decide({ change, onDone }: { change: DetailChange; onDone: () => void }) {
  const [note, setNote] = useState('');
  const act = useAction();
  const answer = (accept: boolean) =>
    act.run(async () => {
      await api.post(`/market/detail-changes/${change.id}/decide`, {
        accept,
        note: note.trim() || null,
      });
      good();
      onDone();
    });
  return (
    <>
      <Field label={t('Note to them (optional)')} value={note} onChangeText={setNote} />
      <ErrorNote error={act.error} />
      <Row>
        <Btn
          style={{ flex: 1 }}
          kind="ghost"
          label={t('Turn down')}
          disabled={act.busy}
          onPress={() => void answer(false)}
        />
        <Btn
          style={{ flex: 1 }}
          label={t('Accept')}
          disabled={act.busy}
          onPress={() => void answer(true)}
          testID="details-accept"
        />
      </Row>
    </>
  );
}

const statusLine = (c: DetailChange): string =>
  `${
    c.status === 'pending'
      ? t('Waiting since {date}', { date: recentDay(c.createdAt) })
      : c.status === 'accepted'
        ? t('Accepted {date}', { date: recentDay(c.decidedAt!) })
        : t('Turned down {date}', { date: recentDay(c.decidedAt!) })
  }${c.note ? ` · “${c.note}”` : ''}`;

/**
 * Documents on a partner's page: their contact details and documents, the store's business
 * details as the supplier uses them, and this organization's own documents.
 */
export function SharedDocs({ partnerId }: { partnerId: string }) {
  // A store's Manager reads these; the organization's own details are changed by its admins.
  const admin = useOrg().role === 'admin';
  const state = useLoad<SharedWithPartner>(`/market/partners/${partnerId}/shared`);
  const [changing, setChanging] = useState(false);
  const reload = () => {
    setChanging(false);
    void state.reload();
  };
  return (
    <>
      <Loaded state={state}>
        {(d) => {
          const { name } = d.partner;
          const buyer = d.role === 'buyer';
          const pending = d.changes.find((c) => c.status === 'pending');
          const last = d.changes.find((c) => c.status !== 'pending');
          return (
            <>
              <Card testID="their-documents">
                <H2>{buyer ? name : t('Their documents')}</H2>
                {buyer ? <DetailLines d={contactOf(d.partner)} /> : null}
                {d.documents.length ? (
                  <DocRows docs={d.documents} />
                ) : (
                  <Muted>{t('No documents shared yet.')}</Muted>
                )}
              </Card>
              <Card testID="buyer-details">
                <H2>
                  {buyer ? t('Your details at {name}', { name }) : t('Their business details')}
                </H2>
                <Muted>
                  {buyer
                    ? t(
                        '{name} uses these on invoices and tax invoices. Changes need their approval.',
                        { name },
                      )
                    : t('You use these on invoices. They change only when you accept a request.')}
                </Muted>
                <DetailLines d={d.buyerDetails} />
                {pending ? (
                  <Notice testID="pending-change">
                    <Txt w={700}>
                      {buyer ? t('Change waiting for approval') : t('They asked to change to:')}
                    </Txt>
                    <DetailLines d={pending.details} />
                    <Muted>{statusLine(pending)}</Muted>
                    {buyer ? null : <Decide change={pending} onDone={reload} />}
                  </Notice>
                ) : last ? (
                  <Muted>{statusLine(last)}</Muted>
                ) : null}
                {buyer && !pending && admin ? (
                  <>
                    <Btn
                      kind="ghost"
                      label={t('Apply for a change')}
                      onPress={() => setChanging(true)}
                      testID="change-details"
                    />
                    {changing ? (
                      <ChangeSheet
                        open
                        partnerId={partnerId}
                        current={d.buyerDetails}
                        onClose={() => setChanging(false)}
                        onDone={reload}
                      />
                    ) : null}
                  </>
                ) : null}
              </Card>
            </>
          );
        }}
      </Loaded>
      {admin ? <MyDocuments /> : null}
    </>
  );
}
