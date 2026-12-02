<script setup lang="ts">
import {
  CalendarIcon,
  ClockIcon,
  MilestoneIcon,
  PencilIcon,
  RotateCcwIcon,
  Trash2Icon,
  TriangleAlertIcon,
  CircleCheckIcon,
} from '@lucide/vue';
import { computed } from 'vue';

import type { RepositoryMilestone } from '#shared/types/milestones';
import {
  formatMilestoneDueDate,
  getMilestoneCompletionPercent,
  isMilestoneOverdue,
} from '#shared/utils/milestones';
import MilestoneProgressBar from '~/components/dashboard/milestones/MilestoneProgressBar.vue';

const { milestone, canManage = false } = defineProps<{
  milestone: RepositoryMilestone;
  canManage?: boolean;
}>();

const emit = defineEmits<{
  open: [milestone: RepositoryMilestone];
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
</script>

<template>
  <article class="milestone-card">
    <div class="milestone-card__main">
      <div class="milestone-card__title-row">
        <button
          type="button"
          data-testid="milestone-title-link"
          class="milestone-card__title"
          @click="emit('open', milestone)"
        >
          <MilestoneIcon :size="15" class="milestone-card__title-icon" aria-hidden="true" />
          <span>{{ milestone.title }}</span>
        </button>

        <span
          class="milestone-card__state"
          :class="
            milestone.state === 'open'
              ? 'milestone-card__state--open'
              : 'milestone-card__state--closed'
          "
        >
          {{
            milestone.state === 'open'
              ? t('milestonesPage.states.open')
              : t('milestonesPage.states.closed')
          }}
        </span>
      </div>

      <p class="milestone-card__description">
        {{ milestone.description }}
      </p>

      <div class="milestone-card__meta">
        <span v-if="overdue" class="milestone-card__meta-item milestone-card__meta-item--overdue">
          <TriangleAlertIcon :size="13" aria-hidden="true" />
          <span>{{ t('milestonesPage.overdue') }}</span>
        </span>

        <span class="milestone-card__meta-item">
          <CalendarIcon :size="13" aria-hidden="true" />
          <span v-if="formattedDueDate">
            {{ t('milestonesPage.dueBy', { date: formattedDueDate }) }}
          </span>
          <span v-else>{{ t('milestonesPage.noDueDate') }}</span>
        </span>

        <span class="milestone-card__meta-item">
          <ClockIcon :size="13" aria-hidden="true" />
          <span>{{ t('milestonesPage.updatedAt', { time: updatedLabel }) }}</span>
        </span>
      </div>
    </div>

    <div class="milestone-card__aside">
      <MilestoneProgressBar
        :open-issues="milestone.open_issues"
        :closed-issues="milestone.closed_issues"
      />

      <div class="milestone-card__stats">
        <span class="milestone-card__percent">
          {{ t('milestonesPage.percentComplete', { percent: completionPercent }) }}
        </span>
        <span class="milestone-card__counts">
          {{
            t('milestonesPage.issueCounts', {
              open: milestone.open_issues,
              closed: milestone.closed_issues,
            })
          }}
        </span>
      </div>

      <div v-if="canManage" class="milestone-card__actions">
        <button
          type="button"
          data-testid="milestone-edit-btn"
          class="milestone-card__action-btn"
          @click="emit('edit', milestone)"
        >
          <PencilIcon :size="12" aria-hidden="true" />
          <span>{{ t('milestonesPage.actions.edit') }}</span>
        </button>

        <button
          type="button"
          data-testid="milestone-toggle-state-btn"
          class="milestone-card__action-btn"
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
          class="milestone-card__action-btn milestone-card__action-btn--danger"
          @click="emit('delete', milestone)"
        >
          <Trash2Icon :size="12" aria-hidden="true" />
          <span>{{ t('milestonesPage.actions.delete') }}</span>
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.milestone-card {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(210px, 0.9fr);
  gap: 0.75rem 1.25rem;
  align-items: stretch;
  padding: 0.9rem 1rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 10px;
  background: var(--gitpulse-surface);
}

.milestone-card__main {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  min-width: 0;
}

.milestone-card__title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.milestone-card__title {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--gitpulse-text-strong);
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;

  @include hover-only {
    &:hover {
      color: var(--gitpulse-link, var(--gitpulse-accent));
      text-decoration: underline;
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 2px;
    border-radius: 4px;
  }
}

.milestone-card__title-icon {
  flex-shrink: 0;
  color: var(--gitpulse-accent);
}

.milestone-card__state {
  display: inline-flex;
  align-items: center;
  padding: 0.1rem 0.5rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  line-height: 1.4;

  &--open {
    color: var(--gitpulse-success);
    background: color-mix(in srgb, var(--gitpulse-success) 12%, transparent);
  }

  &--closed {
    color: var(--gitpulse-purple);
    background: color-mix(in srgb, var(--gitpulse-purple) 12%, transparent);
  }
}

.milestone-card__description {
  margin: 0;
  color: var(--gitpulse-text-muted);
  font-size: 0.84rem;
  line-height: 1.45;
  min-block-size: calc(1.45em * 2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.milestone-card__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem 0.85rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.78rem;
}

.milestone-card__meta-item {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;

  &--overdue {
    color: var(--gitpulse-danger);
    font-weight: 600;
  }
}

.milestone-card__aside {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  min-width: 0;
}

.milestone-card__stats {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.25rem 0.65rem;
  font-size: 0.78rem;
}

.milestone-card__percent {
  color: var(--gitpulse-text-strong);
  font-weight: 600;
}

.milestone-card__counts {
  color: var(--gitpulse-text-muted);
}

.milestone-card__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-top: auto;
  padding-top: 0.15rem;
}

.milestone-card__action-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.2rem 0.5rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  font-size: 0.74rem;
  font-weight: 500;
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

@media (max-width: 720px) {
  .milestone-card {
    grid-template-columns: 1fr;
  }
}
</style>
