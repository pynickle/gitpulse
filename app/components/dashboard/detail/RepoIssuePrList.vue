<script setup lang="ts">
import { TriangleExclamationPointIcon, LoaderCircleIcon } from '@lucide/vue';

import type { LinkedPullRequestCountClickPayload } from '#shared/types/linked-pull-requests';
import type { SubIssueIdentity } from '#shared/types/sub-issues';
import IssuePrNotificationItem from '~/components/dashboard/IssuePrNotificationItem.vue';
import Button from '~/components/ui/Button.vue';
import type { DashboardIssuePrEntity } from '~/utils/dashboardIssuePrCard';
import type { RepoIssuePrKind } from '~/utils/repoIssuePrSearchQuery';

const { hasActiveSearch = false } = defineProps<{
  kind: RepoIssuePrKind;
  items: DashboardIssuePrEntity[];
  loading: boolean;
  error: string;
  emptyMessage: string;
  hasActiveSearch?: boolean;
}>();

const emit = defineEmits<{
  select: [item: DashboardIssuePrEntity];
  retry: [];
  'clear-search': [];
  'linked-pull-request-count-click': [payload: LinkedPullRequestCountClickPayload];
  'sub-issues-open': [issue: SubIssueIdentity];
}>();

const { t } = useI18n();

const handleSelect = (item: DashboardIssuePrEntity) => {
  emit('select', item);
};

const handleListRowKeydown = (event: KeyboardEvent, item: DashboardIssuePrEntity) => {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
  event.preventDefault();
  handleSelect(item);
};
</script>

<template>
  <section
    class="repo-issue-pr-list"
    :aria-label="kind === 'pulls' ? t('repoDetail.pulls') : t('repoDetail.issues')"
  >
    <div v-if="loading" class="repo-issue-pr-list__loading" aria-busy="true">
      <LoaderCircleIcon :size="20" class="spin-animation" />
      <span>{{ t('repoDetail.loadingList') }}</span>
    </div>

    <div v-else-if="error" class="repo-issue-pr-list__error" role="alert">
      <div class="repo-issue-pr-list__error-icon" aria-hidden="true">
        <TriangleExclamationPointIcon :size="28" />
      </div>
      <p class="repo-issue-pr-list__error-title">{{ t('repoDetail.listErrorTitle') }}</p>
      <p class="repo-issue-pr-list__error-message">{{ error }}</p>
      <Button variant="primary" size="normal" @click="emit('retry')">
        {{ t('repoDetail.retry') }}
      </Button>
    </div>

    <template v-else>
      <div v-if="items.length === 0" class="repo-issue-pr-list__empty">
        <p class="repo-issue-pr-list__empty-message">{{ emptyMessage }}</p>
        <Button
          v-if="hasActiveSearch"
          variant="secondary"
          size="small"
          @click="emit('clear-search')"
        >
          {{ t('repoDetail.searchClear') }}
        </Button>
      </div>

      <div v-else class="repo-issue-pr-list__items">
        <div
          v-for="item in items"
          :key="String(item.id)"
          class="repo-issue-pr-list__item"
          role="button"
          tabindex="0"
          @click="handleSelect(item)"
          @keydown="handleListRowKeydown($event, item)"
        >
          <IssuePrNotificationItem
            :item="item"
            @linked-pull-request-count-click="emit('linked-pull-request-count-click', $event)"
            @sub-issues-open="emit('sub-issues-open', $event)"
          />
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-issue-pr-list {
  min-height: 8rem;
  min-width: 0;
  /* Match sticky chrome horizontal inset so left/right edges line up. */
  padding: 0.5rem 0.35rem 1rem;
}

.repo-issue-pr-list__loading,
.repo-issue-pr-list__empty,
.repo-issue-pr-list__error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 2.5rem 1rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.875rem;
  text-align: center;
}

.repo-issue-pr-list__error-icon {
  color: var(--gitpulse-warning, #d97706);
}

.repo-issue-pr-list__error-title {
  margin: 0;
  color: var(--gitpulse-text-strong);
  font-size: 0.9375rem;
  font-weight: 600;
}

.repo-issue-pr-list__error-message {
  margin: 0 0 0.5rem;
  max-width: 28rem;
}

.repo-issue-pr-list__empty-message {
  margin: 0;
}

.repo-issue-pr-list__items {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.repo-issue-pr-list__item {
  display: block;
  width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
  border-radius: 8px;

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-link));
    outline-offset: 2px;
  }

  /* Kill list card margin so left/right protrusion is identical (full width). */
  :deep(.dashboard-list-card) {
    margin: 0;
    width: 100%;
    border-color: var(--gitpulse-border);
    transition:
      border-color 0.12s ease,
      box-shadow 0.12s ease,
      background-color 0.12s ease;
  }

  @include hover-only {
    &:hover :deep(.dashboard-list-card) {
      border-color: var(--gitpulse-link, var(--gitpulse-border-strong));
      background-color: var(--gitpulse-surface-hover, var(--gitpulse-surface));
      box-shadow: var(--gitpulse-shadow-card-hover, var(--gitpulse-shadow-card));
    }
  }

  &:focus-visible :deep(.dashboard-list-card) {
    border-color: var(--gitpulse-link, var(--gitpulse-border-strong));
    background-color: var(--gitpulse-surface-hover, var(--gitpulse-surface));
    box-shadow: var(--gitpulse-shadow-card-hover, var(--gitpulse-shadow-card));
  }
}
</style>
