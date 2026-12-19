/// <reference types="vitepress/client" />
import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';

import Landing from './Landing.vue';

/* oxlint-disable-next-line import/no-unassigned-import -- VitePress loads theme styles as a side effect */
import './style.css';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    // VitePress renders a page whose `layout` names a registered component
    // with that component, so `layout: landing` in index.md picks this one.
    app.component('landing', Landing);
  },
} satisfies Theme;
