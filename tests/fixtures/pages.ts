// KÜNSTLICHE TESTSEITEN – keine echten Produkte, keine echten Preise.

export const OFFICIAL_BELT = `<!doctype html><html><head><title>TESTMARKE Ledergürtel Classic – Offizieller Shop</title>
<meta property="og:site_name" content="TESTMARKE">
<script type="application/ld+json">{
 "@context":"https://schema.org","@type":"ProductGroup","name":"Ledergürtel Classic","brand":{"@type":"Brand","name":"TESTMARKE"},
 "productGroupID":"TM-BELT-100","description":"Gürtel aus Kalbsleder &amp; Messingschnalle","image":["https://shop.example/img/belt.jpg"],
 "material":"Kalbsleder",
 "hasVariant":[
  {"@type":"Product","name":"Ledergürtel Classic Schwarz 90","sku":"TM-BELT-100-BLK-90","gtin13":"4006381333931","color":"Schwarz","size":"90",
   "offers":{"@type":"Offer","price":"399.00","priceCurrency":"EUR","availability":"https://schema.org/InStock","itemCondition":"https://schema.org/NewCondition",
   "shippingDetails":{"@type":"OfferShippingDetails","shippingRate":{"@type":"MonetaryAmount","value":0,"currency":"EUR"},"shippingDestination":{"@type":"DefinedRegion","addressCountry":"DE"}}}},
  {"@type":"Product","name":"Ledergürtel Classic Schwarz 95","sku":"TM-BELT-100-BLK-95","gtin13":"4006381333948","color":"Schwarz","size":"95",
   "offers":{"@type":"Offer","price":"399.00","priceCurrency":"EUR","availability":"https://schema.org/OutOfStock"}},
  {"@type":"Product","name":"Ledergürtel Classic Braun 90","sku":"TM-BELT-100-BRN-90","gtin13":"4006381333955","color":"Braun","size":"90",
   "offers":{"@type":"Offer","price":"399.00","priceCurrency":"EUR","availability":"https://schema.org/InStock"}}
 ]}</script></head><body>Testseite</body></html>`;

export function retailerPage(opts: { name: string; brand?: string; gtin?: string; sku?: string; color?: string; size?: string; price: string; currency?: string; availability?: string; condition?: string; shippingDe?: number | null; title?: string; seller?: string }): string {
  const offer: Record<string, unknown> = { '@type': 'Offer', price: opts.price, priceCurrency: opts.currency ?? 'EUR', availability: `https://schema.org/${opts.availability ?? 'InStock'}`, itemCondition: `https://schema.org/${opts.condition ?? 'NewCondition'}` };
  if (opts.seller) offer.seller = { '@type': 'Organization', name: opts.seller };
  if (opts.shippingDe !== undefined && opts.shippingDe !== null) offer.shippingDetails = { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: opts.shippingDe, currency: opts.currency ?? 'EUR' }, shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'DE' } };
  const product: Record<string, unknown> = { '@context': 'https://schema.org', '@type': 'Product', name: opts.name, brand: { '@type': 'Brand', name: opts.brand ?? 'TESTMARKE' }, offers: offer };
  if (opts.gtin) product.gtin13 = opts.gtin;
  if (opts.sku) product.sku = opts.sku;
  if (opts.color) product.color = opts.color;
  if (opts.size) product.size = opts.size;
  return `<html><head><title>${opts.title ?? opts.name}</title><script type="application/ld+json">${JSON.stringify(product)}</script></head><body></body></html>`;
}
