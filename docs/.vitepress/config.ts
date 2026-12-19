import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'openapi-http-validator',
  description:
    'Spec-first OpenAPI request and response validation for Express, Hono, Bun, Deno and Cloudflare Workers.',
  cleanUrls: true,
  lastUpdated: true,
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/' },
      { text: 'Reference', link: '/reference/errors' },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [{ text: 'Introduction', link: '/guide/' }],
      },
      {
        text: 'Reference',
        items: [{ text: 'Errors', link: '/reference/errors' }],
      },
    ],
    search: { provider: 'local' },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/blue2cat/openapi-http-validator' },
      { icon: 'npm', link: 'https://www.npmjs.com/package/openapi-http-validator' },
    ],
  },
});
