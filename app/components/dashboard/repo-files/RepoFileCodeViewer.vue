<script setup lang="ts">
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  LoaderCircleIcon,
  TextWrapIcon,
} from '@lucide/vue';
import type { HighlighterCore, ThemeRegistration } from 'shiki';
import type { BundledLanguage } from 'shiki/langs';
import { computed, ref, shallowRef, watch } from 'vue';

import type { ShikiDarkThemeId, ShikiLightThemeId } from '#shared/types/user-settings';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import type { RepoFileContent } from '~/composables/useRepoFiles';

const { file } = defineProps<{
  file: RepoFileContent;
}>();

const { t } = useI18n();
const { settings } = useUserSettings();

const wordWrap = ref(false);
const copied = ref(false);
const highlighter = shallowRef<HighlighterCore | null>(null);
const highlightedHtml = ref('');
const highlightLoading = ref(false);
const loadedHighlighterLanguages = new Set<string>();
const loadedHighlighterThemeKeys = new Set<string>();
const highlighterThemePromises = new Map<string, Promise<RepoFileHighlighterThemes>>();
const highlightRequestId = ref(0);
let bundledLanguagesPromise: Promise<BundledLanguages> | null = null;

type BundledLanguages = (typeof import('shiki/langs'))['bundledLanguages'];

interface RepoFileThemeSelection {
  light: ShikiLightThemeId;
  dark: ShikiDarkThemeId;
}

interface RepoFileHighlighterThemes {
  key: string;
  light: ThemeRegistration;
  dark: ThemeRegistration;
}

const fileBytes = computed(() => decodeRepoFileBase64(file.content));
const decodedContent = computed(() => decodeRepoFileText(fileBytes.value));
const isBinaryFile = computed(() => isBinaryRepoFile(fileBytes.value));
const fileExtension = computed(() => repoFileExtension(file.path));
const fileName = computed(() => {
  const parts = file.path.split('/');
  return parts[parts.length - 1] || '';
});
const currentThemeSelection = computed<RepoFileThemeSelection>(() => ({
  light: settings.value.appearance.shikiLightTheme,
  dark: settings.value.appearance.shikiDarkTheme,
}));

const loadBundledLanguages = (): Promise<BundledLanguages> => {
  if (!bundledLanguagesPromise) {
    bundledLanguagesPromise = import('shiki/langs').then((module) => module.bundledLanguages);
    bundledLanguagesPromise.catch(() => {
      bundledLanguagesPromise = null;
    });
  }

  return bundledLanguagesPromise;
};

const getThemeSelectionKey = ({ light, dark }: RepoFileThemeSelection) => `${light}:${dark}`;

const loadHighlighterThemes = (
  selection: RepoFileThemeSelection
): Promise<RepoFileHighlighterThemes> => {
  const key = getThemeSelectionKey(selection);
  let themes = highlighterThemePromises.get(key);

  if (!themes) {
    themes = Promise.all([loadShikiTheme(selection.light), loadShikiTheme(selection.dark)])
      .then(([light, dark]) => ({
        key,
        light,
        dark,
      }))
      .catch((err) => {
        highlighterThemePromises.delete(key);
        throw err;
      });
    highlighterThemePromises.set(key, themes);
  }

  return themes;
};

const loadLanguageRegistration = async (language: string) => {
  if (language === 'text' || loadedHighlighterLanguages.has(language)) return;

  const bundledLanguages = await loadBundledLanguages();
  const loadLanguage = bundledLanguages[language as BundledLanguage];
  if (!loadLanguage) return;

  const module = await loadLanguage();
  const registrations = [module.default ?? module].flat();
  await highlighter.value?.loadLanguage(...registrations);
  loadedHighlighterLanguages.add(language);
};

const initHighlighter = async (language: string, themes: RepoFileHighlighterThemes) => {
  if (highlighter.value) {
    const themeRegistration = loadedHighlighterThemeKeys.has(themes.key)
      ? Promise.resolve()
      : highlighter.value.loadTheme(themes.light, themes.dark).then(() => {
          loadedHighlighterThemeKeys.add(themes.key);
        });

    await Promise.all([themeRegistration, loadLanguageRegistration(language)]);
    return;
  }

  try {
    const { createHighlighter } = await import('shiki');

    highlighter.value = await createHighlighter({
      themes: [themes.light, themes.dark],
      langs: [],
    });
    loadedHighlighterThemeKeys.add(themes.key);
    await loadLanguageRegistration(language);
  } catch (err) {
    console.error('Failed to initialize highlighter:', err);
  }
};

