// Seitenabruf über Google Chrome auf dem Mac (Mac-Modus).
// Chrome wird mit einem eigenen, separaten Profil ganz normal geöffnet und lädt die Produktseiten
// so, wie ein Besucher sie sieht. Es gibt KEINE Tarnung: kein gefälschter Browser-Fingerabdruck,
// keine CAPTCHA-Lösung, keine Proxys. Erkennt ein Shop eine Sperrseite, wird das als „blockiert“ gemeldet.
// Steuerung über das Chrome DevTools Protocol (eingebaut in Chrome) ohne zusätzliche Programme.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };
type Listener = (params: any, sessionId?: string) => void;

class Cdp {
  private ws: WebSocket;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Set<Listener>>();
  closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      } else if (msg.method) {
        for (const l of this.listeners.get(msg.method) ?? []) l(msg.params, msg.sessionId);
      }
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) p.reject(new Error('Verbindung zu Chrome getrennt'));
      this.pending.clear();
    });
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.addEventListener('open', () => resolve(new Cdp(ws)), { once: true });
      ws.addEventListener('error', () => reject(new Error('Chrome-Steuerung nicht erreichbar')), { once: true });
    });
  }

  send<T = any>(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = 30000): Promise<T> {
    if (this.closed) return Promise.reject(new Error('Verbindung zu Chrome getrennt'));
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`Chrome antwortet nicht (${method})`)); }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  on(method: string, l: Listener): () => void {
    let set = this.listeners.get(method);
    if (!set) { set = new Set(); this.listeners.set(method, set); }
    set.add(l);
    return () => set!.delete(l);
  }

  close(): void { try { this.ws.close(); } catch { /* egal */ } }
}

export interface BrowserPage { status: number; url: string; html: string; title: string; text: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function findChrome(): string | null {
  const home = process.env.HOME ?? '';
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  ].filter(Boolean) as string[];
  return candidates.find((c) => existsSync(c)) ?? null;
}

/** Beendet Chrome-Prozesse, die mit genau diesem Profilordner laufen. Liefert true, wenn welche gefunden wurden. */
export function killProfileChrome(profileDir: string): boolean {
  if (process.platform === 'win32') return false;
  let out = '';
  try { out = execFileSync('/bin/ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' }); } catch { return false; }
  const flag = `--user-data-dir=${profileDir}`;
  let found = false;
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const cmd = m[2];
    const i = cmd.indexOf(flag);
    if (i < 0) continue;
    const next = cmd.charAt(i + flag.length);
    if (next !== '' && next !== ' ') continue; // nur exakt dieser Ordner
    const pid = Number(m[1]);
    if (pid === process.pid) continue;
    try { process.kill(pid, 'SIGTERM'); found = true; } catch { /* schon beendet */ }
  }
  return found;
}

export class ChromeSession {
  private cdp: Cdp | null = null;
  private constructor() {}

