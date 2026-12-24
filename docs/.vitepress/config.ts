import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { defineConfig, type HeadConfig } from 'vitepress';

import pkg from '../../package.json' with { type: 'json' };
import { writeMarkdownSite } from './markdown-pages.ts';

const repository = 'https://github.com/blue2cat/openapi-http-validator';
const siteUrl = parseSiteUrl(process.env['DOCS_URL']);
const base = siteUrl?.pathname ?? '/';
const title = 'openapi-http-validator';
const description =
  'Validate HTTP requests and responses against OpenAPI 3.0 and 3.1 in Express, Hono and Fetch applications.';

const sidebar = [
  {
    text: 'Getting started',
    collapsed: false,
    items: [
      { text: 'Quick start', link: '/guide/' },
      { text: 'Express', link: '/guide/express' },
      { text: 'Fetch', link: '/guide/fetch' },
      { text: 'Hono', link: '/guide/hono' },
    ],
  },
  {
    text: 'Guides',
    collapsed: true,
    items: [
      { text: 'Authentication', link: '/guide/authentication' },
      { text: 'Migrate from EOV', link: '/guide/migrate-from-eov' },
    ],
  },
  {
    text: 'API reference',
    collapsed: true,
    items: [
      { text: 'Options', link: '/reference/options' },
      { text: 'Core API', link: '/reference/core' },
      { text: 'Requests and responses', link: '/reference/validation' },
      { text: 'Errors', link: '/reference/errors' },
    ],
  },
];

export default defineConfig({
  lang: 'en-US',
  base,
  title,
  description,
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}logo.svg` }],
    ['meta', { name: 'theme-color', content: '#0f766e' }],
    [
      'meta',
      {
        name: 'google-site-verification',
        content: 'FoEZK7Ps8-VPR6sK2s3xXWHWyZwI3sYW8DvRm6ns8hc',
      },
    ],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'openapi-http-validator' }],
    ['meta', { property: 'og:locale', content: 'en_US' }],
  ],
  ...(siteUrl === undefined ? {} : { sitemap: { hostname: siteUrl.href } }),
  transformHead({ title: pageTitle, description: pageDescription, pageData }) {
    if (pageData.isNotFound) {
      return [['meta', { name: 'robots', content: 'noindex' }]];
    }

    const tags: HeadConfig[] = [
      ...markdownLinkTags(pageData.relativePath),
      ['meta', { property: 'og:title', content: pageTitle }],
      ['meta', { property: 'og:description', content: pageDescription }],
    ];
    if (siteUrl === undefined) {
      return tags;
    }

    return [...tags, ...absoluteUrlTags(siteUrl, pageData.relativePath)];
  },
  async buildEnd({ srcDir, outDir }) {
    await writeMarkdownSite({
      title,
      description,
      sections: sidebar,
      siteRoot: siteUrl?.href ?? base,
      srcDir,
      outDir,
    });

    if (siteUrl === undefined) {
      return;
    }

    const sitemapUrl = new URL('sitemap.xml', siteUrl).href;
    await writeFile(
      join(outDir, 'robots.txt'),
      `User-agent: *\nDisallow:\n\nSitemap: ${sitemapUrl}\n`,
    );
  },
  themeConfig: {
    logo: '/logo.svg',
    nav: [
      { text: 'Quick start', link: '/guide/', activeMatch: '^/guide/' },
      { text: 'API reference', link: '/reference/options', activeMatch: '^/reference/' },
      {
        text: pkg.version,
        items: [
          { text: 'Releases', link: `${repository}/releases` },
          { text: 'npm', link: `https://www.npmjs.com/package/${pkg.name}` },
        ],
      },
    ],
    sidebar,
    outline: { level: [2, 3], label: 'On this page' },
    editLink: {
      pattern: `${repository}/edit/main/docs/:path`,
      text: 'Edit this page on GitHub',
    },
    lastUpdated: { formatOptions: { dateStyle: 'medium' } },
    externalLinkIcon: true,
    search: { provider: 'local' },
    socialLinks: [
      { icon: 'github', link: repository },
      { icon: 'npm', link: 'https://www.npmjs.com/package/openapi-http-validator' },
    ],
    footer: {
      message: `Released under the <a href="${repository}/blob/main/LICENSE">MIT License</a>.`,
    },
    notFound: {
      title: 'Page not found',
      quote: 'The page may have moved, or the link may be wrong.',
      linkText: 'Go to the home page',
    },
  },
});

/** Returns the public site URL with a trailing slash, so relative paths resolve inside it. */
function parseSiteUrl(value: string | undefined): URL | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }

  return new URL(value.endsWith('/') ? value : `${value}/`);
}

/** Points agents at the page's Markdown copy. The landing page has none. */
function markdownLinkTags(relativePath: string): HeadConfig[] {
  if (relativePath === 'index.md') {
    return [];
  }

  const href = `${base}${relativePath}`;
  return [['link', { rel: 'alternate', type: 'text/markdown', href }]];
}

/** Builds the tags that crawlers only accept with absolute URLs. */
function absoluteUrlTags(site: URL, relativePath: string): HeadConfig[] {
  // Matches the URLs that `cleanUrls` serves and the sitemap lists.
  const pagePath = relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '');
  const pageUrl = new URL(pagePath, site).href;
  const imageUrl = new URL('og.png', site).href;

  return [
    ['link', { rel: 'canonical', href: pageUrl }],
    ['meta', { property: 'og:url', content: pageUrl }],
    ['meta', { property: 'og:image', content: imageUrl }],
    ['meta', { property: 'og:image:type', content: 'image/png' }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    [
      'meta',
      {
        property: 'og:image:alt',
        content: 'openapi-http-validator: validate requests and responses with OpenAPI',
      },
    ],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ];
}
