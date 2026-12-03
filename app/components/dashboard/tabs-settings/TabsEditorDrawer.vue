<script setup lang="ts">
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderOpenIcon,
  ListFilterIcon,
  PlusIcon,
  RadarIcon,
  SearchIcon,
  XIcon,
} from '@lucide/vue';

import SearchResultPreview from '~/components/dashboard/SearchResultPreview.vue';
import GitHubSearchAstPanel from '~/components/dashboard/tabs-settings/GitHubSearchAstPanel.vue';
import GitHubSearchSyntaxEditor from '~/components/dashboard/tabs-settings/GitHubSearchSyntaxEditor.vue';
import GitHubIcon from '~/components/ui/GitHubIcon.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import type { TabsSettingsPageState } from '~/composables/useTabsSettingsPage';

const { model } = defineProps<{
  model: TabsSettingsPageState;
}>();

const {
  t,
  endpointOptions,
  subtitleModeOptions,
  newTab,
  previewLoading,
  previewError,
  previewResult,
  previewPage,
  previewTotalPages,
  isEditing,
  editorTitle,
  editorCaption,
  selectedGroupExists,
  selectedGroupName,
  searchSyntaxAst,
  hasSearchSyntaxFeedback,
  operatorWarningMessage,
  canSaveTab,
  saveValidationMessage,
  githubPreviewUrl,
  handleSubtitleInput,
  setSubtitleMode,
  setSearchEndpoint,
  closeEditor,
  handleSaveTab,
  goToPreviewPage,
} = model;
</script>
<template>
  <aside
    class="editor-drawer"
    role="dialog"
    aria-modal="false"
    :aria-label="editorTitle"
    @keydown.esc.stop="closeEditor"
  >
    <header class="drawer-header">
      <div class="drawer-header__titles">
        <h2 class="drawer-title">{{ editorTitle }}</h2>
        <p class="drawer-caption">
          {{ editorCaption }}
        </p>
      </div>
      <span class="destination-chip" :title="editorCaption">
        <FolderOpenIcon :size="12" aria-hidden="true" />
        <span>{{ selectedGroupName }}</span>
      </span>
      <button
        class="gp-btn gp-btn--ghost drawer-close"
        type="button"
        :aria-label="t('dashboard.tabsSettings.closeEditorLabel')"
        @click="closeEditor"
      >
        <XIcon :size="16" />
      </button>
    </header>

    <ScrollArea class="drawer-body" media="(max-width: 1160px)">
      <div class="drawer-body-flow">
        <ScrollArea class="drawer-form" media="(min-width: 1161px)">
          <div class="gp-field">
            <label class="gp-label">{{ t('dashboard.tabsSettings.viewNameLabel') }}</label>
            <div class="gp-control gp-control--icon-left">
              <input v-model="newTab.name" class="gp-input" type="text" />
              <span class="gp-control__icon"><SearchIcon :size="16" /></span>
            </div>
          </div>

          <div class="gp-field">
            <div class="subtitle-label-row">
              <label class="gp-label subtitle-label-row__label" for="new-tab-subtitle">
                {{ t('dashboard.tabsSettings.viewSubtitleLabel') }}
              </label>
              <div
                class="segmented-row subtitle-mode-row"
                role="radiogroup"
                :aria-label="t('dashboard.tabsSettings.viewSubtitleLabel')"
              >
                <button
                  v-for="option in subtitleModeOptions"
                  :key="option.value"
                  class="segmented-button is-subtitle-mode"
                  :class="{ 'is-active': newTab.subtitleMode === option.value }"
                  type="button"
                  role="radio"
                  :aria-checked="newTab.subtitleMode === option.value"
                  @click="setSubtitleMode(option.value)"
                >
                  {{ t(option.labelKey) }}
                </button>
              </div>
            </div>
            <div v-if="newTab.subtitleMode === 'custom'" class="gp-control gp-control--icon-left">
              <input
                id="new-tab-subtitle"
                class="gp-input"
                type="text"
                :value="newTab.subtitle"
                @input="handleSubtitleInput"
              />
              <span class="gp-control__icon"><ListFilterIcon :size="16" /></span>
            </div>
            <p v-if="newTab.subtitleMode === 'none'" class="gp-help subtitle-auto-hint">
              {{ t('dashboard.tabsSettings.noSubtitleHint') }}
            </p>
          </div>

          <section class="search-fields-panel">
            <div class="section-label-row search-fields-panel__header">
              <div class="section-label">
                <span class="section-icon is-query" aria-hidden="true">
                  <ListFilterIcon :size="13" />
                </span>
                <span>{{ t('dashboard.tabsSettings.searchSyntaxLabel') }}</span>
              </div>
              <div class="search-section-actions">
                <a
                  class="github-test-link"
                  :href="githubPreviewUrl"
                  target="_blank"
                  rel="noreferrer"
                >
                  <GitHubIcon :size="13" aria-hidden="true" />
                  <span>{{ t('dashboard.tabsSettings.testInGithub') }}</span>
                </a>
              </div>
            </div>

            <div class="endpoint-row">
              <span class="endpoint-row__label">{{
                t('dashboard.tabsSettings.endpointLabel')
              }}</span>
              <div
                class="segmented-row"
                role="radiogroup"
                :aria-label="t('dashboard.tabsSettings.endpointLabel')"
              >
                <button
                  v-for="endpoint in endpointOptions"
                  :key="endpoint.value"
                  class="segmented-button"
                  :class="{ 'is-active': newTab.query.endpoint === endpoint.value }"
                  type="button"
                  role="radio"
                  :aria-checked="newTab.query.endpoint === endpoint.value"
                  @click="setSearchEndpoint(endpoint.value)"
                >
                  {{ t(endpoint.labelKey) }}
                </button>
              </div>
            </div>

            <div class="gp-field">
              <label class="gp-label">{{
                t('dashboard.tabsSettings.searchSyntaxInputLabel')
              }}</label>
              <GitHubSearchSyntaxEditor
                v-model="newTab.query.syntax"
                :ast="searchSyntaxAst"
                :placeholder="t('dashboard.tabsSettings.searchSyntaxPlaceholder')"
              />
            </div>

            <GitHubSearchAstPanel
              v-if="hasSearchSyntaxFeedback"
              :ast="searchSyntaxAst"
              :operator-warning-message="operatorWarningMessage"
              :t="t"
            />
          </section>
        </ScrollArea>
        <aside class="drawer-preview">
          <div class="pr-header">
            <div class="section-label drawer-preview__label">
              <span class="section-icon is-preview" aria-hidden="true">
                <RadarIcon :size="13" />
              </span>
              <span>{{ t('dashboard.tabsSettings.previewLabel') }}</span>
            </div>
            <div class="preview-pagination">
              <button
                type="button"
                class="preview-page-btn"
                :disabled="previewPage <= 1"
                :aria-label="t('dashboard.pagination.previous')"
                @click="goToPreviewPage(Math.max(1, previewPage - 1))"
              >
                <ChevronLeftIcon :size="14" aria-hidden="true" />
              </button>
              <span class="preview-page-info">
                {{
                  t('dashboard.tabsSettings.previewPage', {
                    page: previewPage,
                    total: previewTotalPages,
                  })
                }}
              </span>
              <button
                type="button"
                class="preview-page-btn"
                :disabled="previewPage >= previewTotalPages"
                :aria-label="t('dashboard.pagination.next')"
                @click="goToPreviewPage(Math.min(previewTotalPages, previewPage + 1))"
              >
                <ChevronRightIcon :size="14" aria-hidden="true" />
              </button>
            </div>
          </div>
          <ScrollArea class="preview-content">
            <SearchResultPreview
              :items="previewResult?.items ?? null"
              :loading="previewLoading"
              :error="previewError"
              :loading-label="t('dashboard.tabsSettings.previewLoading')"
              :waiting-label="t('dashboard.tabsSettings.previewWaiting')"
              :empty-label="t('dashboard.tabsSettings.previewEmptyResults')"
            />
          </ScrollArea>
        </aside>
      </div>
    </ScrollArea>

    <footer class="drawer-footer">
      <button class="gp-btn gp-btn--light drawer-cancel-btn" type="button" @click="closeEditor">
        {{ t('dashboard.tabsSettings.cancelEditorButton') }}
      </button>
      <button
        class="gp-btn drawer-save-btn"
        type="button"
        :disabled="!canSaveTab"
        :title="saveValidationMessage || undefined"
        @click="handleSaveTab"
      >
        <PlusIcon v-if="!isEditing" :size="14" />
        <CheckIcon v-else :size="14" />
        <span>{{
          isEditing
            ? t('dashboard.tabsSettings.saveViewButton')
            : t('dashboard.tabsSettings.createViewButton')
        }}</span>
      </button>
    </footer>
  </aside>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.editor-drawer {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 41;
  display: grid;
  grid-template-rows: auto 1fr auto;
  width: min(68rem, 94vw);
  border-left: 1px solid var(--gitpulse-border);
  background: var(--gitpulse-surface);
  box-shadow: var(--gitpulse-shadow-raised);
}

