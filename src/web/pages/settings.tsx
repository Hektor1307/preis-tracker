import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { invalidateOverview } from '../data';
import { Dialog, ErrorBox, Loading, Seg, TrustBadge } from '../components/ui';
import { dateTime, euro, relTime, trustLabel } from '../format';
import { download, fetchBackup, importBackup, toCsv, toXlsx, type Backup } from '../export';
import { CONDITION_LABELS, type Condition } from '../../shared/types';
import { parseAmountToMinor } from '../../shared/money';
import { RunBadge, RunStatus } from './dashboard';

const ALLOWED_CHOICES: Condition[] = ['neu', 'neu_reduziert', 'outlet', 'bware'];
const TRIGGERS: Record<string, string> = { mac_taeglich: 'Täglich (Mac)', zeitplan: 'Zeitplan', zeitplan_github: 'Zeitplan (Reserve)', nachholen: 'Nachholung', manuell: 'Manuell (alle)', manuell_produkt: 'Manuell (ein Produkt)' };
const PROVIDER_NAMES: Record<string, string> = { tavily: 'Tavily-Suche', exa: 'Exa-Suche', brave: 'Brave-Suche', ebay: 'eBay-Schnittstelle' };

function today() { return new Date().toISOString().slice(0, 10); }

// ---------------- Allgemein ----------------
function GeneralSettings() {
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  useEffect(() => { api('/api/settings').then(setS).catch((e) => setMsg({ kind: 'bad', text: e.message })); }, []);
  if (!s) return msg ? <div class="alert bad">{msg.text}</div> : <Loading />;
  const set = (k: string, v: unknown) => setS({ ...s, [k]: v });
  async function save(e: Event) {
    e.preventDefault();
    try {
      const r = await api('/api/settings', { method: 'PUT', body: s });
      setS(r); setMsg({ kind: 'good', text: 'Einstellungen gespeichert.' });
      const t = r.theme === 'hell' || r.theme === 'dunkel' ? r.theme : '';
      if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
      invalidateOverview();
    } catch (er) { setMsg({ kind: 'bad', text: (er as Error).message }); }
  }
  return (
    <form class="card" onSubmit={save}>
      <h2>Prüfung und Region</h2>
      <div class="fields">
        <div class="field"><label for="rm">Tägliche Prüfung</label><select id="rm" value={s.run_mode} onChange={(e) => set('run_mode', (e.target as HTMLSelectElement).value)}><option value="mac">Auf meinem Mac – einmal am Tag, sobald der Mac benutzt wird</option><option value="cloud">In der Cloud – zur festen Uhrzeit</option></select><div class="hint">{s.run_mode === 'mac' ? 'Ihr Mac lädt die Händlerseiten in Chrome. Wird der Mac an einem Tag nicht benutzt, findet an diesem Tag keine Prüfung statt (kein Nachholen).' : 'Die Prüfung läuft auf GitHub-Servern. Viele große Shops blockieren diese Abrufe.'}</div></div>
        {s.run_mode !== 'mac' && <div class="field"><label for="ct">Tägliche Prüfzeit</label><input id="ct" type="time" value={s.check_time} onInput={(e) => set('check_time', (e.target as HTMLInputElement).value)} required /><div class="hint">Ortszeit der gewählten Zeitzone. Sommer- und Winterzeit werden automatisch berücksichtigt. Die Prüfung startet bis zu einer Stunde nach dieser Uhrzeit.</div></div>}
        <div class="field"><label for="tz">Zeitzone</label><input id="tz" value={s.timezone} onInput={(e) => set('timezone', (e.target as HTMLInputElement).value)} required /><div class="hint">Standard: Europe/Berlin</div></div>
        <div class="field"><label>Währung</label><input value="Euro (EUR)" disabled /><div class="hint">Fremdwährungen werden mit dem Referenzkurs der Europäischen Zentralbank umgerechnet.</div></div>
        <div class="field"><label>Lieferland</label><input value="Deutschland" disabled /></div>
        <div class="field"><label for="plz">Postleitzahl (optional)</label><input id="plz" inputMode="numeric" pattern="\d{5}" maxLength={5} value={s.postal_code ?? ''} onInput={(e) => set('postal_code', (e.target as HTMLInputElement).value)} /><div class="hint">Nur für Händler, deren Versandkosten von der Postleitzahl abhängen. Wird nicht an Suchdienste übermittelt.</div></div>
        <div class="field"><label for="th">Erscheinungsbild</label><select id="th" value={s.theme} onChange={(e) => set('theme', (e.target as HTMLSelectElement).value)}><option value="auto">Automatisch (wie Gerät)</option><option value="hell">Hell</option><option value="dunkel">Dunkel</option></select></div>
      </div>
      <h3>Standardmäßig erlaubte Warenzustände</h3>
      <div class="row" style="gap:14px;flex-wrap:wrap">
        {ALLOWED_CHOICES.map((c) => (
          <label class="check"><input type="checkbox" checked={s.default_allowed_conditions.includes(c)} onChange={(e) => set('default_allowed_conditions', (e.target as HTMLInputElement).checked ? [...s.default_allowed_conditions, c] : s.default_allowed_conditions.filter((x: string) => x !== c))} /> {CONDITION_LABELS[c]}</label>
        ))}
      </div>
      <div class="hint">Gilt für neu angelegte Produkte. Gebrauchte, defekte, private oder unklar beschaffene Ware wird grundsätzlich ausgeschlossen.</div>
      <h3>Suche und Benachrichtigungen</h3>
      <div class="fields">
        <div class="field"><label for="bp">Höchstens genutzter Anteil des kostenlosen Suchkontingents</label><input id="bp" type="number" min={10} max={100} value={s.search_budget_pct} onInput={(e) => set('search_budget_pct', Number((e.target as HTMLInputElement).value))} /><div class="hint">Prozent pro Monat. Die Suche stoppt vorher, damit nie Kosten entstehen können.</div></div>
        <div class="field"><label for="mc">Neue Kandidaten je Produkt und Tag</label><input id="mc" type="number" min={0} max={10} value={s.max_new_candidates} onInput={(e) => set('max_new_candidates', Number((e.target as HTMLInputElement).value))} /><div class="hint">Wie viele neu gefundene Händlerseiten täglich zusätzlich zu den bekannten geprüft werden.</div></div>
      </div>
      <label class="check"><input type="checkbox" checked={s.notifications_enabled} onChange={(e) => set('notifications_enabled', (e.target as HTMLInputElement).checked)} /> Benachrichtigungen bei neuen Tiefstpreisen senden (Hauptschalter)</label>
      {msg && <div class={`alert ${msg.kind}`} style="margin-top:12px">{msg.text}</div>}
      <div class="row" style="margin-top:14px"><button class="primary">Speichern</button></div>
    </form>
  );
}