  /** Öffnet Chrome im Hintergrund mit eigenem Profil (getrennt von Ihrem normalen Chrome-Profil). */
  static async launch(profileDir: string): Promise<ChromeSession> {
    const chrome = findChrome();
    if (!chrome) throw new Error('Google Chrome wurde nicht gefunden (erwartet unter /Programme/Google Chrome)');
    mkdirSync(profileDir, { recursive: true });
    const portFile = join(profileDir, 'DevToolsActivePort');
    // Ein übrig gebliebenes Prüf-Chrome (z. B. nach einem abgebrochenen Lauf) würde den Start blockieren:
    // `open -n` übergibt dann an diese Instanz und es entsteht keine neue Verbindung. Deshalb vorher beenden.
    // Betrifft nur Chrome mit genau diesem Prüfprofil, nie Ihr normales Chrome.
    if (killProfileChrome(profileDir)) await sleep(1500);
    rmSync(portFile, { force: true });
    const args = [
      `--user-data-dir=${profileDir}`,
      '--remote-debugging-port=0',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
      '--window-size=1200,900',
      ...(process.env.PT_CHROME_EXTRA ? process.env.PT_CHROME_EXTRA.split(' ') : []), // nur für Tests
      'about:blank',
    ];
    const appBundle = chrome.replace(/\/Contents\/MacOS\/.*$/, '');
    if (process.platform === 'darwin' && appBundle.endsWith('.app')) {
      // -g: im Hintergrund öffnen, ohne Ihr aktuelles Fenster zu verdecken; -n: eigene Instanz für das Prüfprofil
      spawn('/usr/bin/open', ['-g', '-n', '-a', appBundle, '--args', ...args], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn(chrome, args, { stdio: 'ignore', detached: true }).unref();
    }
    let wsUrl: string | null = null;
    for (let i = 0; i < 60 && !wsUrl; i++) {
      await sleep(500);
      if (existsSync(portFile)) {
        const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
        if (port && path) wsUrl = `ws://127.0.0.1:${port}${path}`;
      }
    }
    if (!wsUrl) {
      killProfileChrome(profileDir);
      throw new Error('Chrome konnte nicht gestartet werden (keine Rückmeldung nach 30 Sekunden)');
    }
    const s = new ChromeSession();
    s.cdp = await Cdp.connect(wsUrl);
    // Fenster minimieren, damit es bei der Arbeit nicht stört (die Seiten laden trotzdem normal)
    try {
      const targets = await s.cdp.send<{ targetInfos: { targetId: string; type: string }[] }>('Target.getTargets');
      const page = targets.targetInfos.find((t) => t.type === 'page');
      if (page) {
        const w = await s.cdp.send<{ windowId: number }>('Browser.getWindowForTarget', { targetId: page.targetId });
        await s.cdp.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'minimized' } });
      }
    } catch { /* nicht wichtig */ }
    return s;
  }

  /** Lädt eine Seite in einem neuen Tab und liefert das HTML nach dem Laden. */
  async load(url: string, timeoutMs = 35000): Promise<BrowserPage> {
    const cdp = this.cdp;
    if (!cdp || cdp.closed) throw new Error('Chrome ist nicht mehr geöffnet');
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', background: true });
    const off: (() => void)[] = [];
    try {
      const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
      let status = 0;
      let mainFrame: string | null = null;
      let loaded = false;
      off.push(cdp.on('Network.responseReceived', (p, sid) => {
        if (sid !== sessionId || p.type !== 'Document') return;
        if (mainFrame && p.frameId !== mainFrame) return;
        status = p.response?.status ?? status;
      }));
      off.push(cdp.on('Page.loadEventFired', (_p, sid) => { if (sid === sessionId) loaded = true; }));
      await cdp.send('Page.enable', {}, sessionId);
      await cdp.send('Network.enable', {}, sessionId);
      const nav = await cdp.send<{ frameId: string; errorText?: string }>('Page.navigate', { url }, sessionId, timeoutMs);
      mainFrame = nav.frameId;
      if (nav.errorText) throw new Error(`Seite konnte nicht geladen werden (${nav.errorText})`);
      const start = Date.now();
      while (!loaded && Date.now() - start < timeoutMs) await sleep(250);
      // Kurz warten, damit nachgeladene Produktdaten (JavaScript) erscheinen
      await sleep(loaded ? 2500 : 500);
      const r = await cdp.send<{ result: { value?: { html: string; url: string; title: string; text: string } } }>('Runtime.evaluate', {
        expression: '({ html: document.documentElement ? document.documentElement.outerHTML : "", url: location.href, title: document.title || "", text: document.body ? document.body.innerText.trim().slice(0, 200) : "" })',
        returnByValue: true,
      }, sessionId, 15000);
      const v = r.result.value ?? { html: '', url, title: '', text: '' };
      if (!loaded && v.html.length < 2000) throw new Error(`keine Antwort innerhalb von ${Math.round(timeoutMs / 1000)} Sekunden`);
      return { status: status || 200, url: v.url || url, html: v.html, title: v.title, text: v.text };
    } finally {
      for (const o of off) o();
      await cdp.send('Target.closeTarget', { targetId }).catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    if (!this.cdp) return;
    try { await this.cdp.send('Browser.close', {}, undefined, 5000); } catch { /* bereits zu */ }
    this.cdp.close();
    this.cdp = null;
  }
}
