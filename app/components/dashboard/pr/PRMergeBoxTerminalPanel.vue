<template>
  <!-- Merged -->
  <div
    v-if="status.merged"
    class="merge-box__panel merge-box__panel--merged"
    :class="{ 'merge-box__panel--attached': showHeadBranchActions }"
  >
    <span class="merge-box__state-icon merge-box__state-icon--merged">
      <GitMergeIcon :size="16" />
    </span>
    <div class="merge-box__panel-body">
      <p class="merge-box__headline">{{ t('prReview.mergeBox.merged') }}</p>
      <p class="merge-box__subline">
        <GitHubProfileLink
          v-if="status.mergedBy"
          :login="status.mergedBy.login"
          :github-href="status.mergedBy.htmlUrl"
          class="merge-box__merged-by"
        >
          <GitHubAvatar
            :src="status.mergedBy.avatarUrl"
            :alt="status.mergedBy.login"
            size="16"
            class="merge-box__merged-avatar"
          />
          <span>{{ status.mergedBy.login }}</span>
        </GitHubProfileLink>
        <span>{{ t('prReview.mergeBox.mergedTime', { time: mergedTimeLabel }) }}</span>
        <code v-if="shortMergeSha" class="merge-box__sha">{{ shortMergeSha }}</code>
      </p>
    </div>
  </div>

  <!-- Closed without merging -->
  <div
    v-else
    class="merge-box__panel merge-box__panel--closed"
    :class="{ 'merge-box__panel--attached': showHeadBranchActions }"
  >
    <span class="merge-box__state-icon merge-box__state-icon--closed">
      <GitPullRequestClosedIcon :size="16" />
    </span>
    <div class="merge-box__panel-body">
      <p class="merge-box__headline">{{ t('prReview.mergeBox.closedTitle') }}</p>
      <p class="merge-box__subline">{{ t('prReview.mergeBox.closedDescription') }}</p>
    </div>
  </div>

  <div v-if="showHeadBranchActions" class="merge-box__branch-actions">
    <div v-if="branchActionError" class="merge-box__note merge-box__note--danger" role="alert">
      <CircleExclamationPointIcon :size="14" />
      <span>{{ branchActionError }}</span>
    </div>

    <div class="merge-box__branch-row">
      <span class="merge-box__branch-icon">
        <GitBranchIcon :size="14" />
      </span>
      <code v-if="headBranchLabel" class="merge-box__branch-label">
        {{ headBranchLabel }}
      </code>

      <button
        v-if="headBranchActionMode"
        type="button"
        class="merge-box__branch-btn"
        :class="`merge-box__branch-btn--${headBranchActionMode}`"
        :disabled="branchActionInProgress"
        @click="performHeadBranchAction"
      >
        <span
          v-if="branchActionInProgress"
          class="merge-box__spinner merge-box__spinner--branch"
          aria-hidden="true"
        />
        <TrashIcon v-else-if="headBranchActionMode === 'delete'" :size="13" />
        <RotateCcwIcon v-else :size="13" />
        <span>{{ headBranchActionLabel }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  CircleExclamationPointIcon,
  GitBranchIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  RotateCcwIcon,
  TrashIcon,
} from '@lucide/vue';
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import type { PRMergeStatus } from '#shared/types/pr-merge';
import GitHubAvatar from '~/components/ui/GitHubAvatar.vue';
import GitHubProfileLink from '~/components/ui/GitHubProfileLink.vue';

const { owner, repo, pullNumber, status, branchActionError, deleteHeadBranch, restoreHeadBranch } =
  defineProps<{
    owner: string;
    repo: string;
    pullNumber: number;
    status: PRMergeStatus;
    branchActionError: string | null;
    deleteHeadBranch: (owner: string, repo: string, pullNumber: number) => Promise<boolean>;
    restoreHeadBranch: (owner: string, repo: string, pullNumber: number) => Promise<boolean>;
  }>();

const emit = defineEmits<{
  headBranchUpdated: [];
}>();

const { t, locale } = useI18n();
const relativeTimeNow = useRelativeTimeNow();

const branchAction = shallowRef<'delete' | 'restore' | null>(null);
let identityVersion = 0;

watch(
  () => [owner, repo, pullNumber] as const,
  () => {
    identityVersion += 1;
    branchAction.value = null;
  }
);

onBeforeUnmount(() => {
  identityVersion += 1;
});

const mergedTimeLabel = computed(() => {
  const mergedAt = status.mergedAt;
  return mergedAt ? formatDurationFromNow(mergedAt, locale.value, relativeTimeNow.value) : '';
});

