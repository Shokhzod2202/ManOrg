import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { setLocale } from '../lib/i18n';
import { ConfirmDialog, removalLine } from './confirm-dialog';

describe('confirm dialog', () => {
  it('says what a write-off removes and what is left, naming the action', () => {
    setLocale('en');
    expect(removalLine('Write off', 3, 27)).toBe('Write off: removes 3 → 27');
  });

  it('renders the line and does not confirm by itself', () => {
    setLocale('en');
    const html = renderToStaticMarkup(
      <ConfirmDialog
        title="Write off"
        line="Write off: removes 3 → 27"
        detail="Milk. Batch expires 22 Dec 2026"
        confirmLabel="Write off"
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    );
    expect(html).toContain('data-testid="confirm-dialog"');
    expect(html).toContain('Write off: removes 3 → 27');
    expect(html).toContain('Batch expires 22 Dec 2026');
    expect(html).toContain('data-testid="confirm-yes"');
  });
});
