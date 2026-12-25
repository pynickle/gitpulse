import { expect, mock, test } from 'bun:test';

import { getHighlighter, resetHighlighter } from '@comark/plugin-shiki/core';
import { codeToHtml } from 'shiki/core';
import { defineComponent, h, nextTick, reactive, shallowRef } from 'vue';

import { loadShikiTheme } from '../app/composables/user-settings/shiki-themes';
import { useRefreshableView } from '../app/composables/useRefreshableView';
import {
  useRepoFiles,
  type RepoContentItem,
  type RepoFileContent,
} from '../app/composables/useRepoFiles';
import * as dashboardTargets from '../app/utils/dashboardUrlTarget';
import * as repoFileContent from '../app/utils/repoFileContent';
import { resolveRepoFileDestination } from '../app/utils/repoFileDestination';
import * as repoFileTree from '../app/utils/repoFileTree';
import * as shikiLanguage from '../app/utils/shikiLanguage';
import { compileVue } from './helpers/compile-vue';
import { patchGlobals } from './helpers/globals';
import { ScrollArea } from './helpers/scroll-area';
import { createVueDom, waitForElement } from './helpers/vue-dom';

const icon = defineComponent({
  setup(_, { attrs }) {
    return () => h('span', attrs);
  },
});
const icons = new Proxy({}, { get: () => icon });
const contentAutoImports = {
  decodeRepoFileBase64: '~/utils/repoFileContent',
  decodeRepoFileText: '~/utils/repoFileContent',
  formatRepoFileSize: '~/utils/repoFileContent',
  isBinaryRepoFile: '~/utils/repoFileContent',
  repoFileExtension: '~/utils/repoFileContent',
  resolveRepoFileLanguage: '~/utils/repoFileContent',
};

const TreeSidebar = await compileVue(
  'app/components/dashboard/repo-files/RepoFileTreeSidebar.vue',
  {
    '@lucide/vue': icons,
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/utils/repoFileTree': repoFileTree,
  },
  {
    compactRepoFileTreeRows: '~/utils/repoFileTree',
    isSingleChildDirectoryChain: '~/utils/repoFileTree',
  }
);
const DirectoryListing = await compileVue(
  'app/components/dashboard/repo-files/RepoFileDirectoryListing.vue',
  {
    '@lucide/vue': icons,
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/utils/repoFileContent': repoFileContent,
  },
  { formatRepoFileSize: '~/utils/repoFileContent' }
);
const getSharedHighlighter = mock(getHighlighter);
const CodeViewer = await compileVue(
  'app/components/dashboard/repo-files/RepoFileCodeViewer.vue',
  {
    '@comark/plugin-shiki/core': { getHighlighter: getSharedHighlighter },
    'shiki/core': { codeToHtml },
    '~/utils/shikiLanguage': shikiLanguage,
    '@lucide/vue': icons,
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/utils/repoFileContent': repoFileContent,
  },
  { ...contentAutoImports, loadShikiLanguage: '~/utils/shikiLanguage' }
);
const FileView = await compileVue(
  'app/components/dashboard/repo-files/RepoFileView.vue',
  {
    '@lucide/vue': icons,
    '~/components/dashboard/repo-files/BranchSelector.vue': { default: icon },
    '~/components/dashboard/repo-files/RepoFileCodeViewer.vue': { default: CodeViewer },
    '~/components/dashboard/repo-files/RepoFileDirectoryListing.vue': { default: DirectoryListing },
    '~/components/dashboard/repo-files/RepoFileTreeSidebar.vue': { default: TreeSidebar },
    '~/components/dashboard/FloatingRefreshButton.vue': { default: icon },
    '~/utils/repoFileContent': repoFileContent,
    '~/utils/repoFileDestination': { resolveRepoFileDestination },
    '../../../utils/dashboardUrlTarget': dashboardTargets,
  },
  { ...contentAutoImports, resolveRepoFileDestination: '~/utils/repoFileDestination' }
);

