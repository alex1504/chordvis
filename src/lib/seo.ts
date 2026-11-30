import type { AppView } from '../types/visualizer';
import type { Locale } from './i18n';
import {
  getEditorSeoCopy,
  getPublicRoutePath,
  SEO_ROUTE_COPY,
  type PublicSeoView,
} from './seoData';

const SITE_NAME = 'Chordvis MIDI Studio';
const OG_IMAGE_PATH = '/og-image.jpg';
const DYNAMIC_JSONLD_ID = 'chordvis-route-jsonld';

function upsertMeta(selector: string, attrs: Record<string, string>, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    Object.entries(attrs).forEach(([k, v]) => el!.setAttribute(k, v));
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(selector: string, attrs: Record<string, string>): void {
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement('link');
    document.head.appendChild(el);
  }
  Object.entries(attrs).forEach(([k, v]) => el!.setAttribute(k, v));
}

function upsertRouteJsonLd(params: {
  view: AppView;
  locale: Locale;
  title: string;
  description: string;
  breadcrumbName: string;
  canonicalUrl: string;
  homeUrl: string;
  origin: string;
}): void {
  const { view, locale, title, description, breadcrumbName, canonicalUrl, homeUrl, origin } = params;
  const isCn = locale === 'cn';

  const breadcrumbItems =
    view === 'gallery'
      ? [
          {
            '@type': 'ListItem',
            position: 1,
            name: breadcrumbName,
            item: homeUrl,
          },
        ]
      : [
          {
            '@type': 'ListItem',
            position: 1,
            name: isCn ? '首页' : 'Home',
            item: homeUrl,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: breadcrumbName,
            item: canonicalUrl,
          },
        ];

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebPage',
      name: title,
      description,
      url: canonicalUrl,
      inLanguage: isCn ? 'zh-CN' : 'en',
      isPartOf: {
        '@type': 'WebSite',
        name: SITE_NAME,
        url: `${origin}/`,
      },
      breadcrumb: {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
    },
  ];

  if (view !== 'editor') {
    const publicCopy = SEO_ROUTE_COPY[view as PublicSeoView][locale];
    if (publicCopy.faqs.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        inLanguage: isCn ? 'zh-CN' : 'en',
        mainEntity: publicCopy.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      });
    }
  }

  let script = document.getElementById(DYNAMIC_JSONLD_ID) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = DYNAMIC_JSONLD_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  });
}

/**
 * Synchronizes document lang, title, bilingual meta tags, robots directive,
 * OpenGraph/Twitter cards, clean path-based canonical/hreflang links, and JSON-LD.
 */
export function syncRouteSeo(options: {
  view: AppView;
  locale: Locale;
  projectName?: string;
}): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const { view, locale, projectName } = options;
  const origin = window.location.origin;
  const ogImageAbsoluteUrl = `${origin}${OG_IMAGE_PATH}`;
  const isEditor = view === 'editor';
  const publicView: PublicSeoView = isEditor ? 'gallery' : view;

  const editorCopy = isEditor ? getEditorSeoCopy(locale, projectName) : null;
  const publicCopy = SEO_ROUTE_COPY[publicView][locale];

  const title = editorCopy ? editorCopy.title : publicCopy.title;
  const description = editorCopy ? editorCopy.description : publicCopy.description;
  const keywords = editorCopy ? editorCopy.keywords : publicCopy.keywords;
  const breadcrumbName = editorCopy ? editorCopy.breadcrumbName : publicCopy.breadcrumbName;

  const enUrl = `${origin}${getPublicRoutePath(publicView, 'en')}`;
  const zhUrl = `${origin}${getPublicRoutePath(publicView, 'cn')}`;
  const homeUrl = `${origin}${getPublicRoutePath('gallery', locale)}`;
  const canonicalUrl = locale === 'cn' ? zhUrl : enUrl;
  const xDefaultUrl = publicView === 'gallery' ? `${origin}/` : enUrl;

  document.documentElement.lang = locale === 'cn' ? 'zh-CN' : 'en';
  document.title = title;

  upsertMeta(
    'meta[name="robots"]',
    { name: 'robots' },
    isEditor
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  );
  upsertMeta('meta[name="description"]', { name: 'description' }, description);
  upsertMeta('meta[name="keywords"]', { name: 'keywords' }, keywords);

  // OpenGraph
  upsertMeta('meta[property="og:title"]', { property: 'og:title' }, title);
  upsertMeta('meta[property="og:description"]', { property: 'og:description' }, description);
  upsertMeta('meta[property="og:url"]', { property: 'og:url' }, canonicalUrl);
  upsertMeta('meta[property="og:image"]', { property: 'og:image' }, ogImageAbsoluteUrl);
  upsertMeta('meta[property="og:image:alt"]', { property: 'og:image:alt' }, publicCopy.ogImageAlt);
  upsertMeta(
    'meta[property="og:locale"]',
    { property: 'og:locale' },
    locale === 'cn' ? 'zh_CN' : 'en_US'
  );
  upsertMeta(
    'meta[property="og:locale:alternate"]',
    { property: 'og:locale:alternate' },
    locale === 'cn' ? 'en_US' : 'zh_CN'
  );

  // Twitter / X Card
  upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, title);
  upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description' }, description);
  upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, ogImageAbsoluteUrl);
  upsertMeta('meta[name="twitter:image:alt"]', { name: 'twitter:image:alt' }, publicCopy.ogImageAlt);

  // Canonical & multilingual hreflang alternates pointing to distinct physical static paths
  upsertLink('link[rel="canonical"]', { rel: 'canonical', href: canonicalUrl });
  upsertLink('link[rel="alternate"][hreflang="x-default"]', {
    rel: 'alternate',
    hreflang: 'x-default',
    href: xDefaultUrl,
  });
  upsertLink('link[rel="alternate"][hreflang="en"]', {
    rel: 'alternate',
    hreflang: 'en',
    href: enUrl,
  });
  upsertLink('link[rel="alternate"][hreflang="zh-Hans"]', {
    rel: 'alternate',
    hreflang: 'zh-Hans',
    href: zhUrl,
  });

  upsertRouteJsonLd({
    view,
    locale,
    title,
    description,
    breadcrumbName,
    canonicalUrl,
    homeUrl,
    origin,
  });
}
