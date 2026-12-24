import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { createContentLoader } from 'vitepress';

export interface PageLink {
  readonly text: string;
  readonly link: string;
}

export interface PageSection {
  readonly text: string;
  readonly items: readonly PageLink[];
}

export interface MarkdownSiteOptions {
  readonly title: string;
  readonly description: string;
  /** The pages to publish, in the order `llms.txt` lists them. */
  readonly sections: readonly PageSection[];
  /** The site URL, or the base path when the URL is unknown. Ends with a slash. */
  readonly siteRoot: string;
  readonly srcDir: string;
  readonly outDir: string;
}

const frontmatterPattern = /^---\n[\s\S]*?\n---\n+/;
const includePattern = /<!--\s*@include:\s*(\S+?)\s*-->/;

/** Writes each listed page as Markdown and an `llms.txt` index (https://llmstxt.org). */
export async function writeMarkdownSite(options: MarkdownSiteOptions): Promise<void> {
  const { title, description, sections, siteRoot, srcDir, outDir } = options;
  const loader = createContentLoader('{guide,reference}/**/*.md');
  const pages = await loader.load();
  const lines = [`# ${title}`, '', `> ${description}`];
  const files: string[] = [];

  for (const section of sections) {
    lines.push('', `## ${section.text}`, '');

    for (const { link } of section.items) {
      const page = pages.find((candidate) => candidate.url === link);
      if (page === undefined) {
        throw new Error(`The sidebar links to ${link}, which has no Markdown source.`);
      }

      const file = toMarkdownPath(link);
      const pageTitle = String(page.frontmatter['title']);
      const pageDescription = String(page.frontmatter['description']);
      lines.push(`- [${pageTitle}](${siteRoot}${file}): ${pageDescription}`);
      files.push(file);
    }
  }

  await Promise.all(files.map((file) => writePage(join(srcDir, file), join(outDir, file))));
  await writeFile(join(outDir, 'llms.txt'), `${lines.join('\n')}\n`);
}

/** Converts a page URL such as `/guide/` to its source path, `guide/index.md`. */
function toMarkdownPath(link: string): string {
  const path = link.slice(1);
  return path.endsWith('/') ? `${path}index.md` : `${path}.md`;
}

async function writePage(source: string, target: string): Promise<void> {
  const page = await readFile(source, 'utf8');
  const body = page.replace(frontmatterPattern, '');
  const markdown = await expandIncludes(body, dirname(source));

  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, markdown);
}

/** Replaces VitePress include comments with the files they name. */
async function expandIncludes(markdown: string, directory: string): Promise<string> {
  const include = includePattern.exec(markdown);
  if (include === null) {
    return markdown;
  }

  const [directive, includePath = ''] = include;
  const included = await readFile(join(directory, includePath), 'utf8');
  const content = included.trimEnd();
  // A replacer function keeps `$` in the included text literal.
  const expanded = markdown.replace(directive, () => content);

  return expandIncludes(expanded, directory);
}
