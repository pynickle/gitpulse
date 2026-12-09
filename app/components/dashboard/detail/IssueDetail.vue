<template>
  <ScrollArea
    @scroll-element="detailScrollRef = $event"
    class="detail-scroll"
    @scroll="onCompactHeaderScroll"
    media="(max-width: 1024px)"
  >
    <div class="detail-columns" :class="{ 'detail-columns--sidebar-hidden': detailSidebarHidden }">
      <ScrollArea
        @scroll-element="mainColumnRef = $event"
        class="detail-main-column"
        @scroll="onCompactHeaderScroll"
        media="(min-width: 1025px)"
      >
        <div ref="detailHeaderRef" class="detail-header-boundary">
          <IssueHeader
            :issue="currentIssue"
            :repo-owner="resolvedRepoOwner"
            :repo-name="resolvedRepoName"
            @switch-issue="switchToIssue"
          >
            <template #before-description>
              <LinkedPullRequestList
                :owner="resolvedRepoOwner"
                :repo="resolvedRepoName"
                :number="currentIssue.number"
                @select="
                  (identity) => switchToPullRequest(identity.owner, identity.repo, identity.number)
                "
              />
            </template>
          </IssueHeader>
        </div>

        <SubIssueList
          v-if="subIssueTarget && subIssueProgress"
          :key="`${subIssueTarget.owner}/${subIssueTarget.repo}#${subIssueTarget.number}`"
          :issue="subIssueTarget"
          :progress="subIssueProgress"
          @select="({ owner, repo, number }) => switchToIssue(owner, repo, number, true)"
        />

        <hr />

        <div class="issue-detail__timeline">
          <IssueTimelineEvents
            :timeline="timeline"
            :loading="loadingTimeline"
            :repo-owner="resolvedRepoOwner"
            :repo-name="resolvedRepoName"
            :issue-number="currentIssue.number"
            :active-milestone="activeMilestone"
            :has-next-page="hasNextTimelinePage"
            :loading-more="loadingMoreTimeline"
            @switch-issue="switchToIssue"
            @switch-pull-request="switchToPullRequest"
            @comment-created="addTimelineEvent"
            @load-more="loadMoreTimeline"
          />
        </div>
      </ScrollArea>

      <DetailSidebarColumn :hidden="detailSidebarHidden">
        <ScrollArea class="sidebar-scroll" media="(min-width: 1025px)">
          <IssueTypeCard
            :issue-type="currentIssue?.type"
            :can-edit-issue-type="canEditIssueType"
            :issue-number="currentIssue?.number || null"
            :repo-info="repoInfo"
            @update:issue-type="updateIssueType"
          />

          <DetailLabels
            :labels="currentIssue?.labels || []"
            :can-edit-labels="canEditLabels"
            :number="currentIssue?.number || null"
            :repo-info="repoInfo"
            @update:labels="updateLabels"
          />

          <DetailAssignees
            :assignees="issueAssignees"
            :can-edit-assignees="canEditAssignees"
            :issue-number="currentIssue?.number || null"
            :repo-info="repoInfo"
            @update:assignees="updateAssignees"
          />

          <DetailMilestone
            :milestone="currentIssue?.milestone ?? null"
            :can-edit-milestone="canEditMilestone"
            :number="currentIssue?.number || null"
            :repo-info="repoInfo"
            @update:milestone="updateMilestone"
          />

          <IssueActions
            :is-locked="isLocked"
            :can-lock-issue="canLockIssue"
            :can-manage-state="canManageIssueState"
            :issue-state="currentIssue?.state"
            :repo-info="repoInfo"
            :issue-number="currentIssue?.number"
            :html-url="currentIssue?.html_url"
            :created-at="currentIssue?.created_at"
            :updated-at="currentIssue?.updated_at"
            :source-notification="sourceNotification"
            @update:is-locked="updateIsLocked"
            @update:state="updateIssueState"
            @add-timeline-event="addTimelineEvent"
          />
        </ScrollArea>
      </DetailSidebarColumn>
    </div>
  </ScrollArea>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import type { IssueAssigneeMutationResponse, IssueAssigneeUser } from '#shared/types/assignees';
