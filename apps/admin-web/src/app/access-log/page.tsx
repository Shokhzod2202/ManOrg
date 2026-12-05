'use client';
import Link from 'next/link';
import { Loaded, PageHead } from '../../components/ui';
import { get } from '../../lib/api';
import { useLoad } from '../../lib/use-load';

interface Entry {
  id: string;
  action: string;
  createdAt: string;
  admin: { id: string; name: string };
  targetOrg: { id: string; name: string } | null;
  targetUser: { id: string; name: string } | null;
}

/** Who opened what. Organizations can be shown this later (design section 10, privacy notes). */
export default function AccessLog() {
  const state = useLoad(() =>
    get<{ items: Entry[] }>('/platform-admin/access-log?limit=100', { org: null }),
  );
  return (
    <div className="stack">
      <PageHead
        title="Access log"
        sub="Every organization or account a system admin opened or changed."
      />
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="Nothing yet.">
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>What</th>
                  <th>On</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((e) => (
                  <tr key={e.id}>
                    <td className="small">
                      {new Date(e.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Seoul' })}
                    </td>
                    <td>{e.admin.name}</td>
                    <td>
                      <code>{e.action}</code>
                    </td>
                    <td>
                      {e.targetOrg ? (
                        <Link href={`/organizations?id=${e.targetOrg.id}`}>{e.targetOrg.name}</Link>
                      ) : null}
                      {e.targetUser ? (
                        <Link href={`/users?id=${e.targetUser.id}`}>{e.targetUser.name}</Link>
                      ) : null}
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
