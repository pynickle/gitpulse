<template>
  <div class="sidebar-card">
    <div class="sidebar-card__header">
      <div class="sidebar-card__header-left">
        <MilestoneIcon :size="14" class="sidebar-card__icon" />
        <span class="sidebar-card__title">{{ t('detailMilestone.title') }}</span>
      </div>
      <button
        type="button"
        data-testid="edit-milestone-btn"
        class="sidebar-card__action"
        :class="{ 'sidebar-card__action--hidden': !canEditMilestone }"
        :title="t('detailMilestone.edit')"
        :disabled="!canEditMilestone"
        @click="toggleMilestoneEditor"
      >
        <PencilIcon :size="14" />
      </button>
    </div>

    <div class="sidebar-card__content">
      <div v-if="milestone" class="detail-milestone__summary">
        <NuxtLink v-if="milestoneDetailTo" :to="milestoneDetailTo" class="detail-milestone__link">
          {{ milestone.title }}
        </NuxtLink>
        <span v-else class="detail-milestone__name">{{ milestone.title }}</span>

        <MilestoneProgressBar
          :open-issues="milestone.open_issues"
          :closed-issues="milestone.closed_issues"
          compact
        />
      </div>
      <p v-else class="sidebar-card__empty">{{ t('detailMilestone.empty') }}</p>
    </div>

    <ConfirmModal
      v-model="selectedMilestoneValue"
      :is-visible="isEditorVisible"
      :title="t('detailMilestone.edit')"
      :options="milestoneOptions"
      :cancel-label="t('detailMilestone.cancel')"
      :confirm-label="saving ? t('detailMilestone.saving') : t('detailMilestone.save')"
      :saving="saving"
      :loading-label="loading ? t('detailMilestone.loading') : undefined"
      :empty-message="
        selectableMilestones.length === 0 ? t('detailMilestone.noneAvailable') : undefined
      "
      :error="errorMessage"
      @close="toggleMilestoneEditor"
      @confirm="saveMilestone"
      @dismiss-error="clearError"
    >
      <template v-if="milestonesListTo" #footer-start>
        <NuxtLink :to="milestonesListTo" class="detail-milestone__manage-link" @click="closeEditor">
          {{ t('detailMilestone.manageLink') }}
        </NuxtLink>
      </template>
    </ConfirmModal>
  </div>
</template>

<script setup lang="ts">
import { MilestoneIcon, PencilIcon } from '@lucide/vue';
import { computed, onUnmounted, ref, watch } from 'vue';

import type {
  AssignIssueMilestoneResponse,
  RepositoryMilestone,
  RepositoryMilestoneListResponse,
} from '#shared/types/milestones';
import { formatMilestoneDueDate } from '#shared/utils/milestones';
import ConfirmModal from '~/components/dashboard/ConfirmModal.vue';
import MilestoneProgressBar from '~/components/dashboard/milestones/MilestoneProgressBar.vue';

const { milestone, canEditMilestone, repoInfo, number } = defineProps<{
  milestone?: RepositoryMilestone | null;
  canEditMilestone: boolean;
  repoInfo: { owner: string; repo: string } | null;
  number?: number | null;
}>();

const emit = defineEmits<{
  'update:milestone': [milestone: RepositoryMilestone | null];
}>();

const { t, locale } = useI18n();
const localePath = useLocalePath();
const apiFetch = useGitPulseApiFetch();

const isEditorVisible = ref(false);
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const openMilestones = ref<RepositoryMilestone[]>([]);
const selectedMilestoneValue = ref('');
let errorTimer: ReturnType<typeof setTimeout> | null = null;

const milestoneDetailTo = computed(() => {
  if (!repoInfo || !milestone) return null;
  const resolved = resolveNavigationEntryRoute({
    type: 'milestone-detail',
    data: {
      owner: repoInfo.owner,
      repo: repoInfo.repo,
      number: milestone.number,
    },
  });
  return localePath({ path: resolved.path, query: resolved.query });
});

const milestonesListTo = computed(() => {
  if (!repoInfo) return null;
  const resolved = resolveNavigationEntryRoute({
    type: 'milestones-list',
    data: {
      owner: repoInfo.owner,
      repo: repoInfo.repo,
    },
  });
  return localePath({ path: resolved.path, query: resolved.query });
});