.drawer-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--gitpulse-border);
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 65%, transparent);
}

.drawer-header__titles {
  min-width: 0;
  flex: 1 1 auto;
}

.drawer-title {
  margin: 0;
  color: var(--gitpulse-text-strong);
  font-size: 1.05rem;
  font-weight: 800;
}

.drawer-caption {
  margin: 0.15rem 0 0;
  overflow: hidden;
  color: var(--gitpulse-text-muted);
  font-size: 0.76rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.destination-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  max-width: 14rem;
  flex: 0 0 auto;
  padding: 0.18rem 0.55rem;
  border: 1px solid color-mix(in srgb, var(--gitpulse-accent) 24%, transparent);
  border-radius: 999px;
  color: var(--gitpulse-accent);
  background: var(--gitpulse-accent-soft);
  font-size: 0.74rem;
  font-weight: 700;
}

.destination-chip svg {
  flex: 0 0 auto;
}

.destination-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drawer-close {
  flex: 0 0 auto;
  width: 2.1rem;
  height: 2.1rem;
  padding: 0;
  color: var(--gitpulse-text-muted);
}

@include hover-only {
  .drawer-close:hover {
    color: var(--gitpulse-danger);
    background: var(--gitpulse-danger-soft);
  }
}

.drawer-body {
  min-height: 0;
}

