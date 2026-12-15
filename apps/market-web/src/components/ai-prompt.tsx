'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { get } from '../lib/api';
import { getLocale, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

const LANGUAGE = { en: 'English', ko: 'Korean', uz: 'Uzbek', ru: 'Russian' } as const;

/**
 * Decided 2026-12-10 (owner): a ready prompt for the owner's own AI assistant (ChatGPT, Claude,
 * Grok…) on screens where an assistant can do the long part of the job. The prompt sits in a
 * small scrolling box with a Copy button. Prompts are written in English (assistants follow it
 * best) and end by asking for answers in the person's language. When the organization has no
 * assistant connected, a note says how to connect one; the prompt still works without it (the
 * assistant then hands back a file or a list to use here).
 */
export function AiPrompt({
  title,
  intro,
  prompt,
  testId = 'ai-prompt',
  open = false,
}: {
  title: string;
  intro: string;
  prompt: string;
  testId?: string;
  /** Shown open (the screen's main job is one an assistant does well); folded otherwise. */
  open?: boolean;
}) {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  // Only admins may see the organization's AI connections (agentKeys.manage).
  const keys = useLoad(
    () => (admin ? get<{ items: unknown[] }>('/agent-keys') : Promise.resolve(null)),
    [admin, org?.organization.id],
  );
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const full = `${prompt.trim()}\n\nAnswer me in ${LANGUAGE[getLocale()]}.`;
  const connected = keys.data ? keys.data.items.length > 0 : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(full);
    } catch {
      // Older browsers or blocked clipboard: select the text and use the old copy command.
      box.current?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <details className="ai-prompt" data-testid={testId} open={open}>
      <summary>
        <span aria-hidden>✨</span> {title}
        {connected === false && (
          <>
            {' '}
            <span className="pill grey">{t('No assistant connected')}</span>
          </>
        )}
      </summary>
      <div className="stack" style={{ gap: 8, marginTop: 8 }}>
        <span className="muted small">{intro}</span>
        {connected === false && (
          <div className="notice small" data-testid="ai-connect-note">
            {t(
              'No AI assistant is connected yet. Connect ChatGPT or Claude so it can work in your store for you.',
            )}{' '}
            <Link href="/app/ai-keys">{t('Connect an AI assistant →')}</Link>
          </div>
        )}
        {!admin && (
          <span className="muted small">
            {t('To let an assistant change things here, ask an admin to connect it.')}
          </span>
        )}
        <textarea
          ref={box}
          className="ai-prompt-text"
          readOnly
          value={full}
          rows={7}
          aria-label={t('Prompt for your AI assistant')}
          data-testid={`${testId}-text`}
        />
        <div className="row">
          <button type="button" onClick={() => void copy()} data-testid={`${testId}-copy`}>
            {copied ? t('Copied ✓') : t('Copy prompt')}
          </button>
          <span className="muted small">
            {t('Paste it into your AI assistant with your file or photo.')}
          </span>
        </div>
      </div>
    </details>
  );
}
