<script setup lang="ts">
import { BellIcon, ChevronLeftIcon, LinkIcon, PaletteIcon } from '@lucide/vue';
import type { Component } from 'vue';
import { computed, nextTick, onMounted, shallowRef } from 'vue';

import DashboardOverlayFrame from '~/components/dashboard/overlay/DashboardOverlayFrame.vue';
import SettingsAppearancePanel from '~/components/dashboard/settings/SettingsAppearancePanel.vue';
import SettingsCategoryNav from '~/components/dashboard/settings/SettingsCategoryNav.vue';
import SettingsNavigationPanel from '~/components/dashboard/settings/SettingsNavigationPanel.vue';
import SettingsNotificationsPanel from '~/components/dashboard/settings/SettingsNotificationsPanel.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import { useUserSettings } from '~/composables/useUserSettings';

const { t } = useI18n();
const { goBackToPreviousPage, goToDashboardHome, shouldShowHomeButton } = useNavigationRouting();
const { loading, error, loadSettings } = useUserSettings();

// SEO: settings page title
usePageMeta(t('dashboard.settings.pageTitle'));

const SETTINGS_CATEGORY_IDS = ['appearance', 'notifications', 'navigation'] as const;

type SettingsCategory = (typeof SETTINGS_CATEGORY_IDS)[number];

const activeSettingsCategory = shallowRef<SettingsCategory>('appearance');
const mobileDetailOpen = shallowRef(false);
const settingsMainRef = shallowRef<HTMLElement | null>(null);
const settingsCategoryMeta = {
  appearance: {
    icon: PaletteIcon,
    titleKey: 'dashboard.settings.appearanceTitle',
    descriptionKey: 'dashboard.settings.appearanceDescription',
  },
  notifications: {
    icon: BellIcon,
    titleKey: 'dashboard.settings.notificationBehaviorTitle',
    descriptionKey: 'dashboard.settings.notificationBehaviorDescription',
  },
  navigation: {
    icon: LinkIcon,
    titleKey: 'dashboard.settings.navigationTitle',
    descriptionKey: 'dashboard.settings.navigationDescription',
  },
} satisfies Record<
  SettingsCategory,
  {
    icon: Component;
    titleKey: string;
    descriptionKey: string;
  }
>;

const settingsCategoryItems = computed(() =>
  SETTINGS_CATEGORY_IDS.map((id) => ({
    id,
    icon: settingsCategoryMeta[id].icon,
    title: t(settingsCategoryMeta[id].titleKey),
    description: t(settingsCategoryMeta[id].descriptionKey),
  }))
);

const activeSettingsCategoryMeta = computed(
  () => settingsCategoryMeta[activeSettingsCategory.value]
);

const isSettingsCategory = (value: string): value is SettingsCategory => {
  return SETTINGS_CATEGORY_IDS.includes(value as SettingsCategory);
};

const resetSettingsScroll = () => {
  void nextTick(() => settingsMainRef.value?.scrollTo({ top: 0 }));
};

const openSettingsCategory = (categoryId: string) => {
  if (!isSettingsCategory(categoryId)) {
    return;
  }

  const switchesCategory = categoryId !== activeSettingsCategory.value;
  activeSettingsCategory.value = categoryId;
  mobileDetailOpen.value = true;

  // A switch scrolls once the incoming panel is mounted; snapping the outgoing one
  // would yank content the reader is still looking at.
  if (!switchesCategory) {
    resetSettingsScroll();
  }
};

const closeSettingsCategoryDetail = () => {
  mobileDetailOpen.value = false;
};

const handleBack = async () => {
  await goBackToPreviousPage();
};

const handleHome = async () => {
  await goToDashboardHome();
};

onMounted(() => {
  void loadSettings();
});
</script>

<template>
  <DashboardOverlayFrame
    :loading="loading"
    :loading-title="t('dashboard.settings.statusLoading')"
    loading-subtitle=""
    content-class="is-flush"
    :back-label="t('detailOverlay.back')"
    :home-label="t('detailOverlay.home')"
    :show-home-button="shouldShowHomeButton"
    @back="handleBack"
    @home="handleHome"
  >
    <div class="settings" :class="{ 'is-detail': mobileDetailOpen }">
      <ScrollArea
        class="settings__sidebar"
        media="(max-width: 860px)"
        role="complementary"
        content-class="settings__sidebar-flow"
      >
        <div class="settings__list-header">
          <h1 class="settings__list-title">{{ t('dashboard.settings.pageTitle') }}</h1>
        </div>
        <ScrollArea
          class="settings__nav"
          :aria-label="t('dashboard.settings.pageTitle')"
          media="(min-width: 861px)"
          role="navigation"
        >
          <span class="settings__nav-label">{{ t('dashboard.settings.pageTitle') }}</span>
          <SettingsCategoryNav
            :items="settingsCategoryItems"
            :active-id="activeSettingsCategory"
            @select="openSettingsCategory"
          />
        </ScrollArea>
      </ScrollArea>

      <!-- The dashboard layout already owns the `main` landmark; a second one nests inside it. -->
      <ScrollArea @scroll-element="settingsMainRef = $event" class="settings__main">
        <button
          class="settings__category-back"
          type="button"
          :aria-label="t('dashboard.settings.categoryDetailBack')"
          @click="closeSettingsCategoryDetail"
        >
          <ChevronLeftIcon :size="18" aria-hidden="true" />
          <span>{{ t('dashboard.settings.pageTitle') }}</span>
        </button>
        <Transition name="settings-panel" mode="out-in" @after-leave="resetSettingsScroll">
          <div :key="activeSettingsCategory" class="settings__content">
            <div class="settings__header">
              <div class="settings__header-icon">
                <component :is="activeSettingsCategoryMeta.icon" :size="20" />
              </div>
              <div>
                <h1 class="settings__title">{{ t(activeSettingsCategoryMeta.titleKey) }}</h1>
                <p class="settings__desc">
                  {{ t(activeSettingsCategoryMeta.descriptionKey) }}
                </p>
              </div>
            </div>

            <div v-if="error" class="settings__error">{{ error }}</div>

            <SettingsAppearancePanel v-if="activeSettingsCategory === 'appearance'" />
            <SettingsNotificationsPanel v-else-if="activeSettingsCategory === 'notifications'" />
            <SettingsNavigationPanel v-else />
          </div>
        </Transition>
      </ScrollArea>
    </div>
  </DashboardOverlayFrame>
