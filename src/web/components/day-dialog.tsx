import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { condLabel, date, dateTime, euro } from '../format';
import { ConditionBadge, Dialog, ErrorBox, ExtLink, Loading, TrustBadge } from './ui';
import { formatMoney } from '../../shared/money';

export function PriceBreakdown({ r }: { r: any }) {
  return (
    <dl class="kv">
      <dt>Produktpreis</dt><dd>{euro(r.item_cents)}</dd>
      <dt>Versand</dt><dd>{r.shipping_known === 0 ? 'nicht angegeben (Preis zzgl. Versand)' : r.shipping_cents === 0 ? 'kostenlos' : euro(r.shipping_cents)}</dd>
      <dt>Zusätzliche Steuern</dt><dd>{r.tax_cents ? euro(r.tax_cents) : 'im Preis enthalten'}</dd>
      {r.duty_cents ? <><dt>Zoll</dt><dd>{euro(r.duty_cents)}</dd></> : null}
      {r.fees_cents ? <><dt>Gebühren</dt><dd>{euro(r.fees_cents)}</dd></> : null}
      <dt><strong>{r.shipping_known === 0 ? 'Preis zzgl. Versand' : 'Gesamtpreis'}</strong></dt><dd><strong>{euro(r.total_cents)}</strong></dd>
      {r.original_currency && r.original_currency !== 'EUR' && <><dt>Originalpreis</dt><dd>{formatMoney(r.original_total_minor, r.original_currency)} (Kurs 1 € = {r.fx_rate} {r.original_currency}, {r.fx_source}, {date(r.fx_date)})</dd></>}
    </dl>
  );
}

export function DayDialog({ product, day, onClose }: { product: { id: string; name: string }; day: string; onClose: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { api(`/api/products/${product.id}/days/${day}`).then(setData).catch(setError); }, [product.id, day]);
  const off = data?.rows.find((r: any) => r.series === 'offiziell');
  const alt = data?.rows.find((r: any) => r.series === 'alternativ');
  const best = off && alt ? (alt.total_cents < off.total_cents ? alt : off) : off ?? alt;
  return (
    <Dialog title={`${product.name} – ${date(day)}`} onClose={onClose}>
      <ErrorBox error={error} />
      {!data && !error && <Loading />}
      {data && (
        <div class="stack">
          <div class="alert">Historische Information: Diese Angebote wurden am {date(day)} geprüft und sind möglicherweise nicht mehr gültig.</div>
          <dl class="kv">
            <dt>Offizieller Preis</dt><dd>{off ? euro(off.total_cents) : 'nicht bestätigt'}</dd>
            <dt>Alternativpreis</dt><dd>{alt ? euro(alt.total_cents) : 'nicht bestätigt'}</dd>
            <dt>Günstigster Händler</dt><dd>{best?.merchant_name ?? '–'}</dd>
          </dl>
          {!off || !alt ? <div class="tiny">Eingeschränkte Datenlage: An diesem Tag war nur {off ? 'der offizielle Preis' : alt ? 'ein Alternativpreis' : 'kein Preis'} bestätigt.</div> : null}
          {data.rows.map((r: any) => (
            <div class="card" style="box-shadow:none">
              <div class="row" style="margin-bottom:8px"><h3 style="margin:0">{r.series === 'offiziell' ? 'Offizielle Produktseite' : 'Alternativer Händler'}</h3><span class="spacer" /><ConditionBadge c={r.condition} /></div>
              <PriceBreakdown r={r} />
              <dl class="kv" style="margin-top:8px">
                <dt>Händler</dt><dd>{r.merchant_name} <TrustBadge level={r.trust_info?.level} /></dd>
                <dt>Artikelzustand</dt><dd>{condLabel(r.condition)}{r.condition_note ? ` – ${r.condition_note}` : ''}</dd>
                <dt>Verfügbarkeit</dt><dd>{r.availability === 'verfuegbar' ? 'Verfügbar zum Prüfzeitpunkt' : r.availability}</dd>
                <dt>Geprüft</dt><dd>{dateTime(r.observed_at)}</dd>
                <dt>Angebot</dt><dd><ExtLink href={r.offer_url} historic>Zum Angebot</ExtLink></dd>
              </dl>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
