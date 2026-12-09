<script setup lang="ts">
import { CodeXmlIcon, LoaderCircleIcon } from '@lucide/vue';
import { computed } from 'vue';

const { languageBytes, loading = false } = defineProps<{
  languageBytes: Record<string, number> | null;
  loading?: boolean;
}>();

const { t } = useI18n();

const formatLanguagePercentage = (value: number) => {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
};

const languageShares = computed(() =>
  buildRepoLanguageBreakdown(languageBytes, { getColor: getLanguageColor })
);

const languageBarAriaLabel = computed(() => {
  if (languageShares.value.length === 0) return t('repoDetail.languages');
  return languageShares.value
    .map((item) => `${item.name} ${formatLanguagePercentage(item.percentage)}`)
    .join(', ');
});
</script>

<template>
  <div v-if="languageShares.length > 0 || loading" class="sidebar-card">
    <div class="sidebar-card__header">
      <div class="sidebar-card__header-left">
        <CodeXmlIcon :size="14" class="sidebar-card__icon" />
        <span class="sidebar-card__title">{{ t('repoDetail.languages') }}</span>
      </div>
    </div>
    <div class="sidebar-card__content">
      <div v-if="loading && languageShares.length === 0" class="repo-languages__loading">
        <LoaderCircleIcon :size="16" class="spin-animation" aria-hidden="true" />
        <span class="sr-only">{{ t('repoDetail.loadingLanguages') }}</span>
      </div>
      <div v-else class="repo-languages">
        <div class="repo-languages__bar" role="img" :aria-label="languageBarAriaLabel">
          <span
            v-for="item in languageShares"
            :key="item.name"
            class="repo-languages__segment"
            :style="{
              width: `${item.percentage}%`,
              backgroundColor: item.color,
            }"
            :title="`${item.name} ${formatLanguagePercentage(item.percentage)}`"
          />
        </div>
        <ul class="repo-languages__legend">
          <li v-for="item in languageShares" :key="item.name" class="repo-languages__item">
            <span
              class="repo-languages__dot"
              :style="{ backgroundColor: item.color }"
              aria-hidden="true"
            />
            <span class="repo-languages__name">{{ item.name }}</span>
            <span class="repo-languages__percent">
              {{ formatLanguagePercentage(item.percentage) }}
            </span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use './repo-sidebar-card' as *;

@include repo-sidebar-card;

.repo-languages__loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 2.5rem;
  color: var(--gitpulse-text-muted);
}

.repo-languages {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.repo-languages__bar {
  display: flex;
  overflow: hidden;
  width: 100%;
  height: 0.5rem;
  border-radius: 999px;
  background: var(--gitpulse-surface);
}

.repo-languages__segment {
  display: block;
  height: 100%;
  min-width: 0;

  &:first-child {
    border-radius: 999px 0 0 999px;
  }

  &:last-child {
    border-radius: 0 999px 999px 0;
  }

  &:only-child {
    border-radius: 999px;
  }
}

.repo-languages__legend {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.repo-languages__item {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
  font-size: 12px;
  line-height: 1.3;
}

.repo-languages__dot {
  flex: 0 0 auto;
  width: 0.55rem;
  height: 0.55rem;
  border-radius: 999px;
}

.repo-languages__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--gitpulse-text-strong);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.repo-languages__percent {
  flex: 0 0 auto;
  color: var(--gitpulse-text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