</template>

<style scoped lang="scss">
.settings {
  display: flex;
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

/* ── Sidebar ── */
.settings__sidebar {
  width: 14rem;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  padding: 1.5rem 0;
  background: transparent;
}

.settings__list-header {
  display: none;
}

.settings__nav {
  flex: 1;
  padding: 0.75rem 0.5rem;
}

.settings__nav-label {
  display: block;
  padding: 0 0.5rem 0.35rem;
  color: var(--gitpulse-text-subtle);
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

.settings__category-back {
  display: none;
}

/* ── Main ── */
.settings__main {
  flex: 1;
  background: var(--gitpulse-surface);
}

:deep(.settings__sidebar-flow) {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}

.settings__content {
  max-width: 36rem;
  margin: 0 auto;
  padding: 2.5rem 2rem 4rem;
}

/* ── Header ── */
.settings__header {
  display: flex;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 2.5rem;
}

.settings__header-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 10px;
  background: var(--gitpulse-accent-soft);
  color: var(--gitpulse-accent);
  flex-shrink: 0;
}

.settings__title {
  margin: 0 0 0.15rem;
  color: var(--gitpulse-text-strong);
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  line-height: 1.2;
}

.settings__desc {
  margin: 0;
  color: var(--gitpulse-text-muted);
  font-size: 0.82rem;
  line-height: 1.4;
}

/* ── Error ── */
.settings__error {
  padding: 0.75rem 1rem;
  margin-bottom: 1.5rem;
  border-radius: 8px;
  background: var(--gitpulse-danger-soft);
  color: var(--gitpulse-danger);
  font-size: 0.82rem;
  font-weight: 500;
}

/* The sidebar pick animates the whole panel into place. The staged swap (`out-in`) is what
   keeps two panels from stacking, and it is also why the leaving panel needs a phone rule
   below: with no transition to watch, the stage would keep the old category on screen. */
@media screen and (min-width: 861px) {
  .settings-panel-enter-active {
    transition:
      opacity 0.18s ease,
      transform 0.18s cubic-bezier(0.22, 0.61, 0.36, 1);
    will-change: opacity, transform;
  }

  .settings-panel-leave-active {
    transition:
      opacity 0.1s ease-out,
      transform 0.1s ease-in;
    will-change: opacity, transform;
  }

  .settings-panel-enter-from {
    opacity: 0;
    transform: translateY(0.4rem);
  }

  .settings-panel-leave-to {
    opacity: 0;
    transform: translateY(-0.25rem);
  }
}

/* On phones the same pick is what reveals the detail pane, so the switch must read as one
   step: draw nothing of the outgoing category while the swap resolves. */
@media screen and (max-width: 860px) {
  .settings-panel-leave-active {
    visibility: hidden;
  }
}

@media (prefers-reduced-motion: reduce) {
  .settings-panel-enter-active,
  .settings-panel-leave-active {
    transition: none;
  }

  .settings-panel-enter-from,
  .settings-panel-leave-to {
    opacity: 1;
    transform: none;
  }
}

/* Same breakpoint as dashboard home chrome / overlay padding. */
@media screen and (max-width: 860px) {
  .settings {
    flex-direction: column;
  }

  .settings__sidebar {
    width: 100%;
    flex: 1;
    min-height: 0;
    padding: 0;
  }

  .settings__list-header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: block;
    padding: 1.25rem 1.25rem 0.75rem;
    background: var(--gitpulse-surface);
  }

  .settings__list-title {
    margin: 0;
    color: var(--gitpulse-text-strong);
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1.2;
  }

  .settings__nav {
    flex: none;
    padding: 0 1.25rem 1.5rem;
    overflow: visible;
  }

  .settings__nav-label {
    display: none;
  }

  .settings__main {
    display: none;
  }

  .settings.is-detail .settings__sidebar {
    display: none;
  }

  .settings.is-detail .settings__main {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .settings__category-back {
    position: sticky;
    top: 0;
    z-index: 1;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.15rem;
    width: 100%;
    margin: 0;
    padding: 0.75rem 1.25rem;
    border: 0;
    background: var(--gitpulse-surface);
    color: var(--gitpulse-accent);
    font: inherit;
    font-size: 0.9rem;
    font-weight: 650;
    text-align: left;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--gitpulse-focus-ring);
      outline-offset: -2px;
    }
  }

  .settings__content {
    padding: 0.5rem 1.25rem 3rem;
  }

  .settings__header {
    margin-bottom: 1.25rem;
  }
}
</style>