import type { IssueDetailPayload, IssueDuplicateTarget } from '#shared/types/issues';
import type { RepositoryLabel } from '#shared/types/labels';
import type { RepositoryMilestone } from '#shared/types/milestones';
import type { DashboardNotification } from '#shared/types/notifications';
import { resolveDetailSidebarMetadataCount } from '#shared/utils/detail-overlay-presentation';
import { readSubIssueProgress, toSubIssueIdentity } from '#shared/utils/sub-issues';
import DetailAssignees from '~/components/dashboard/detail/DetailAssignees.vue';
import DetailLabels from '~/components/dashboard/detail/DetailLabels.vue';
import DetailMilestone from '~/components/dashboard/detail/DetailMilestone.vue';
import DetailSidebarColumn from '~/components/dashboard/detail/DetailSidebarColumn.vue';
import IssueActions from '~/components/dashboard/issue/IssueActions.vue';
import IssueHeader from '~/components/dashboard/issue/IssueHeader.vue';
import IssueTimelineEvents from '~/components/dashboard/issue/IssueTimelineEvents.vue';
import IssueTypeCard from '~/components/dashboard/issue/IssueTypeCard.vue';
import LinkedPullRequestList from '~/components/dashboard/issue/LinkedPullRequestList.vue';
import SubIssueList from '~/components/dashboard/issue/SubIssueList.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import { useDetailOverlayChrome } from '~/composables/useDetailOverlayChrome';
import type { IssueTimelineItem } from '~/composables/useIssueTimelineEvents';
import { normalizeRepoPermissions } from '~/utils/createEmptyRepoPermissions';
import { formatPageMetaDescription } from '~/utils/formatPageMetaDescription';
import { parseGitHubRepoPath } from '~/utils/parseGitHubRepoPath';

const { issue } = defineProps<{
  issue: IssueDetailPayload;
  detailSidebarHidden?: boolean;
  sourceNotification?: DashboardNotification | null;
}>();

const emit = defineEmits<{
  (
    e: 'switch-issue',
    owner: string,
    repo: string,
    issueNumber: number,
    openInOverlay?: boolean
  ): void;
  (e: 'switch-pull-request', owner: string, repo: string, pullNumber: number): void;
  (e: 'update:compact-header-visible', visible: boolean): void;
  (
    e: 'update:compact-header-state',
    issueState: Pick<IssueDetailPayload, 'state' | 'state_reason'>
  ): void;
}>();

const loadingTimeline = ref(false);
const loadingPermission = ref(false);
const currentIssue = ref(issue);
const repoPermissions = ref(createEmptyRepoPermissions());
const isLocked = ref(issue?.locked || false);
const timeline = ref<IssueTimelineItem[]>([]);
const timelineRequestId = ref(0);
const permissionRequestId = ref(0);
const currentTimelinePage = ref(1);
const hasNextTimelinePage = ref(false);
const loadingMoreTimeline = ref(false);
const apiFetch = useGitPulseApiFetch();
const { user: sessionUser } = useUserSession();
const detailOverlayChrome = useDetailOverlayChrome();
const detailScrollRef = ref<HTMLElement | null>(null);
const mainColumnRef = ref<HTMLElement | null>(null);
const detailHeaderRef = ref<HTMLElement | null>(null);
const {
  isCompactHeaderVisible,
  onScroll: onCompactHeaderScroll,
  reset: resetCompactHeader,
} = useDetailCompactHeader({
  scrollContainers: [mainColumnRef, detailScrollRef],
  headerElement: detailHeaderRef,
  thresholdSelector: '[data-detail-compact-threshold]',
});

// SEO: dynamic title based on issue
usePageMeta(
  computed(() => currentIssue.value?.title),
  {
    description: computed(() => {
      return formatPageMetaDescription(currentIssue.value?.body);
    }),
  }
);

const repoInfo = computed(() => {
  return parseGitHubRepoPath(currentIssue.value?.repository_url);
});

const repoOwner = computed(() => repoInfo.value?.owner);

const repoName = computed(() => repoInfo.value?.repo);

const resolvedRepoOwner = computed(() => repoOwner.value ?? '');

const resolvedRepoName = computed(() => repoName.value ?? '');
const subIssueTarget = computed(() =>
  toSubIssueIdentity({
    owner: repoOwner.value,
    repo: repoName.value,
    number: currentIssue.value.number,
  })
);
const subIssueProgress = computed(() =>
  readSubIssueProgress(currentIssue.value.sub_issues_summary)
);

const canEditLabels = computed(() => {
  return repoPermissions.value.canEditLabels;
});

const canEditIssueType = computed(() => repoPermissions.value.canEditIssueType);

const canLockIssue = computed(() => {
  return repoPermissions.value.canLockIssue;
});

// Repo triage+ rights, or the issue author closing/reopening their own issue.
const canManageIssueState = computed(() => {
  if (repoPermissions.value.canManageItemState) return true;

  const authorLogin = currentIssue.value?.user?.login;
  return Boolean(authorLogin && authorLogin === sessionUser.value?.login);
});

