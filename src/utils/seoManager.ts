import type { StorePaymentSettings } from './storeSync';

export interface SeoDetails {
  title: string;
  description: string;
  keywords: string;
}

export const DEFAULT_SEO_DETAILS: SeoDetails = {
  title: 'Amal Coolguard — Sun Protection Cooling Gear',
  description:
    'Official store for Amal Coolguard heat-reflective cooling vests, coats, and sun protection gear.',
  keywords:
    'Amal Coolguard, cooling vests, sun protection gear, heat reflective coats, Daily Mart, local services',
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
  const customDescription = String(settings?.seoDescription || '').trim().slice(0, 320);
  const customKeywords = String(settings?.seoKeywords || '').trim().slice(0, 500);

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
      : String(settings?.storeBaseUrl || 'https://amalcoolguard.in');

  const brandName =
    String(settings?.pickupName || '').trim() ||
    details.title.split(/[—–|-]/)[0]?.trim() ||
    'Amal Coolguard';

  const keywordList = details.keywords
    .split(',')
    .map(k => k.trim())
    .filter(Boolean)
    .slice(0, 20);

  return {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: brandName,
    alternateName: details.title,
    description: details.description,
    url: originUrl,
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
      : String(settings?.storeBaseUrl || 'https://amalcoolguard.in');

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