const selectableMilestones = computed(() => {
  if (!milestone || openMilestones.value.some((item) => item.number === milestone.number)) {
    return openMilestones.value;
  }
  return [milestone, ...openMilestones.value];
});

const formatOptionDescription = (item: RepositoryMilestone): string | null => {
  const parts: string[] = [];
  if (item.state === 'closed') {
    parts.push(t('milestonesPage.states.closed'));
  }
  const due = formatMilestoneDueDate(item.due_on, locale.value);
  if (due) {
    parts.push(t('milestonesPage.dueBy', { date: due }));
  }
  return parts.length > 0 ? parts.join(' · ') : null;
};

const milestoneOptions = computed(() => [
  { value: '', label: t('detailMilestone.none') },
  ...selectableMilestones.value.map((item) => ({
    value: String(item.number),
    label: item.title,
    description: formatOptionDescription(item),
    color: item.state === 'closed' ? 'var(--gitpulse-purple)' : 'var(--gitpulse-success)',
  })),
]);

const clearErrorTimer = () => {
  if (!errorTimer) return;
  clearTimeout(errorTimer);
  errorTimer = null;
};

const clearError = () => {
  clearErrorTimer();
  errorMessage.value = '';
};

const scheduleErrorClear = () => {
  clearErrorTimer();
  errorTimer = setTimeout(() => {
    errorMessage.value = '';
    errorTimer = null;
  }, 5000);
};

const fetchOpenMilestones = async () => {
  if (!repoInfo) return;

  loading.value = true;
  clearError();

  try {
    const response = await apiFetch<RepositoryMilestoneListResponse>(
      `/api/repos/${repoInfo.owner}/${repoInfo.repo}/milestones`,
      {
        query: {
          state: 'open',
          sort: 'due_on',
          direction: 'asc',
          per_page: 100,
        },
      }
    );
    openMilestones.value = response?.items ?? [];
    selectedMilestoneValue.value = milestone ? String(milestone.number) : '';
  } catch (err: unknown) {
    errorMessage.value = getFetchErrorMessage(err, t('detailMilestone.loadFailed'));
    scheduleErrorClear();
  } finally {
    loading.value = false;
  }
};

const closeEditor = () => {
  isEditorVisible.value = false;
  selectedMilestoneValue.value = milestone ? String(milestone.number) : '';
  clearError();
};

const toggleMilestoneEditor = async () => {
  if (!canEditMilestone || saving.value) return;

  const willBeVisible = !isEditorVisible.value;
  isEditorVisible.value = willBeVisible;

  if (willBeVisible) {
    selectedMilestoneValue.value = milestone ? String(milestone.number) : '';
    await fetchOpenMilestones();
    return;
  }

  closeEditor();
};

const saveMilestone = async () => {
  if (!repoInfo || !number) return;

  saving.value = true;
  clearError();

  const nextMilestoneNumber = selectedMilestoneValue.value
    ? Number.parseInt(selectedMilestoneValue.value, 10)
    : null;

  try {
    const response = await apiFetch<AssignIssueMilestoneResponse>(
      `/api/repos/${repoInfo.owner}/${repoInfo.repo}/issues/${number}/milestone`,
      {
        method: 'PATCH',
        body: { milestone: nextMilestoneNumber },
      }
    );
    emit('update:milestone', response?.milestone ?? null);
    isEditorVisible.value = false;
  } catch (err: unknown) {
    errorMessage.value = getFetchErrorMessage(err, t('detailMilestone.updateFailed'));
    scheduleErrorClear();
  } finally {
    saving.value = false;
  }
};

watch(
  () => milestone,
  (next) => {
    if (!isEditorVisible.value) {
      selectedMilestoneValue.value = next ? String(next.number) : '';
    }
  },
  { immediate: true }
);

onUnmounted(() => {
  clearErrorTimer();
});
</script>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use '~/assets/scss/detail-metadata-editor';

.sidebar-card {
  margin-bottom: 1rem;
}

.detail-milestone__summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-milestone__link,
.detail-milestone__name {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--gitpulse-text-strong);
  text-decoration: none;
  word-break: break-word;
}

.detail-milestone__link {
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

.detail-milestone__manage-link {
  font-size: 12px;
  font-weight: 500;
  color: var(--gitpulse-text-muted);
  text-decoration: none;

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
</style>
