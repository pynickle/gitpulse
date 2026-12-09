<script setup lang="ts">
import { EyeIcon, GitForkIcon, InfoIcon, StarIcon } from '@lucide/vue';
import { computed } from 'vue';

const { starCount, watchCount, forksCount, openIssuesCount } = defineProps<{
  starCount: number;
  watchCount: number;
  forksCount: number;
  openIssuesCount: number;
}>();

const { locale, t } = useI18n();

const stats = computed(() => [
  { label: t('repoDetail.starCount'), value: starCount, icon: StarIcon, color: '#f59e0b' },
  { label: t('repoDetail.watchers'), value: watchCount, icon: EyeIcon, color: '#3b82f6' },
  { label: t('repoDetail.forks'), value: forksCount, icon: GitForkIcon, color: '#10b981' },
  { label: t('repoDetail.openIssues'), value: openIssuesCount, icon: InfoIcon, color: '#8b5cf6' },
]);
</script>

<template>
  <div class="sidebar-card">
    <div class="sidebar-card__header">
      <div class="sidebar-card__header-left">
        <StarIcon :size="14" class="sidebar-card__icon" />
        <span class="sidebar-card__title">{{ t('repoDetail.stats') }}</span>
      </div>
    </div>
    <div class="sidebar-card__content">
      <div class="info-stats">
        <div v-for="stat in stats" :key="stat.label" class="info-stat">
          <component
            :is="stat.icon"
            :size="20"
            class="info-stat__icon"
            :style="{ color: stat.color }"
          />
          <span class="info-stat__value" :title="stat.value.toLocaleString(locale)">
            {{ formatCompactNumber(stat.value, locale) }}
          </span>
          <span class="info-stat__label">{{ stat.label }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use './repo-sidebar-card' as *;

@include repo-sidebar-card;

.info-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.info-stat {
  display: flex;
  align-items: center;
  flex-direction: column;
  justify-content: center;
  min-height: 5.5rem;
  padding: 0.75rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  background: var(--gitpulse-surface);
  transition: all 0.2s ease;

  @include hover-only {
    &:hover {
      border-color: var(--gitpulse-border-strong);
      transform: translateY(-2px);
      box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
    }
  }
}

.info-stat__icon {
  margin-bottom: 0.5rem;
  transition: transform 0.2s ease;

  @include hover-only {
    .info-stat:hover & {
      transform: scale(1.1);
    }
  }
}

.info-stat__value {
  margin-bottom: 0.25rem;
  color: var(--gitpulse-text-strong);
  font-size: 1.35rem;
  font-weight: 800;
}

.info-stat__label {
  color: var(--gitpulse-text-muted);
  font-size: 12px;
  text-align: center;
}
</style>