.drawer-body-flow {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  min-height: 0;
  height: 100%;
}

.drawer-form,
.drawer-preview {
  min-width: 0;
  padding: 1.15rem 1.25rem 1.5rem;
  overflow-x: hidden;
}

.drawer-preview {
  border-left: 1px solid var(--gitpulse-border);
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 45%, transparent);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.drawer-preview__label {
  margin-bottom: 0;
}

.pr-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.25rem 0.7rem;
  min-height: 2rem;
  flex: 0 0 auto;
  padding-bottom: 0.55rem;
}

.preview-content {
  flex: 1;
  min-height: 0;
}

.preview-content :deep(.search-result-preview) {
  min-height: 100%;
}

.drawer-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.6rem;
  padding: 0.85rem 1.25rem;
  border-top: 1px solid var(--gitpulse-border);
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 65%, transparent);
}

.drawer-cancel-btn {
  font-weight: 600;
}

.drawer-save-btn {
  gap: 0.4rem;
  min-width: 13rem;
  justify-content: center;
  border-color: transparent;
  color: #ffffff;
  background: var(--gitpulse-primary-solid) !important;
  font-weight: 700;

  @include hover-only {
    &:hover:not(:disabled) {
      color: #ffffff;
      background: var(--gitpulse-primary-solid-hover);
    }
  }

  &:active:not(:disabled) {
    background: var(--gitpulse-primary-solid-hover);
  }

  &:disabled {
    opacity: 0.5;
  }
}

/* ------------------------------ Section labels ----------------------------- */

.section-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.search-section-actions {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.45rem;
  min-width: 0;
}

.github-test-link {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: 1.6rem;
  padding: 0.2rem 0.5rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  color: var(--gitpulse-accent);
  background: var(--gitpulse-surface);
  font-size: 0.72rem;
  font-weight: 650;
  text-decoration: none;
  white-space: nowrap;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;

  svg {
    fill: currentColor;
  }

  @include hover-only {
    &:hover {
      border-color: color-mix(in srgb, var(--gitpulse-accent) 36%, transparent);
      color: var(--gitpulse-accent);
      background: color-mix(in srgb, var(--gitpulse-accent) 12%, var(--gitpulse-surface));
    }
  }
}

.section-label {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--gitpulse-text-strong);
  font-size: 0.72rem;
  font-weight: 750;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.section-icon {
  display: inline-grid;
  width: 1.45rem;
  height: 1.45rem;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 6px;
  color: var(--gitpulse-accent);
  background: var(--gitpulse-accent-soft);
}

