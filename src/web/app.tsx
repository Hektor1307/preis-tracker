import { useEffect, useState } from 'preact/hooks';
import { api, setUnauthorizedHandler } from './api';
import { navigate, onLinkClick, usePath } from './router';
import { Loading } from './components/ui';
import { Dashboard } from './pages/dashboard';
import { Products } from './pages/products';
import { ProductForm } from './pages/product-form';
import { ProductDetail } from './pages/product-detail';
import { HeatmapPage } from './pages/heatmap';
import { Deals } from './pages/deals';
import { Notifications } from './pages/notifications';
import { Archive } from './pages/archive';
import { SettingsPage } from './pages/settings';
import { useOverview } from './data';

const NAV: [string, string, string][] = [
  ['/', 'Dashboard', '◧'],
  ['/produkte', 'Produkte', '☰'],
  ['/heatmap', 'Preis-Heatmap', '▦'],
  ['/angebote', 'Aktuelle Angebote', '€'],
  ['/benachrichtigungen', 'Benachrichtigungen', '🔔'],
  ['/archiv', 'Archiv', '▤'],
  ['/einstellungen', 'Einstellungen', '⚙︎'],
];
const MOBILE_NAV: [string, string, string][] = [
  ['/', 'Übersicht', '◧'], ['/heatmap', 'Heatmap', '▦'], ['/produkte', 'Produkte', '☰'], ['/benachrichtigungen', 'Mitteilungen', '🔔'], ['/einstellungen', 'Mehr', '⚙︎'],
];

function applyTheme(theme: string | undefined) {
  const t = theme === 'hell' || theme === 'dunkel' ? theme : '';
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div class="login">
      <form class="card" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError('');
        try { await api('/api/login', { method: 'POST', body: { password: pw } }); onDone(); } catch (er) { setError((er as Error).message); } finally { setBusy(false); }
      }}>
        <div class="row" style="margin-bottom:14px"><img src="/icons/icon-192.png" alt="" width="40" height="40" style="border-radius:10px" /><div><h2 style="margin:0">Preis-Tracker</h2><div class="small muted">Private Preisbeobachtung</div></div></div>
        <div class="field"><label for="pw">Passwort</label><input id="pw" type="password" autocomplete="current-password" value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} required /></div>
        {error && <div class="alert bad">{error}</div>}
        <button class="primary" style="width:100%;justify-content:center" disabled={busy}>{busy ? 'Anmelden …' : 'Anmelden'}</button>
      </form>
    </div>
  );
}

function Shell() {
  const path = usePath();
  const { data } = useOverview();
  const unread = data?.unread_notifications ?? 0;
  useEffect(() => { api('/api/settings').then((s) => applyTheme(s.theme)).catch(() => undefined); }, []);
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href) || (href === '/produkte' && path.startsWith('/produkt/')));
  let page;
  let m: RegExpExecArray | null;
  if (path === '/') page = <Dashboard />;
  else if (path === '/produkte') page = <Products />;
  else if (path === '/produkte/neu') page = <ProductForm />;
  else if ((m = /^\/produkt\/([\w-]+)\/bearbeiten$/.exec(path))) page = <ProductForm id={m[1]} />;
  else if ((m = /^\/produkt\/([\w-]+)$/.exec(path))) page = <ProductDetail id={m[1]} />;
  else if (path === '/heatmap') page = <HeatmapPage />;
  else if (path === '/angebote') page = <Deals />;
  else if (path === '/benachrichtigungen') page = <Notifications />;
  else if (path === '/archiv') page = <Archive />;
  else if (path === '/einstellungen') page = <SettingsPage />;
  else page = <div class="empty-state"><h2>Seite nicht gefunden</h2><a href="/">Zum Dashboard</a></div>;
  return (
    <div class="app" onClick={onLinkClick as any}>
      <aside class="sidebar">
        <div class="brand"><img src="/icons/icon-192.png" alt="" /> Preis-Tracker</div>
        <nav class="nav" aria-label="Hauptnavigation">
          {NAV.map(([href, label, ico]) => (
            <a href={href} class={active(href) ? 'active' : ''} aria-current={active(href) ? 'page' : undefined}><span aria-hidden="true">{ico}</span>{label}{href === '/benachrichtigungen' && unread > 0 && <span class="badge bad">{unread}</span>}</a>
          ))}
        </nav>
        <span class="spacer" />
        <a class="btn primary" href="/produkte/neu" style="justify-content:center">＋ Produkt hinzufügen</a>
      </aside>
      <main class="main">{page}</main>
      <nav class="mobile-nav" aria-label="Navigation">
        {MOBILE_NAV.map(([href, label, ico]) => (
          <a href={href} class={active(href) ? 'active' : ''}><span class="ico" aria-hidden="true">{ico}</span>{label}{href === '/benachrichtigungen' && unread > 0 && <span class="dot" aria-label={`${unread} ungelesen`} />}</a>
        ))}
      </nav>
    </div>
  );
}

export function App() {
  const [auth, setAuth] = useState<'unknown' | 'yes' | 'no' | 'unconfigured'>('unknown');
  useEffect(() => {
    setUnauthorizedHandler(() => setAuth('no'));
    api<{ authenticated: boolean; configured: boolean }>('/api/session')
      .then((s) => setAuth(!s.configured ? 'unconfigured' : s.authenticated ? 'yes' : 'no'))
      .catch(() => setAuth('no'));
  }, []);
  if (auth === 'unknown') return <Loading />;
  if (auth === 'unconfigured') return <div class="login"><div class="card"><h2>Noch nicht eingerichtet</h2><p class="muted">Das Passwort ist noch nicht hinterlegt. Bitte führen Sie den Schritt „Einrichtung“ aus der Anleitung DEPLOYMENT.md aus.</p></div></div>;
  if (auth === 'no') return <Login onDone={() => { setAuth('yes'); navigate(location.pathname, true); }} />;
  return <Shell />;
}
