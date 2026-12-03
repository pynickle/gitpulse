import { computed, ref, toValue, type MaybeRefOrGetter, type Ref } from 'vue';
import type { Router } from 'vue-router';

import type { MilestonePaginationMeta, RepositoryMilestone } from '#shared/types/milestones';

import { getFetchErrorMessage } from '../utils/getFetchErrorMessage';
import { resolveNavigationEntryRoute } from '../utils/navigationEntryRouting';
import type { GitHubRepoPath } from '../utils/parseGitHubRepoPath';

export interface UseMilestoneActionsOptions {
  repoTarget: MaybeRefOrGetter<GitHubRepoPath | null>;
  isDetailMode: MaybeRefOrGetter<boolean>;
  detailMilestone: Ref<RepositoryMilestone | null>;
  listPagination: Ref<MilestonePaginationMeta>;
  fetchMilestoneList: (page?: number) => Promise<void>;
  router: Pick<Router, 'replace'>;
  localePath: (path: string) => string;
}

type ConfirmActionKind = 'close' | 'reopen' | 'delete';

export function useMilestoneActions({
  repoTarget,
  isDetailMode,
  detailMilestone,
  listPagination,
  fetchMilestoneList,
  router,
  localePath,
}: UseMilestoneActionsOptions) {
  const { t } = useI18n();
  const apiFetch = useGitPulseApiFetch();

  const formVisible = ref(false);
  const formMode = ref<'create' | 'edit'>('create');
  const formTarget = ref<RepositoryMilestone | null>(null);
  const formSaving = ref(false);
  const formError = ref('');

  const confirmVisible = ref(false);
  const confirmKind = ref<ConfirmActionKind>('close');
  const confirmTarget = ref<RepositoryMilestone | null>(null);
  const confirmSaving = ref(false);
  const confirmError = ref('');

  const confirmModalTitle = computed(() => {
    const title = confirmTarget.value?.title ?? '';
    if (confirmKind.value === 'close') {
      return t('milestonesPage.confirmCloseTitle', { title });
    }
    if (confirmKind.value === 'reopen') {
      return t('milestonesPage.confirmReopenTitle', { title });
    }
    return t('milestonesPage.confirmDeleteTitle', { title });
  });

  const confirmModalDescription = computed(() => {
    if (confirmKind.value === 'delete') {
      return t('milestonesPage.confirmDeleteDescription');
    }
    return undefined;
  });

  const confirmModalActionLabel = computed(() => {
    if (confirmSaving.value) {
      if (confirmKind.value === 'close') return t('milestonesPage.actions.closing');
      if (confirmKind.value === 'reopen') return t('milestonesPage.actions.reopening');
      return t('milestonesPage.actions.deleting');
    }
    if (confirmKind.value === 'close') return t('milestonesPage.actions.close');
    if (confirmKind.value === 'reopen') return t('milestonesPage.actions.reopen');
    return t('milestonesPage.actions.delete');
  });

  const openCreateModal = () => {
    formMode.value = 'create';
    formTarget.value = null;
    formError.value = '';
    formVisible.value = true;
  };

  const openEditModal = (milestone: RepositoryMilestone) => {
    formMode.value = 'edit';
    formTarget.value = milestone;
    formError.value = '';
    formVisible.value = true;
  };

  const closeFormModal = () => {
    formVisible.value = false;
    formError.value = '';
  };

  const handleFormSubmit = async (payload: {
    title: string;
    due_on: string | null;
    description: string;
  }) => {
    const target = toValue(repoTarget);
    if (!target) return;

    formSaving.value = true;
    formError.value = '';

    try {
      if (formMode.value === 'create') {
        await apiFetch<RepositoryMilestone>(
          `/api/repos/${target.owner}/${target.repo}/milestones`,
          {
            method: 'POST',
            body: {
              title: payload.title,
              ...(payload.due_on ? { due_on: payload.due_on } : {}),
              description: payload.description,
            },
          }
        );
        formVisible.value = false;
        await fetchMilestoneList(1);
      } else if (formTarget.value) {
        const updated = await apiFetch<RepositoryMilestone>(
          `/api/repos/${target.owner}/${target.repo}/milestones/${formTarget.value.number}`,
          {
            method: 'PATCH',
            body: {
              title: payload.title,
              due_on: payload.due_on,
              description: payload.description,
            },
          }
        );
        formVisible.value = false;
        if (toValue(isDetailMode) && detailMilestone.value?.number === updated.number) {
          detailMilestone.value = updated;
        } else {
          await fetchMilestoneList(listPagination.value.page);
        }
      }
    } catch (err: unknown) {
      formError.value = getFetchErrorMessage(
        err,
        formMode.value === 'create'
          ? t('milestonesPage.form.createFailed')
          : t('milestonesPage.form.updateFailed')
      );
    } finally {
      formSaving.value = false;
    }
  };

  const openToggleStateConfirm = (milestone: RepositoryMilestone) => {
    confirmKind.value = milestone.state === 'open' ? 'close' : 'reopen';
    confirmTarget.value = milestone;
    confirmError.value = '';
    confirmVisible.value = true;
  };

  const openDeleteConfirm = (milestone: RepositoryMilestone) => {
    confirmKind.value = 'delete';
    confirmTarget.value = milestone;
    confirmError.value = '';
    confirmVisible.value = true;
  };

  const closeConfirmModal = () => {
    confirmVisible.value = false;
    confirmError.value = '';
  };

  const handleConfirmAction = async () => {
    const target = toValue(repoTarget);
    const milestone = confirmTarget.value;
    if (!target || !milestone) return;

    confirmSaving.value = true;
    confirmError.value = '';

    try {
      if (confirmKind.value === 'delete') {
        await apiFetch(`/api/repos/${target.owner}/${target.repo}/milestones/${milestone.number}`, {
          method: 'DELETE',
        });
        confirmVisible.value = false;

        if (toValue(isDetailMode)) {
          const resolved = resolveNavigationEntryRoute({
            type: 'milestones-list',
            data: { owner: target.owner, repo: target.repo },
          });
          await router.replace({
            path: localePath(resolved.path),
            query: resolved.query,
          });
        } else {
          await fetchMilestoneList(listPagination.value.page);
        }
        return;
      }

      const nextState = confirmKind.value === 'close' ? 'closed' : 'open';
      const updated = await apiFetch<RepositoryMilestone>(
        `/api/repos/${target.owner}/${target.repo}/milestones/${milestone.number}`,
        {
          method: 'PATCH',
          body: { state: nextState },
        }
      );
      confirmVisible.value = false;

      if (toValue(isDetailMode) && detailMilestone.value?.number === updated.number) {
        detailMilestone.value = updated;
      } else {
        await fetchMilestoneList(listPagination.value.page);
      }
    } catch (err: unknown) {
      confirmError.value = getFetchErrorMessage(err, t('milestonesPage.actionFailed'));
    } finally {
      confirmSaving.value = false;
    }
  };

  return {
    formVisible,
    formMode,
    formTarget,
    formSaving,
    formError,
    confirmVisible,
    confirmKind,
    confirmTarget,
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
  };
}
