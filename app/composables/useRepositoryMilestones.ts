import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue';

import type {
  MilestoneDetailItemSortKey,
  MilestoneIssueItem,
  MilestoneIssueSort,
  MilestoneIssuesListResponse,
  MilestoneListSort,
  MilestonePaginationMeta,
  MilestoneSortDirection,
  MilestoneStateFilter,
  RepositoryMilestone,
  RepositoryMilestoneListResponse,
} from '#shared/types/milestones';

import {
  createEmptyRepoPermissions,
  normalizeRepoPermissions,
} from '../utils/createEmptyRepoPermissions';
import { getFetchErrorMessage } from '../utils/getFetchErrorMessage';
import type { GitHubRepoPath } from '../utils/parseGitHubRepoPath';

export type MilestoneListSortPreset =
  | 'due_on:asc'
  | 'due_on:desc'
  | 'completeness:desc'
  | 'completeness:asc';

export interface UseRepositoryMilestonesOptions {
  repoTarget: MaybeRefOrGetter<GitHubRepoPath | null>;
  milestoneNumber: MaybeRefOrGetter<number | null>;
  state: MaybeRefOrGetter<MilestoneStateFilter>;
}

const DEFAULT_PAGINATION = (): MilestonePaginationMeta => ({
  page: 1,
  perPage: 30,
  hasPrev: false,
  hasNext: false,
  totalCount: null,
  totalPages: 1,
});

const parseListSortPreset = (
  preset: MilestoneListSortPreset
): { sort: MilestoneListSort; direction: MilestoneSortDirection } => {
  const [sort, direction] = preset.split(':') as [MilestoneListSort, MilestoneSortDirection];
  return { sort, direction };
};

const parseDetailItemSort = (
  preset: MilestoneDetailItemSortKey
): { sort: MilestoneIssueSort; direction: MilestoneSortDirection } => {
  switch (preset) {
    case 'created-desc':
      return { sort: 'created', direction: 'desc' };
    case 'created-asc':
      return { sort: 'created', direction: 'asc' };
    case 'comments-desc':
      return { sort: 'comments', direction: 'desc' };
    default:
      return { sort: 'updated', direction: 'desc' };
  }
};

