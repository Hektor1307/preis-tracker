import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { invalidateOverview } from '../data';
import { ErrorBox, Loading } from '../components/ui';
import { dateTime } from '../format';

interface Notif { id: string; kind: string; product_id: string | null; title: string; body: string; url: string | null; created_at: string; read_at: string | null; delivery_log: { at: string; device: string; ok: boolean; status?: number; error?: string }[] }

export function Notifications() {
  const [list, setList] = useState<Notif[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [kind, setKind] = useState('');
  useEffect(() => {
    api<Notif[]>('/api/notifications').then(setList).catch(setError);
  }, []);
  if (error) return <ErrorBox error={error} />;
  if (!list) return <Loading />;
  const unread = list.filter((n) => !n.read_at).length;
  const shown = list.filter((n) => !kind || n.kind === kind);
  async function markRead() {
    await api('/api/notifications/read', { method: 'POST' });
    setList((l) => (l ?? []).map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    invalidateOverview();
  }
  return (
    <div>
      <div class="page-head"><div><h1>Benachrichtigungen</h1><div class="muted small">{unread} ungelesen · {list.length} insgesamt</div></div><span class="spacer" />{unread > 0 && <button onClick={markRead}>Alle als gelesen markieren</button>}</div>
      <div class="row" style="margin-bottom:12px">
        <select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)} aria-label="Art filtern">
          <option value="">Alle Arten</option><option value="tiefstpreis">Neue Tiefstpreise</option><option value="system">Systemmeldungen</option><option value="test">Tests</option>
        </select>
        <span class="spacer" /><a href="/einstellungen#push" class="small">Push-Einstellungen →</a>
      </div>
      <div class="card">
        {shown.length === 0 && <div class="empty-state">Noch keine Benachrichtigungen. Sie erhalten eine Mitteilung, sobald ein Produkt einen neuen historischen Tiefstpreis erreicht.</div>}
        {shown.map((n) => {
          const ok = n.delivery_log.filter((d) => d.ok).length;
          const failed = n.delivery_log.length - ok;
          return (
            <div class="list-item" style={{ opacity: n.read_at ? 0.75 : 1 }}>
              <div style="flex:1;min-width:0">
                <div class="row" style="gap:6px">{!n.read_at && <span class="badge info">Neu</span>}{n.url ? <a href={n.url} style="font-weight:600">{n.title}</a> : <strong>{n.title}</strong>}</div>
                <div class="small">{n.body}</div>
                <div class="tiny">{dateTime(n.created_at)} · {n.delivery_log.length === 0 ? 'nur in der App (kein Gerät registriert oder Push deaktiviert)' : `an ${ok} Gerät(e) zugestellt${failed ? `, ${failed} fehlgeschlagen` : ''}`}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
