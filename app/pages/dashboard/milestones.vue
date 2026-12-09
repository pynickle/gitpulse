<script setup lang="ts">
import {
  ArrowUpDownIcon,
  CircleCheckIcon,
  CircleDotIcon,
  ExternalLinkIcon,
  LayoutGridIcon,
  LoaderCircleIcon,
  MilestoneIcon,
  PlusIcon,
} from '@lucide/vue';
import { computed, onMounted, watch, type Component } from 'vue';

import type {
  MilestoneIssueItem,
  MilestoneStateFilter,
  RepositoryMilestone,
} from '#shared/types/milestones';
import ConfirmModal from '~/components/dashboard/ConfirmModal.vue';
import DashboardPagination from '~/components/dashboard/DashboardPagination.vue';
import MilestoneDetailView from '~/components/dashboard/milestones/MilestoneDetailView.vue';
import MilestoneFormModal from '~/components/dashboard/milestones/MilestoneFormModal.vue';
import MilestoneListCard from '~/components/dashboard/milestones/MilestoneListCard.vue';
import DashboardOverlayFrame from '~/components/dashboard/overlay/DashboardOverlayFrame.vue';
import Button from '~/components/ui/Button.vue';
import FilterDropdown, { type FilterItem } from '~/components/ui/FilterDropdown.vue';
import GitHubIcon from '~/components/ui/GitHubIcon.vue';
import PageErrorState from '~/components/ui/PageErrorState.vue';
import { useMilestoneActions } from '~/composables/useMilestoneActions';
import { useRepositoryMilestones } from '~/composables/useRepositoryMilestones';

interface StateOption {
  value: MilestoneStateFilter;
  label: string;
  icon: Component;
  color: string;
}

const { t } = useI18n();
const localePath = useLocalePath();
const route = useRoute();
const router = useRouter();
const { goBackToPreviousPage, goToDashboardHome, shouldShowHomeButton } = useNavigationRouting();
const { openRepository } = useDashboardRepositoryNavigation();

const repoTarget = computed(() => {
  const raw = getQueryParamValue(route.query.repo);
  return raw ? parseGitHubRepoPath(raw) : null;
});

const repoFullName = computed(() =>
  repoTarget.value ? `${repoTarget.value.owner}/${repoTarget.value.repo}` : ''
);

const milestoneNumber = computed<number | null>(() =>
  parsePositiveMilestoneNumber(route.query.milestone)
);

const routeStateFilter = computed<MilestoneStateFilter>(
  () => parseMilestoneRouteState(route.query.state) ?? 'open'
);

const {
  isDetailMode,
  canManageMilestones,
  listItems,
  listPagination,
  listLoading,
  listError,
  listSort,
  detailMilestone,
  detailLoading,
  detailError,
  detailItems,
  detailItemsPagination,
  detailItemsLoading,
  detailItemsError,
  detailItemSort,
  initialLoading,
  fetchPermissions,
  fetchMilestoneList,
  fetchDetailMilestone,
  fetchDetailItems,
  handleListSortSelect,
  handleDetailItemSortSelect,
  resetDetailItemSort,
  loadCurrentView,
} = useRepositoryMilestones({
  repoTarget,
  milestoneNumber,
  state: routeStateFilter,
});

const {
  formVisible,
  formMode,
  formTarget,
  formSaving,
  formError,
  confirmVisible,
  confirmKind,
  confirmSaving,
  confirmError,
  confirmModalTitle,
  confirmModalDescription,
  confirmModalActionLabel,
  openCreateModal,
  openEditModal,
  closeFormModal,
  handleFormSubmit,
  openToggleStateConfirm,
  openDeleteConfirm,
  closeConfirmModal,
  handleConfirmAction,
} = useMilestoneActions({
  repoTarget,
  isDetailMode,
  detailMilestone,
  listPagination,
  fetchMilestoneList,
  router,
  localePath,
});