export function useRepositoryMilestones({
  repoTarget,
  milestoneNumber,
  state,
}: UseRepositoryMilestonesOptions) {
  const { t } = useI18n();
  const apiFetch = useGitPulseApiFetch();

  const isDetailMode = computed(() => toValue(milestoneNumber) !== null);
  const repoPermissions = ref(createEmptyRepoPermissions());
  const canManageMilestones = computed(() => repoPermissions.value.canManageMilestones);

  const listItems = ref<RepositoryMilestone[]>([]);
  const listPagination = ref<MilestonePaginationMeta>(DEFAULT_PAGINATION());
  const listLoading = ref(false);
  const listError = ref('');
  const listSort = ref<MilestoneListSortPreset>('due_on:asc');
  let listRequestId = 0;

  const detailMilestone = ref<RepositoryMilestone | null>(null);
  const detailLoading = ref(false);
  const detailError = ref('');
  const detailItems = ref<MilestoneIssueItem[]>([]);
  const detailItemsPagination = ref<MilestonePaginationMeta>(DEFAULT_PAGINATION());
  const detailItemsLoading = ref(false);
  const detailItemsError = ref('');
  const detailItemSort = ref<MilestoneDetailItemSortKey>('updated-desc');
  let detailRequestId = 0;
  let detailItemsRequestId = 0;

  const initialLoading = computed(() => {
    if (!toValue(repoTarget)) return false;
    if (isDetailMode.value) {
      return detailLoading.value && !detailMilestone.value && !detailError.value;
    }
    return listLoading.value && listItems.value.length === 0 && !listError.value;
  });

  const fetchPermissions = async () => {
    const target = toValue(repoTarget);
    if (!target) {
      repoPermissions.value = createEmptyRepoPermissions();
      return;
    }

    try {
      const data = await apiFetch<Parameters<typeof normalizeRepoPermissions>[0]>(
        `/api/repos/${target.owner}/${target.repo}/permissions`
      );
      repoPermissions.value = normalizeRepoPermissions(data);
    } catch {
      repoPermissions.value = createEmptyRepoPermissions();
    }
  };

  const fetchMilestoneList = async (page = 1) => {
    const target = toValue(repoTarget);
    if (!target) return;

    const requestId = ++listRequestId;
    listLoading.value = true;
    listError.value = '';
    const { sort, direction } = parseListSortPreset(listSort.value);

    try {
      const response = await apiFetch<RepositoryMilestoneListResponse>(
        `/api/repos/${target.owner}/${target.repo}/milestones`,
        {
          query: {
            state: toValue(state),
            sort,
            direction,
            page,
            per_page: 30,
          },
        }
      );

      if (requestId !== listRequestId) return;
      listItems.value = response?.items ?? [];
      listPagination.value = response?.pagination ?? DEFAULT_PAGINATION();
    } catch (err: unknown) {
      if (requestId !== listRequestId) return;
      listError.value = getFetchErrorMessage(err, t('milestonesPage.loadError'));
    } finally {
      if (requestId === listRequestId) {
        listLoading.value = false;
      }
    }
  };

  const fetchDetailMilestone = async () => {
    const target = toValue(repoTarget);
    const num = toValue(milestoneNumber);
    if (!target || !num) return;

    const requestId = ++detailRequestId;
    detailLoading.value = true;
    detailError.value = '';

    try {
      const data = await apiFetch<RepositoryMilestone>(
        `/api/repos/${target.owner}/${target.repo}/milestones/${num}`
      );
      if (requestId !== detailRequestId) return;
      detailMilestone.value = data;
    } catch (err: unknown) {
      if (requestId !== detailRequestId) return;
      detailMilestone.value = null;
      detailError.value = getFetchErrorMessage(err, t('milestonesPage.detailError'));
    } finally {
      if (requestId === detailRequestId) {
        detailLoading.value = false;
      }
    }
  };

  const fetchDetailItems = async (page = 1) => {
    const target = toValue(repoTarget);
    const num = toValue(milestoneNumber);
    if (!target || !num) return;

    const requestId = ++detailItemsRequestId;
    detailItemsLoading.value = true;
    detailItemsError.value = '';
    const { sort, direction } = parseDetailItemSort(detailItemSort.value);

    try {
      const response = await apiFetch<MilestoneIssuesListResponse>(
        `/api/repos/${target.owner}/${target.repo}/milestones/${num}/issues`,
        {
          query: {
            state: toValue(state),
            sort,
            direction,
            page,
            per_page: 30,
          },
        }
      );
      if (requestId !== detailItemsRequestId) return;
      detailItems.value = response?.items ?? [];
      detailItemsPagination.value = response?.pagination ?? DEFAULT_PAGINATION();
    } catch (err: unknown) {
      if (requestId !== detailItemsRequestId) return;
      detailItemsError.value = getFetchErrorMessage(err, t('milestonesPage.itemsError'));
    } finally {
      if (requestId === detailItemsRequestId) {
        detailItemsLoading.value = false;
      }
    }
  };

  const handleListSortSelect = (value: string) => {
    if (
      value === 'due_on:asc' ||
      value === 'due_on:desc' ||
      value === 'completeness:desc' ||
      value === 'completeness:asc'
    ) {
      listSort.value = value;
      void fetchMilestoneList(1);
    }
  };

  const handleDetailItemSortSelect = (value: MilestoneDetailItemSortKey) => {
    detailItemSort.value = value;
    void fetchDetailItems(1);
  };

  const resetDetailItemSort = () => {
    detailItemSort.value = 'updated-desc';
  };

  const loadCurrentView = async () => {
    if (!toValue(repoTarget)) return;
    if (isDetailMode.value) {
      await Promise.all([fetchDetailMilestone(), fetchDetailItems(1)]);
    } else {
      detailMilestone.value = null;
      await fetchMilestoneList(1);
    }
  };

  return {
    isDetailMode,
    repoPermissions,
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
  };
}