// ---------------- Mac verbinden ----------------
function MacSettings() {
  const [status, setStatus] = useState<any>(null);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/status').then(setStatus).catch(() => undefined); }, []);
  const cmd = `curl -fsSL ${location.origin}/mac/installieren.sh | bash`;
  async function makeKey() {
    if (status?.mac?.key_created && !confirm('Es gibt bereits einen Mac-Schlüssel. Ein neuer Schlüssel macht den alten ungültig. Fortfahren?')) return;
    setBusy(true);
    try {
      const r = await api('/api/mac/schluessel', { method: 'POST' });
      download('preis-tracker-mac.json', JSON.stringify(r, null, 2), 'application/json');
      setMsg({ kind: 'good', text: 'Die Datei „preis-tracker-mac.json“ liegt jetzt in Ihrem Ordner „Downloads“. Bitte nicht weitergeben.' });
      setStatus({ ...status, mac: { ...(status?.mac ?? {}), key_created: new Date().toISOString() } });
    } catch (e) { setMsg({ kind: 'bad', text: (e as Error).message }); } finally { setBusy(false); }
  }
  const seen = status?.mac?.last_seen;
  return (
    <div class="card">
      <h2>Prüfung auf dem Mac</h2>
      <p class="small">Viele Shops blockieren Abrufe aus Rechenzentren, zeigen ihre Seiten aber ganz normal in Chrome auf Ihrem Mac an. Ist Ihr Mac verbunden, lädt er die Händlerseiten einmal am Tag in Chrome (eigenes Profil, minimiertes Fenster) – sobald Sie den Mac benutzen. An Tagen ohne Mac-Nutzung gibt es keine Prüfung.</p>
      <dl class="kv">
        <dt>Mac zuletzt gemeldet</dt><dd>{seen ? relTime(seen) : 'noch nie'}</dd>
        <dt>Mac-Schlüssel</dt><dd>{status?.mac?.key_created ? `erstellt ${dateTime(status.mac.key_created)}` : 'noch keiner'}</dd>
      </dl>
      <h3>Einrichtung (einmalig, auf dem Mac)</h3>
      <ol class="small">
        <li>Auf dem Mac hier klicken: <button class="small" type="button" disabled={busy} onClick={makeKey}>Mac-Schlüssel herunterladen</button></li>
        <li>Das Programm „Terminal“ öffnen, diese Zeile einfügen und Eingabetaste drücken:<pre class="tiny" style="white-space:pre-wrap;user-select:all">{cmd}</pre></li>
      </ol>
      {msg && <div class={`alert ${msg.kind}`}>{msg.text}</div>}
    </div>
  );
}