const links = { self: '', git: '', html: '' };

const directory = (path: string): RepoContentItem => ({
  name: path.split('/').at(-1) ?? path,
  path,
  type: 'dir',
  size: 0,
  sha: 'dir',
  url: '',
  html_url: '',
  git_url: '',
  download_url: null,
  _links: links,
});

const blob = (path: string, text: string, size = text.length): RepoFileContent => ({
  ...directory(path),
  type: 'file',
  size,
  content: btoa(text),
  encoding: 'base64',
  download_url: `https://github.com/octo/app/raw/main/${path}`,
});

type Contents = Record<string, RepoContentItem[] | RepoFileContent>;

const browserTree = (): Contents => ({
  '': [directory('src'), blob('README.md', 'hello\nworld', 11)],
  src: [directory('src/lib')],
  'src/lib': [blob('src/lib/main.ts', 'export const ready = true;\n', 28)],
  'README.md': blob('README.md', 'hello\nworld', 11),
  'src/lib/main.ts': blob('src/lib/main.ts', 'export const ready = true;\n', 28),
});

const mountBrowser = async (
  contents: Contents,
  path = '',
  defaultBranch: string | Promise<string> = 'main'
) => {
  const opensGitHubLinks = shallowRef(false);
  const githubUrls: string[] = [];
  const route = reactive<{ path: string; query: Record<string, string | undefined> }>({
    path: '/dashboard',
    query: { repo: 'octo/app', path },
  });
  let files: ReturnType<typeof useRepoFiles> | undefined;
  const downloads: string[] = [];
  const clipboard = { text: '' };
  const restoreUrl = patchGlobals(
    {
      createObjectURL: () => 'blob:repo-file',
      revokeObjectURL: () => {},
    },
    URL
  );

  const dom = createVueDom({
    useI18n: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params && 'count' in params ? `${key}:${String(params.count)}` : key,
    }),
    useLocalePath: () => (target: string) => target,
    useRoute: () => route,
    useRouter: () => ({
      // The composable reloads from the route only in the browser. This runtime
      // leaves import.meta.client unset, so navigation uses the same retry the
      // refresh control calls once the query has been written.
      push: async (location: { query?: Record<string, string | undefined> }) => {
        if (location.query) route.query = { ...location.query };
        await files?.retry();
      },
      replace: async (location: { query?: Record<string, string | undefined> }) => {
        if (location.query) route.query = { ...location.query };
      },
    }),
    useUserSession: () => ({ loggedIn: shallowRef(true), ready: shallowRef(true) }),
    useUserSettings: () => ({
      settings: shallowRef({
        appearance: { shikiLightTheme: 'github-light', shikiDarkTheme: 'github-dark' },
      }),
    }),
    useGitHubLinkRouting: () => ({
      opensGitHubLinks,
      openGitHubTarget: (target: dashboardTargets.DashboardUrlTarget) => {
        githubUrls.push(dashboardTargets.buildGitHubUrlFromDashboardTarget(target));
      },
    }),
    useNavigationRouting: () => ({
      goBackToPreviousPage: async () => {},
      goToDashboardHome: async () => {},
      shouldShowHomeButton: shallowRef(false),
    }),
    useRefreshableView,
    useGitPulseApiFetch: () => async (url: string) => {
      const parsed = new URL(url, 'https://gitpulse.test');
      if (parsed.pathname === '/api/repos/octo/app/default-branch') {
        return { default_branch: await defaultBranch };
      }
      if (parsed.pathname === '/api/repos/octo/app/branches') {
        return [{ name: 'main', sha: 'abc', protected: false }];
      }
      if (parsed.pathname.startsWith('/api/repos/octo/app/content-freshness')) {
        return { signature: 'fresh' };
      }

      const prefix = '/api/repos/octo/app/contents';
      if (parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`)) {
        const suffix =
          parsed.pathname === prefix
            ? ''
            : decodeURIComponent(parsed.pathname.slice(prefix.length + 1));
        if (!Object.hasOwn(contents, suffix)) {
          throw new Error(`Unexpected contents path: ${suffix}`);
        }
        return contents[suffix];
      }

      throw new Error(`Unexpected request: ${url}`);
    },
    useRepoFiles: () => {
      files = useRepoFiles();
      void files.retry();
      return files;
    },
  });

  const previousClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        clipboard.text = text;
      },
    },
  });
  dom.window.HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
    if (this.download) downloads.push(this.download);
    this.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  };

  const view = dom.mount(
    defineComponent({ setup: () => () => h(FileView, { owner: 'octo', repo: 'app' }) })
  );
  const names = () =>
    [...view.root.querySelectorAll('.repo-file-view__file-name')].map((node) =>
      node.textContent?.trim()
    );
  const treeLabels = () =>
    [...view.root.querySelectorAll('.repo-file-view__tree-label')].map((node) =>
      node.textContent?.trim()
    );

  const waitFor = async (read: () => boolean) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (read()) return;
      await nextTick();
      await Promise.resolve();
    }
    throw new Error(
      `timed out with names ${names().join(', ')} and tree ${treeLabels().join(', ')}`
    );
  };

  const click = (element: Element) => {
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  const clickNamed = (name: string) => {
    const button = [...view.root.querySelectorAll('button')].find(
      (candidate) =>
        candidate.querySelector('.repo-file-view__file-name')?.textContent?.trim() === name
    );
    if (!button) throw new Error(`missing file row ${name}; saw ${names().join(', ')}`);
    click(button);
  };

  return {
    clipboard,
    downloads,
    opensGitHubLinks,
    githubUrls,
    route,
    names,
    treeLabels,
    root: view.root,
    waitFor,
    click,
    clickNamed,
    async cleanup() {
      view.unmount();
      await dom.cleanup();
      restoreUrl();
      if (previousClipboard) Object.defineProperty(navigator, 'clipboard', previousClipboard);
      else Reflect.deleteProperty(navigator, 'clipboard');
    },
  };
};

test('expands a lazy single-child folder chain without leaving the current directory', async () => {
  const browser = await mountBrowser(browserTree());
  try {
    await browser.waitFor(() => browser.treeLabels().includes('src'));
    expect(browser.names()).toEqual(['src', 'README.md']);

    const directoryButton = browser.root.querySelector('.repo-file-view__tree-directory');
    const chevron = directoryButton?.firstElementChild;
    if (!chevron)
      throw new Error(`missing folder chevron; tree was ${browser.treeLabels().join(', ')}`);
    browser.click(chevron);

    await browser.waitFor(() => browser.treeLabels().includes('main.ts'));
    expect(browser.treeLabels()).toContain('src/lib');
    expect(browser.names()).toEqual(['src', 'README.md']);
  } finally {
    await browser.cleanup();
  }
});

test('directory entries never open the GitHub repository root while the default branch loads', async () => {
  const branch = Promise.withResolvers<string>();
  const browser = await mountBrowser(browserTree(), '', branch.promise);
  try {
    browser.opensGitHubLinks.value = true;
    await browser.waitFor(() => browser.names().includes('src'));
    browser.clickNamed('src');
    browser.clickNamed('README.md');
    expect(browser.githubUrls).toEqual([]);

    branch.resolve('main');
    await browser.waitFor(() => browser.treeLabels().includes('src'));
    browser.clickNamed('src');
    browser.clickNamed('README.md');
    expect(browser.githubUrls).toEqual([
      'https://github.com/octo/app/tree/main/src',
      'https://github.com/octo/app/blob/main/README.md',
    ]);
  } finally {
    await browser.cleanup();
  }
});

test('opens a nested directory and renders the file as plain text', async () => {
  const browser = await mountBrowser(browserTree());
  try {
    await browser.waitFor(() => browser.names().includes('src'));
    browser.clickNamed('src');
    await browser.waitFor(() => browser.names().includes('lib'));
    expect(browser.names()).toEqual(['..', 'lib']);

    browser.clickNamed('lib');
    await browser.waitFor(() => browser.names().includes('main.ts'));
    browser.clickNamed('main.ts');
    await browser.waitFor(
      () => browser.root.querySelector('.repo-file-view__line-content') !== null
    );

    expect(browser.route.query).toMatchObject({ repo: 'octo/app', path: 'src/lib/main.ts' });
    expect(browser.route.query.branch).toBeUndefined();
    expect(
      [...browser.root.querySelectorAll('.repo-file-view__line-content')].map(
        (node) => node.textContent
      )
    ).toEqual(['export const ready = true;', '']);
    expect(browser.root.textContent).toContain('repoFileView.lines:2');
    expect(browser.root.textContent).toContain('28 B');
  } finally {
    await browser.cleanup();
  }
});

test('highlights repository source with both themes and preserves line numbers', async () => {
  const restore = patchGlobals({ loadShikiTheme });
  const browser = await mountBrowser(browserTree(), 'src/lib/main.ts');
  try {
    const line = await waitForElement(browser.root, '.repo-file-view__code .line[data-line="1"]');
    expect(line.textContent).toBe('export const ready = true;');
    const style = line.querySelector('span')?.style;
    expect(style?.color).toBeTruthy();
    expect(style?.getPropertyValue('--shiki-dark')).toBeTruthy();
  } finally {
    await browser.cleanup();
    restore();
  }
});

test('skips theme and highlighter loading above 500,000 characters and clears highlights on file changes', async () => {
  const loadTheme = mock(loadShikiTheme);
  getSharedHighlighter.mockClear();
  const dom = createVueDom({
    loadShikiTheme: loadTheme,
    useI18n: () => ({ t: (key: string) => key }),
    useUserSettings: () => ({
      settings: shallowRef({
        appearance: { shikiLightTheme: 'github-light', shikiDarkTheme: 'github-dark' },
      }),
    }),
  });
  const limit = 'x'.repeat(500_000);
  const large = blob('large.txt', limit + 'y');
  const file = shallowRef(large);
  try {
    const { root } = dom.mount(
      defineComponent({ setup: () => () => h(CodeViewer, { file: file.value, wordWrap: false }) })
    );
    expect(loadTheme).not.toHaveBeenCalled();
    expect(getSharedHighlighter).not.toHaveBeenCalled();
    expect(root.querySelector('.repo-file-view__line-content')?.textContent).toBe(limit + 'y');

    file.value = blob('boundary.txt', limit);
    const line = await waitForElement(root, '.repo-file-view__code .line[data-line="1"]');
    expect(line.textContent).toBe(limit);
    expect(getSharedHighlighter).toHaveBeenCalled();

    file.value = large;
    await nextTick();
    expect(root.querySelector('.repo-file-view__code')).toBeNull();
    expect(root.querySelector('.repo-file-view__highlight-loading')).toBeNull();
    expect(root.querySelector('.repo-file-view__line-content')?.textContent).toBe(limit + 'y');
  } finally {
    await dom.cleanup();
  }
});

test('highlights source when sharing an in-flight singleton highlighter initialization', async () => {
  const [light, dark, python] = await Promise.all([
    loadShikiTheme('github-light'),
    loadShikiTheme('github-dark'),
    shikiLanguage.loadShikiLanguage('python'),
    loadShikiTheme('vitesse-light'),
    loadShikiTheme('nord'),
    shikiLanguage.loadShikiLanguage('typescript'),
  ]);
  resetHighlighter();

  const initPromise = getHighlighter({
    themes: { light, dark },
    languages: [python],
  });

  const dom = createVueDom({
    loadShikiTheme,
    useI18n: () => ({ t: (key: string) => key }),
    useUserSettings: () => ({
      settings: shallowRef({
        appearance: { shikiLightTheme: 'vitesse-light', shikiDarkTheme: 'nord' },
      }),
    }),
  });
  try {
    const { root } = dom.mount(
      defineComponent({
        setup: () => () =>
          h(CodeViewer, {
            file: blob('src/lib/main.ts', 'export const ready = true;\n', 28),
            wordWrap: false,
          }),
      })
    );

    const [highlighter, line] = await Promise.all([
      initPromise,
      waitForElement(root, '.repo-file-view__code .line[data-line="1"]'),
    ]);
    expect(line.textContent).toBe('export const ready = true;');
    const style = line.querySelector('span')?.style;
    expect(style?.color).toBeTruthy();
    expect(style?.getPropertyValue('--shiki-dark')).toBeTruthy();
    expect(highlighter.getLoadedLanguages()).toContain('typescript');
    expect(highlighter.getLoadedThemes()).toContain('vitesse-light');
    expect(highlighter.getLoadedThemes()).toContain('nord');
  } finally {
    await dom.cleanup();
  }
});

test('keeps word wrap when the open file is left and opened again', async () => {
  const browser = await mountBrowser(browserTree(), 'README.md');
  try {
    await browser.waitFor(
      () => browser.root.querySelector('.repo-file-view__line-content') !== null
    );
    browser.root
      .querySelector<HTMLButtonElement>('[aria-label="repoFileView.toggleWrap"]')
      ?.click();
    await nextTick();
    expect(browser.root.querySelector('.repo-file-view__code-wrapper--wrap')).not.toBeNull();

    await browser.waitFor(() => browser.root.querySelector('.repo-file-view__tree-root') !== null);
    const rootButton = browser.root.querySelector('.repo-file-view__tree-root');
    if (!rootButton) throw new Error('missing repository root in the folder tree');
    browser.click(rootButton);
    await browser.waitFor(() =>
      [...browser.root.querySelectorAll('.repo-file-view__file-item')].some(
        (item) =>
          item.querySelector('.repo-file-view__file-name')?.textContent?.trim() === 'README.md'
      )
    );
    browser.clickNamed('README.md');
    await browser.waitFor(
      () => browser.root.querySelector('.repo-file-view__line-content') !== null
    );
    expect(browser.root.querySelector('.repo-file-view__code-wrapper--wrap')).not.toBeNull();
  } finally {
    await browser.cleanup();
  }
});

test('copies and downloads the decoded text of an open file', async () => {
  const browser = await mountBrowser(browserTree(), 'README.md');
  try {
    await browser.waitFor(
      () => browser.root.querySelector('.repo-file-view__line-content') !== null
    );
    expect(
      [...browser.root.querySelectorAll('.repo-file-view__line-content')].map(
        (node) => node.textContent
      )
    ).toEqual(['hello', 'world']);

    browser.root
      .querySelector<HTMLButtonElement>('[aria-label="repoFileView.copyContent"]')
      ?.click();
    await nextTick();
    expect(browser.clipboard.text).toBe('hello\nworld');

    browser.root.querySelector<HTMLAnchorElement>('[aria-label="repoFileView.download"]')?.click();
    expect(browser.downloads).toEqual(['README.md']);
  } finally {
    await browser.cleanup();
  }
});

test('shows a binary file as a download instead of source text', async () => {
  const notes = blob('notes.bin', 'x', 2);
  notes.content = 'AEE=';
  const browser = await mountBrowser({ '': [notes], 'notes.bin': notes }, 'notes.bin');
  try {
    await browser.waitFor(
      () => browser.root.textContent?.includes('repoFileView.binaryFile') === true
    );
    expect(browser.root.querySelector('.repo-file-view__line-content')).toBeNull();
    expect(browser.root.textContent).toContain('repoFileView.binaryFileHint');

    browser.root.querySelector<HTMLAnchorElement>('[aria-label="repoFileView.download"]')?.click();
    expect(browser.downloads).toEqual(['notes.bin']);
  } finally {
    await browser.cleanup();
  }
});
