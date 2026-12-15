import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import JavaScriptObfuscator from 'javascript-obfuscator';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import {
  getPublicRoutePath,
  PUBLIC_SEO_VIEWS,
  SEO_ROUTE_COPY,
  STATIC_SEO_PAGES,
  type PublicSeoView,
  type SeoLocale,
} from './src/lib/seoData';

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function buildLocalizedHeadHtml(params: {
  view: PublicSeoView;
  locale: SeoLocale;
  siteUrl: string;
}): string {
  const { view, locale, siteUrl } = params;
  const copy = SEO_ROUTE_COPY[view][locale];
  const isCn = locale === 'cn';
  const enPath = getPublicRoutePath(view, 'en');
  const zhPath = getPublicRoutePath(view, 'cn');
  const pagePath = isCn ? zhPath : enPath;
  const homePath = getPublicRoutePath('gallery', locale);

  const abs = (p: string) => (siteUrl ? `${siteUrl}${p}` : p);
  const canonicalHref = abs(pagePath);
  const enHref = abs(enPath);
  const zhHref = abs(zhPath);
  const xDefaultHref = view === 'gallery' ? abs('/') : enHref;
  const ogImageHref = abs('/og-image.jpg');

  const breadcrumbItems =
    view === 'gallery'
      ? [
          {
            '@type': 'ListItem',
            position: 1,
            name: copy.breadcrumbName,
            item: canonicalHref,
          },
        ]
      : [
          {
            '@type': 'ListItem',
            position: 1,
            name: isCn ? '首页' : 'Home',
            item: abs(homePath),
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: copy.breadcrumbName,
            item: canonicalHref,
          },
        ];

  const jsonLdGraph: Record<string, unknown>[] = [
    {
      '@type': 'WebApplication',
      name: 'Chordvis MIDI Studio',
      alternateName: isCn ? ['Chordvis', 'Chordvis 钢琴粒子可视化工作室'] : ['Chordvis'],
      url: canonicalHref,
      image: ogImageHref,
      screenshot: ogImageHref,
      applicationCategory: 'MultimediaApplication',
      applicationSubCategory: 'Music Visualization & Piano Education',
      operatingSystem: 'Web Browser (Chrome, Edge, Safari, Firefox)',
      inLanguage: isCn ? 'zh-CN' : 'en',
      isAccessibleForFree: true,
      description: copy.description,
      featureList: copy.highlights,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
    {
      '@type': 'WebPage',
      name: copy.title,
      description: copy.description,
      url: canonicalHref,
      inLanguage: isCn ? 'zh-CN' : 'en',
      isPartOf: {
        '@type': 'WebSite',
        name: 'Chordvis MIDI Studio',
        url: abs('/'),
      },
      breadcrumb: {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems,
      },
    },
  ];

  if (copy.faqs.length > 0) {
    jsonLdGraph.push({
      '@type': 'FAQPage',
      inLanguage: isCn ? 'zh-CN' : 'en',
      mainEntity: copy.faqs.map((faq) => ({
        '@type': 'Question',
        name: faq.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: faq.answer,
        },
      })),
    });
  }

  const canonicalTags = siteUrl
    ? [
        `    <link rel="canonical" href="${escapeHtmlAttr(canonicalHref)}" />`,
        `    <link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(xDefaultHref)}" />`,
        `    <link rel="alternate" hreflang="en" href="${escapeHtmlAttr(enHref)}" />`,
        `    <link rel="alternate" hreflang="zh-Hans" href="${escapeHtmlAttr(zhHref)}" />`,
        `    <meta property="og:url" content="${escapeHtmlAttr(canonicalHref)}" />`,
      ].join('\n')
    : '';

  return [
    `    <title>${escapeHtmlText(copy.title)}</title>`,
    `    <meta name="description" content="${escapeHtmlAttr(copy.description)}" />`,
    `    <meta name="keywords" content="${escapeHtmlAttr(copy.keywords)}" />`,
    canonicalTags,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:site_name" content="Chordvis MIDI Studio" />`,
    `    <meta property="og:locale" content="${isCn ? 'zh_CN' : 'en_US'}" />`,
    `    <meta property="og:locale:alternate" content="${isCn ? 'en_US' : 'zh_CN'}" />`,
    `    <meta property="og:title" content="${escapeHtmlAttr(copy.title)}" />`,
    `    <meta property="og:description" content="${escapeHtmlAttr(copy.description)}" />`,
    `    <meta property="og:image" content="${escapeHtmlAttr(ogImageHref)}" />`,
    `    <meta property="og:image:type" content="image/jpeg" />`,
    `    <meta property="og:image:width" content="1200" />`,
    `    <meta property="og:image:height" content="630" />`,
    `    <meta property="og:image:alt" content="${escapeHtmlAttr(copy.ogImageAlt)}" />`,
    `    <meta name="twitter:card" content="summary_large_image" />`,
    `    <meta name="twitter:title" content="${escapeHtmlAttr(copy.title)}" />`,
    `    <meta name="twitter:description" content="${escapeHtmlAttr(copy.description)}" />`,
    `    <meta name="twitter:image" content="${escapeHtmlAttr(ogImageHref)}" />`,
    `    <meta name="twitter:image:alt" content="${escapeHtmlAttr(copy.ogImageAlt)}" />`,
    `    <script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': jsonLdGraph,
    })}</script>`,
  ]
    .filter(Boolean)
    .join('\n');
}