// ---------------- Push ----------------
function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function guessDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  return 'Gerät';
}

function PushSettings() {
  const [devices, setDevices] = useState<any[] | null>(null);
  const [vapid, setVapid] = useState<string | null | undefined>(undefined);
  const [here, setHere] = useState<PushSubscription | null>(null);
  const [name, setName] = useState(guessDeviceName());
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIos = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  async function load() {
    api('/api/push/devices').then(setDevices).catch(() => setDevices([]));
    api('/api/push/vapid').then((r) => setVapid(r.publicKey)).catch(() => setVapid(null));
    if (supported) { const reg = await navigator.serviceWorker.getRegistration(); setHere((await reg?.pushManager.getSubscription()) ?? null); }
  }
  useEffect(() => { load(); }, []);

  async function enable() {
    // Muss direkt durch einen Fingertipp ausgelöst werden (Vorgabe von Safari/iOS)
    setBusy(true); setMsg(null);
    try {
      if (!vapid) throw new Error('Push ist auf dem Server noch nicht eingerichtet (VAPID-Schlüssel fehlen). Siehe DEPLOYMENT.md.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Mitteilungen wurden abgelehnt. Bitte in den Systemeinstellungen für diese App erlauben.' : 'Mitteilungen wurden nicht erlaubt.');
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(vapid) }));
      const j = sub.toJSON();
      await api('/api/push/subscribe', { method: 'POST', body: { endpoint: j.endpoint, keys: j.keys, device_name: name } });
      setMsg({ kind: 'good', text: 'Dieses Gerät erhält jetzt Benachrichtigungen. Senden Sie zur Kontrolle eine Testbenachrichtigung.' });
      await load();
    } catch (e) { setMsg({ kind: 'bad', text: (e as Error).message }); } finally { setBusy(false); }
  }
  async function disableHere() {
    if (!here) return;
    const d = devices?.find((x) => here.endpoint.startsWith(x.endpoint_hint));
    await here.unsubscribe().catch(() => undefined);
    if (d) await api(`/api/push/devices/${d.id}`, { method: 'DELETE' });
    setMsg({ kind: '', text: 'Benachrichtigungen auf diesem Gerät deaktiviert.' });
    await load();
  }
  async function test() {
    setBusy(true);
    try { const r = await api('/api/push/test', { method: 'POST' }); setMsg({ kind: r.delivered ? 'good' : 'warn', text: r.delivered ? `Testbenachrichtigung an ${r.delivered} Gerät(e) gesendet.` : 'Die Testbenachrichtigung konnte an kein Gerät zugestellt werden. Sie steht in der Mitteilungszentrale.' }); await load(); } catch (e) { setMsg({ kind: 'bad', text: (e as Error).message }); } finally { setBusy(false); }
  }
  return (
    <div class="card" id="push">
      <h2>Push-Benachrichtigungen</h2>
      {!supported && isIos && !standalone && <div class="alert warn">Auf iPhone und iPad funktionieren Mitteilungen nur, wenn die App zum Home-Bildschirm hinzugefügt wurde: In Safari auf <strong>Teilen</strong> tippen → <strong>Zum Home-Bildschirm</strong> → die App dann vom Home-Bildschirm aus öffnen und hier erneut aktivieren.</div>}
      {!supported && !(isIos && !standalone) && <div class="alert warn">Dieser Browser unterstützt keine Web-Push-Mitteilungen.</div>}
      {vapid === null && <div class="alert warn">Push ist auf dem Server noch nicht eingerichtet (VAPID-Schlüssel fehlen).</div>}
      {supported && (
        <div>
          <p class="small">Dieses Gerät: {here ? <strong>registriert</strong> : 'nicht registriert'}{typeof Notification !== 'undefined' ? ` · Berechtigung: ${Notification.permission === 'granted' ? 'erteilt' : Notification.permission === 'denied' ? 'abgelehnt' : 'noch nicht gefragt'}` : ''}</p>
          <div class="row" style="gap:8px">
            {!here && <><input aria-label="Gerätename" value={name} maxLength={60} onInput={(e) => setName((e.target as HTMLInputElement).value)} style="max-width:180px" /><button class="primary" disabled={busy} onClick={enable}>Auf diesem Gerät aktivieren</button></>}
            {here && <button onClick={disableHere}>Auf diesem Gerät deaktivieren</button>}
            <button disabled={busy || !devices?.length} onClick={test}>Testbenachrichtigung senden</button>
          </div>
        </div>
      )}
      {msg && <div class={`alert ${msg.kind}`} style="margin-top:10px">{msg.text}</div>}
      <h3>Registrierte Geräte</h3>
      {devices === null ? <Loading /> : devices.length === 0 ? <div class="muted small">Noch keine Geräte registriert.</div> : devices.map((d) => (
        <div class="list-item" style="padding-left:0;padding-right:0">
          <div style="flex:1"><strong>{d.device_name}</strong><div class="tiny">registriert {dateTime(d.created_at)} · zuletzt zugestellt {d.last_success_at ? dateTime(d.last_success_at) : 'noch nie'}{d.last_error ? ` · letzter Fehler: ${d.last_error}` : ''}</div></div>
          <button class="small danger" onClick={async () => { await api(`/api/push/devices/${d.id}`, { method: 'DELETE' }); load(); }}>Entfernen</button>
        </div>
      ))}
      <p class="tiny" style="margin-top:10px">Mac: Safari oder Chrome genügen; bei Safari kann die App zusätzlich über Ablage → Zum Dock hinzufügen installiert werden. iPhone/iPad: ab iOS/iPadOS 16.4, nur aus der Home-Bildschirm-App. Benachrichtigungen pro Produkt lassen sich in der Produktbearbeitung abschalten.</p>
    </div>
  );
}

