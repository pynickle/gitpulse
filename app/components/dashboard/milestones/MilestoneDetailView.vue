<script setup lang="ts">
import {
  ArrowUpDownIcon,
  CalendarIcon,
  CircleCheckIcon,
  CircleDotIcon,
  ClockIcon,
  ExternalLinkIcon,
  LayoutGridIcon,
  LoaderCircleIcon,
  MilestoneIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from '@lucide/vue';
import { computed, type Component } from 'vue';

import type {
  MilestoneIssueItem,
  MilestonePaginationMeta,
  MilestoneStateFilter,
  RepositoryMilestone,
} from '#shared/types/milestones';
import {
  formatMilestoneDueDate,
  getMilestoneCompletionPercent,
  isMilestoneOverdue,
} from '#shared/utils/milestones';
import DashboardPagination from '~/components/dashboard/DashboardPagination.vue';
import IssuePrNotificationItem from '~/components/dashboard/IssuePrNotificationItem.vue';
import MilestoneProgressBar from '~/components/dashboard/milestones/MilestoneProgressBar.vue';
import FilterDropdown, { type FilterItem } from '~/components/ui/FilterDropdown.vue';
import GitHubAvatar from '~/components/ui/GitHubAvatar.vue';
import MarkdownRenderer from '~/components/ui/MarkdownRenderer.vue';
import PageErrorState from '~/components/ui/PageErrorState.vue';

export type MilestoneDetailItemSortKey =
  | 'updated-desc'
  | 'created-desc'
  | 'created-asc'
  | 'comments-desc';

interface StateOption {
  value: MilestoneStateFilter;
  label: string;
  icon: Component;
  color: string;
}

const {
  milestone,
  itemState,
  canManage = false,
} = defineProps<{
  owner: string;
  repo: string;
  milestone: RepositoryMilestone;
  items: MilestoneIssueItem[];
  itemsPagination: MilestonePaginationMeta;
  itemsLoading: boolean;
  itemsError: string;
  itemState: MilestoneStateFilter;
  itemSort: MilestoneDetailItemSortKey;
  canManage?: boolean;
}>();

const emit = defineEmits<{
  'update:item-state': [state: MilestoneStateFilter];
  'update:item-sort': [sort: MilestoneDetailItemSortKey];
  'page-change': [page: number];
  'retry-items': [];
  'select-item': [item: MilestoneIssueItem];
  edit: [milestone: RepositoryMilestone];
  'toggle-state': [milestone: RepositoryMilestone];
  delete: [milestone: RepositoryMilestone];
}>();

const { t, locale } = useI18n();
const relativeTimeNow = useRelativeTimeNow();

const completionPercent = computed(() =>
  getMilestoneCompletionPercent(milestone.open_issues, milestone.closed_issues)
);

const formattedDueDate = computed(() => formatMilestoneDueDate(milestone.due_on, locale.value));
const overdue = computed(() => isMilestoneOverdue(milestone.due_on, milestone.state));
const updatedLabel = computed(() =>
  formatDurationFromNow(milestone.updated_at, locale.value, relativeTimeNow.value)
);

const stateOptions = computed<StateOption[]>(() => [
  {
    value: 'open',
    label: t('milestonesPage.states.open'),
    icon: CircleDotIcon,
    color: 'var(--gitpulse-success)',
  },
  {
    value: 'closed',
    label: t('milestonesPage.states.closed'),
    icon: CircleCheckIcon,
    color: 'var(--gitpulse-purple)',
  },
  {
    value: 'all',
    label: t('milestonesPage.states.all'),
    icon: LayoutGridIcon,
    color: 'var(--gitpulse-text-muted)',
  },
]);

const sortOptions = computed<FilterItem[]>(() => [
  {
    value: 'updated-desc',
    label: t('repoDetail.sortOptions.updatedDesc'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'created-desc',
    label: t('repoDetail.sortOptions.createdDesc'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'created-asc',
    label: t('repoDetail.sortOptions.createdAsc'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'comments-desc',
    label: t('repoDetail.sortOptions.commentsDesc'),
    icon: ArrowUpDownIcon,
  },
]);

const handleStateKeydown = (event: KeyboardEvent) => {
  handleRovingTablistKeydown(event, {
    itemCount: stateOptions.value.length,
    activeIndex: stateOptions.value.findIndex((option) => option.value === itemState),
    onSelect: (index) => {
      const option = stateOptions.value[index];
      if (option) emit('update:item-state', option.value);
    },
  });
};

const handleSortSelect = (value: string) => {
  if (
    value === 'updated-desc' ||
    value === 'created-desc' ||
    value === 'created-asc' ||
    value === 'comments-desc'
  ) {
    emit('update:item-sort', value);
  }
};

const handleRowKeydown = (event: KeyboardEvent, item: MilestoneIssueItem) => {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
  event.preventDefault();
  emit('select-item', item);
};
</script>

<template>
  <div class="milestone-detail">
    <section class="milestone-detail__band milestone-detail__header-band">
      <div class="milestone-detail__top">
        <div class="milestone-detail__heading">
          <h2 class="milestone-detail__title">
            <MilestoneIcon :size="18" class="milestone-detail__title-icon" aria-hidden="true" />
            <span>{{ milestone.title }}</span>
          </h2>
          <span
            class="milestone-detail__state"
            :class="
              milestone.state === 'open'
                ? 'milestone-detail__state--open'
                : 'milestone-detail__state--closed'
            "
          >
            {{
              milestone.state === 'open'
                ? t('milestonesPage.states.open')
                : t('milestonesPage.states.closed')
            }}
          </span>
        </div>

        <div class="milestone-detail__top-actions">
          <a
            :href="milestone.html_url"
            target="_blank"
            rel="noopener noreferrer"
            class="milestone-detail__action-btn"
          >
            <span>{{ t('milestonesPage.openOnGitHub') }}</span>
            <ExternalLinkIcon :size="12" aria-hidden="true" />
          </a>

          <template v-if="canManage">
            <button
              type="button"
              data-testid="milestone-edit-btn"
              class="milestone-detail__action-btn"
              @click="emit('edit', milestone)"
            >
              <PencilIcon :size="12" aria-hidden="true" />
              <span>{{ t('milestonesPage.actions.edit') }}</span>
            </button>

            <button
              type="button"
              data-testid="milestone-toggle-state-btn"
              class="milestone-detail__action-btn"
              @click="emit('toggle-state', milestone)"
            >
              <CircleCheckIcon v-if="milestone.state === 'open'" :size="12" aria-hidden="true" />
              <RotateCcwIcon v-else :size="12" aria-hidden="true" />
              <span>
                {{
                  milestone.state === 'open'
                    ? t('milestonesPage.actions.close')
                    : t('milestonesPage.actions.reopen')
                }}
              </span>
            </button>

            <button
              type="button"
              data-testid="milestone-delete-btn"
              class="milestone-detail__action-btn milestone-detail__action-btn--danger"
              @click="emit('delete', milestone)"
            >
              <Trash2Icon :size="12" aria-hidden="true" />
              <span>{{ t('milestonesPage.actions.delete') }}</span>
            </button>
          </template>
        </div>
      </div>

      <div class="milestone-detail__progress">
        <MilestoneProgressBar
          :open-issues="milestone.open_issues"
          :closed-issues="milestone.closed_issues"
        />
        <div class="milestone-detail__progress-meta">
          <span class="milestone-detail__percent">
            {{ t('milestonesPage.percentComplete', { percent: completionPercent }) }}
          </span>
          <span class="milestone-detail__counts">
            {{
              t('milestonesPage.issueCounts', {
                open: milestone.open_issues,
                closed: milestone.closed_issues,
              })
            }}
          </span>
        </div>
      </div>

      <div class="milestone-detail__meta">
        <span
          v-if="overdue"
          class="milestone-detail__meta-item milestone-detail__meta-item--overdue"
        >
          <TriangleAlertIcon :size="13" aria-hidden="true" />
          <span>{{ t('milestonesPage.overdue') }}</span>
        </span>

        <span class="milestone-detail__meta-item">
          <CalendarIcon :size="13" aria-hidden="true" />
          <span v-if="formattedDueDate">
            {{ t('milestonesPage.dueBy', { date: formattedDueDate }) }}
          </span>
          <span v-else>{{ t('milestonesPage.noDueDate') }}</span>
        </span>

        <span class="milestone-detail__meta-item">
          <ClockIcon :size="13" aria-hidden="true" />
          <span>{{ t('milestonesPage.updatedAt', { time: updatedLabel }) }}</span>
        </span>
      </div>

      <div v-if="milestone.description" class="milestone-detail__description">
        <MarkdownRenderer :value="milestone.description" :repo-owner="owner" :repo-name="repo" />
      </div>
    </section>

    <section class="milestone-detail__band milestone-detail__items-band">
      <div class="milestone-detail__toolbar">
        <div
          class="milestone-detail__filters"
          role="tablist"
          :aria-label="t('milestonesPage.itemStateFilterLabel')"
          @keydown="handleStateKeydown"
        >
          <button
            v-for="option in stateOptions"
            :key="option.value"
            type="button"
            role="tab"
            class="milestone-detail__filter"
            :class="{ 'is-active': itemState === option.value }"
            :aria-selected="itemState === option.value"
            :tabindex="itemState === option.value ? 0 : -1"
            :disabled="itemsLoading"
            :style="itemState === option.value ? { '--filter-color': option.color } : undefined"
            @click="emit('update:item-state', option.value)"
          >
            <component :is="option.icon" :size="13" aria-hidden="true" />
            <span>{{ option.label }}</span>
          </button>
        </div>

        <FilterDropdown
          :model-value="itemSort"
          :options="sortOptions"
          :aria-label="t('repoDetail.sortLabel')"
          :disabled="itemsLoading"
          content-width
          @update:model-value="handleSortSelect"
        />
      </div>

      <PageErrorState
        v-if="itemsError"
        :title="t('milestonesPage.itemsError')"
        :description="itemsError"
        @retry="emit('retry-items')"
      />

      <div v-else-if="itemsLoading" class="milestone-detail__empty" aria-busy="true">
        <LoaderCircleIcon :size="20" class="spin-animation" aria-hidden="true" />
      </div>

      <div v-else-if="items.length === 0" class="milestone-detail__empty">
        <p>{{ t('milestonesPage.emptyItems') }}</p>
      </div>

      <div v-else class="milestone-detail__items">
        <div
          v-for="item in items"
          :key="item.id"
          data-testid="milestone-issue-row"
          class="milestone-detail__item-row"
          :class="{ 'milestone-detail__item-row--with-assignees': item.assignees.length > 0 }"
          role="button"
          tabindex="0"
          @click="emit('select-item', item)"
          @keydown="handleRowKeydown($event, item)"
        >
          <IssuePrNotificationItem :item="item" />

          <div
            v-if="item.assignees.length > 0"
            class="milestone-detail__assignees"
            :title="item.assignees.map((assignee) => assignee.login).join(', ')"
          >
            <GitHubAvatar
              v-for="assignee in item.assignees.slice(0, 3)"
              :key="assignee.login"
              :src="assignee.avatar_url || ''"
              :alt="assignee.login"
              width="20"
              height="20"
              loading="lazy"
            />
          </div>
        </div>
      </div>

      <div v-if="!itemsError" class="milestone-detail__pagination">
        <DashboardPagination :pagination="itemsPagination" @change="emit('page-change', $event)" />
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.milestone-detail {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.milestone-detail__band {
  border: 1px solid var(--gitpulse-border);
  border-radius: 10px;
  background: var(--gitpulse-surface);
  padding: 1rem 1.1rem;
}

.milestone-detail__header-band {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.milestone-detail__top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.6rem 1rem;
}

.milestone-detail__heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  min-width: 0;
}

.milestone-detail__title {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0;
  color: var(--gitpulse-text-strong);
  font-size: 1.2rem;
  font-weight: 800;
  line-height: 1.25;
}

.milestone-detail__title-icon {
  flex-shrink: 0;
  color: var(--gitpulse-accent);
}

.milestone-detail__state {
  display: inline-flex;
  align-items: center;
  padding: 0.12rem 0.55rem;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 600;

  &--open {
    color: var(--gitpulse-success);
    background: color-mix(in srgb, var(--gitpulse-success) 12%, transparent);
  }

  &--closed {
    color: var(--gitpulse-purple);
    background: color-mix(in srgb, var(--gitpulse-purple) 12%, transparent);
  }
}

.milestone-detail__top-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.milestone-detail__action-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.25rem 0.6rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  font-size: 0.76rem;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text-strong);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 1px;
  }

  &--danger {
    color: var(--gitpulse-danger);

    @include hover-only {
      &:hover {
        background: var(--gitpulse-danger-soft);
        border-color: color-mix(in srgb, var(--gitpulse-danger) 40%, transparent);
        color: var(--gitpulse-danger);
      }
    }
  }
}

.milestone-detail__progress {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.milestone-detail__progress-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  font-size: 0.8rem;
}

.milestone-detail__percent {
  color: var(--gitpulse-text-strong);
  font-weight: 600;
}

.milestone-detail__counts {
  color: var(--gitpulse-text-muted);
}

.milestone-detail__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4rem 0.9rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.8rem;
}

