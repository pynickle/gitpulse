<script setup lang="ts">
import { computed } from 'vue';

import {
  COMPOSER_LAYOUT_IDS,
  PR_REVIEW_CODE_FONT_SIZES,
  type AppFontId,
  type CodeFontId,
  type ComposerLayoutId,
  type PrReviewCodeFontSize,
  type ShikiDarkThemeId,
  type ShikiLightThemeId,
} from '#shared/types/user-settings';
import { normalizeSystemFontFamily } from '#shared/utils/user-settings';
import SettingsFontField from '~/components/dashboard/settings/SettingsFontField.vue';
import FilterDropdown from '~/components/ui/FilterDropdown.vue';
import type { FilterOption } from '~/components/ui/FilterDropdown.vue';
import {
  builtinAppFontOptions,
  builtinCodeFontOptions,
  shikiDarkThemeOptions,
  shikiLightThemeOptions,
  useUserSettings,
} from '~/composables/useUserSettings';

const { t } = useI18n();
const { settings, updateFonts, updateAppearance, updateComposer, updateReleaseTimeline } =
  useUserSettings();

const bundledAppFontOptions = builtinAppFontOptions.map((font) => ({
  id: font.id,
  label: font.label,
  source: 'bundled' as const,
}));

const bundledCodeFontOptions = builtinCodeFontOptions.map((font) => ({
  id: font.id,
  label: font.label,
  source: 'bundled' as const,
}));

const shikiLightDropdownOptions: FilterOption[] = shikiLightThemeOptions.map((theme) => ({
  value: theme.id,
  label: theme.label,
}));

const shikiDarkDropdownOptions: FilterOption[] = shikiDarkThemeOptions.map((theme) => ({
  value: theme.id,
  label: theme.label,
}));

const composerLayoutOptions: FilterOption[] = [
  {
    value: 'tabbed',
    label: t('dashboard.settings.composerLayoutTabbed'),
  },
  {
    value: 'split',
    label: t('dashboard.settings.composerLayoutSplit'),
  },
];

const prReviewCodeFontSizeOptions: FilterOption[] = PR_REVIEW_CODE_FONT_SIZES.map((size) => ({
  value: String(size),
  label: t('dashboard.settings.prReviewCodeFontSizePixels', { size: String(size) }),
}));

const currentAppFontName = computed(() => {
  const { appFont, appSystemFont } = settings.value.fonts;
  if (appFont === 'system' && appSystemFont) return appSystemFont;
  const found = builtinAppFontOptions.find((font) => font.id === appFont);
  return found?.label ?? appFont;
});

const currentCodeFontName = computed(() => {
  const { codeFont, codeSystemFont } = settings.value.fonts;
  if (codeFont === 'system' && codeSystemFont) return codeSystemFont;
  const found = builtinCodeFontOptions.find((font) => font.id === codeFont);
  return found?.label ?? codeFont;
});

const appFontPickerValue = computed(() => {
  const { appFont, appSystemFont } = settings.value.fonts;
  return appFont === 'system' && appSystemFont ? `system:${appSystemFont}` : appFont;
});

const codeFontPickerValue = computed(() => {
  const { codeFont, codeSystemFont } = settings.value.fonts;
  return codeFont === 'system' && codeSystemFont ? `system:${codeSystemFont}` : codeFont;
});

const commitAppSystemFont = (appSystemFont: string) => {
  void updateFonts({ appFont: 'system', appSystemFont });
};

const commitCodeSystemFont = (codeSystemFont: string) => {
  void updateFonts({ codeFont: 'system', codeSystemFont });
};

const applyAppFontFromModal = (fontId: string) => {
  if (fontId.startsWith('system:')) {
    const appSystemFont = normalizeSystemFontFamily(fontId.slice('system:'.length));
    if (appSystemFont) {
      void updateFonts({ appFont: 'system', appSystemFont });
    }
  } else if (builtinAppFontOptions.some((font) => font.id === fontId)) {
    void updateFonts({ appFont: fontId as AppFontId });
  }
};

