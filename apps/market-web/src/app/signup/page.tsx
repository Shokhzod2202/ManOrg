'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { FieldError, ErrorNote } from '../../components/ui';
import { post, sessionCall } from '../../lib/api';
import { BAKERY_APP_URL } from '../../lib/links';
import { useSession } from '../../lib/session';
import { isJoinPath, nextQuery, safeNext } from '../../lib/next-page';
import { useAction } from '../../lib/use-load';
import { SiteBrand } from '../../components/top-bar';
import { OrgSearch } from '../../components/join-org';
import { LanguagePicker, mark, t } from '../../lib/i18n';

type Kind = 'provider' | 'contractor' | 'distributor';

const KINDS: { kind: Kind; title: string; blurb: string; orgLabel: string }[] = [
  {
    kind: 'provider',
    // Decided 2026-12-07 (owner): food producers sign up here too, not only bakeries.
    title: mark('Producer or bakery'),
    blurb: mark('I make food or bake, and deliver to stores.'),
    orgLabel: mark('Business name'),
  },
  {
    kind: 'contractor',
    title: mark('Store'),
    blurb: mark('I sell to shoppers and order from suppliers.'),
    orgLabel: mark('Store name'),
  },
  {
    kind: 'distributor',
    title: mark('Distributor'),
    blurb: mark('I sell wholesale to stores.'),
    orgLabel: mark('Company name'),
  },
];

function kindFrom(value: string | null): Kind | null {
  return KINDS.some((k) => k.kind === value) ? (value as Kind) : null;
}

function SignUp() {
  const params = useSearchParams();
  const router = useRouter();
  const { me, reloadMe, chooseOrg } = useSession();
  // The landing page already asked which kind of business this is; ask again only if it did not.
  const fromLink = kindFrom(params.get('type'));
  // Decided 2026-12-07: from a join link, back to it (it then connects the new store).
  const next = safeNext(params.get('next'));
  // Decided 2026-12-12 (owner): from a staff invite link, sign-up makes the account and goes back
  // to the link to ask to join; it never offers to create an organization in its place.
  const toJoinLink = isJoinPath(next);
  const [kind, setKind] = useState<Kind>(fromLink ?? 'contractor');
  const [picking, setPicking] = useState(fromLink === null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  // Decided 2026-12-11 (owner): sign-up offers Create or Join an existing organization.
  const [mode, setMode] = useState<'create' | 'join'>(
    params.get('mode') === 'join' || toJoinLink ? 'join' : 'create',
  );
  // Search needs an account, so joining makes the account first, then finds the organization.
  const [fresh, setFresh] = useState(false);
  const act = useAction();
  const chosen = KINDS.find((k) => k.kind === kind) ?? KINDS[1]!;
  // Already signed in: the invite link's own page asks to join.
  useEffect(() => {
    if (me && toJoinLink && next && !fresh) router.replace(next);
  }, [me, toJoinLink, next, fresh, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'join') {
      await act.run(async () => {
        await sessionCall('register', { name, email, password });
        setFresh(true);
        await reloadMe();
        if (toJoinLink && next) router.push(next);
      });
      return;
    }
    await act.run(async () => {
      if (!me) await sessionCall('register', { name, email, password });
      const created = await post<{ organization: { id: string } }>(
        '/organizations',
        { name: orgName, type: kind },
        { org: null },
      );
      if (kind === 'provider') {
        // Bakeries run in the Bakery app until the two apps merge.
        window.location.href = `${BAKERY_APP_URL}/app?org=${created.organization.id}`;
        return;
      }
      chooseOrg(created.organization.id);
      await reloadMe();
      router.push(next ?? '/app');
    });
  }

  return (
    <div className="auth">
      <form className="card form" onSubmit={submit}>
        {/* Decided 2026-12-08: the language can be picked before signing in. */}
        <div className="row between">
          <SiteBrand />
          <LanguagePicker />
        </div>
        {/* Signed in, this only adds an organization to the account (decided 2026-12-07). */}
        <h2>
          {me
            ? mode === 'join'
              ? t('Join an organization')
              : t('Create an organization')
            : t('Create your account')}
        </h2>
        {toJoinLink ? null : (
          <div className="mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'create'}
              className={mode === 'create' ? 'on' : ''}
              onClick={() => setMode('create')}
            >
              {t('Create an organization')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'join'}
              className={mode === 'join' ? 'on' : ''}
              onClick={() => setMode('join')}
              data-testid="mode-join"
            >
              {t('Join an organization')}
            </button>
          </div>
        )}
        {mode === 'join' ? (
          toJoinLink ? (
            <p className="muted small" data-testid="signup-join-link">
              {next?.includes('&invite=')
                ? t('Use the email address the invite was sent to. You then accept it.')
                : t(
                    'First your account, then you ask to join the workplace that sent you the link.',
                  )}
            </p>
          ) : me ? (
            <OrgSearch
              onSent={(o) =>
                // A new account sets itself up while the request waits; others see the waiting page.
                router.push(fresh ? `/app/settings?waiting=${encodeURIComponent(o.name)}` : '/app')
              }
            />
          ) : (
            <p className="muted small">
              {t('First your account, then you find the organization and ask to join.')}
            </p>
          )
        ) : picking ? (
          <div className="choice" role="radiogroup" aria-label={t('Kind of business')}>
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                role="radio"
                aria-checked={kind === k.kind}
                className={kind === k.kind ? 'on' : ''}
                onClick={() => setKind(k.kind)}
              >
                {t(k.title)}
                <span>{t(k.blurb)}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="chosen-kind">
            <span>
              <b>{t(chosen.title)}</b> · {t(chosen.blurb)}
            </span>
            <button type="button" className="link" onClick={() => setPicking(true)}>
              {t('Change')}
            </button>
          </p>
        )}
        {me ? (
          <p className="muted small">
            {mode === 'join'
              ? t('Signed in as {name}. The organization’s admins approve your request.', {
                  name: me.name,
                })
              : t(
                  'Signed in as {name}. The new organization is added to your account, and you can switch between them at the top.',
                  { name: me.name },
                )}
          </p>
        ) : (
          <>
            <label>
              {t('Your name')}
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
                autoComplete="name"
              />
              <FieldError fields={act.fields} name="name" />
            </label>
            <label>
              {t('Email')}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
              <FieldError fields={act.fields} name="email" />
            </label>
            <label>
              {t('Password')}
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={10}
                autoComplete="new-password"
              />
              <span className="muted small">{t('At least 10 characters.')}</span>
              <FieldError fields={act.fields} name="password" />
            </label>
          </>
        )}
        {mode === 'create' ? (
          <label>
            {t(chosen.orgLabel)}
            <input
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              required
              maxLength={120}
            />
          </label>
        ) : null}
        <ErrorNote error={act.error} />
        {mode === 'join' && me ? null : (
          <button disabled={act.busy} data-testid="signup-submit">
            {act.busy
              ? t('Creating…')
              : mode === 'join'
                ? toJoinLink
                  ? t('Create account')
                  : t('Create account and find the organization')
                : me
                  ? t('Create organization')
                  : t('Create account')}
          </button>
        )}
        {me ? null : (
          <p className="muted small">
            {t('Already have an account?')}{' '}
            <Link href={`/login${nextQuery(next)}`}>{t('Sign in')}</Link>
          </p>
        )}
      </form>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense>
      <SignUp />
    </Suspense>
  );
}