// ---------------- Händler ----------------
function MerchantEditor({ m, onClose, onSaved }: { m: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    domain: m.domain ?? '', name: m.name ?? '', country: m.country ?? '', manual_override: m.manual_override ?? '', list_status: m.list_status ?? 'none', ships_to_de: m.ships_to_de ?? 'unbekannt',
    duties_included: !!m.duties_included, flat: m.shipping_rule ? (m.shipping_rule.flat_cents / 100).toFixed(2).replace('.', ',') : '', free: m.shipping_rule?.free_from_cents != null ? (m.shipping_rule.free_from_cents / 100).toFixed(2).replace('.', ',') : '',
  });
  const [error, setError] = useState('');
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });
  async function save(e: Event) {
    e.preventDefault(); setError('');
    try {
      const domain = f.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new Error('Bitte eine gültige Domain angeben, z. B. beispielshop.de');
      let rule = null;
      if (f.flat.trim()) {
        const flat = parseAmountToMinor(f.flat, 'EUR'); const free = f.free.trim() ? parseAmountToMinor(f.free, 'EUR') : null;
        if (flat === null || (f.free.trim() && free === null)) throw new Error('Versandkosten bitte als Betrag angeben, z. B. 4,95');
        rule = { flat_cents: flat, free_from_cents: free };
      }
      await api(`/api/merchants/${encodeURIComponent(domain)}`, { method: 'PUT', body: { name: f.name || undefined, country: f.country.toUpperCase() || undefined, manual_override: f.manual_override || null, list_status: f.list_status, ships_to_de: f.ships_to_de, duties_included: f.duties_included, shipping_rule: rule } });
      onSaved();
    } catch (er) { setError((er as Error).message); }
  }
  return (
    <Dialog title={m.domain ? `Händler: ${m.domain}` : 'Händler hinzufügen'} onClose={onClose}>
      <form onSubmit={save}>
        {!m.domain && <div class="field"><label for="md">Domain</label><input id="md" value={f.domain} onInput={(e) => set('domain', (e.target as HTMLInputElement).value)} required placeholder="beispielshop.de" /></div>}
        <div class="fields">
          <div class="field"><label for="mn">Name</label><input id="mn" value={f.name} onInput={(e) => set('name', (e.target as HTMLInputElement).value)} /></div>
          <div class="field"><label for="mco">Sitzland (ISO-Code)</label><input id="mco" maxLength={2} value={f.country} onInput={(e) => set('country', (e.target as HTMLInputElement).value)} placeholder="DE" /></div>
          <div class="field"><label for="ml">Liste</label><select id="ml" value={f.list_status} onChange={(e) => set('list_status', (e.target as HTMLSelectElement).value)}><option value="none">Automatisch bewerten</option><option value="allow">Erlaubt (Positivliste)</option><option value="block">Gesperrt (Negativliste)</option></select></div>
          <div class="field"><label for="mo">Manuelle Einstufung</label><select id="mo" value={f.manual_override} onChange={(e) => set('manual_override', (e.target as HTMLSelectElement).value)}><option value="">Keine (automatisch)</option>{['vertrauenswuerdig', 'wahrscheinlich', 'nicht_pruefbar', 'verdaechtig'].map((t) => <option value={t}>{trustLabel(t)}</option>)}</select></div>
          <div class="field"><label for="ms">Liefert nach Deutschland</label><select id="ms" value={f.ships_to_de} onChange={(e) => set('ships_to_de', (e.target as HTMLSelectElement).value)}><option value="unbekannt">Unbekannt</option><option value="ja">Ja</option><option value="nein">Nein</option></select></div>
          <div class="field"><label for="mf">Versandkosten nach DE (€)</label><input id="mf" inputMode="decimal" value={f.flat} onInput={(e) => set('flat', (e.target as HTMLInputElement).value)} placeholder="z. B. 4,95" /></div>
          <div class="field"><label for="mfr">Versandkostenfrei ab (€)</label><input id="mfr" inputMode="decimal" value={f.free} onInput={(e) => set('free', (e.target as HTMLInputElement).value)} placeholder="leer = nie" /></div>
        </div>
        <label class="check"><input type="checkbox" checked={f.duties_included} onChange={(e) => set('duties_included', (e.target as HTMLInputElement).checked)} /> Händler liefert verzollt (Einfuhrumsatzsteuer und Zoll im Preis enthalten, „DDP“)</label>
        <div class="hint">Nur ankreuzen, wenn der Händler dies auf seiner Website ausdrücklich zusagt. Andernfalls gelten Angebote von außerhalb der EU als unvollständig.</div>
        {error && <div class="alert bad">{error}</div>}
        <div class="row" style="margin-top:12px"><button class="primary">Speichern</button><button type="button" onClick={onClose}>Abbrechen</button></div>
      </form>
    </Dialog>
  );
}