function buildLocalizedNoscriptHtml(view: PublicSeoView, locale: SeoLocale): string {
  const copy = SEO_ROUTE_COPY[view][locale];
  const isCn = locale === 'cn';
  const otherLocale: SeoLocale = isCn ? 'en' : 'cn';
  const navLinks = PUBLIC_SEO_VIEWS.map((v) => {
    const label = SEO_ROUTE_COPY[v][locale].breadcrumbName;
    const href = getPublicRoutePath(v, locale);
    return `            <li><a href="${href}">${escapeHtmlText(label)}</a></li>`;
  }).join('\n');

  const highlightsHtml = copy.highlights
    .map((item) => `            <li>${escapeHtmlText(item)}</li>`)
    .join('\n');

  const faqsHtml = copy.faqs
    .map(
      (faq) =>
        `          <section><h3>${escapeHtmlText(faq.question)}</h3><p>${escapeHtmlText(faq.answer)}</p></section>`
    )
    .join('\n');

  return `    <noscript>
      <main style="max-width: 820px; margin: 48px auto; padding: 24px; font-family: system-ui, sans-serif; line-height: 1.7; color: #f3f4f6;">
        <h1>${escapeHtmlText(copy.h1)}</h1>
        <p>${escapeHtmlText(copy.summary)}</p>
        <ul>
${highlightsHtml}
        </ul>
${faqsHtml}
        <nav aria-label="${isCn ? '站点导航' : 'Site Navigation'}">
          <ul>
${navLinks}
            <li><a href="${getPublicRoutePath(view, otherLocale)}">${isCn ? 'English Version' : '中文版本'}</a></li>
          </ul>
        </nav>
      </main>
    </noscript>`;
}

