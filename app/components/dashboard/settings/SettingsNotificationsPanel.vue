<script setup lang="ts">
import { computed } from 'vue';

import {
  NOTIFICATION_READ_MARK_DELAY_SECONDS,
  type NotificationReadMarkDelaySeconds,
  type NotificationReadMarkMode,
} from '#shared/types/user-settings';
import FilterDropdown from '~/components/ui/FilterDropdown.vue';
import type { FilterOption } from '~/components/ui/FilterDropdown.vue';
import { useUserSettings } from '~/composables/useUserSettings';

const { t } = useI18n();
const { settings, updateNotificationBehavior } = useUserSettings();

const notificationReadMarkModeOptions: FilterOption[] = [
  {
    value: 'delayed',
    label: t('dashboard.settings.notificationReadMarkModeDelayed'),
    description: t('dashboard.settings.notificationReadMarkModeDelayedDescription'),
  },
  {
    value: 'immediate',
    label: t('dashboard.settings.notificationReadMarkModeImmediate'),
    description: t('dashboard.settings.notificationReadMarkModeImmediateDescription'),
  },
  {
    value: 'manual',
    label: t('dashboard.settings.notificationReadMarkModeManual'),
    description: t('dashboard.settings.notificationReadMarkModeManualDescription'),
  },
];

const notificationReadMarkDelayOptions: FilterOption[] = NOTIFICATION_READ_MARK_DELAY_SECONDS.map(
  (seconds) => ({
    value: String(seconds),
    label: t('dashboard.settings.notificationReadMarkDelaySeconds', {
      seconds: String(seconds),
    }),
  })
);

const showNotificationReadMarkDelay = computed(() => {
  return settings.value.notificationBehavior.readMarkMode === 'delayed';
});

const applyNotificationReadMarkMode = (mode: string) => {
  if (mode === 'delayed' || mode === 'immediate' || mode === 'manual') {
    void updateNotificationBehavior({ readMarkMode: mode as NotificationReadMarkMode });
  }
};

const applyNotificationReadMarkDelay = (secondsValue: string) => {
  const seconds = Number.parseInt(secondsValue, 10);
  if (NOTIFICATION_READ_MARK_DELAY_SECONDS.includes(seconds as NotificationReadMarkDelaySeconds)) {
    void updateNotificationBehavior({
      readMarkDelaySeconds: seconds as NotificationReadMarkDelaySeconds,
    });
  }
};
</script>

<template>
  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.notificationReadSection') }}</h2>
    <div class="settings__font-card">
      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.notificationReadMarkModeLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.notificationBehavior.readMarkMode"
            :options="notificationReadMarkModeOptions"
            :placeholder="t('dashboard.settings.notificationReadMarkModeLabel')"
            :aria-label="t('dashboard.settings.notificationReadMarkModeLabel')"
            @update:model-value="applyNotificationReadMarkMode"
          />
        </div>
      </div>

      <div v-if="showNotificationReadMarkDelay" class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.notificationReadMarkDelayLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="String(settings.notificationBehavior.readMarkDelaySeconds)"
            :options="notificationReadMarkDelayOptions"
            :placeholder="t('dashboard.settings.notificationReadMarkDelayLabel')"
            :aria-label="t('dashboard.settings.notificationReadMarkDelayLabel')"
            @update:model-value="applyNotificationReadMarkDelay"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
@use './settings-controls';
</style>