function MerchantSettings() {
  const [list, setList] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const load = () => api('/api/merchants').then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const shown = (list ?? []).filter((m) => !q || `${m.domain} ${m.name ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div class="card">
      <div class="row"><h2 style="margin:0">Händler</h2><span class="spacer" /><button class="small" onClick={() => setEdit({})}>＋ Händler eintragen</button></div>
      <p class="small muted">Händler werden bei jeder Prüfung automatisch anhand öffentlich prüfbarer Merkmale eingestuft (Impressum, Kontakt, Rückgabe, Domainalter u. a.). Die Einstufung ist eine Einschätzung, keine Garantie. Hier können Sie Händler erlauben, sperren, manuell einstufen und Versandregeln hinterlegen.</p>
      <input type="search" placeholder="Händler suchen" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} style="margin-bottom:8px;max-width:280px" />
      {list === null ? <Loading /> : shown.length === 0 ? <div class="muted small">Noch keine Händler bekannt. Sie werden bei der ersten Prüfung automatisch erfasst.</div> : (
        <div class="table-wrap"><table>
          <thead><tr><th>Händler</th><th>Einstufung</th><th>Liste</th><th>Lieferung DE</th><th>Versand</th><th>Geprüft</th><th /></tr></thead>
          <tbody>{shown.map((m) => (
            <tr>
              <td><strong>{m.name ?? m.domain}</strong><div class="tiny">{m.domain}{m.country ? ` · ${m.country}` : ''}{m.duties_included ? ' · verzollt' : ''}</div></td>
              <td><TrustBadge level={m.manual_override ?? m.trust_level} />{m.manual_override && <div class="tiny">manuell</div>}{m.trust_score != null && !m.manual_override && <div class="tiny">{m.trust_score} Punkte</div>}
                {m.trust_reasons?.length > 0 && <details><summary class="tiny">Gründe</summary><ul class="reasons">{m.trust_reasons.map((r: any) => <li>{r.points > 0 ? '+' : ''}{r.points}: {r.text}</li>)}</ul></details>}</td>
              <td>{m.list_status === 'allow' ? <span class="badge good">Erlaubt</span> : m.list_status === 'block' ? <span class="badge bad">Gesperrt</span> : '–'}</td>
              <td>{m.ships_to_de === 'ja' ? 'Ja' : m.ships_to_de === 'nein' ? 'Nein' : 'Unbekannt'}</td>
              <td class="num">{m.shipping_rule ? `${euro(m.shipping_rule.flat_cents)}${m.shipping_rule.free_from_cents != null ? `, frei ab ${euro(m.shipping_rule.free_from_cents)}` : ''}` : '–'}</td>
              <td class="tiny">{m.checked_at ? dateTime(m.checked_at) : '–'}</td>
              <td><button class="small" onClick={() => setEdit(m)}>Bearbeiten</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && <MerchantEditor m={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </div>
  );
}

// ---------------- Export / Import ----------------
function DataSettings() {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: string; text: string } | null>(null);
  async function run(kind: 'csv' | 'xlsx' | 'json') {
    setBusy('Daten werden geladen …'); setMsg(null);
    try {
      const b = await fetchBackup((t) => setBusy(`Lade ${t} …`));
      if (kind === 'json') download(`preis-tracker-sicherung-${today()}.json`, JSON.stringify(b), 'application/json');
      if (kind === 'csv') download(`preis-tracker-preise-${today()}.csv`, toCsv(b), 'text/csv;charset=utf-8');
      if (kind === 'xlsx') { setBusy('Excel-Datei wird erstellt …'); download(`preis-tracker-${today()}.xlsx`, await toXlsx(b), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }
      setMsg({ kind: 'good', text: 'Export erstellt.' });
    } catch (e) { setMsg({ kind: 'bad', text: (e as Error).message }); } finally { setBusy(null); }
  }
  async function onImport(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    try {
      const b = JSON.parse(await file.text()) as Backup;
      const n = b?.tables?.daily_prices?.length ?? 0; const p = b?.tables?.products?.length ?? 0;
      if (!confirm(`Datensicherung vom ${dateTime(b.exported_at)} mit ${p} Produkten und ${n} Tagespreisen einspielen?\n\nAlle derzeit gespeicherten Produkte und Preise werden dabei ERSETZT. Erstellen Sie vorher eine aktuelle Sicherung.`)) return;
      setBusy('Sicherung wird eingespielt …');
      await importBackup(b, (t) => setBusy(`Spiele ${t} ein …`));
      invalidateOverview();
      setMsg({ kind: 'good', text: 'Datensicherung eingespielt.' });
    } catch (er) { setMsg({ kind: 'bad', text: `Import fehlgeschlagen: ${(er as Error).message}` }); } finally { setBusy(null); }
  }
  return (
    <div class="card">
      <h2>Export und Datensicherung</h2>
      <div class="row" style="gap:8px">
        <button disabled={!!busy} onClick={() => run('xlsx')}>Excel / Numbers (XLSX)</button>
        <button disabled={!!busy} onClick={() => run('csv')}>CSV</button>
        <button disabled={!!busy} onClick={() => run('json')}>Datensicherung (JSON)</button>
        <label class="btn" style={{ opacity: busy ? 0.5 : 1 }}>Sicherung einspielen …<input type="file" accept="application/json,.json" hidden disabled={!!busy} onChange={onImport} /></label>
      </div>
      {busy && <div class="alert"><span class="spinner" /> {busy}</div>}
      {msg && <div class={`alert ${msg.kind}`}>{msg.text}</div>}
      <p class="tiny">Die XLSX-Datei enthält die farbige Heatmap (mit Links zu den Angeboten), die vollständige Preishistorie mit allen Preisbestandteilen sowie die Produktliste. Die JSON-Sicherung enthält alle Daten außer registrierten Geräten und dem Protokoll und kann hier wieder eingespielt werden.</p>
    </div>
  );
}

// ---------------- System ----------------
function SystemSettings() {
  const [status, setStatus] = useState<any>(null);
  const [log, setLog] = useState<any[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = () => { api('/api/status').then(setStatus).catch(setError); api('/api/log').then(setLog).catch(() => setLog([])); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (!status?.running) return; const t = setTimeout(load, 10000); return () => clearTimeout(t); }, [status]);
  if (error) return <ErrorBox error={error} />;
  if (!status) return <Loading />;
  async function runAll() { try { await api('/api/runs', { method: 'POST' }); load(); } catch (e) { setError(e); } }
  async function cancel(id: string) { await api(`/api/runs/${id}/cancel`, { method: 'POST' }); load(); }
  const usage = Object.fromEntries((status.usage as any[]).map((u) => [u.provider, u]));
  return (
    <div>
      <RunStatus status={status} onRun={runAll} />
      {status.running && <div class="row" style="margin:-6px 0 14px"><button class="small danger" onClick={() => cancel(status.running.id)}>Laufende Prüfung abbrechen</button></div>}
      <div class="card">
        <h2>Nutzung der kostenlosen Kontingente (aktueller Monat)</h2>
        <table><thead><tr><th>Dienst</th><th>Aufrufe</th><th>Kostenloses Limit</th><th>Selbst gesetzte Grenze</th></tr></thead>
          <tbody>{Object.entries(status.quotas as Record<string, number>).map(([k, q]) => {
            const u = usage[k]; const calls = u?.calls ?? 0;
            return <tr><td>{PROVIDER_NAMES[k] ?? k}</td><td class="num">{calls}{u?.errors ? <span class="tiny"> ({u.errors} Fehler)</span> : null}<div class="bar-track"><div class="bar-fill" style={{ width: `${Math.min(100, (calls / q) * 100)}%` }} /></div></td><td class="num">{q.toLocaleString('de-DE')}</td><td class="num">{Math.floor((q * status.budget_pct) / 100).toLocaleString('de-DE')}</td></tr>;
          })}</tbody></table>
        <p class="tiny">Nicht eingerichtete Dienste werden nicht genutzt. Bei Erreichen der Grenze wird die Suche für den Rest des Monats auf bekannte Angebote beschränkt – es entstehen keine Kosten.</p>
      </div>
      <div class="card">
        <h2>Letzte Prüfläufe</h2>
        <div class="table-wrap"><table><thead><tr><th>Angefordert</th><th>Auslöser</th><th>Status</th><th>Mit Preis</th><th>Details</th></tr></thead>
          <tbody>{(status.recent_runs as any[]).map((r) => (
            <tr><td class="tiny">{dateTime(r.requested_at)}</td><td>{TRIGGERS[r.trigger] ?? r.trigger}</td><td><RunBadge s={r.status} error={r.error} /></td><td class="num">{r.products_priced ?? 0} / {r.products_total ?? 0}{r.products_failed ? ` (${r.products_failed} Fehler)` : ''}</td>
              <td class="tiny">{r.error ?? ''}{r.github_run_url && <> <a href={r.github_run_url} target="_blank" rel="noopener noreferrer">Protokoll ↗</a></>}</td></tr>
          ))}</tbody></table></div>
      </div>
      <div class="card">
        <h2>Ereignisprotokoll</h2>
        {log === null ? <Loading /> : log.length === 0 ? <div class="muted small">Keine Einträge.</div> : (
          <div class="table-wrap" style="max-height:420px;overflow:auto"><table><tbody>{log.map((l) => (
            <tr><td class="tiny" style="white-space:nowrap">{dateTime(l.at)}</td><td><span class={`badge ${l.level === 'fehler' ? 'bad' : l.level === 'warnung' ? 'warn' : ''}`}>{l.level}</span></td><td class="tiny">{l.source}</td><td class="small">{l.message}</td></tr>
          ))}</tbody></table></div>
        )}
      </div>
    </div>
  );
}

type Tab = 'allgemein' | 'push' | 'haendler' | 'daten' | 'system';
export function SettingsPage() {
  const [tab, setTab] = useState<Tab>(location.hash === '#push' ? 'push' : 'allgemein');
  return (
    <div>
      <div class="page-head"><h1>Einstellungen</h1></div>
      <div style="margin-bottom:14px;overflow-x:auto"><Seg label="Bereich" value={tab} onChange={setTab} options={[['allgemein', 'Allgemein'], ['push', 'Mitteilungen'], ['haendler', 'Händler'], ['daten', 'Export'], ['system', 'System & Protokoll']]} /></div>
      {tab === 'allgemein' && <><GeneralSettings /><MacSettings /></>}
      {tab === 'push' && <PushSettings />}
      {tab === 'haendler' && <MerchantSettings />}
      {tab === 'daten' && <DataSettings />}
      {tab === 'system' && <SystemSettings />}
    </div>
  );
}
