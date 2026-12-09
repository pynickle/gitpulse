<template>
  <span class="issue-timeline-event-body">
    <GitHubProfileLink
      v-if="shouldRenderActorPrefix"
      :login="item.actor?.login"
      :github-href="item.actor?.url"
      class="issue-timeline-event-body__actor"
    >
      {{ item.actor?.login }}
    </GitHubProfileLink>

    <IssueTimelineReferenceEvents
      v-if="shouldRenderReferenceEvents(item)"
      :item="item"
      :repo-owner="repoOwner"
      :repo-name="repoName"
      :grouped="grouped"
      @switch-issue="handleSwitchIssue"
      @switch-pull-request="handleSwitchPullRequest"
    />

    <IssueTimelineStateEvents
      v-else-if="item.eventType && stateEventTypes.has(item.eventType)"
      :item="item"
      :repo-owner="repoOwner"
      :repo-name="repoName"
      :active-milestone="activeMilestone"
    />

    <TimelineUnavailableEvent
      v-else-if="item.kind === 'unavailable'"
      :event-type="item.eventType || ''"
      :reason-code="item.unavailableReasonCode || ''"
    />

    <template v-else>
      {{
        grouped && item.eventType === 'cross-referenced'
          ? 'reference details are unavailable'
          : item.displayText || `${item.eventType || item.kind} this issue`
      }}
    </template>

    <span class="issue-timeline-event-body__time">
      {{ formatDurationFromNow(item.createdAt || '', localeCode, relativeTimeNow) }}
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import type { ActiveMilestoneRef } from '#shared/types/milestones';
import IssueTimelineReferenceEvents from '~/components/dashboard/issue/IssueTimelineReferenceEvents.vue';
import IssueTimelineStateEvents from '~/components/dashboard/issue/IssueTimelineStateEvents.vue';
import TimelineUnavailableEvent from '~/components/dashboard/timeline/TimelineUnavailableEvent.vue';
import GitHubProfileLink from '~/components/ui/GitHubProfileLink.vue';
import { type ProcessedIssueTimelineItem } from '~/composables/useIssueTimelineEvents';
import { formatDurationFromNow } from '~/utils/formatDurationFromNow';

const {
  item,
  grouped = false,
  activeMilestone = null,
} = defineProps<{
  item: ProcessedIssueTimelineItem;
  repoOwner: string;
  repoName: string;
  activeMilestone?: ActiveMilestoneRef | null;
  grouped?: boolean;
}>();

const emit = defineEmits<{
  (e: 'switch-issue', owner: string, repo: string, issueNumber: number): void;
  (e: 'switch-pull-request', owner: string, repo: string, pullNumber: number): void;
}>();

const { locale } = useI18n();
const localeCode = computed(() => locale.value);
const relativeTimeNow = useRelativeTimeNow();
const shouldRenderActorPrefix = computed(() => !grouped && !item.hasMixedActors);

const referenceEventTypes = new Set([
  'connected',
  'disconnected',
  'blocked_by_added',
  'blocked_by_removed',
  'parent_issue_added',
  'parent_issue_removed',
  'closed',
  'cross-referenced',
  'marked_as_duplicate',
  'unmarked_as_duplicate',
  'sub_issue_added',
  'sub_issue_removed',
]);

const stateEventTypes = new Set([
  'added_to_project',
  'assignees_changed',
  'labeled',
  'labels_changed',
  'unlabeled',
  'milestoned',
  'demilestoned',
  'locked',
  'unlocked',
  'added_to_project_v2',
  'removed_from_project',
  'removed_from_project_v2',
  'assigned',
  'unassigned',
  'closed',
  'reopened',
  'comment_deleted',
  'converted_from_draft',
  'converted_note_to_issue',
  'converted_to_discussion',
  'issue_type_added',
  'issue_type_changed',
  'issue_type_removed',
  'project_v2_item_status_changed',
  'transferred',
  'user_blocked',
  'pinned',
  'unpinned',
]);

const shouldRenderReferenceEvents = (item: ProcessedIssueTimelineItem) => {
  if (!item.eventType || !referenceEventTypes.has(item.eventType)) {
    return false;
  }

  switch (item.eventType) {
    case 'connected':
    case 'disconnected':
      return Boolean(item.otherTarget);
    case 'cross-referenced':
      return Boolean(item.source);
    case 'closed':
    case 'marked_as_duplicate':
      return Boolean(item.duplicate);
    case 'sub_issue_added':
      return true;
    case 'sub_issue_removed':
      return Boolean(item.subIssue);
    case 'blocked_by_added':
    case 'blocked_by_removed':
      return Boolean(item.blockedIssue);
    case 'parent_issue_added':
    case 'parent_issue_removed':
      return Boolean(item.parent);
    default:
      return true;
  }
};

const handleSwitchIssue = (owner: string, repo: string, issueNumber: number) => {
  emit('switch-issue', owner, repo, issueNumber);
};

const handleSwitchPullRequest = (owner: string, repo: string, pullNumber: number) => {
  emit('switch-pull-request', owner, repo, pullNumber);
};
</script>

<style scoped lang="scss">
.issue-timeline-event-body {
  font-size: 0.75rem;
}

.issue-timeline-event-body__actor {
  margin-right: 0.25rem;
  color: var(--gitpulse-link);
  font-weight: 500;
}

.issue-timeline-event-body__time {
  margin-left: 0.5rem;
  color: var(--gitpulse-text-muted);
}
</style>