const applyCodeFontFromModal = (fontId: string) => {
  if (fontId.startsWith('system:')) {
    const codeSystemFont = normalizeSystemFontFamily(fontId.slice('system:'.length));
    if (codeSystemFont) {
      void updateFonts({ codeFont: 'system', codeSystemFont });
    }
  } else if (builtinCodeFontOptions.some((font) => font.id === fontId)) {
    void updateFonts({ codeFont: fontId as CodeFontId });
  }
};

const applyPrReviewCodeFontSize = (sizeValue: string) => {
  const size = Number.parseInt(sizeValue, 10);
  if (PR_REVIEW_CODE_FONT_SIZES.includes(size as PrReviewCodeFontSize)) {
    void updateFonts({ prReviewCodeFontSize: size as PrReviewCodeFontSize });
  }
};

const applyLightShikiTheme = (themeId: string) => {
  if (shikiLightThemeOptions.some((theme) => theme.id === themeId)) {
    void updateAppearance({ shikiLightTheme: themeId as ShikiLightThemeId });
  }
};

const applyDarkShikiTheme = (themeId: string) => {
  if (shikiDarkThemeOptions.some((theme) => theme.id === themeId)) {
    void updateAppearance({ shikiDarkTheme: themeId as ShikiDarkThemeId });
  }
};

const applyComposerLayout = (
  layout: string,
  patch: 'conversation' | 'review' | 'conversationMobile' | 'reviewMobile'
) => {
  if (!COMPOSER_LAYOUT_IDS.includes(layout as ComposerLayoutId)) return;
  const value = layout as ComposerLayoutId;
  if (patch === 'conversation') {
    void updateComposer({ conversationDefaultLayout: value });
  } else if (patch === 'review') {
    void updateComposer({ reviewInlineDefaultLayout: value });
  } else if (patch === 'conversationMobile') {
    void updateComposer({ conversationMobileDefaultLayout: value });
  } else {
    void updateComposer({ reviewInlineMobileDefaultLayout: value });
  }
};

const applyShowReleaseReactions = (event: Event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    void updateReleaseTimeline({ showReactions: target.checked });
  }
};

const applyShowReleaseAssetsCount = (event: Event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    void updateReleaseTimeline({ showAssetsCount: target.checked });
  }
};
</script>

