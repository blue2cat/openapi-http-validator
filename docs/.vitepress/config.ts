import { defineConfig } from 'vitepress';

const repository = 'https://github.com/blue2cat/openapi-http-validator';

export default defineConfig({
  title: 'openapi-http-validator',
  description:
    'Validate HTTP requests and responses against OpenAPI 3.0 and 3.1 in Express, Hono and Fetch applications.',
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/logo.svg' }],
    ['meta', { name: 'theme-color', content: '#0f766e' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'openapi-http-validator' }],
  ],
  transformHead: ({ title, description }) => [
    ['meta', { property: 'og:title', content: title }],
    ['meta', { property: 'og:description', content: description }],
  ],
  themeConfig: {
    logo: '/logo.svg',
    nav: [
      { text: 'Guide', link: '/guide/', activeMatch: '^/guide/' },
      { text: 'Reference', link: '/reference/options', activeMatch: '^/reference/' },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/guide/' },
          { text: 'Express', link: '/guide/express' },
          { text: 'Fetch', link: '/guide/fetch' },
          { text: 'Hono', link: '/guide/hono' },
          { text: 'Authentication', link: '/guide/authentication' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Options', link: '/reference/options' },
          { text: 'Core API', link: '/reference/core' },
          { text: 'Requests and responses', link: '/reference/validation' },
          { text: 'Errors', link: '/reference/errors' },
        ],
      },
    ],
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
