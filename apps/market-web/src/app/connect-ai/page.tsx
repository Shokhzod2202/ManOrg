'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SiteBrand } from '../../components/top-bar';
import { t } from '../../lib/i18n';

/**
 * Decided 2026-12-08 (owner): the public guide to connecting ChatGPT or Claude (docs/mcp/
 * CONNECT-AI.md). The sign-in metadata links here as its documentation.
 */
export default function ConnectAi() {
  const [origin, setOrigin] = useState('https://haydar.store');
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin}/mcp`;
  return (
    <div className="auth">
      <div className="card form stack" style={{ maxWidth: 640 }} data-testid="connect-ai-guide">
        <SiteBrand />
        <h2 style={{ margin: 0 }}>{t('Connect ChatGPT or Claude')}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {t(
            'Your AI assistant works in your business through HAYDAR, with the access you choose. It can never delete anything, and you can remove it any time.',
          )}
        </p>
        <div className="row">
          <input readOnly value={url} aria-label={t('Connector URL')} style={{ flex: 1 }} />
          <button
            type="button"
            className="ghost"
            onClick={() => void navigator.clipboard?.writeText(url)}
          >
            {t('Copy')}
          </button>
        </div>

        <h3 style={{ marginBottom: 0 }}>{t('Claude')}</h3>
        <ol style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>{t('Settings → Connectors → Add custom connector.')}</li>
          <li>{t('Name it HAYDAR, paste the URL above, and add it.')}</li>
          <li>
            {t('Connect, sign in with HAYDAR, choose the business and what it may do, then Allow.')}
          </li>
        </ol>

        <h3 style={{ marginBottom: 0 }}>{t('ChatGPT')}</h3>
        <ol style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>
            {t('Settings → Apps and connectors → Advanced settings: turn on developer mode.')}
          </li>
          <li>{t('Create a connector named HAYDAR with the URL above and OAuth sign-in.')}</li>
          <li>{t('Sign in with HAYDAR, choose the business and what it may do, then Allow.')}</li>
        </ol>

        <h3 style={{ marginBottom: 0 }}>{t('Read or Read and write')}</h3>
        <p style={{ margin: 0 }}>
          <b>{t('Read')}</b>{' '}
          {t('sees and searches products, stock, orders, deliveries, suppliers and reports.')}{' '}
          <b>{t('Read and write')}</b>{' '}
          {t(
            'also adds and changes them (products, stock, orders, expenses). Neither can delete. Areas narrow it further.',
          )}
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          {t(
            'Only a business’s owner can connect an app. Every action is in the audit log under the app’s name. See and revoke connections under AI assistant keys.',
          )}
        </p>
        <Link className="btn" href="/app/ai-keys">
          {t('Open AI assistant keys')}
        </Link>
      </div>
    </div>
  );
}