<template>
  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.appFontSection') }}</h2>
    <div class="settings__font-card">
      <SettingsFontField
        :label="t('dashboard.settings.appFontLabel')"
        :picker-label="t('dashboard.settings.selectAppFont')"
        :display-name="currentAppFontName"
        :picker-value="appFontPickerValue"
        :bundled-fonts="bundledAppFontOptions"
        @commit-system-font="commitAppSystemFont"
        @select-font="applyAppFontFromModal"
      />
    </div>
  </section>

  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.codeFontSection') }}</h2>
    <div class="settings__font-card">
      <SettingsFontField
        :label="t('dashboard.settings.codeFontLabel')"
        :picker-label="t('dashboard.settings.selectCodeFont')"
        :display-name="currentCodeFontName"
        :picker-value="codeFontPickerValue"
        :bundled-fonts="bundledCodeFontOptions"
        @commit-system-font="commitCodeSystemFont"
        @select-font="applyCodeFontFromModal"
      />

      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.prReviewCodeFontSizeLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="String(settings.fonts.prReviewCodeFontSize)"
            :options="prReviewCodeFontSizeOptions"
            :placeholder="t('dashboard.settings.prReviewCodeFontSizeLabel')"
            :aria-label="t('dashboard.settings.prReviewCodeFontSizeLabel')"
            @update:model-value="applyPrReviewCodeFontSize"
          />
        </div>
      </div>
    </div>
  </section>

  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.codeHighlightSection') }}</h2>
    <div class="settings__font-card">
      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.shikiLightThemeLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.appearance.shikiLightTheme"
            :options="shikiLightDropdownOptions"
            :placeholder="t('dashboard.settings.shikiLightThemeLabel')"
            :aria-label="t('dashboard.settings.shikiLightThemeLabel')"
            @update:model-value="applyLightShikiTheme"
          />
        </div>
      </div>

      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.shikiDarkThemeLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.appearance.shikiDarkTheme"
            :options="shikiDarkDropdownOptions"
            :placeholder="t('dashboard.settings.shikiDarkThemeLabel')"
            :aria-label="t('dashboard.settings.shikiDarkThemeLabel')"
            @update:model-value="applyDarkShikiTheme"
          />
        </div>
      </div>
    </div>
  </section>

  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.composerSection') }}</h2>
    <div class="settings__font-card">
      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.conversationComposerLayoutLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.composer.conversationDefaultLayout"
            :options="composerLayoutOptions"
            :placeholder="t('dashboard.settings.conversationComposerLayoutLabel')"
            :aria-label="t('dashboard.settings.conversationComposerLayoutLabel')"
            @update:model-value="applyComposerLayout($event, 'conversation')"
          />
        </div>
      </div>

      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.reviewInlineComposerLayoutLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.composer.reviewInlineDefaultLayout"
            :options="composerLayoutOptions"
            :placeholder="t('dashboard.settings.reviewInlineComposerLayoutLabel')"
            :aria-label="t('dashboard.settings.reviewInlineComposerLayoutLabel')"
            @update:model-value="applyComposerLayout($event, 'review')"
          />
        </div>
      </div>

      <div class="settings__composer-subsection-title">
        {{ t('dashboard.settings.composerMobileSection') }}
      </div>

      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.conversationMobileComposerLayoutLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.composer.conversationMobileDefaultLayout"
            :options="composerLayoutOptions"
            :placeholder="t('dashboard.settings.conversationMobileComposerLayoutLabel')"
            :aria-label="t('dashboard.settings.conversationMobileComposerLayoutLabel')"
            @update:model-value="applyComposerLayout($event, 'conversationMobile')"
          />
        </div>
      </div>

      <div class="settings__font-field">
        <label class="settings__label">
          {{ t('dashboard.settings.reviewInlineMobileComposerLayoutLabel') }}
        </label>
        <div class="settings__dropdown-row">
          <FilterDropdown
            :model-value="settings.composer.reviewInlineMobileDefaultLayout"
            :options="composerLayoutOptions"
            :placeholder="t('dashboard.settings.reviewInlineMobileComposerLayoutLabel')"
            :aria-label="t('dashboard.settings.reviewInlineMobileComposerLayoutLabel')"
            @update:model-value="applyComposerLayout($event, 'reviewMobile')"
          />
        </div>
      </div>
    </div>
  </section>

  <section class="settings__section">
    <h2 class="settings__section-title">{{ t('dashboard.settings.releaseTimelineSection') }}</h2>
    <div class="settings__toggle-list">
      <label class="settings__toggle-row">
        <span class="settings__option-body">
          <span class="settings__option-label">
            {{ t('dashboard.settings.releaseTimelineShowReactionsLabel') }}
          </span>
          <span class="settings__option-desc">
            {{ t('dashboard.settings.releaseTimelineShowReactionsDescription') }}
          </span>
        </span>
        <input
          class="settings__toggle-input"
          type="checkbox"
          :checked="settings.releaseTimeline.showReactions"
          :aria-label="t('dashboard.settings.releaseTimelineShowReactionsLabel')"
          @change="applyShowReleaseReactions"
        />
        <span class="settings__toggle" aria-hidden="true" />
      </label>
      <label class="settings__toggle-row">
        <span class="settings__option-body">
          <span class="settings__option-label">
            {{ t('dashboard.settings.releaseTimelineShowAssetsCountLabel') }}
          </span>
          <span class="settings__option-desc">
            {{ t('dashboard.settings.releaseTimelineShowAssetsCountDescription') }}
          </span>
        </span>
        <input
          class="settings__toggle-input"
          type="checkbox"
          :checked="settings.releaseTimeline.showAssetsCount"
          :aria-label="t('dashboard.settings.releaseTimelineShowAssetsCountLabel')"
          @change="applyShowReleaseAssetsCount"
        />
        <span class="settings__toggle" aria-hidden="true" />
      </label>
    </div>
  </section>
</template>

<style scoped lang="scss">
@use './settings-controls';

.settings__composer-subsection-title {
  padding-top: 0.75rem;
  margin: 0 0 0.5rem;
  border-top: 1px solid var(--gitpulse-border);
  color: var(--gitpulse-text-muted);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
</style>