const shortMergeSha = computed(() => status.mergeCommitSha?.slice(0, 7) ?? '');

const headBranch = computed(() => status.headBranch ?? null);

const headBranchActionMode = computed<'delete' | 'restore' | null>(() => {
  if (headBranch.value?.can_delete) return 'delete';
  if (headBranch.value?.can_restore) return 'restore';
  return null;
});

const headBranchLabel = computed(() => headBranch.value?.label || headBranch.value?.ref || '');

const showHeadBranchActions = computed(() =>
  Boolean(headBranchActionMode.value || branchActionError)
);

const branchActionInProgress = computed(() => branchAction.value !== null);

const headBranchActionLabel = computed(() => {
  if (branchAction.value === 'delete') return t('prReview.mergeBox.deletingBranch');
  if (branchAction.value === 'restore') return t('prReview.mergeBox.restoringBranch');
  if (headBranchActionMode.value === 'restore') return t('prReview.mergeBox.restoreBranch');
  return t('prReview.mergeBox.deleteBranch');
});

const performHeadBranchAction = async () => {
  const action = headBranchActionMode.value;
  if (!action || branchAction.value) {
    return;
  }

  const version = identityVersion;
  branchAction.value = action;
  try {
    const succeeded =
      action === 'delete'
        ? await deleteHeadBranch(owner, repo, pullNumber)
        : await restoreHeadBranch(owner, repo, pullNumber);
    if (version !== identityVersion) return;

    if (succeeded) {
      emit('headBranchUpdated');
    }
  } finally {
    if (version === identityVersion) {
      branchAction.value = null;
    }
  }
};
</script>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use './merge-box-shared' as *;

@include merge-box-note;
@include merge-box-spinner;

/* ── Terminal panels (merged / closed) ── */
.merge-box__panel {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  border-radius: 12px;

  &--merged {
    background: var(--gitpulse-purple-soft);
    border-left: 3px solid var(--gitpulse-purple);
  }

  &--closed {
    background: var(--gitpulse-surface-muted);
    border-left: 3px solid var(--gitpulse-danger);
  }

  /* When a branch-action strip follows, flatten the bottom corners so the
     panel + strip read as one continuous card. */
  &--attached {
    border-radius: 12px 12px 0 0;
  }
}

.merge-box__state-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  flex-shrink: 0;

  &--merged {
    background: var(--gitpulse-surface);
    color: var(--gitpulse-purple);
  }

  &--closed {
    background: var(--gitpulse-danger-soft);
    color: var(--gitpulse-danger);
  }
}

.merge-box__panel-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.merge-box__headline {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--gitpulse-text-strong);

  .merge-box__panel--merged & {
    color: var(--gitpulse-purple);
  }
}

.merge-box__subline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  color: var(--gitpulse-text-muted);
}

.merge-box__merged-by {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 500;
  color: var(--gitpulse-text-strong);
  text-decoration: none;
  transition: color 0.2s ease;

  @include hover-only {
    &:hover {
      color: var(--gitpulse-purple);
    }
  }
}

.merge-box__merged-avatar {
  width: 16px;
  height: 16px;
  border-radius: 50%;
}

.merge-box__sha {
  padding: 1px 6px;
  font-family: var(--gitpulse-code-font-family);
  font-size: 11px;
  color: var(--gitpulse-purple);
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
}

.merge-box__branch-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px;
  background: var(--gitpulse-surface-muted);
  border-top: 1px solid var(--gitpulse-border);
  border-radius: 0 0 12px 12px;
}

.merge-box__branch-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.merge-box__branch-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  color: var(--gitpulse-text-muted);
}

.merge-box__branch-label {
  flex: 1;
  min-width: 0;
  padding: 4px 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--gitpulse-code-font-family);
  font-size: 12px;
  color: var(--gitpulse-text-muted);
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
}

.merge-box__branch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  color: var(--gitpulse-text-muted);
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  cursor: pointer;
  transition:
    color 0.2s ease,
    border-color 0.2s ease,
    background-color 0.2s ease;

  @include hover-only {
    &:hover:not(:disabled) {
      color: var(--gitpulse-text-strong);
      background: var(--gitpulse-surface-hover);
      border-color: var(--gitpulse-border-strong);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 2px;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  @include hover-only {
    &--delete:hover:not(:disabled) {
      color: var(--gitpulse-danger-solid);
      border-color: var(--gitpulse-danger);
    }
  }

  @include hover-only {
    &--restore:hover:not(:disabled) {
      color: var(--gitpulse-success-solid);
      border-color: var(--gitpulse-success);
    }
  }
}
</style>