const canEditAssignees = computed(() => {
  return repoPermissions.value.canEditAssignees;
});

const canEditMilestone = computed(() => {
  return repoPermissions.value.canEditMilestone;
});

const activeMilestone = computed(() =>
  currentIssue.value?.milestone
    ? {
        number: currentIssue.value.milestone.number,
        title: currentIssue.value.milestone.title,
      }
    : null
);

const issueAssignees = computed<IssueAssigneeUser[]>(() => {
  if (Array.isArray(currentIssue.value?.assignees)) {
    return currentIssue.value.assignees;
  }

  return currentIssue.value?.assignee ? [currentIssue.value.assignee] : [];
});

const switchToIssue = (
  owner: string,
  repo: string,
  issueNumber: number,
  openInOverlay?: boolean
) => {
  if (openInOverlay) emit('switch-issue', owner, repo, issueNumber, true);
  else emit('switch-issue', owner, repo, issueNumber);
};

const switchToPullRequest = (owner: string, repo: string, pullNumber: number) => {
  emit('switch-pull-request', owner, repo, pullNumber);
};

const updateLabels = (labels: RepositoryLabel[]) => {
  currentIssue.value.labels = labels;
};

const updateIssueType = (issueType: IssueDetailPayload['type']) => {
  currentIssue.value.type = issueType;
};

const updateMilestone = (milestone: RepositoryMilestone | null) => {
  currentIssue.value = {
    ...currentIssue.value,
    milestone,
  };
  void fetchTimeline();
};

const updateAssignees = (assignees: IssueAssigneeUser[], issue?: IssueAssigneeMutationResponse) => {
  if (issue) {
    currentIssue.value = {
      ...currentIssue.value,
      ...issue,
      assignees,
      assignee: issue.assignee ?? assignees[0] ?? null,
    };
    return;
  }

  currentIssue.value.assignees = assignees;
  currentIssue.value.assignee = assignees[0] ?? null;
};

const updateIsLocked = (locked: boolean) => {
  isLocked.value = locked;
};

const updateIssueState = (
  state: 'open' | 'closed',
  stateReason: string | null,
  duplicateOf: IssueDuplicateTarget | null
) => {
  currentIssue.value = {
    ...currentIssue.value,
    state,
    state_reason: stateReason,
    closed_at: state === 'closed' ? new Date().toISOString() : null,
    duplicate_of: duplicateOf,
  };
  emit('update:compact-header-state', { state, state_reason: stateReason });
};

const addTimelineEvent = (event: IssueTimelineItem) => {
  timeline.value.push(event);
};

const getIssueIdentity = () => {
  if (!repoOwner.value || !repoName.value || !currentIssue.value?.number) return '';
  return `${repoOwner.value}/${repoName.value}/${currentIssue.value.number}`;
};

const resetIssueScopedState = (issue: IssueDetailPayload) => {
  currentIssue.value = issue;
  timeline.value = [];
  repoPermissions.value = createEmptyRepoPermissions();
  isLocked.value = issue?.locked || false;
  currentTimelinePage.value = 1;
  hasNextTimelinePage.value = false;
  loadingMoreTimeline.value = false;
  resetCompactHeader();
};

const fetchTimeline = async () => {
  if (!repoInfo.value || !currentIssue.value?.number) {
    return;
  }

  const requestId = timelineRequestId.value + 1;
  const issueIdentity = getIssueIdentity();
  timelineRequestId.value = requestId;
  loadingTimeline.value = true;
  currentTimelinePage.value = 1;
  hasNextTimelinePage.value = false;

  try {
    const { owner, repo } = repoInfo.value;
    const issueNumber = currentIssue.value.number;

    const data = await apiFetch<{
      timeline?: IssueTimelineItem[];
      pageInfo?: { hasNextPage?: boolean };
    }>(`/api/issues/${owner}/${repo}/${issueNumber}/timeline`, {
      method: 'GET',
      query: { page: 1 },
    });

    if (requestId === timelineRequestId.value && issueIdentity === getIssueIdentity()) {
      timeline.value = data?.timeline || [];
      hasNextTimelinePage.value = Boolean(data?.pageInfo?.hasNextPage);
    }
  } catch (err: unknown) {
    console.error('Error fetching issue timeline:', err);
    if (requestId === timelineRequestId.value) {
      timeline.value = [];
      hasNextTimelinePage.value = false;
    }
  } finally {
    if (requestId === timelineRequestId.value) {
      loadingTimeline.value = false;
    }
  }
};

