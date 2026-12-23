<script setup lang="ts">
import { useData, withBase } from 'vitepress';
import { VPButton, VPLink } from 'vitepress/theme';
import { computed } from 'vue';

interface Action {
  theme?: 'brand' | 'alt';
  text: string;
  link: string;
}

interface Hero {
  name?: string;
  text: string;
  tagline?: string;
  actions?: Action[];
}

interface Issue {
  in: string;
  path: string;
  code: string;
}

interface Sample {
  status: number;
  issues: Issue[];
}

interface Stack {
  name: string;
  icon: string;
  link: string;
}

interface Feature {
  icon?: string;
  title: string;
  details: string;
  link: string;
}

const { frontmatter } = useData();
const hero = computed(() => frontmatter.value.hero as Hero);
const sample = computed(() => frontmatter.value.sample as Sample | undefined);
const stacks = computed(() => frontmatter.value.stacks as Record<string, Stack[]> | undefined);
const features = computed(() => (frontmatter.value.features ?? []) as Feature[]);
</script>

<template>
  <div class="Landing">
    <section class="hero">
      <div class="hero-main">
        <p v-if="hero.name" class="oav-eyebrow">{{ hero.name }}</p>
        <h1 class="hero-text" v-html="hero.text" />
        <p v-if="hero.tagline" class="hero-tagline">{{ hero.tagline }}</p>
        <div v-if="hero.actions?.length" class="hero-actions">
          <VPButton
            v-for="action in hero.actions"
            :key="action.link"
            tag="a"
            size="medium"
            :theme="action.theme ?? 'brand'"
            :text="action.text"
            :href="action.link"
          />
        </div>
      </div>

      <div v-if="sample" class="hero-sample">
        <figure class="sample">
          <figcaption class="sample-bar">
            <span class="sample-name">ValidationError</span>
            <span class="sample-status">{{ sample.status }}</span>
          </figcaption>
          <div class="sample-scroll">
            <table class="sample-issues">
              <thead>
                <tr>
                  <th>in</th>
                  <th>path</th>
                  <th>code</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="issue in sample.issues" :key="issue.in + issue.path">
                  <td>{{ issue.in }}</td>
                  <td>{{ issue.path }}</td>
                  <td class="sample-code">{{ issue.code }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </figure>
      </div>
    </section>

    <section
      v-if="stacks"
      class="stacks oav-ticks"
      aria-label="Supported runtimes and integrations"
    >
      <div
        v-for="(group, name) in stacks"
        :key="name"
        class="stack-group"
        role="group"
        :aria-label="name"
      >
        <VPLink v-for="stack in group" :key="stack.icon" class="stack" :href="stack.link" no-icon>
          <svg aria-hidden="true" width="28" height="28">
            <use :href="withBase(`/stacks.svg#${stack.icon}`)" />
          </svg>
          {{ stack.name }}
        </VPLink>
      </div>
    </section>

    <section v-if="features.length" class="features oav-ticks">
      <VPLink
        v-for="(feature, index) in features"
        :key="feature.title"
        class="feature"
        :href="feature.link"
        no-icon
      >
        <span class="feature-head">
          <span v-if="feature.icon" class="feature-icon" v-html="feature.icon" />
          <span class="feature-index">{{ String(index + 1).padStart(2, '0') }}</span>
        </span>
        <h2 class="feature-title">{{ feature.title }}</h2>
        <p class="feature-details" v-html="feature.details" />
      </VPLink>
    </section>

    <section class="content oav-ticks">
      <Content class="vp-doc" />
    </section>
  </div>
</template>

<style scoped>
.Landing > section {
  position: relative;
  margin-inline: auto;
  width: 100%;
}

@media (min-width: 48rem) {
  .Landing > section {
    width: var(--oav-frame-width);
  }
}

.Landing > section + section {
  border-top: 1px solid var(--vp-c-divider);
}

/* Hero */

.hero {
  display: grid;
}

@media (min-width: 60rem) {
  .hero {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    min-height: min(40rem, 100vh - var(--vp-nav-height));
  }
}

.hero-main {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  padding: 4rem 1.5rem 3.5rem;
}

@media (min-width: 48rem) {
  .hero-main {
    padding: 6rem 3rem 5rem;
  }
}

@media (min-width: 60rem) {
  .hero-main {
    padding: 5rem 4rem;
  }
}

.hero-text {
  margin-top: 1.5rem;
  max-width: 40rem;
  font-family: var(--oav-font-heading);
  font-size: 2.5rem;
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.04em;
  text-wrap: balance;
  color: var(--vp-c-text-1);
}

@media (min-width: 48rem) {
  .hero-text {
    font-size: 3.25rem;
  }
}

@media (min-width: 80rem) {
  .hero-text {
    font-size: 3.75rem;
  }
}

.hero-text :deep(.accent) {
  background: var(--oav-accent);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

.hero-tagline {
  margin-top: 1.25rem;
  max-width: 32rem;
  font-size: 1.125rem;
  line-height: 1.6;
  text-wrap: pretty;
  color: var(--vp-c-text-2);
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 2.5rem;
}

/* Sample error */

.hero-sample {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  border-top: 1px solid var(--vp-c-divider);
  padding: 3rem 1.5rem;
  overflow: hidden;
  background-image: radial-gradient(var(--oav-dot) 1px, transparent 1px);
  background-size: 1.25rem 1.25rem;
  background-position: center;
}

@media (min-width: 48rem) {
  .hero-sample {
    padding: 4rem 3rem;
  }
}

@media (min-width: 60rem) {
  .hero-sample {
    border-top: none;
    border-inline-start: 1px solid var(--vp-c-divider);
  }
}

.hero-sample::before {
  position: absolute;
  inset: 15%;
  border-radius: 50%;
  background: radial-gradient(closest-side, var(--oav-glow), transparent);
  filter: blur(32px);
  content: '';
}

.sample {
  position: relative;
  margin: 0;
  border: 1px solid var(--vp-c-border);
  border-radius: 12px;
  width: 100%;
  max-width: 30rem;
  overflow: hidden;
  background-color: var(--vp-c-bg-elv);
  box-shadow: 0 24px 48px -24px rgba(22, 23, 29, 0.25);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
}

.sample-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--vp-c-divider);
  padding: 0.75rem 1rem;
  background-color: var(--vp-c-bg-alt);
}

