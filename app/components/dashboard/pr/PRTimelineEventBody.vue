<template>
  <span class="pr-timeline-event-body">
    <GitHubProfileLink
      v-if="shouldRenderActorPrefix"
      :login="item.actor?.login"
      :github-href="item.actor?.url"
      class="pr-timeline-event-body__actor"
    >
      {{ item.actor?.login }}
    </GitHubProfileLink>

    <PRTimelineReferenceEvents
      v-if="shouldRenderReferenceEvents(item)"
      :item="item"
      :repo-full-name="repoFullName"
      :grouped="grouped"
      @switch-issue="handleSwitchIssue"
      @switch-pull-request="handleSwitchPullRequest"
    />

    <PRTimelineStateEvents
      v-else-if="item.eventType && stateEventTypes.has(item.eventType)"
      :item="item"
      :repo-owner="repoOwner"
      :repo-name="repoName"
      :active-milestone="activeMilestone"
      @open-stack="emit('open-stack', $event)"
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
          : item.displayText || `${item.eventType || item.kind} this PR`
      }}
    </template>

    <span class="pr-timeline-event-body__time">
      {{ formatDurationFromNow(eventDate, localeCode, relativeTimeNow) }}
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import type { ActiveMilestoneRef } from '#shared/types/milestones';
import PRTimelineReferenceEvents from '~/components/dashboard/pr/PRTimelineReferenceEvents.vue';
import PRTimelineStateEvents from '~/components/dashboard/pr/PRTimelineStateEvents.vue';
import TimelineUnavailableEvent from '~/components/dashboard/timeline/TimelineUnavailableEvent.vue';
import GitHubProfileLink from '~/components/ui/GitHubProfileLink.vue';
import { type PRTimelineItem } from '~/composables/usePRTimelineEvents';
import { formatDurationFromNow } from '~/utils/formatDurationFromNow';

const {
  item,
  repoOwner,
  repoName,
  activeMilestone = null,
  grouped = false,
} = defineProps<{
  item: PRTimelineItem;
  repoOwner: string;
  repoName: string;
  activeMilestone?: ActiveMilestoneRef | null;
  grouped?: boolean;
}>();

const emit = defineEmits<{
  (e: 'switch-issue', owner: string, repo: string, issueNumber: number): void;
  (e: 'switch-pull-request', owner: string, repo: string, pullNumber: number): void;
  (e: 'open-stack', stackNumber: number): void;
}>();

const { locale } = useI18n();
const localeCode = computed(() => locale.value);
const relativeTimeNow = useRelativeTimeNow();
const repoFullName = computed(() => `${repoOwner}/${repoName}`);
const eventDate = computed(() => item.createdAt || item.commit?.committedDate || '');
const automaticBaseChangeTypes = new Set([
  'automatic_base_change_failed',
  'automatic_base_change_succeeded',
]);

const shouldRenderActorPrefix = computed(
  () =>
    !grouped &&
    !item.hasMixedActors &&
    !item.eventType?.startsWith('copilot_work_') &&
    !automaticBaseChangeTypes.has(item.eventType ?? '')
);

const referenceEventTypes = new Set([
  'connected',
  'disconnected',
  'cross-referenced',
  'marked_as_duplicate',
  'unmarked_as_duplicate',
  'blocked_by_added',
  'blocked_by_removed',
  'parent_issue_added',
  'parent_issue_removed',
  'sub_issue_added',
  'sub_issue_removed',
  'referenced',
]);

const stateEventTypes = new Set([
  'added_to_merge_queue',
  'added_to_stack',
  'added_to_project',
  'added_to_project_v2',
  'archived',
  'assigned',
  'assignees_changed',
  'auto_merge_disabled',
  'auto_merge_enabled',
  'auto_rebase_enabled',
  'auto_squash_enabled',
  'automatic_base_change_failed',
  'automatic_base_change_succeeded',
  'base_ref_changed',
  'base_ref_deleted',
  'base_ref_force_pushed',
  'closed',
  'comment_deleted',
  'convert_to_draft',
  'copilot_work_started',
  'copilot_work_finished',
  'converted_from_draft',
  'converted_note_to_issue',
  'converted_to_discussion',
  'demilestoned',
  'deployed',
  'deployment_environment_changed',
  'head_ref_deleted',
  'head_ref_force_pushed',
  'head_ref_restored',
  'issue_comment_pinned',
  'issue_comment_unpinned',
  'issue_field_added',
  'issue_field_changed',
  'issue_field_removed',
  'issue_type_added',
  'issue_type_changed',
  'issue_type_removed',
  'labeled',
  'labels_changed',
  'locked',
  'merged',
  'milestoned',
  'moved_columns_in_project',
  'pinned',
  'pull_request_revision_marker',
  'project_v2_item_status_changed',
  'ready_for_review',
  'referenced',
  'removed_from_merge_queue',
  'removed_from_stack',
  'removed_from_project',
  'removed_from_project_v2',
  'reopened',
  'review_dismissed',
  'review_request_removed',
  'review_requested',
  'unassigned',
  'unlabeled',
  'unarchived',
  'unlocked',
  'unpinned',
  'user_blocked',
]);

const shouldRenderReferenceEvents = (item: PRTimelineItem) => {
  if (!item.eventType || !referenceEventTypes.has(item.eventType)) {
    return false;
  }

  switch (item.eventType) {
    case 'connected':
    case 'disconnected':
    case 'cross-referenced':
      return Boolean(item.source);
    case 'marked_as_duplicate':
    case 'unmarked_as_duplicate':
      return Boolean(item.duplicate);
    case 'blocked_by_added':
    case 'blocked_by_removed':
      return Boolean(item.blockedIssue);
    case 'parent_issue_added':
    case 'parent_issue_removed':
      return Boolean(item.parent);
    case 'sub_issue_added':
      return true;
    case 'sub_issue_removed':
      return Boolean(item.subIssue);
    case 'referenced':
      return Boolean(item.commit?.oid || item.commit?.commitUrl);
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
.pr-timeline-event-body {
  font-size: 0.75rem;
}

.pr-timeline-event-body__actor {
  margin-right: 0.25rem;
  color: var(--gitpulse-link);
  font-weight: 500;
}

.pr-timeline-event-body__time {
  margin-left: 0.5rem;
  color: var(--gitpulse-text-muted);
}
</style>
