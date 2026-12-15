import type { StorePaymentSettings } from './storeSync';

export interface SeoDetails {
  title: string;
  description: string;
  keywords: string;
}

export const DEFAULT_SEO_DETAILS: SeoDetails = {
  title: 'Amal Coolguard — Sun-Protection Coat Only (70% Heat Shield) | Kenichira, Wayanad',
  description:
    'Amal Coolguard (www.amalcoolguard.in) is a sun-protection coat made exclusively for harsh sunlight and heat—NOT a raincoat. Invented by Malayali innovator Amal from Kenichira, Wayanad (Kerala) from his own real-life experience and original idea, it gives up to 70% sunlight & heat protection using 100% specialized fabric with zero electricity and zero batteries. Launching this February with handmade chemical-free body creams, USB mobile chargers, headsets, Bluetooth devices, watches & clothing. (Daily Mart Grocery & Home Technician Services will be added gradually later.) | കേണിച്ചിറ, വയനാട് സ്വദേശി അമൽ സ്വന്തം അനുഭവത്തിൽ നിന്നും ആശയത്തിൽ നിന്നും നിർമ്മിച്ച 100% തുണിയിലുള്ള (വൈദ്യുതിയും ബാറ്ററിയുമില്ലാത്ത) സൺ പ്രൊട്ടക്ഷൻ കോട്ട്—മഴക്കോട്ടല്ല, വെയിലിനും ചൂടിനും 70% വരെ സംരക്ഷണം.',
  keywords:
    'Amal Coolguard, www.amalcoolguard.in, Kenichira Wayanad Kerala, sun protection coat not raincoat, 70% sunlight heat protection, 100% specialized fabric zero electricity zero battery, Amal Malayali innovator, handmade chemical-free body cream, February launch, USB mobile chargers, headsets, Bluetooth devices, watches, dresses clothing, അമൽ കൂൾഗാർഡ്, സൺ പ്രൊട്ടക്ഷൻ കോട്ട്, കേണിച്ചിറ വയനാട്',
};

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  if (typeof document === 'undefined' || !document.head) return;
  let meta = document.head.querySelector(`meta[${attrName}="${attrValue}"]`) as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attrName, attrValue);
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', content);
}

function upsertCanonicalLink(url: string) {
  if (typeof document === 'undefined' || !document.head) return;
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

export function resolveSeoDetails(settings?: Partial<StorePaymentSettings> | null): SeoDetails {
  const customTitle = String(settings?.seoTitle || '').trim().slice(0, 120);
  const customDescription = String(settings?.seoDescription || '').trim().slice(0, 1200);
  const customKeywords = String(settings?.seoKeywords || '').trim().slice(0, 800);

  return {
    title: customTitle || DEFAULT_SEO_DETAILS.title,
    description: customDescription || DEFAULT_SEO_DETAILS.description,
    keywords: customKeywords || DEFAULT_SEO_DETAILS.keywords,
  };
}

export function hasCustomSeoDetails(settings?: Partial<StorePaymentSettings> | null): boolean {
  return Boolean(
    String(settings?.seoTitle || '').trim() ||
      String(settings?.seoDescription || '').trim() ||
      String(settings?.seoKeywords || '').trim()
  );
}

export function buildSeoJsonLdPayload(
  details: SeoDetails,
  settings?: Partial<StorePaymentSettings> | null
) {
  const originUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : String(settings?.storeBaseUrl || 'https://www.amalcoolguard.in');

  const brandName =
    String(settings?.pickupName || '').trim() ||
    details.title.split(/[—–|-]/)[0]?.trim() ||
    'Amal Coolguard';

  const keywordList = details.keywords
    .split(',')
    .map(k => k.trim())
    .filter(Boolean)
    .slice(0, 25);

  return {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: brandName,
    alternateName: 'അമൽ കൂൾഗാർഡ്',
    description: details.description,
    url: originUrl,
    sameAs: ['https://www.amalcoolguard.in', 'https://amalcoolguard.in'],
    founder: {
      '@type': 'Person',
      name: 'Amal',
      homeLocation: {
        '@type': 'Place',
        name: 'Kenichira, Wayanad, Kerala, India',
      },
    },
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Kenichira',
      addressRegion: 'Wayanad, Kerala',
      addressCountry: 'IN',
    },
    keywords: details.keywords,
    ...(keywordList.length > 0 ? { knowsAbout: keywordList } : {}),
  };
}

export function applySeoMetadataToHead(settings?: Partial<StorePaymentSettings> | null): SeoDetails {
  const resolved = resolveSeoDetails(settings);

  if (typeof document === 'undefined' || !document.head) {
    return resolved;
  }

  document.title = resolved.title;

  upsertMetaTag('name', 'description', resolved.description);
  upsertMetaTag('name', 'keywords', resolved.keywords);

  const pageUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : String(settings?.storeBaseUrl || 'https://www.amalcoolguard.in');

  const siteName =
    String(settings?.pickupName || '').trim() ||
    resolved.title.split(/[—–|-]/)[0]?.trim() ||
    'Amal Coolguard';

  upsertMetaTag('property', 'og:type', 'website');
  upsertMetaTag('property', 'og:title', resolved.title);
  upsertMetaTag('property', 'og:description', resolved.description);
  upsertMetaTag('property', 'og:site_name', siteName);
  upsertMetaTag('property', 'og:url', pageUrl);

  upsertMetaTag('name', 'twitter:card', 'summary_large_image');
  upsertMetaTag('name', 'twitter:title', resolved.title);
  upsertMetaTag('name', 'twitter:description', resolved.description);

  upsertCanonicalLink(pageUrl);

  const jsonLdId = 'amal-seo-jsonld';
  let scriptEl = document.head.querySelector(`script#${jsonLdId}`) as HTMLScriptElement | null;
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = jsonLdId;
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(buildSeoJsonLdPayload(resolved, settings));

  return resolved;
}
