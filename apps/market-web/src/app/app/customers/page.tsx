'use client';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post, put } from '../../../lib/api';
import { useAction, useLoad } from '../../../lib/use-load';

interface Customer {
  linkId: string;
  status: 'pending' | 'approved';
  organization: { id: string; name: string; typeLabel: string };
  tier: { id: string; name: string; discountPercent: number } | null;
}
interface Tier {
  id: string;
  name: string;
  discountPercent: number;
  archived: boolean;
}

/** The stores that buy from this distributor, their requests, and the tier each one is on. */
export default function Customers() {
  const state = useLoad(() =>
    Promise.all([
      get<{ items: Customer[] }>('/market/customers'),
      get<{ items: Tier[] }>('/market/price-tiers'),
    ]),
  );
  const act = useAction();
  return (
    <div className="stack">
      <PageHead
        title="Stores"
        sub="Stores ask to buy from you; approve them and choose their price tier."
      />
      <ErrorNote error={act.error} />
      <Loaded
        state={state}
        isEmpty={([c]) => !c.items.length}
        empty="No stores yet. Stores find you in the directory once your profile is listed (Settings)."
      >
        {([c, t]) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Store</th>
                  <th>Status</th>
                  <th>Price tier</th>
                </tr>
              </thead>
              <tbody>
                {c.items.map((x) => (
                  <tr key={x.linkId}>
                    <td>{x.organization.name}</td>
                    <td>
                      {x.status === 'pending' ? (
                        <div className="row">
                          <span className="pill warn">Asked to join</span>
                          <button
                            className="ghost"
                            onClick={() =>
                              void act
                                .run(() => post(`/applications/${x.linkId}/approve`))
                                .then(() => state.reload())
                            }
                          >
                            Approve
                          </button>
                          <button
                            className="link"
                            onClick={() =>
                              void act
                                .run(() => post(`/applications/${x.linkId}/reject`))
                                .then(() => state.reload())
                            }
                          >
                            Decline
                          </button>
                        </div>
                      ) : (
                        <span className="pill">Buying</span>
                      )}
                    </td>
                    <td>
                      <select
                        value={x.tier?.id ?? ''}
                        disabled={x.status !== 'approved'}
                        onChange={(e) =>
                          void act
                            .run(() =>
                              put(`/market/customers/${x.linkId}/tier`, {
                                tierId: e.target.value || null,
                              }),
                            )
                            .then(() => state.reload())
                        }
                      >
                        <option value="">Base price</option>
                        {t.items
                          .filter((tier) => !tier.archived || tier.id === x.tier?.id)
                          .map((tier) => (
                            <option key={tier.id} value={tier.id}>
                              {tier.name} (−{tier.discountPercent}%)
                            </option>
                          ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
    </div>
  );
}
