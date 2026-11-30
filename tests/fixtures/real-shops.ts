// Verkleinerte Nachbildungen echter Shop-Seiten (Struktur wie am 30.11.2026 beobachtet).
const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

/** Shopify-Shop: Produktgruppe in @graph, Marke als Verweis, Preise in priceSpecification, Zusatzblock mit gleicher @id. */
export const SHOPIFY_GRAPH = `<html><head><title>ICRUSH - Sleek Kette &ndash; 14K vergoldet &ndash; ICRUSH</title>
<meta property="og:title" content="ICRUSH - Sleek Kette &ndash; 14K vergoldet &ndash; ICRUSH"></head><body>
${ld({ '@context': 'https://schema.org', '@type': 'ProductGroup', '@id': 'https://icrush.de/products/sleek-kette/#/schema/Product', material: 'Edelstahl', color: ['18K vergoldet', 'Silber', '14K vergoldet'], size: { '@type': 'QuantitativeValue', value: '40-45', unitCode: 'CMT' } })}
${ld({ '@context': 'https://schema.org', '@graph': [
  { '@type': ['Organization', 'Brand'], '@id': 'https://icrush.de/#/schema/organization/1', name: 'ICRUSH GmbH', url: 'https://icrush.de' },
  { '@type': 'ProductGroup', '@id': 'https://icrush.de/products/sleek-kette/#/schema/Product', brand: [{ '@id': 'https://icrush.de/#/schema/organization/1' }], name: 'Sleek Kette', productGroupID: '14871407722819',
    hasVariant: [
      { '@type': 'Product', name: 'Sleek Kette - 14K vergoldet', sku: 'KE0450Y', gtin: '4071369008224', offers: { '@type': 'Offer', availability: 'https://schema.org/InStock', priceSpecification: [{ '@type': 'UnitPriceSpecification', valueAddedTaxIncluded: true, price: 15.9, priceCurrency: 'EUR' }, { '@type': 'UnitPriceSpecification', priceType: 'https://schema.org/StrikethroughPrice', valueAddedTaxIncluded: true, price: 15.9, priceCurrency: 'EUR' }], seller: { '@id': 'https://icrush.de/#/schema/organization/1' }, url: 'https://icrush.de/products/sleek-kette?variant=54434335916355' } },
      { '@type': 'Product', name: 'Sleek Kette - Silber', sku: 'KE0450-silber', gtin: '4260729542922', offers: { '@type': 'Offer', availability: 'https://schema.org/InStock', priceSpecification: [{ '@type': 'UnitPriceSpecification', valueAddedTaxIncluded: true, price: 12.9, priceCurrency: 'EUR' }], url: 'https://icrush.de/products/sleek-kette?variant=53631061885251' } },
    ] },
] })}
${ld({ '@context': 'https://schema.org/', '@type': 'Product', '@id': '/products/sleek-kette#product', name: 'Sleek Kette', aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.94', reviewCount: 1730 } })}
</body></html>`;

/** Zalando: Farbe nur an der Produktgruppe, Größen als Varianten mit unterschiedlichen Preisen. */
export const ZALANDO_GROUP = `<html><head><title>SAMBA OG</title></head><body>
${ld([{ '@context': 'https://schema.org/', '@type': 'ProductGroup', brand: { '@type': 'Brand', name: 'adidas Originals' }, color: 'footwear white/core black/clear granit/weiß', name: 'SAMBA OG UNISEX - Low-Top-Sneaker - footwear white/core black/clear granit', productGroupID: 'AD115O03M-A11', variesBy: ['https://schema.org/size'],
  hasVariant: [
    { '@type': 'Product', url: 'https://www.zalando.de/adidas-originals-samba-sneaker-low-ad115o03m-a11.html?size=42', size: '42', sku: 'AD115O03M-A110042000', gtin: '4062061443000', offers: { '@type': 'Offer', priceCurrency: 'EUR', price: '95.95', itemCondition: 'https://schema.org/NewCondition', availability: 'https://schema.org/InStock', shippingDetails: { '@id': '#shipping_policy' } } },
    { '@type': 'Product', url: 'https://www.zalando.de/adidas-originals-samba-sneaker-low-ad115o03m-a11.html?size=42 2/3', size: '42 2/3', sku: 'AD115O03M-A110042600', gtin: '4062061443017', offers: { '@type': 'Offer', priceCurrency: 'EUR', price: '119.95', itemCondition: 'https://schema.org/NewCondition', availability: 'https://schema.org/InStock', shippingDetails: { '@id': '#shipping_policy' } } },
  ] }])}
</body></html>`;