const highlightCode = async () => {
  const requestId = highlightRequestId.value + 1;
  highlightRequestId.value = requestId;

  if (isBinaryFile.value) {
    highlightedHtml.value = '';
    highlightLoading.value = false;
    return;
  }

  highlightLoading.value = true;

  try {
    const language = resolveRepoFileLanguage(fileExtension.value);
    const themes = await loadHighlighterThemes(currentThemeSelection.value);
    await initHighlighter(language, themes);
    if (!highlighter.value) return;

    const code = decodedContent.value;

    // Limit highlighting to prevent freezing on huge files
    if (code.length > 500_000) {
      if (requestId !== highlightRequestId.value) return;

      highlightedHtml.value = '';
      return;
    }

    const html = highlighter.value.codeToHtml(code, {
      lang: language,
      themes: {
        light: themes.light,
        dark: themes.dark,
      },
      transformers: [
        {
          line(node, line) {
            node.properties['data-line'] = line;
          },
        },
      ],
    });
    if (requestId !== highlightRequestId.value) return;

    highlightedHtml.value = html;
  } catch {
    if (requestId !== highlightRequestId.value) return;

    highlightedHtml.value = '';
  } finally {
    if (requestId === highlightRequestId.value) {
      highlightLoading.value = false;
    }
  }
};

const copyContent = async () => {
  if (!decodedContent.value) return;
  try {
    await navigator.clipboard.writeText(decodedContent.value);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    // Silently fail
  }
};

const downloadFile = () => {
  const blob = new Blob([fileBytes.value], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName.value;
  anchor.click();
  URL.revokeObjectURL(url);
};

watch(
  () => [file, settings.value.appearance.shikiLightTheme, settings.value.appearance.shikiDarkTheme],
  () => {
    void highlightCode();
  },
  { immediate: true }
);
</script>

<template>
  <div class="repo-file-view__viewer">
    <div class="repo-file-view__toolbar">
      <div class="repo-file-view__toolbar-left">
        <span class="repo-file-view__file-name">
          <FileIcon :size="14" aria-hidden="true" />
          {{ fileName }}
        </span>
      </div>
      <div class="repo-file-view__toolbar-right">
        <button
          v-if="!isBinaryFile"
          type="button"
          class="repo-file-view__toolbar-button"
          :class="{ 'repo-file-view__toolbar-button--active': wordWrap }"
          :aria-label="t('repoFileView.toggleWrap')"
          :title="t('repoFileView.toggleWrap')"
          @click="wordWrap = !wordWrap"
        >
          <TextWrapIcon :size="14" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="repo-file-view__toolbar-button"
          :aria-label="t('repoFileView.copyContent')"
          :title="t('repoFileView.copyContent')"
          @click="copyContent"
        >
          <CheckIcon
            v-if="copied"
            :size="14"
            aria-hidden="true"
            class="repo-file-view__copied-icon"
          />
          <CopyIcon v-else :size="14" aria-hidden="true" />
        </button>
        <a
          :href="file.download_url || undefined"
          download
          class="repo-file-view__toolbar-button"
          :aria-label="t('repoFileView.download')"
          :title="t('repoFileView.download')"
          @click.prevent="downloadFile"
        >
          <DownloadIcon :size="14" aria-hidden="true" />
        </a>
      </div>
    </div>

    <div v-if="isBinaryFile" class="repo-file-view__binary">
      <FileIcon :size="32" aria-hidden="true" />
      <p class="repo-file-view__binary-title">{{ t('repoFileView.binaryFile') }}</p>
      <p class="repo-file-view__binary-hint">{{ t('repoFileView.binaryFileHint') }}</p>
      <button
        type="button"
        class="gp-btn gp-btn--small gp-btn--light repo-file-view__binary-download"
        @click="downloadFile"
      >
        <DownloadIcon :size="14" aria-hidden="true" />
        <span>{{ t('repoFileView.download') }}</span>
      </button>
    </div>

    <ScrollArea
      v-else
      axis="both"
      :class="['repo-file-view__code-wrapper', { 'repo-file-view__code-wrapper--wrap': wordWrap }]"
    >
      <div v-if="highlightLoading" class="repo-file-view__highlight-loading">
        <LoaderCircleIcon :size="16" class="spin-animation" />
      </div>
      <!-- v-html: Shiki codeToHtml escapes source text and generates the markup. -->
      <div v-else-if="highlightedHtml" class="repo-file-view__code" v-html="highlightedHtml" />
      <div v-else class="repo-file-view__code-plain">
        <table class="repo-file-view__code-table">
          <tbody>
            <tr
              v-for="(line, index) in decodedContent.split('\n')"
              :key="index"
              class="repo-file-view__code-line"
            >
              <td class="repo-file-view__line-number">{{ index + 1 }}</td>
              <td class="repo-file-view__line-content">{{ line }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </ScrollArea>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-file-view__viewer {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.repo-file-view__toolbar {
  min-height: 2.5rem;
  padding: 0.35rem 0.75rem;
  border-bottom: 1px solid var(--gitpulse-border);
  background: var(--gitpulse-surface-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex: none;
}

.repo-file-view__toolbar-left {
  display: flex;
  align-items: center;
  min-width: 0;
  overflow: hidden;
}

.repo-file-view__file-name {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  flex: 1;
  min-width: 0;
  color: var(--gitpulse-text-strong);
  font-size: 0.82rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.repo-file-view__toolbar-right {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex: none;
}

.repo-file-view__toolbar-button {
  width: 1.75rem;
  height: 1.75rem;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  text-decoration: none;

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text-strong);
    }
  }
}

.repo-file-view__toolbar-button--active {
  background: var(--gitpulse-info-soft);
  color: var(--gitpulse-info);

  // An engaged toggle keeps its own fill when a pointer arrives: the icon deepens in place
  // instead, the way the file's other toolbar icons answer a hover.
  @include hover-only {
    &:hover {
      background: var(--gitpulse-info-soft);
      color: color-mix(in srgb, var(--gitpulse-info) 80%, var(--gitpulse-text-strong));
    }
  }
}

.repo-file-view__copied-icon {
  color: var(--gitpulse-success);
}

.repo-file-view__binary {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--gitpulse-text-muted);
  padding: 2rem;
}

.repo-file-view__binary-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--gitpulse-text-strong);
}