.section-icon.is-query {
  color: var(--gitpulse-purple);
  background: var(--gitpulse-purple-soft);
}

.section-icon.is-preview {
  color: var(--gitpulse-success);
  background: var(--gitpulse-success-soft);
}

/* ------------------------------- Editor form ------------------------------- */

.search-fields-panel {
  padding: 0.85rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 72%, transparent);
}

.subtitle-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.35rem;
}

.subtitle-auto-hint {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.subtitle-mode-row {
  flex-shrink: 0;
}

.segmented-button.is-subtitle-mode {
  min-height: 1.55rem;
  padding: 0.15rem 0.45rem;
  font-size: 0.7rem;
}

.segmented-row {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.segmented-button {
  border: 1px solid var(--gitpulse-border);
  color: var(--gitpulse-text);
  background: var(--gitpulse-surface);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease;
}

.segmented-button {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: 1.85rem;
  padding: 0.25rem 0.55rem;
  border-radius: 999px;
  font-size: 0.76rem;
  font-weight: 650;
  white-space: nowrap;
}

@include hover-only {
  .segmented-button:hover {
    border-color: color-mix(in srgb, var(--gitpulse-accent) 36%, transparent);
    color: var(--gitpulse-accent);
    background: color-mix(in srgb, var(--gitpulse-accent) 14%, var(--gitpulse-surface));
  }
}

.segmented-button.is-active {
  --active: var(--seg-active-bg, var(--gitpulse-accent));
  border-color: var(--seg-active-border, var(--active));
  color: #ffffff;
  background: var(--active);
  box-shadow: 0 1px 3px color-mix(in srgb, var(--active) 30%, transparent);
}

.endpoint-row {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  margin-bottom: 0.85rem;
}

.endpoint-row__label {
  flex: 0 0 auto;
  color: var(--gitpulse-text-muted);
  font-size: 0.72rem;
  font-weight: 650;
}

/* ------------------------------ Live preview ------------------------------- */

.preview-pagination {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.preview-page-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 1px solid var(--gitpulse-border);
  border-radius: 5px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    background 0.15s ease,
    border-color 0.15s ease;

  @include hover-only {
    &:hover:not(:disabled) {
      background: var(--gitpulse-accent-soft);
      border-color: var(--gitpulse-accent);
      color: var(--gitpulse-accent);
    }
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.preview-page-info {
  font-size: 0.75rem;
  font-weight: 650;
  color: var(--gitpulse-text);
  min-width: 5rem;
  text-align: center;
}

/* ------------------------------- Responsive -------------------------------- */

@media (max-width: 1160px) {
  .drawer-body {
    display: block;
  }

  .drawer-body-flow {
    display: grid;
    grid-template-columns: 1fr;
    height: auto;
  }

  .drawer-form,
  .drawer-preview {
    overflow-y: visible;
  }

  .drawer-preview {
    border-left: 0;
    border-top: 1px solid var(--gitpulse-border);
  }

  .editor-drawer {
    width: min(46rem, 100vw);
  }
}

@media (max-width: 820px) {
  .editor-drawer {
    width: 100vw;
    border-left: 0;
  }

  .endpoint-row {
    flex-wrap: wrap;
  }

  .drawer-header {
    flex-wrap: wrap;
  }
}

html.dark .segmented-button,
html.dark .github-test-link,
html.dark .preview-page-btn {
  background: var(--gitpulse-surface);
}

html.dark .segmented-button.is-active {
  background: var(--gitpulse-accent-soft);
  border-color: color-mix(in srgb, var(--gitpulse-accent) 30%, transparent);
  color: var(--gitpulse-accent);
}

html.dark .search-fields-panel {
  background: var(--gitpulse-surface-muted);
}

html.dark .editor-drawer {
  background: var(--gitpulse-shell-bg);
}

html.dark .drawer-header,
html.dark .drawer-footer {
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 80%, transparent);
}

html.dark .drawer-preview {
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 55%, transparent);
}

html.dark .section-icon.is-query {
  background: var(--gitpulse-purple-soft);
  color: var(--gitpulse-purple);
}

.subtitle-label-row .subtitle-label-row__label {
  margin-bottom: 0;
}

.search-fields-panel__header {
  margin-bottom: 0.75rem;
}
</style>
