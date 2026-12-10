'use client';
import { type FormEvent, useState } from 'react';
import { get, patch, post, put } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { ErrorNote, FieldError, Loaded } from './ui';

interface Group {
  id: string;
  name: string;
  archived: boolean;
  storeIds: string[];
  version: number;
}

/**
 * Decided 2026-12-10 (PRM-1): the distributor names its own store groups (for example
 * "Halal shops", "Big stores") and picks the stores in each; promotions are shown to groups.
 * A group is archived, never deleted, so past promotions still read correctly.
 */
export function StoreGroups({ stores }: { stores: { id: string; name: string }[] }) {
  const state = useLoad(() => get<{ items: Group[] }>('/market/store-groups'));
  const act = useAction();
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const r = await act.run(() =>
      post<{ group: Group }>('/market/store-groups', { name: name.trim() }),
    );
    if (r) {
      setName('');
      await state.reload();
      setOpen(r.group.id);
      setChosen([]);
    }
  };
  const saveStores = async (g: Group) => {
    const ok = await act.run(() =>
      put(`/market/store-groups/${g.id}/stores`, { storeIds: chosen }),
    );
    if (ok) {
      setOpen(null);
      await state.reload();
    }
  };
  const update = async (g: Group, body: { name?: string; archived?: boolean }) => {
    const ok = await act.run(() =>
      patch(`/market/store-groups/${g.id}`, body, { ifMatch: g.version }),
    );
    if (ok) {
      setRenaming(null);
      await state.reload();
    }
  };
  const nameOf = (id: string) => stores.find((s) => s.id === id)?.name ?? '…';

  return (
    <section className="card stack" data-testid="store-groups">
      <div>
        <h3 style={{ margin: 0 }}>{t('Store groups')}</h3>
        <span className="small muted">
          {t('Group stores your way, then show promotions to a group.')}
        </span>
      </div>
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {(d) => (
          <div className="stack" style={{ gap: 8 }}>
            {d.items.map((g) => (
              <div key={g.id} className="stack" style={{ gap: 6 }} data-testid="store-group">
                {renaming?.id === g.id ? (
                  <form
                    className="row"
                    style={{ gap: 8 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void update(g, { name: renaming.name.trim() });
                    }}
                  >
                    <input
                      value={renaming.name}
                      maxLength={60}
                      onChange={(e) => setRenaming({ id: g.id, name: e.target.value })}
                      aria-label={t('Group name')}
                    />
                    <button className="small" disabled={act.busy || !renaming.name.trim()}>
                      {t('Save')}
                    </button>
                    <button type="button" className="ghost small" onClick={() => setRenaming(null)}>
                      {t('Cancel')}
                    </button>
                  </form>
                ) : (
                  <div className="row between">
                    <span className={g.archived ? 'muted' : ''}>
                      <b>{g.name}</b>{' '}
                      <span className="small muted">
                        {g.archived ? t('Archived') : t('{n} stores', { n: g.storeIds.length })}
                      </span>
                    </span>
                    <span className="row" style={{ gap: 6 }}>
                      {!g.archived ? (
                        <>
                          <button
                            className="ghost small"
                            onClick={() => {
                              setOpen(open === g.id ? null : g.id);
                              setChosen(g.storeIds);
                            }}
                            data-testid="store-group-choose"
                          >
                            {open === g.id ? t('Close') : t('Choose stores')}
                          </button>
                          <button
                            className="ghost small"
                            onClick={() => setRenaming({ id: g.id, name: g.name })}
                          >
                            {t('Rename')}
                          </button>
                        </>
                      ) : null}
                      <button
                        className="ghost small"
                        disabled={act.busy}
                        onClick={() => void update(g, { archived: !g.archived })}
                      >
                        {g.archived ? t('Bring back') : t('Archive')}
                      </button>
                    </span>
                  </div>
                )}
                {open !== g.id && !g.archived && g.storeIds.length ? (
                  <span className="small muted">{g.storeIds.map(nameOf).join(', ')}</span>
                ) : null}
                {open === g.id ? (
                  <div className="stack" style={{ gap: 4 }}>
                    {stores.length ? (
                      stores.map((s) => (
                        <label key={s.id} className="row" style={{ gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={chosen.includes(s.id)}
                            onChange={() =>
                              setChosen(
                                chosen.includes(s.id)
                                  ? chosen.filter((x) => x !== s.id)
                                  : [...chosen, s.id],
                              )
                            }
                            data-testid="store-group-store"
                          />
                          {s.name}
                        </label>
                      ))
                    ) : (
                      <span className="small muted">{t('No accepted stores yet.')}</span>
                    )}
                    <button
                      className="small"
                      disabled={act.busy}
                      onClick={() => void saveStores(g)}
                      data-testid="store-group-save"
                    >
                      {t('Save stores ({n})', { n: chosen.length })}
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
            <form className="row" style={{ gap: 8 }} onSubmit={create}>
              <input
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('New group, for example: Halal shops')}
                aria-label={t('Group name')}
                data-testid="store-group-name"
              />
              <button
                className="small"
                disabled={act.busy || !name.trim()}
                data-testid="store-group-add"
              >
                {t('Add group')}
              </button>
            </form>
            <FieldError fields={act.fields} name="name" />
          </div>
        )}
      </Loaded>
    </section>
  );
}
