<script setup lang="ts">
import { LayersIcon, PlusIcon } from '@lucide/vue';

import TabsEditorDrawer from '~/components/dashboard/tabs-settings/TabsEditorDrawer.vue';
import TabsLibraryPanel from '~/components/dashboard/tabs-settings/TabsLibraryPanel.vue';
import type { TabsSettingsPageState } from '~/composables/useTabsSettingsPage';

const { model } = defineProps<{
  model: TabsSettingsPageState;
}>();

const { t, editorOpen, startNewTab, closeEditor } = model;
</script>

<template>
  <div class="tabs-settings-page" @keydown.escape="closeEditor">
    <header class="settings-header">
      <div class="settings-header__icon" aria-hidden="true">
        <LayersIcon :size="20" />
      </div>
      <div class="settings-header__copy">
        <h1 class="settings-header__title">{{ t('dashboard.tabsSettings.pageTitle') }}</h1>
        <p class="settings-header__subtitle">{{ t('dashboard.tabsSettings.heroSubtitle') }}</p>
      </div>
      <button class="gp-btn gp-btn--small new-view-btn" type="button" @click="startNewTab">
        <PlusIcon :size="14" aria-hidden="true" />
        <span>{{ t('dashboard.tabsSettings.editorTitle') }}</span>
      </button>
    </header>

    <TabsLibraryPanel :model="model" />

    <Transition name="scrim">
      <div v-if="editorOpen" class="editor-scrim" aria-hidden="true" @click="closeEditor" />
    </Transition>
    <Transition name="drawer">
      <TabsEditorDrawer v-if="editorOpen" :model="model" />
    </Transition>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.tabs-settings-page {
  width: 100%;
  min-height: 100%;
  max-width: 62rem;
  margin: 0 auto;
  padding: 1.5rem 1.25rem 3rem;
}

/* --------------------------------- Header ---------------------------------- */

.settings-header {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  padding-bottom: 1.15rem;
  margin-bottom: 1.25rem;
  border-bottom: 1px solid var(--gitpulse-border);
}

.settings-header__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  flex: 0 0 auto;
  border-radius: 10px;
  color: var(--gitpulse-accent);
  background: var(--gitpulse-accent-soft);
}

.settings-header__copy {
  min-width: 0;
  flex: 1 1 auto;
}

.settings-header__title {
  margin: 0 0 0.15rem;
  color: var(--gitpulse-text-strong);
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.settings-header__subtitle {
  margin: 0;
  color: var(--gitpulse-text-muted);
  font-size: 0.82rem;
  line-height: 1.4;
}

.new-view-btn {
  flex: 0 0 auto;
  gap: 0.35rem;
  height: 2.25rem;
  padding-inline: 0.85rem;
  border-color: transparent;
  color: #ffffff;
  background: var(--gitpulse-primary-solid);
  font-weight: 650;
  transition:
    background 0.15s ease,
    color 0.15s ease;

  &:active:not(:disabled) {
    background: var(--gitpulse-primary-solid-hover);
  }
}

@include hover-only {
  .new-view-btn:hover {
    color: #ffffff;
    background: var(--gitpulse-primary-solid-hover);
  }
}

/* -------------------------------- Editor scrim ----------------------------- */

.editor-scrim {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: var(--gitpulse-overlay-bg);
}

.scrim-enter-active,
.scrim-leave-active {
  transition: opacity 0.22s ease;
}

.scrim-enter-from,
.scrim-leave-to {
  opacity: 0;
}

.drawer-enter-active {
  transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.drawer-leave-active {
  transition: transform 0.2s cubic-bezier(0.4, 0, 1, 1);
}

.drawer-enter-from,
.drawer-leave-to {
  transform: translateX(102%);
}

@media (max-width: 820px) {
  .settings-header {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .settings-header__copy {
    flex-basis: calc(100% - 3.35rem);
  }

  .new-view-btn {
    margin-left: 3.35rem;
  }
}
</style>