const pageTitle = computed(() => {
  if (isDetailMode.value && detailMilestone.value && repoFullName.value) {
    return t('milestonesPage.detailPageTitle', {
      title: detailMilestone.value.title,
      repo: repoFullName.value,
    });
  }
  return repoFullName.value
    ? t('milestonesPage.pageTitle', { repo: repoFullName.value })
    : t('milestonesPage.pageTitleGeneric');
});

usePageMeta(pageTitle);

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

const listSortOptions = computed<FilterItem[]>(() => [
  {
    value: 'due_on:asc',
    label: t('milestonesPage.sortOptions.dueSoonest'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'due_on:desc',
    label: t('milestonesPage.sortOptions.dueLatest'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'completeness:desc',
    label: t('milestonesPage.sortOptions.mostComplete'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'completeness:asc',
    label: t('milestonesPage.sortOptions.leastComplete'),
    icon: ArrowUpDownIcon,
  },
]);

const updateRouteStateInPlace = async (nextState: MilestoneStateFilter) => {
  const target = repoTarget.value;
  if (!target) return;

  const stateParam = nextState === 'open' ? undefined : nextState;
  const resolved =
    isDetailMode.value && milestoneNumber.value
      ? resolveNavigationEntryRoute({
          type: 'milestone-detail',
          data: {
            owner: target.owner,
            repo: target.repo,
            number: milestoneNumber.value,
            ...(stateParam ? { state: stateParam } : {}),
          },
        })
      : resolveNavigationEntryRoute({
          type: 'milestones-list',
          data: {
            owner: target.owner,
            repo: target.repo,
            ...(stateParam ? { state: stateParam } : {}),
          },
        });

  await router.replace({
    path: localePath(resolved.path),
    query: resolved.query,
  });
};

const handleListStateKeydown = (event: KeyboardEvent) => {
  handleRovingTablistKeydown(event, {
    itemCount: stateOptions.value.length,
    activeIndex: stateOptions.value.findIndex((option) => option.value === routeStateFilter.value),
    onSelect: (index) => {
      const option = stateOptions.value[index];
      if (option) void updateRouteStateInPlace(option.value);
    },
  });
};

const openMilestoneDetail = async (milestone: RepositoryMilestone) => {
  const target = repoTarget.value;
  if (!target) return;

  const resolved = resolveNavigationEntryRoute({
    type: 'milestone-detail',
    data: {
      owner: target.owner,
      repo: target.repo,
      number: milestone.number,
    },
  });

  await router.push({
    path: localePath(resolved.path),
    query: resolved.query,
  });
};

const handleSelectMilestoneItem = async (item: MilestoneIssueItem) => {
  const target = repoTarget.value;
  if (!target) return;

  const resolved = resolveNavigationEntryRoute({
    type: item.isPullRequest ? 'pull-request' : 'issue',
    data: {
      owner: target.owner,
      repo: target.repo,
      number: item.number,
    },
  });

  await router.push({
    path: localePath(resolved.path),
    query: resolved.query,
  });
};

const handleBack = async () => {
  await goBackToPreviousPage();
};

const handleHome = async () => {
  await goToDashboardHome();
};

const handleRepoClick = async () => {
  const target = repoTarget.value;
  if (!target) return;
  await openRepository(target.owner, target.repo);
};

const githubMilestonesUrl = computed(() =>
  repoTarget.value
    ? `https://github.com/${repoTarget.value.owner}/${repoTarget.value.repo}/milestones`
    : ''
);

onMounted(() => {
  void fetchPermissions();
  void loadCurrentView();
});

watch(repoFullName, () => {
  void fetchPermissions();
  void loadCurrentView();
});

watch(
  () => [milestoneNumber.value, routeStateFilter.value] as const,
  ([nextNumber], [prevNumber]) => {
    if (!repoTarget.value) return;
    if (nextNumber !== prevNumber) {
      resetDetailItemSort();
      void loadCurrentView();
      return;
    }
    if (nextNumber !== null) {
      void fetchDetailItems(1);
    } else {
      void fetchMilestoneList(1);
    }
  }
);
</script>

<template>
  <DashboardOverlayFrame
    :loading="initialLoading"
    :loading-title="t('milestonesPage.loadingTitle')"
    :loading-subtitle="t('milestonesPage.loadingSubtitle')"
    :back-label="t('detailOverlay.back')"
    :home-label="t('detailOverlay.home')"
    :show-home-button="shouldShowHomeButton"
    content-class="milestones-page-content"
    @back="handleBack"
    @home="handleHome"
  >
    <div class="milestones-page">
      <div class="milestones-page__header">
        <div class="milestones-page__heading">
          <h1 class="milestones-page__title">
            <MilestoneIcon :size="18" aria-hidden="true" />
            <span>{{ t('milestonesPage.heading') }}</span>
          </h1>

          <button
            v-if="repoTarget"
            type="button"
            class="milestones-page__repo gp-btn gp-btn--ghost gp-btn--small"
            :title="t('milestonesPage.openRepo')"
            @click="handleRepoClick"
          >
            <GitHubIcon :size="15" />
            <span>{{ repoFullName }}</span>
          </button>
        </div>

        <div v-if="repoTarget && !isDetailMode" class="milestones-page__header-actions">
          <a
            :href="githubMilestonesUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="milestones-page__github-link gp-btn gp-btn--ghost gp-btn--small"
          >
            <span>{{ t('milestonesPage.openOnGitHub') }}</span>
            <ExternalLinkIcon :size="12" aria-hidden="true" />
          </a>

          <Button
            v-if="canManageMilestones"
            data-testid="new-milestone-btn"
            variant="primary"
            size="small"
            @click="openCreateModal"
          >
            <PlusIcon :size="14" aria-hidden="true" />
            <span>{{ t('milestonesPage.newMilestone') }}</span>
          </Button>
        </div>
      </div>

      <div v-if="!repoTarget" class="milestones-page__empty">
        <p>{{ t('milestonesPage.noRepo') }}</p>
      </div>

      <template v-else-if="isDetailMode">
        <PageErrorState
          v-if="detailError"
          :title="t('milestonesPage.detailError')"
          :description="detailError"
          @retry="fetchDetailMilestone"
        />

        <div
          v-else-if="detailLoading && !detailMilestone"
          class="milestones-page__empty"
          aria-busy="true"
        >
          <LoaderCircleIcon :size="22" class="spin-animation" aria-hidden="true" />
        </div>

        <MilestoneDetailView
          v-else-if="detailMilestone"
          :owner="repoTarget.owner"
          :repo="repoTarget.repo"
          :milestone="detailMilestone"
          :items="detailItems"
          :items-pagination="detailItemsPagination"
          :items-loading="detailItemsLoading"
          :items-error="detailItemsError"
          :item-state="routeStateFilter"
          :item-sort="detailItemSort"
          :can-manage="canManageMilestones"
          @update:item-state="updateRouteStateInPlace"
          @update:item-sort="handleDetailItemSortSelect"
          @page-change="fetchDetailItems"
          @retry-items="fetchDetailItems(detailItemsPagination.page)"
          @select-item="handleSelectMilestoneItem"
          @edit="openEditModal"
          @toggle-state="openToggleStateConfirm"
          @delete="openDeleteConfirm"
        />
      </template>

      <template v-else>
        <div class="milestones-page__toolbar">
          <div
            class="milestones-page__filters"
            role="tablist"
            :aria-label="t('milestonesPage.stateFilterLabel')"
            @keydown="handleListStateKeydown"
          >
            <button
              v-for="option in stateOptions"
              :key="option.value"
              type="button"
              role="tab"
              class="milestones-page__filter"
              :class="{ 'is-active': routeStateFilter === option.value }"
              :aria-selected="routeStateFilter === option.value"
              :tabindex="routeStateFilter === option.value ? 0 : -1"
              :disabled="listLoading"
              :style="
                routeStateFilter === option.value ? { '--filter-color': option.color } : undefined
              "
              @click="updateRouteStateInPlace(option.value)"
            >
              <component :is="option.icon" :size="13" aria-hidden="true" />
              <span>{{ option.label }}</span>
            </button>
          </div>

          <FilterDropdown
            :model-value="listSort"
            :options="listSortOptions"
            :aria-label="t('milestonesPage.sortLabel')"
            :disabled="listLoading"
            content-width
            @update:model-value="handleListSortSelect"
          />
        </div>

        <div class="milestones-page__body">
          <PageErrorState
            v-if="listError"
            :title="t('milestonesPage.loadError')"
            :description="listError"
            @retry="fetchMilestoneList(listPagination.page)"
          />

          <div v-else-if="listLoading" class="milestones-page__empty" aria-busy="true">
            <LoaderCircleIcon :size="22" class="spin-animation" aria-hidden="true" />
          </div>

          <div v-else-if="listItems.length === 0" class="milestones-page__empty">
            <p>{{ t('milestonesPage.empty') }}</p>
          </div>

          <div v-else class="milestones-page__list">
            <MilestoneListCard
              v-for="milestone in listItems"
              :key="milestone.id"
              :milestone="milestone"
              :can-manage="canManageMilestones"
              @open="openMilestoneDetail"
              @edit="openEditModal"
              @toggle-state="openToggleStateConfirm"
              @delete="openDeleteConfirm"
            />
          </div>
        </div>

        <div v-if="!listError" class="milestones-page__pagination">
          <DashboardPagination :pagination="listPagination" @change="fetchMilestoneList" />
        </div>
      </template>

      <MilestoneFormModal
        :is-visible="formVisible"
        :mode="formMode"
        :milestone="formTarget"
        :saving="formSaving"
        :error="formError"
        @close="closeFormModal"
        @submit="handleFormSubmit"
        @dismiss-error="formError = ''"
      />

      <ConfirmModal
        :is-visible="confirmVisible"
        :title="confirmModalTitle"
        :description="confirmModalDescription"
        :cancel-label="t('milestonesPage.form.cancel')"
        :confirm-label="confirmModalActionLabel"
        :danger="confirmKind === 'delete'"
        :saving="confirmSaving"
        :error="confirmError"
        @close="closeConfirmModal"
        @confirm="handleConfirmAction"
        @dismiss-error="confirmError = ''"
      />
    </div>
  </DashboardOverlayFrame>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.milestones-page {
  max-width: 56rem;
  margin: 0 auto;
}

.milestones-page__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  margin-bottom: 0.9rem;
}

.milestones-page__heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  min-width: 0;
}

.milestones-page__title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  color: var(--gitpulse-text-strong);
  font-size: 1.25rem;
  font-weight: 800;
  line-height: 1.125;
}

.milestones-page__repo,
.milestones-page__github-link {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--gitpulse-text-muted);
  text-decoration: none;

  @include hover-only {
    &:hover {
      color: var(--gitpulse-text-strong);
    }
  }
}

.milestones-page__header-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.milestones-page__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  margin-bottom: 0.9rem;
}

.milestones-page__filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.milestones-page__filter {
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

.milestones-page__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 12rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.9rem;
}

.milestones-page__list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.spin-animation {
  color: var(--gitpulse-accent);
}

.milestones-page__pagination {
  position: sticky;
  bottom: 0;
  display: flex;
  justify-content: center;
  margin-top: 0.5rem;
  padding: 0.75rem 0;
  background: var(--gitpulse-surface);
  border-top: 1px solid var(--gitpulse-border);
}
</style>

<style lang="scss">
.detail-frame__content.milestones-page-content {
  padding-bottom: 0;
}
</style>
