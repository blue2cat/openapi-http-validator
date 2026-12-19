/// <reference types="vitepress/client" />
import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';

/* oxlint-disable-next-line import/no-unassigned-import -- VitePress loads theme styles as a side effect */
import './style.css';

export default { extends: DefaultTheme } satisfies Theme;