function buildSitemapXml(siteUrl: string): string {
  const abs = (p: string) => (siteUrl ? `${siteUrl}${p}` : p);

  const rootUrlBlock = `  <url>
    <loc>${escapeHtmlText(abs('/'))}</loc>
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(abs('/'))}" />
    <xhtml:link rel="alternate" hreflang="en" href="${escapeHtmlAttr(abs('/en/'))}" />
    <xhtml:link rel="alternate" hreflang="zh-Hans" href="${escapeHtmlAttr(abs('/zh/'))}" />
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>`;

  const pageBlocks = STATIC_SEO_PAGES.map((entry) => {
    const enHref = abs(getPublicRoutePath(entry.view, 'en'));
    const zhHref = abs(getPublicRoutePath(entry.view, 'cn'));
    const xDefaultHref = entry.view === 'gallery' ? abs('/') : enHref;
    return `  <url>
    <loc>${escapeHtmlText(abs(entry.path))}</loc>
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(xDefaultHref)}" />
    <xhtml:link rel="alternate" hreflang="en" href="${escapeHtmlAttr(enHref)}" />
    <xhtml:link rel="alternate" hreflang="zh-Hans" href="${escapeHtmlAttr(zhHref)}" />
    <changefreq>weekly</changefreq>
    <priority>${entry.priority}</priority>
  </url>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset',
    '  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '  xmlns:xhtml="http://www.w3.org/1999/xhtml"',
    '>',
    rootUrlBlock,
    ...pageBlocks,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * Pure-static multi-route bilingual SEO generator (zero SSR, zero backend).
 * - In `vite build`: emits 8 pure-language static HTML files under dist/en/... and dist/zh/...
 *   (plus root dist/index.html, complete hreflang dist/sitemap.xml, and dist/robots.txt).
 * - In `vite` dev: cleans __SITE_URL__ placeholders and supports direct navigation to /en/* and /zh/*.
 */
function seoStaticMultiRoutePlugin(): Plugin {
  const rawSiteUrl = (process.env.VITE_SITE_URL || process.env.APP_URL || '').trim();
  const normalizedSiteUrl =
    /^https?:\/\//i.test(rawSiteUrl) && !rawSiteUrl.includes('MY_APP_URL')
      ? rawSiteUrl.replace(/\/+$/, '')
      : '';

  let isBuild = false;

  return {
    name: 'chordvis-seo-static-multiroute',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    configureServer(server) {
      // Allow direct hits to /en/* and /zh/* routes during local Vite dev
      server.middlewares.use((req, _res, next) => {
        const url = req.url || '/';
        if (/^\/(en|zh)(\/presets|\/live|\/practice)?\/?(\?.*)?$/i.test(url)) {
          req.url = '/';
        }
        next();
      });
    },
    transformIndexHtml(html) {
      if (isBuild && normalizedSiteUrl) {
        return html.replaceAll('__SITE_URL__', normalizedSiteUrl);
      }
      return html
        .replace(/^\s*<link rel="(?:canonical|alternate)"[^>]*__SITE_URL__[^>]*>\s*$/gm, '')
        .replace(/^\s*<meta property="og:url"[^>]*__SITE_URL__[^>]*>\s*$/gm, '')
        .replaceAll('__SITE_URL__', '');
    },
    closeBundle() {
      if (!isBuild) return;
      const outDir = path.resolve(__dirname, 'dist');
      const rootHtmlPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(rootHtmlPath)) return;

      const rootHtml = fs.readFileSync(rootHtmlPath, 'utf-8');

      // Generate 8 dedicated pure-language static HTML entry files (dist/en/... & dist/zh/...)
      for (const page of STATIC_SEO_PAGES) {
        const htmlLang = page.locale === 'cn' ? 'zh-CN' : 'en';
        const localizedHead = buildLocalizedHeadHtml({
          view: page.view,
          locale: page.locale,
          siteUrl: normalizedSiteUrl,
        });
        const localizedNoscript = buildLocalizedNoscriptHtml(page.view, page.locale);

        let pageHtml = rootHtml
          .replace(/<html\s+lang="[^"]*"/i, `<html lang="${htmlLang}"`)
          .replace(
            /<!-- SEO_HEAD_START -->[\s\S]*?<!-- SEO_HEAD_END -->/,
            `<!-- SEO_HEAD_START -->\n${localizedHead}\n    <!-- SEO_HEAD_END -->`
          )
          .replace(
            /<!-- SEO_NOSCRIPT_START -->[\s\S]*?<!-- SEO_NOSCRIPT_END -->/,
            `<!-- SEO_NOSCRIPT_START -->\n${localizedNoscript}\n    <!-- SEO_NOSCRIPT_END -->`
          );

        const targetPath = path.join(outDir, page.outFile);
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, pageHtml, 'utf-8');
      }

      // Generate full multilingual sitemap.xml with all 9 static URLs + bidirectional hreflang
      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), buildSitemapXml(normalizedSiteUrl), 'utf-8');

      // Resolve robots.txt Sitemap URL
      const robotsPath = path.join(outDir, 'robots.txt');
      if (fs.existsSync(robotsPath)) {
        const originalRobots = fs.readFileSync(robotsPath, 'utf-8');
        const updatedRobots = normalizedSiteUrl
          ? originalRobots.replaceAll('__SITE_URL__', normalizedSiteUrl)
          : originalRobots.replace(/^Sitemap:\s*__SITE_URL__\/sitemap\.xml\s*$/gm, 'Sitemap: /sitemap.xml');
        fs.writeFileSync(robotsPath, updatedRobots, 'utf-8');
      }
    },
  };
}

/**
 * Production-only JavaScript obfuscation plugin balanced for 60fps Canvas, Web Audio,
 * and WebCodecs MP4 export performance.
 * - Never runs in `vite` dev server (`apply: 'build'`).
 * - Skips third-party `vendor-*` and `rolldown-runtime-*` chunks to avoid bundle bloat
 *   and keep React/Motion/ESM interop at native speed.
 * - Obfuscates proprietary app chunks with identifier mangling + rotated base64 string array,
 *   while keeping controlFlowFlattening / deadCodeInjection / debugProtection OFF for V8 JIT speed.
 */
function prodObfuscatorPlugin(): Plugin {
  const disabled = process.env.DISABLE_OBFUSCATION === 'true';

  return {
    name: 'chordvis-prod-obfuscator',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      if (disabled) return;

      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'chunk' || !fileName.endsWith('.js')) continue;

        const baseName = path.basename(fileName);
        if (
          baseName.startsWith('vendor-') ||
          baseName.startsWith('rolldown-runtime') ||
          baseName.startsWith('engine-core') ||
          baseName.startsWith('workbox-') ||
          baseName === 'sw.js' ||
          baseName === 'registerSW.js'
        ) {
          continue;
        }

        const obfuscated = JavaScriptObfuscator.obfuscate(output.code, {
          compact: true,
          target: 'browser',
          identifierNamesGenerator: 'hexadecimal',
          renameGlobals: false,
          renameProperties: false,
          simplify: true,
          stringArray: true,
          stringArrayCallsTransform: true,
          stringArrayCallsTransformThreshold: 0.5,
          stringArrayEncoding: ['base64'],
          stringArrayIndexShift: true,
          stringArrayRotate: true,
          stringArrayShuffle: true,
          stringArrayThreshold: 0.75,
          stringArrayWrappersCount: 1,
          stringArrayWrappersType: 'variable',
          // Performance-first guards for 60fps Canvas + WebAudio + WebCodecs MP4 rendering
          controlFlowFlattening: false,
          deadCodeInjection: false,
          debugProtection: false,
          selfDefending: false,
          numbersToExpressions: false,
          splitStrings: false,
          transformObjectKeys: false,
          unicodeEscapeSequence: false,
          disableConsoleOutput: false,
        });

        output.code = obfuscated.getObfuscatedCode();
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      seoStaticMultiRoutePlugin(),
      prodObfuscatorPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'site.webmanifest',
        includeAssets: [
          'favicon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Chordvis MIDI Studio',
          short_name: 'Chordvis',
          description:
            'Free browser-based MIDI piano visualizer, USB MIDI chord/staff/Jianpu studio, wait-mode practice, and 4K 60fps MP4 exporter.',
          theme_color: '#08090D',
          background_color: '#08090D',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['music', 'education', 'multimedia', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'chordvis-google-fonts',
                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|ico)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'chordvis-images',
                expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('/src/lib/visualizerEngine.ts') ||
              id.includes('/src/lib/stageWidgetsCanvas.ts') ||
              id.includes('/src/lib/audioEngine.ts') ||
              id.includes('/src/lib/scoreNotation.ts') ||
              id.includes('/src/lib/mp4Exporter.ts')
            ) {
              return 'engine-core';
            }
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('motion') || id.includes('framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('react-dom') || id.includes('/node_modules/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('mp4-muxer')) {
              return 'vendor-media';
            }
            return 'vendor-misc';
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