.sample-name {
  font-weight: 500;
  color: var(--vp-c-text-1);
}

.sample-status {
  border-radius: 999px;
  padding: 0 0.5rem;
  background-color: var(--vp-c-danger-soft);
  font-weight: 500;
  line-height: 1.5rem;
  color: var(--vp-c-danger-1);
}

.sample-scroll {
  overflow-x: auto;
}

.sample-issues {
  border-collapse: collapse;
  width: 100%;
}

.sample-issues th,
.sample-issues td {
  padding: 0.625rem 1rem;
  text-align: start;
  white-space: nowrap;
}

@media (max-width: 39.99rem) {
  .sample {
    font-size: 0.75rem;
  }

  .sample-issues th,
  .sample-issues td {
    padding-inline: 0.75rem;
  }
}

.sample-issues th {
  font-weight: 500;
  color: var(--vp-c-text-3);
}

.sample-issues td {
  border-top: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-2);
}

.sample-issues .sample-code {
  color: var(--vp-c-brand-1);
}

/* Runtimes and integrations */

.stacks,
.stack-group {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 1.25rem clamp(1.5rem, 4vw, 4rem);
}

.stacks {
  padding: 2rem 1rem;
}

@media (max-width: 36rem) {
  .stack-group {
    column-gap: 1rem;
    font-size: 0.875rem;
  }

  .stack svg {
    width: 22px;
    height: 22px;
  }
}

.stack {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
  font-family: var(--oav-font-heading);
  font-weight: 550;
  color: var(--vp-c-text-1);
}

.stack:hover,
.stack:focus-visible {
  color: var(--vp-c-brand-1);
}

/* Features */

.features {
  display: grid;
  gap: 1px;
  background-color: var(--vp-c-divider);
}

@media (min-width: 40rem) {
  .features {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 80rem) {
  .features {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.feature {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 2rem 1.5rem 2.5rem;
  background-color: var(--vp-c-bg);
  color: inherit;
  transition: background-color 0.25s;
}

@media (min-width: 48rem) {
  .feature {
    padding: 2.5rem 2.5rem 3rem;
  }
}

.feature:hover {
  background-color: var(--vp-c-bg-soft);
}

.feature-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 1.25rem;
}

.feature-icon {
  display: grid;
  place-items: center;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  width: 2.5rem;
  height: 2.5rem;
  background-color: var(--vp-c-bg);
  color: var(--vp-c-brand-1);
}

.feature-icon :deep(svg) {
  width: 1.25rem;
  height: 1.25rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.feature-index {
  font-family: var(--vp-font-family-mono);
  font-size: 0.75rem;
  letter-spacing: 0.06em;
  color: var(--vp-c-text-3);
}

.feature-title {
  font-family: var(--oav-font-heading);
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: -0.015em;
  color: var(--vp-c-text-1);
  transition: color 0.25s;
}

.feature:hover .feature-title {
  color: var(--vp-c-brand-1);
}

.feature-details {
  font-size: 0.9375rem;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}

.feature-details :deep(code) {
  border-radius: 4px;
  padding: 0.0625rem 0.3125rem;
  background-color: var(--vp-c-default-soft);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
  color: var(--vp-c-text-1);
}

/* Markdown below the features */

.content {
  padding: 3rem 1.5rem 4rem;
}

@media (min-width: 48rem) {
  .content {
    padding: 4rem 3rem 5rem;
  }
}

@media (min-width: 60rem) {
  .content {
    padding: 4rem;
  }
}

.content :deep(.vp-doc) {
  max-width: 48rem;
}

.content :deep(.vp-doc > div > :first-child) {
  margin-top: 0;
}
</style>