.repo-file-view__binary-hint {
  margin: 0;
  font-size: 0.82rem;
  text-align: center;
}

.repo-file-view__binary-download {
  margin-top: 0.75rem;
}

.repo-file-view__code-wrapper {
  // The line-number gutter the highlighted code draws: the number's own column, then the
  // gap that separates it from the code. One declaration feeds both the generated number
  // and the indent a folded row hangs from, so the two cannot drift apart.
  --repo-file-view-code-number-width: 3rem;
  --repo-file-view-code-number-gap: 1rem;

  flex: 1;
  min-height: 0;
  background: var(--gitpulse-surface);
}

.repo-file-view__highlight-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  color: var(--gitpulse-text-muted);
}

.repo-file-view__code {
  font-family: var(--gitpulse-code-font-family);
  font-size: 0.82rem;
  line-height: 1.6;

  :deep(.shiki) {
    min-height: 100%;
  }

  :deep(pre) {
    margin: 0;
    padding: 0.75rem;
    overflow: visible;
  }

  :deep(code) {
    display: block;
  }

  :deep(.line) {
    display: inline-block;
    width: 100%;
    padding: 0 0.75rem;
    min-height: 1.6em;

    // The wash belongs to the line box rather than to a row, so a folded line answers the
    // pointer with one tint over every row it occupies — the same answer the fallback
    // table gives with its <tr>.
    @include hover-only {
      &:hover {
        background: var(--gitpulse-surface-hover);
      }
    }
  }

  :deep(.line[data-line]) {
    position: relative;

    &::before {
      content: attr(data-line);
      display: inline-block;
      width: var(--repo-file-view-code-number-width);
      margin-right: var(--repo-file-view-code-number-gap);
      text-align: right;
      color: var(--gitpulse-text-muted);
      opacity: 0.5;
      font-size: 0.75rem;
      user-select: none;
      pointer-events: none;
    }
  }
}

.repo-file-view__code-plain {
  font-family: var(--gitpulse-code-font-family);
  font-size: 0.82rem;
  line-height: 1.6;
  color: var(--gitpulse-text-strong);
}

.repo-file-view__code-table {
  width: 100%;
  border-collapse: collapse;
}

.repo-file-view__code-line {
  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
    }
  }
}

.repo-file-view__line-number {
  width: 3rem;
  padding: 0 0.75rem 0 0.75rem;
  text-align: right;
  color: var(--gitpulse-text-muted);
  opacity: 0.5;
  font-size: 0.75rem;
  user-select: none;
  vertical-align: top;
  border-right: 1px solid var(--gitpulse-border);
}

.repo-file-view__line-content {
  padding: 0 0.75rem;
  white-space: pre;
}

// A reflowed line keeps the number in its own column: the first row starts in the gutter
// (text-indent), and every row after it clears the gutter and starts under the code
// (padding-left), so a folded line never reads as a new line at column zero. The fallback
// table needs no indent — its number and code are separate columns.
.repo-file-view__code-wrapper--wrap {
  :deep(.line),
  .repo-file-view__line-content {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  :deep(.line[data-line]) {
    padding-left: calc(
      0.75rem + var(--repo-file-view-code-number-width) + var(--repo-file-view-code-number-gap)
    );
    text-indent: calc(
      -1 * (var(--repo-file-view-code-number-width) + var(--repo-file-view-code-number-gap))
    );
  }
}
</style>

<style lang="scss">
html[data-color-mode='dark'] .repo-file-view__code .shiki {
  background-color: var(--shiki-dark-bg, var(--gitpulse-surface)) !important;
  color: var(--shiki-dark, var(--gitpulse-text-strong)) !important;
}

html[data-color-mode='dark'] .repo-file-view__code .shiki span {
  color: var(--shiki-dark, inherit) !important;
}
</style>
