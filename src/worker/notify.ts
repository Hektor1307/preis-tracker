import type { Env } from './env';
import { logEvent } from './db';
import { sendPush } from './push';
import { nowIso, uid } from './util';

export interface NewNotification {
  kind: 'tiefstpreis' | 'test' | 'system';
  product_id: string | null;
  variant_id: string | null;
  dedupe_key: string;
  title: string;
  body: string;
  url: string;
  data: Record<string, unknown>;
}

/**
 * Speichert die Benachrichtigung (einmalig dank UNIQUE dedupe_key) und versendet sie an alle Geräte.
 * Gibt die Anzahl erfolgreich zugestellter Push-Nachrichten zurück.
 */
/** Legt eine Mitteilung an (höchstens einmal je dedupe_key) und stellt sie per Push zu. */
export async function sendNotification(env: Env, n: NewNotification, appOrigin?: string): Promise<{ created: boolean; delivered: number }> {
  const id = uid('ntf_');
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO notifications (id, kind, product_id, variant_id, dedupe_key, title, body, url, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, n.kind, n.product_id, n.variant_id, n.dedupe_key, n.title, n.body, n.url, JSON.stringify(n.data), nowIso()).run();
  if (!ins.meta.changes) return { created: false, delivered: 0 }; // bereits vorhanden (z. B. Wiederholungsversuch)
  return { created: true, delivered: await deliver(env, id, n, appOrigin) };
}

export async function deliver(env: Env, id: string, n: { title: string; body: string; url: string; kind: string }, appOrigin?: string): Promise<number> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    await env.DB.prepare('UPDATE notifications SET delivery_log = ? WHERE id = ?').bind(JSON.stringify([{ at: nowIso(), error: 'VAPID-Schlüssel fehlen' }]), id).run();
    return 0;
  }
  const subs = await env.DB.prepare('SELECT * FROM push_subscriptions').all<{ id: string; endpoint: string; p256dh: string; auth: string; device_name: string; fail_count: number }>();
  const origin = appOrigin ?? 'https://localhost';
  const keys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || origin };
  const log: { at: string; device: string; ok: boolean; status?: number; error?: string }[] = [];
  let delivered = 0;
  for (const s of subs.results ?? []) {
    try {
      const r = await sendPush(s, { title: n.title, body: n.body, url: n.url, tag: n.kind === 'test' ? 'test' : id, appOrigin: origin }, keys);
      log.push({ at: nowIso(), device: s.device_name, ok: r.ok, status: r.status, error: r.ok ? undefined : r.detail });
      if (r.ok) {
        delivered++;
        await env.DB.prepare('UPDATE push_subscriptions SET last_success_at = ?, fail_count = 0, last_error = NULL WHERE id = ?').bind(nowIso(), s.id).run();
      } else if (r.gone) {
        await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(s.id).run();
        await logEvent(env, 'warnung', 'push', `Gerät „${s.device_name}“ ist nicht mehr registriert und wurde entfernt`);
      } else {
        await env.DB.prepare('UPDATE push_subscriptions SET fail_count = fail_count + 1, last_error = ? WHERE id = ?').bind(`HTTP ${r.status} ${r.detail}`.slice(0, 300), s.id).run();
      }
    } catch (e) {
      log.push({ at: nowIso(), device: s.device_name, ok: false, error: String(e).slice(0, 200) });
    }
  }
  await env.DB.prepare('UPDATE notifications SET delivered = ?, delivery_log = ? WHERE id = ?').bind(delivered, JSON.stringify(log), id).run();
  return delivered;
}
