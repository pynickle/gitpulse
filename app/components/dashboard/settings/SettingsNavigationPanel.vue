<script setup lang="ts">
import { CheckIcon, LayoutPanelLeftIcon } from '@lucide/vue';
import type { Component } from 'vue';

import GitHubIcon from '~/components/ui/GitHubIcon.vue';
import { useUserSettings } from '~/composables/useUserSettings';

const { t } = useI18n();
const { settings, updateNavigation } = useUserSettings();

const linkTargetOptions: {
  value: 'gitpulse' | 'github';
  icon: Component;
  label: string;
  description: string;
}[] = [
  {
    value: 'gitpulse',
    icon: LayoutPanelLeftIcon,
    label: t('dashboard.settings.linkTargetGitPulse'),
    description: t('dashboard.settings.linkTargetGitPulseDescription'),
  },
  {
    value: 'github',
    icon: GitHubIcon,
    label: t('dashboard.settings.linkTargetGithub'),
    description: t('dashboard.settings.linkTargetGithubDescription'),
  },
];

const applyLinkTarget = (value: string) => {
  if (value === 'gitpulse' || value === 'github') {
    void updateNavigation({ linkTarget: value });
  }
};

const applyPreviewSingleLinkedPullRequest = (event: Event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    void updateNavigation({ previewSingleLinkedPullRequest: target.checked });
  }
};

const applyHideUnrequestedCopilot = (event: Event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    void updateNavigation({ hideUnrequestedCopilot: target.checked });
  }
};
</script>

<template>
  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.linkTargetSection') }}</h2>
    <div
      class="settings__option-group"
      role="radiogroup"
      :aria-label="t('dashboard.settings.linkTargetSection')"
    >
      <label
        v-for="option in linkTargetOptions"
        :key="option.value"
        class="settings__option-card"
        :class="{ 'is-selected': settings.navigation.linkTarget === option.value }"
      >
        <input
          class="settings__option-input"
          type="radio"
          name="linkTarget"
          :value="option.value"
          :checked="settings.navigation.linkTarget === option.value"
          :aria-label="option.label"
          @change="applyLinkTarget(option.value)"
        />
        <span class="settings__option-icon-wrap" aria-hidden="true">
          <component :is="option.icon" class="settings__option-icon" />
        </span>
        <span class="settings__option-body">
          <span class="settings__option-label">{{ option.label }}</span>
          <span class="settings__option-desc">{{ option.description }}</span>
        </span>
        <CheckIcon class="settings__option-check" :size="16" aria-hidden="true" />
      </label>
    </div>
  </section>

  <section class="settings__section">
    <h2 class="settings__section-title">
      {{ t('dashboard.settings.linkedPullRequestSection') }}
    </h2>
    <div class="settings__font-card">
      <label class="settings__toggle-row">
        <span class="settings__option-body">
          <span class="settings__option-label">
            {{ t('dashboard.settings.previewSingleLinkedPullRequestLabel') }}
          </span>
        </span>
        <input
          class="settings__toggle-input"
          type="checkbox"
          :checked="settings.navigation.previewSingleLinkedPullRequest"
          :aria-label="t('dashboard.settings.previewSingleLinkedPullRequestLabel')"
          @change="applyPreviewSingleLinkedPullRequest"
        />
        <span class="settings__toggle" aria-hidden="true" />
      </label>
    </div>
  </section>

  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.copilotReviewSection') }}</h2>
    <div class="settings__font-card">
      <label class="settings__toggle-row">
        <span class="settings__option-body">
          <span class="settings__option-label">
            {{ t('dashboard.settings.hideUnrequestedCopilotLabel') }}
          </span>
        </span>
        <input
          class="settings__toggle-input"
          type="checkbox"
          :checked="settings.navigation.hideUnrequestedCopilot"
          :aria-label="t('dashboard.settings.hideUnrequestedCopilotLabel')"
          @change="applyHideUnrequestedCopilot"
        />
        <span class="settings__toggle" aria-hidden="true" />
      </label>
    </div>
  </section>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use './settings-controls';

.settings__option-group {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.settings__option-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.85rem 1rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  background: var(--gitpulse-surface);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    box-shadow 0.15s ease;

  @include hover-only {
    &:hover {
      border-color: var(--gitpulse-border-strong);
    }
  }

  &.is-selected {
    border-color: var(--gitpulse-accent);
    background: var(--gitpulse-accent-soft);
  }

  &:has(.settings__option-input:focus-visible) {
    box-shadow: 0 0 0 3px var(--gitpulse-accent-soft);
  }
}

.settings__option-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.settings__option-icon-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 2rem;
  height: 2rem;
  border-radius: 8px;
  background: var(--gitpulse-surface-muted);
  color: var(--gitpulse-text-muted);
  transition:
    background 0.15s ease,
    color 0.15s ease;

  .settings__option-card.is-selected & {
    background: var(--gitpulse-accent-soft);
    color: var(--gitpulse-accent);
  }
}

.settings__option-icon {
  width: 16px;
  height: 16px;
}

.settings__option-check {
  flex: 0 0 auto;
  align-self: center;
  color: var(--gitpulse-accent);
  opacity: 0;
  transform: scale(0.8);
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;

  .settings__option-card.is-selected & {
    opacity: 1;
    transform: scale(1);
  }
}
</style>
