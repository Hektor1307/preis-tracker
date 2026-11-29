import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { safeHref } from '../../shared/urlsafety';
import { condLabel, statusLabel, trustLabel } from '../format';

export function Badge({ kind, children, title }: { kind?: 'good' | 'warn' | 'bad' | 'info'; children: ComponentChildren; title?: string }) {
  return <span class={`badge ${kind ?? ''}`} title={title}>{children}</span>;
}

export function ExtLink({ href, children, historic }: { href: string | null | undefined; children: ComponentChildren; historic?: boolean }) {
  const h = safeHref(href);
  if (!h) return <span>{children}</span>;
  return <a href={h} target="_blank" rel="noopener noreferrer nofollow" title={historic ? 'Historischer Link – das Angebot ist möglicherweise nicht mehr gültig' : undefined}>{children}{historic ? ' (historisch)' : ''} ↗</a>;
}

export function Thumb({ src, alt, large }: { src: string | null | undefined; alt: string; large?: boolean }) {
  const h = safeHref(src);
  if (!h) return <span class={`thumb ph ${large ? 'lg' : ''}`} aria-hidden="true">Bild</span>;
  return <img class={`thumb ${large ? 'lg' : ''}`} src={h} alt={alt} loading="lazy" referrerpolicy="no-referrer" />;
}

export function ConditionBadge({ c }: { c: string | null | undefined }) {
  if (!c) return null;
  const kind = c === 'neu' || c === 'neu_reduziert' ? 'good' : c === 'outlet' || c === 'bware' ? 'warn' : 'bad';
  return <Badge kind={kind} title={c === 'bware' ? 'B-Ware kann Gebrauchsspuren oder Verpackungsschäden haben' : undefined}>{c === 'bware' || c === 'outlet' ? '⚠︎ ' : ''}{condLabel(c)}</Badge>;
}

export function TrustBadge({ level }: { level: string | null | undefined }) {
  if (!level) return null;
  const kind = level === 'vertrauenswuerdig' ? 'good' : level === 'wahrscheinlich' ? 'info' : level === 'verdaechtig' ? 'bad' : 'warn';
  const sym = level === 'vertrauenswuerdig' ? '✓' : level === 'wahrscheinlich' ? '◐' : level === 'verdaechtig' ? '✕' : '?';
  return <Badge kind={kind}>{sym} {trustLabel(level)}</Badge>;
}

export function StatusBadge({ s }: { s: string | null | undefined }) {
  if (!s) return null;
  const kind = s === 'bestaetigt' ? 'good' : ['nicht_erreichbar', 'blockiert', 'fehler', 'api_limit', 'haendler_verdaechtig', 'seite_nicht_verfuegbar'].includes(s) ? 'bad' : 'warn';
  return <Badge kind={kind}>{s === 'bestaetigt' ? '✓ ' : ''}{statusLabel(s)}</Badge>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, []);
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div class="row" style="margin-bottom:12px"><h2 style="margin:0">{title}</h2><span class="spacer" /><button class="ghost" onClick={onClose} aria-label="Schließen">✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function Loading({ text = 'Wird geladen …' }: { text?: string }) {
  return <div class="row muted" style="padding:24px"><span class="spinner" /> {text}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <div class="alert bad" role="alert">{error instanceof Error ? error.message : String(error)}</div>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div class="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => <button type="button" class={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}
