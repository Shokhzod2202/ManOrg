'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { useAction, useLoad } from '../../../lib/use-load';

interface Manual {
  id: string;
  title: string;
  description: string;
  category: string | null;
  rules: string[];
  steps: { id: string; title: string; text: string }[];
  archived: boolean;
  version: number;
}

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

function Editor({ m, onDone }: { m?: Manual; onDone: () => void }) {
  const [title, setTitle] = useState(m?.title ?? '');
  const [category, setCategory] = useState(m?.category ?? '');
  const [description, setDescription] = useState(m?.description ?? '');
  const [rules, setRules] = useState((m?.rules ?? []).join('\n'));
  const [steps, setSteps] = useState((m?.steps ?? []).map((s) => s.text).join('\n'));
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      title,
      category: category || null,
      description,
      rules: lines(rules),
      steps: lines(steps).map((text, i) => ({ id: String(i + 1), text })),
    };
    const ok = await act.run(() =>
      m
        ? patch(`/market/manuals/${m.id}`, body, { ifMatch: m.version })
        : post('/market/manuals', body),
    );
    if (ok) onDone();
  }
  return (
    <form className="card form" onSubmit={submit}>
      <div className="row">
        <label style={{ flex: 2 }}>
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="Opening the store"
          />
        </label>
        <label style={{ flex: 1 }}>
          Category
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Daily"
          />
        </label>
      </div>
      <label>
        What it is for
        <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label>
        Rules (one per line)
        <textarea
          rows={3}
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          placeholder="Wash hands before handling meat"
        />
      </label>
      <label>
        Steps (one per line)
        <textarea rows={6} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy}>Save manual</button>
        <button type="button" className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Operation manuals: the store app's name for recipes, with rules and steps for staff (M4). */
export default function Manuals() {
  const [archived, setArchived] = useState(false);
  const state = useLoad(
    () => get<{ items: Manual[] }>(`/market/manuals?archived=${archived}`),
    [archived],
  );
  const [editing, setEditing] = useState<Manual | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const done = () => {
    setEditing(null);
    void state.reload();
  };
  return (
    <div className="stack">
      <PageHead
        title="Operation manuals"
        sub="How things are done here, step by step. Staff read them; admins write them."
        actions={
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
              />{' '}
              Archived
            </label>
            <button onClick={() => setEditing('new')}>New manual</button>
          </>
        }
      />
      {editing === 'new' ? <Editor onDone={done} /> : null}
      <ErrorNote error={act.error} />
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No manuals yet.">
        {(d) => (
          <div className="stack">
            {d.items.map((m) =>
              editing !== 'new' && editing?.id === m.id ? (
                <Editor key={m.id} m={m} onDone={done} />
              ) : (
                <div key={m.id} className="card">
                  <div className="row between">
                    <button className="link" onClick={() => setOpen(open === m.id ? null : m.id)}>
                      <h3 style={{ margin: 0 }}>{m.title}</h3>
                    </button>
                    <div className="row">
                      {m.category ? <span className="pill">{m.category}</span> : null}
                      <button className="link" onClick={() => setEditing(m)}>
                        Edit
                      </button>
                      <button
                        className="link"
                        onClick={() =>
                          void act
                            .run(() =>
                              patch(
                                `/market/manuals/${m.id}`,
                                { archived: !m.archived },
                                { ifMatch: m.version },
                              ),
                            )
                            .then(() => state.reload())
                        }
                      >
                        {m.archived ? 'Restore' : 'Archive'}
                      </button>
                    </div>
                  </div>
                  {open === m.id ? (
                    <div className="stack" style={{ marginTop: '0.6rem' }}>
                      {m.description ? <p>{m.description}</p> : null}
                      {m.rules.length ? (
                        <div>
                          <strong>Rules</strong>
                          <ul>
                            {m.rules.map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {m.steps.length ? (
                        <ol>
                          {m.steps.map((s) => (
                            <li key={s.id}>
                              {s.title ? <strong>{s.title}: </strong> : null}
                              {s.text}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ),
            )}
          </div>
        )}
      </Loaded>
    </div>
  );
}