const loadMoreTimeline = async () => {
  if (
    !repoInfo.value ||
    !currentIssue.value?.number ||
    !hasNextTimelinePage.value ||
    loadingMoreTimeline.value
  ) {
    return;
  }

  const requestId = timelineRequestId.value;
  const issueIdentity = getIssueIdentity();
  const nextPage = currentTimelinePage.value + 1;
  loadingMoreTimeline.value = true;

  try {
    const { owner, repo } = repoInfo.value;
    const issueNumber = currentIssue.value.number;

    const data = await apiFetch<{
      timeline?: IssueTimelineItem[];
      pageInfo?: { hasNextPage?: boolean };
    }>(`/api/issues/${owner}/${repo}/${issueNumber}/timeline`, {
      method: 'GET',
      query: { page: nextPage },
    });

    if (requestId === timelineRequestId.value && issueIdentity === getIssueIdentity()) {
      timeline.value = [...timeline.value, ...(data?.timeline || [])];
      hasNextTimelinePage.value = Boolean(data?.pageInfo?.hasNextPage);
      currentTimelinePage.value = nextPage;
    }
  } catch (err: unknown) {
    console.error('Error loading more issue timeline:', err);
  } finally {
    if (requestId === timelineRequestId.value) {
      loadingMoreTimeline.value = false;
    }
  }
};

const fetchRepoPermissions = async () => {
  if (!currentIssue.value?.repository_url) return;

  const owner = repoOwner.value;
  const repo = repoName.value;
  if (!owner || !repo) return;

  const requestId = permissionRequestId.value + 1;
  const issueIdentity = getIssueIdentity();
  permissionRequestId.value = requestId;
  loadingPermission.value = true;
  try {
    const permissionData = await apiFetch<Parameters<typeof normalizeRepoPermissions>[0]>(
      `/api/repos/${owner}/${repo}/permissions`,
      {
        method: 'GET',
      }
    );

    if (requestId !== permissionRequestId.value || issueIdentity !== getIssueIdentity()) return;

    repoPermissions.value = normalizeRepoPermissions(permissionData);
  } catch (err) {
    console.error('Error fetching repository permissions:', err);
    if (requestId === permissionRequestId.value) {
      repoPermissions.value = createEmptyRepoPermissions();
    }
  } finally {
    if (requestId === permissionRequestId.value) {
      loadingPermission.value = false;
    }
  }
};

watch(
  isCompactHeaderVisible,
  (visible) => {
    emit('update:compact-header-visible', visible);
  },
  { immediate: true }
);

watch(
  () => ({
    available: Boolean(
      resolvedRepoOwner.value && resolvedRepoName.value && currentIssue.value?.number
    ),
    locked: isLocked.value,
    metadataCount: resolveDetailSidebarMetadataCount({
      kind: 'issue',
      labelCount: currentIssue.value?.labels?.length ?? 0,
      assigneeCount: issueAssignees.value.length,
      hasIssueType: Boolean(currentIssue.value?.type),
    }),
  }),
  (state) => {
    if (!detailOverlayChrome) return;
    detailOverlayChrome.setComposerAvailability({
      available: state.available,
      locked: state.locked,
    });
    detailOverlayChrome.setMetadataCount(state.metadataCount);
  },
  { immediate: true }
);

watch(
  () => issue,
  (newIssue) => {
    timelineRequestId.value += 1;
    permissionRequestId.value += 1;
    resetIssueScopedState(newIssue);
    if (newIssue) {
      fetchTimeline();
      fetchRepoPermissions();
    }
  },
  { immediate: true }
);
</script>

<style scoped lang="scss">
@use '~/assets/scss/detail-sidebar-columns' as *;

.detail-scroll {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.detail-scroll :deep(.detail-columns) {
  height: 100%;
  min-height: 0;
  align-items: stretch;
  margin-bottom: 0;
}

@include detail-sidebar-columns('.detail-scroll');

.detail-scroll :deep(.detail-main-column) {
  height: 100%;
  min-height: 0;
  min-width: 0;
}

.detail-header-boundary {
  display: flow-root;
}

.detail-scroll :deep(.detail-sidebar-column) {
  height: 100%;
  min-height: 0;
  overflow: hidden;
  padding-right: 1rem;
}

.sidebar-scroll {
  height: 100%;
  padding-right: 0.75rem;
}

.issue-detail__timeline {
  margin-top: 1rem;
  padding-bottom: 5rem;
}

@media (max-width: 1024px) {
  .issue-detail__timeline {
    padding-bottom: 1.5rem;
  }
}

@include detail-sidebar-stacking('.detail-scroll');
</style>