.milestone-detail__meta-item {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;

  &--overdue {
    color: var(--gitpulse-danger);
    font-weight: 600;
  }
}

.milestone-detail__description {
  padding-top: 0.5rem;
  border-top: 1px solid var(--gitpulse-border);
  font-size: 0.875rem;
}

.milestone-detail__items-band {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.milestone-detail__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.milestone-detail__filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.milestone-detail__filter {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 999px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  padding: 0.25rem 0.65rem;
  font-size: 0.75rem;
  cursor: pointer;

  @include hover-only {
    &:hover:not([disabled]) {
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text-strong);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 1px;
  }

  &[disabled] {
    opacity: 0.6;
    cursor: default;
  }

  &.is-active {
    border-color: var(--filter-color, var(--gitpulse-info));
    color: var(--filter-color, var(--gitpulse-info));
    background: color-mix(in srgb, var(--filter-color, var(--gitpulse-info)) 10%, transparent);
    font-weight: 600;
  }
}

.milestone-detail__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 8rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.875rem;
}

.milestone-detail__items {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.milestone-detail__item-row {
  position: relative;
  display: block;
  width: 100%;
  cursor: pointer;
  border-radius: 8px;

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-link));
    outline-offset: 2px;
  }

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
    }
  }
}

.milestone-detail__item-row--with-assignees :deep(.dashboard-list-card) {
  padding-right: 4.75rem;
}

.milestone-detail__assignees {
  position: absolute;
  top: 0.7rem;
  right: 0.85rem;
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  pointer-events: none;

  :deep(img) {
    border-radius: 999px;
    border: 1px solid var(--gitpulse-surface);
  }
}

.milestone-detail__pagination {
  display: flex;
  justify-content: center;
  padding-top: 0.25rem;
}
</style>
