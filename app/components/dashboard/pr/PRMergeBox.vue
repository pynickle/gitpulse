<template>
  <section class="merge-box" :aria-busy="showSkeleton">
    <div
      v-if="showSkeleton"
      class="merge-box__skeleton"
      :aria-label="t('prReview.mergeBox.loading')"
    >
      <div class="merge-box__skeleton-line merge-box__skeleton-line--wide" />
      <div class="merge-box__skeleton-line" />
      <div class="merge-box__skeleton-line merge-box__skeleton-line--short" />
    </div>

    <div v-else-if="showError" class="merge-box__note merge-box__note--danger" role="alert">
      <CircleExclamationPointIcon :size="14" />
      <span>{{ error }}</span>
      <button
        type="button"
        class="merge-box__retry-btn"
        :disabled="loading"
        @click="retryFetchMergeStatus"
      >
        {{ t('prReview.mergeBox.retryStatus') }}
      </button>
    </div>

    <template v-else-if="status">
      <!-- A reread that failed keeps this status on screen; the same alert is shown
      above it, because replacing the box would throw away data the reader can use. -->
      <div v-if="error" class="merge-box__note merge-box__note--danger" role="alert">
        <CircleExclamationPointIcon :size="14" />
        <span>{{ error }}</span>
        <button
          type="button"
          class="merge-box__retry-btn"
          :disabled="loading"
          @click="retryFetchMergeStatus"
        >
          {{ t('prReview.mergeBox.retryStatus') }}
        </button>
      </div>

      <!-- Merged / Closed terminal panel + head branch delete/restore actions -->
      <PRMergeBoxTerminalPanel
        v-if="isTerminalStatus"
        :owner="owner"
        :repo="repo"
        :pull-number="pullNumber"
        :status="status"
        :branch-action-error="branchActionError"
        :delete-head-branch="deleteHeadBranch"
        :restore-head-branch="restoreHeadBranch"
        @head-branch-updated="emit('headBranchUpdated')"
      />

      <!-- Open: Two-Zone Merge Box (Status Checklist Zone + Dedicated Merge Footer) -->
      <div v-else class="merge-box__open">
        <!-- Row 1: Review -->
        <div class="merge-box__row" :class="`merge-box__row--${checklist.reviewRow.tone}`">
          <span class="merge-box__row-icon">
            <component :is="rowIconComponent(checklist.reviewRow.icon)" :size="13" />
          </span>
          <div class="merge-box__row-body">
            <p class="merge-box__row-title">{{ checklist.reviewRow.title }}</p>
            <p
              v-for="(detail, idx) in checklist.reviewRow.details"
              :key="idx"
              class="merge-box__row-detail"
            >
              {{ detail }}
            </p>
          </div>
        </div>

        <!-- Row 2: Checks -->
        <template v-if="checklist.checksRow">
          <button
            type="button"
            class="merge-box__row merge-box__row--toggle"
            :class="`merge-box__row--${checklist.checksRow.tone}`"
            :aria-expanded="checksExpanded"
            :aria-label="t('prReview.mergeBox.toggleChecks')"
            @click="toggleChecks"
          >
            <span class="merge-box__row-icon">
              <component :is="getCheckStatusToneIcon(checklist.checksRow.tone)" :size="13" />
            </span>
            <div class="merge-box__row-body">
              <p class="merge-box__row-title">{{ checklist.checksRow.title }}</p>
              <p v-if="checklist.checksRow.detail" class="merge-box__row-detail">
                {{ checklist.checksRow.detail }}
              </p>
            </div>
            <ChevronDownIcon
              :size="14"
              class="merge-box__chevron"
              :class="{ 'merge-box__chevron--open': checksExpanded }"
            />
          </button>
          <Transition name="expand">
            <div v-if="checksExpanded" class="merge-box__check-list" tabindex="0">
              <CheckListRows :groups="checklist.checksView.groups" />
            </div>
          </Transition>
        </template>

        <!-- Row 3: Stack (whenever this PR is a Layer) -->
        <template v-if="stack && checklist.stackRow">
          <div
            class="merge-box__row merge-box__stack-row"
            :class="`merge-box__row--${checklist.stackRow.tone}`"
          >
            <button
              type="button"
              class="merge-box__stack-toggle"
              :aria-expanded="stackExpanded"
              :aria-label="t('prReview.mergeBox.stackToggle')"
              @click="stackExpanded = !stackExpanded"
            >
              <span class="merge-box__row-icon">
                <component :is="rowIconComponent(checklist.stackRow.icon)" :size="13" />
              </span>
              <span class="merge-box__row-body">
                <span class="merge-box__row-title">{{ checklist.stackRow.title }}</span>
                <span v-if="checklist.stackRow.detail" class="merge-box__row-detail">{{
                  checklist.stackRow.detail
                }}</span>
              </span>
              <ChevronDownIcon
                v-if="stack.layers.length > 0"
                :size="14"
                class="merge-box__chevron"
                :class="{ 'merge-box__chevron--open': stackExpanded }"
              />
            </button>

            <div v-if="checklist.showStackRebase" class="merge-box__stack-action">
              <button
                type="button"
                class="merge-box__secondary-btn merge-box__rebase-stack-btn"
                :disabled="stackRebaseDisabled"
                aria-haspopup="dialog"
                @click="openStackRebase"
              >
                <GitBranchIcon :size="13" aria-hidden="true" />
                <span>{{ t('prReview.stackRebase.title') }}</span>
              </button>
            </div>
          </div>

          <div
            v-if="stackRebaseError"
            class="merge-box__row-alert merge-box__note merge-box__note--danger"
            role="alert"
          >
            <CircleExclamationPointIcon :size="14" />
            <span>{{ stackRebaseError }}</span>
          </div>

          <Transition name="expand">
            <div v-if="stackExpanded && stack.layers.length > 0" class="merge-box__stack-drawer">
              <PRStackLayerList
                :stack="stack"
                :current-pull-number="pullNumber"
                @select="emit('selectLayer', $event)"
              />
            </div>
          </Transition>

          <PRStackRebaseDialog
            v-if="stackRebaseOpen"
            :key="`${owner}/${repo}/${pullNumber}`"
            :owner="owner"
            :repo="repo"
            :pull-number="pullNumber"
            :stack="stack"
            @close="stackRebaseOpen = false"
            @settled="refreshAfterStackRebase"
          />
        </template>

        <!-- Row 4: Branch Currency & Branch Update (non-Stack PRs and sole remaining active Layers only) -->
        <PRMergeBoxBranchUpdateRow
          v-if="!checklist.isMultiActiveStack"
          :owner="owner"
          :repo="repo"
          :pull-number="pullNumber"
          :currency-row="checklist.currencyRow"
          :show-branch-update="checklist.showBranchUpdate"
          :branch-mergeability-known="checklist.branchMergeabilityKnown"
          :rebase-update-allowed="rebaseUpdateAllowed"
          :head-sha="status.headSha"
          :status-error="error"
          :branch-update-error="branchUpdateError"
          :reset-token="interactionResetToken"
          :update-branch="performUpdateBranch"
          @branch-updated="emit('branchUpdated')"
        />

        <!-- Row 5: Mergeability & Deduplicated Uncovered Blockers -->
        <div class="merge-box__row" :class="`merge-box__row--${checklist.mergeabilityRow.tone}`">
          <span class="merge-box__row-icon">
            <component :is="rowIconComponent(checklist.mergeabilityRow.icon)" :size="13" />
          </span>
          <div class="merge-box__row-body">
            <p class="merge-box__row-title">{{ checklist.mergeabilityRow.title }}</p>
            <ul v-if="checklist.uncoveredBlockerMessages.length" class="merge-box__blockers">
              <li
                v-for="(message, idx) in checklist.uncoveredBlockerMessages"
                :key="idx"
                class="merge-box__blocker"
              >
                {{ message }}
              </li>
            </ul>
          </div>
        </div>

        <!-- Zone 2: Dedicated Merge Footer -->
        <PRMergeBoxFooter
          v-if="checklist.showMergeActions || checklist.automationBadgeLabel"
          :owner="owner"
          :repo="repo"
          :pull-number="pullNumber"
          :status="status"
          :stack="stack"
          :is-multi-active-stack="checklist.isMultiActiveStack"
          :landing-layers="checklist.landingLayers"
          :stack-merge-blocked-code="checklist.stackMergeBlockedCode"
          :allowed-merge-methods="checklist.allowedMergeMethods"
          :show-merge-actions="checklist.showMergeActions"
          :automation-badge-label="checklist.automationBadgeLabel"
          :loading="loading"
          :status-error="error"
          :merge-error="mergeError"
          :reset-token="interactionResetToken"
          :fetch-commit-defaults="loadCommitDefaults"
          :clear-commit-defaults="clearCommitDefaults"
          :merge-pull-request="performMergePullRequest"
          :merge-stack="performMergeStack"
          :resume-stack-merge-poll="performResumeStackMergePoll"
          :set-merge-error="setMergeError"
          @merged="emit('merged')"
        />
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import {
  CheckIcon,
  ChevronDownIcon,
  CircleExclamationPointIcon,
  ClockIcon,
  GitBranchIcon,
  LayersIcon,
  XIcon,
} from '@lucide/vue';
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import type { PRMergeStatus } from '#shared/types/pr-merge';
import type { GitAvailability, PullRequestStack } from '#shared/types/pulls';
import CheckListRows from '~/components/dashboard/pr/CheckListRows.vue';
import PRMergeBoxBranchUpdateRow from '~/components/dashboard/pr/PRMergeBoxBranchUpdateRow.vue';
import PRMergeBoxFooter from '~/components/dashboard/pr/PRMergeBoxFooter.vue';
import PRMergeBoxTerminalPanel from '~/components/dashboard/pr/PRMergeBoxTerminalPanel.vue';
import PRStackLayerList from '~/components/dashboard/pr/PRStackLayerList.vue';
import PRStackRebaseDialog from '~/components/dashboard/pr/PRStackRebaseDialog.vue';
import type {
  PRBranchUpdatePayload,
  PRMergeCommitDefaults,
  PRMergePayload,
} from '~/composables/usePRMergeStatus';
import {
  createPRMergeBoxChecklistViewModel,
  type PRMergeBoxRowIcon,
} from '~/utils/prMergeBoxViewModel';

const {
  owner,
  repo,
  pullNumber,
  initialStatus,
  stack = null,
  git = null,
  refreshVersion = 0,
} = defineProps<{
  owner: string;
  repo: string;
  pullNumber: number;
  initialStatus?: PRMergeStatus | null;
  /** Present only when this pull request is a Layer. */
  stack?: PullRequestStack | null;
  /** Whether this deployment can run Git, which is what Stack Rebase needs. */
  git?: GitAvailability | null;
  refreshVersion?: number;
}>();

const emit = defineEmits<{
  merged: [];
  headBranchUpdated: [];
  branchUpdated: [];
  selectLayer: [pullNumber: number];
}>();

const { t } = useI18n();
const {
  mergeStatus,
  loading,
  error,
  mergeError,
  branchActionError,
  branchUpdateError,
  commitDefaults,
  setMergeStatus,
  resetMergeStatus,
  fetchMergeStatus,
  fetchCommitDefaults,
  clearCommitDefaults,
  mergePullRequest,
  mergeStack,
  resumeStackMergePoll,
  deleteHeadBranch,
  restoreHeadBranch,
  updatePullRequestBranch,
} = usePRMergeStatus();

let suppressMergeabilityPoll = false;
const checksExpanded = shallowRef(false);
const checksUserToggled = shallowRef(false);
const stackExpanded = shallowRef(false);
const stackRebaseOpen = shallowRef(false);
const stackRebaseError = shallowRef('');
const refreshingAfterStackRebase = shallowRef(false);
const interactionResetToken = shallowRef(0);

const status = computed(() => mergeStatus.value);
const showSkeleton = computed(() => loading.value && !status.value);
const showError = computed(() => Boolean(error.value) && !status.value);
const isTerminalStatus = computed(() =>
  Boolean(status.value?.merged || status.value?.state === 'closed')
);

const checklist = computed(() =>
  createPRMergeBoxChecklistViewModel(
    {
      status: status.value,
      stack,
      pullNumber,
      git,
    },
    t
  )
);

const rebaseUpdateAllowed = computed(() => checklist.value.allowedMergeMethods.includes('rebase'));

const rowIconComponent = (icon: PRMergeBoxRowIcon) => {
  switch (icon) {
    case 'x':
      return XIcon;
    case 'clock':
      return ClockIcon;
    case 'alert':
      return CircleExclamationPointIcon;
    case 'layers':
      return LayersIcon;
    default:
      return CheckIcon;
  }
};

const toggleChecks = () => {
  checksUserToggled.value = true;
  checksExpanded.value = !checksExpanded.value;
};

const syncChecksDefaultExpanded = () => {
  if (!checksUserToggled.value) {
    checksExpanded.value =
      checklist.value.checksView.isVisible && checklist.value.checksView.tone === 'danger';
  }
};

// Auto-expand Checks when failing; keep collapsed when passing/pending unless user toggled.
watch(
  () => [checklist.value.checksView.isVisible, checklist.value.checksView.tone] as const,
  () => {
    syncChecksDefaultExpanded();
  },
  { immediate: true }
);

const stackRebaseDisabled = computed(
  () =>
    checklist.value.showStackRebase && (refreshingAfterStackRebase.value || Boolean(error.value))
);

const STACK_REBASE_REFRESH_TIMEOUT_MS = 5000;
let stackRebaseRefreshTimer: ReturnType<typeof setTimeout> | null = null;

const clearStackRebaseRefreshTimer = () => {
  if (stackRebaseRefreshTimer !== null) {
    clearTimeout(stackRebaseRefreshTimer);
    stackRebaseRefreshTimer = null;
  }
};

const clearRefreshingAfterStackRebase = () => {
  clearStackRebaseRefreshTimer();
  refreshingAfterStackRebase.value = false;
};

const openStackRebase = () => {
  stackRebaseError.value = '';
  stackRebaseOpen.value = true;
};

const refreshAfterStackRebase = (result: { ok: boolean; error?: string }) => {
  if (result.ok) {
    stackRebaseError.value = '';
    clearStackRebaseRefreshTimer();
    refreshingAfterStackRebase.value = true;
    stackRebaseRefreshTimer = setTimeout(() => {
      stackRebaseRefreshTimer = null;
      refreshingAfterStackRebase.value = false;
    }, STACK_REBASE_REFRESH_TIMEOUT_MS);
  } else {
    clearRefreshingAfterStackRebase();
    stackRebaseError.value = result.error || t('prReview.stackRebase.failed');
  }
  if (owner && repo && pullNumber) {
    void fetchMergeStatus(owner, repo, pullNumber);
  }
  emit('branchUpdated');
};

const retryFetchMergeStatus = () => {
  if (owner && repo && pullNumber) {
    void fetchMergeStatus(owner, repo, pullNumber);
  }
};

const loadCommitDefaults = async (): Promise<PRMergeCommitDefaults | null> => {
  await fetchCommitDefaults(owner, repo, pullNumber);
  return commitDefaults.value;
};

const performUpdateBranch = (payload: PRBranchUpdatePayload) => {
  // The reread often comes back with mergeable still null. That status must
  // not start the mergeability poll; this update settles after one reread.
  suppressMergeabilityPoll = true;
  return updatePullRequestBranch(owner, repo, pullNumber, payload);
};

const performMergePullRequest = (payload: PRMergePayload) =>
  mergePullRequest(owner, repo, pullNumber, payload);

const performMergeStack = (payload: PRMergePayload) => mergeStack(owner, repo, pullNumber, payload);

const performResumeStackMergePoll = (id: string) =>
  resumeStackMergePoll(owner, repo, pullNumber, id);

const setMergeError = (message: string) => {
  mergeError.value = message;
};

// GitHub computes mergeability asynchronously; while `mergeable` is null,
// poll a few times so the button unlocks without a manual refresh.
const MERGEABILITY_POLL_DELAY_MS = 3000;
const MERGEABILITY_POLL_MAX_ATTEMPTS = 5;
let mergeabilityPollTimer: ReturnType<typeof setTimeout> | null = null;
let mergeabilityPollAttempts = 0;

const stopMergeabilityPolling = () => {
  if (mergeabilityPollTimer !== null) {
    clearTimeout(mergeabilityPollTimer);
    mergeabilityPollTimer = null;
  }
};

watch(
  () => status.value,
  (current) => {
    stopMergeabilityPolling();

    if (suppressMergeabilityPoll) {
      suppressMergeabilityPoll = false;
      return;
    }

    const shouldPoll =
      current &&
      !current.merged &&
      current.state === 'open' &&
      current.mergeable === null &&
      mergeabilityPollAttempts < MERGEABILITY_POLL_MAX_ATTEMPTS;

    if (!shouldPoll) {
      return;
    }

    mergeabilityPollTimer = setTimeout(() => {
      mergeabilityPollAttempts += 1;
      fetchMergeStatus(owner, repo, pullNumber);
    }, MERGEABILITY_POLL_DELAY_MS);
  }
);

onBeforeUnmount(() => {
  stopMergeabilityPolling();
  clearStackRebaseRefreshTimer();
});

const resetInteractionState = () => {
  interactionResetToken.value += 1;
  clearCommitDefaults();
};

/** Every local control this box owns, back to the state a fresh pull request opens in. */
const resetMergeBoxState = () => {
  resetInteractionState();
  stackRebaseOpen.value = false;
  stackRebaseError.value = '';
  clearRefreshingAfterStackRebase();
  suppressMergeabilityPoll = false;
  checksUserToggled.value = false;
  checksExpanded.value = false;
  stackExpanded.value = false;
  stopMergeabilityPolling();
  mergeabilityPollAttempts = 0;
};

// A different pull request is the only thing that may forget the status: the old
// box's data must not sit under the new one's heading.
watch(
  () => [owner, repo, pullNumber] as const,
  ([nextOwner, nextRepo, nextPullNumber]) => {
    resetMergeBoxState();
    resetMergeStatus();

    // A terminal status comes from the detail payload, which already read it.
    // Fetching anyway would race the answer the reader is about to be given.
    if (initialStatus) {
      setMergeStatus(initialStatus);
      syncChecksDefaultExpanded();
    } else if (nextOwner && nextRepo && nextPullNumber) {
      void fetchMergeStatus(nextOwner, nextRepo, nextPullNumber);
    }
  },
  { immediate: true }
);

// The same pull request, re-read: a Stack Rebase finishing or the detail page
// refreshing. The box keeps showing what it has while the answer is in flight,
// so nothing the reader is reading is torn off the screen.
watch(
  () => [owner, repo, pullNumber, initialStatus, stack?.history, stack?.place, stack] as const,
  (
    [nextOwner, nextRepo, nextPullNumber, nextInitial, nextHistory, nextPlace, nextStack],
    [prevOwner, prevRepo, prevPullNumber, prevInitial, prevHistory, prevPlace, prevStack]
  ) => {
    if (nextOwner !== prevOwner || nextRepo !== prevRepo || nextPullNumber !== prevPullNumber) {
      return;
    }

    if (nextStack !== prevStack) {
      clearRefreshingAfterStackRebase();
    }
    if (nextHistory === 'linear') {
      stackRebaseError.value = '';
    }

    const stackMoved =
      prevHistory !== undefined && (nextHistory !== prevHistory || nextPlace !== prevPlace);

    if (stackMoved) {
      // A Stack that turned linear or changed shape invalidates the open confirm
      // step, but not the status the reader is looking at.
      resetInteractionState();
    }

    // The detail payload may already carry a fresh status; otherwise re-read it
    // while still showing the one on screen.
    if (nextInitial) {
      setMergeStatus(nextInitial);
    } else if (prevInitial && !nextInitial) {
      resetMergeStatus();
      if (owner && repo && pullNumber) {
        void fetchMergeStatus(owner, repo, pullNumber);
      }
    } else if (stackMoved && owner && repo && pullNumber) {
      void fetchMergeStatus(owner, repo, pullNumber);
    }
  }
);

watch(
  () => refreshVersion,
  () => {
    if (!initialStatus && owner && repo && pullNumber) {
      void fetchMergeStatus(owner, repo, pullNumber);
    }
  }
);
</script>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use './merge-box-shared' as *;

@include merge-box-note;
@include merge-box-row-base;

.merge-box {
  border: 1px solid var(--gitpulse-border);
  border-radius: 12px;
  background: var(--gitpulse-surface);
  overflow: visible;
}

/* ── Skeleton ── */
.merge-box__skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
}

.merge-box__skeleton-line {
  height: 12px;
  width: 60%;
  border-radius: 6px;
  background: var(--gitpulse-skeleton-shimmer);
  background-size: 200% 100%;
  animation: merge-box-shimmer 1.4s ease infinite;

  &--wide {
    width: 85%;
  }

  &--short {
    width: 40%;
  }
}

@keyframes merge-box-shimmer {
  0% {
    background-position: 200% 0;
  }

  100% {
    background-position: -200% 0;
  }
}

/* ── Notes ── */
.merge-box > .merge-box__note {
  margin: 12px 16px;
}

.merge-box > .merge-box__note:not(:last-child) {
  margin-bottom: 0;
}

.merge-box__row-alert {
  margin: 0;
  border-radius: 0;
  border-bottom: 1px solid var(--gitpulse-border);
}

.merge-box__retry-btn,
.merge-box__secondary-btn {
  @include merge-box-secondary-button;
}

/* ── Open state rows (Zone 1: Status Checklist) ── */
.merge-box__open {
  display: flex;
  flex-direction: column;
}

.merge-box__row--toggle {
  cursor: pointer;
  font: inherit;
  transition: background-color 0.15s ease;

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: -2px;
  }
}

.merge-box__stack-row {
  padding: 0;
  gap: 0;
}

.merge-box__stack-toggle {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
  padding: 12px 16px;
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease;

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: -2px;
  }
}

.merge-box__stack-action {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  padding: 8px 16px 8px 0;
}

.merge-box__stack-drawer {
  padding: 10px 16px 12px;
  background: var(--gitpulse-surface-muted);
  border-bottom: 1px solid var(--gitpulse-border);
}

.merge-box__row-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.merge-box__row-detail {
  margin: 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--gitpulse-text-muted);
}

.merge-box__blockers {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 11px;
  line-height: 1.4;
  color: var(--gitpulse-text-muted);
}

.merge-box__blocker {
  margin: 0;
}

.merge-box__chevron {
  flex-shrink: 0;
  color: var(--gitpulse-text-muted);
  transition: transform 0.2s ease;

  &--open {
    transform: rotate(180deg);
  }
}

/* ── Checks list (native vertical scroll container so max-height never clips) ── */
.merge-box__check-list {
  margin: 0;
  max-height: 320px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--gitpulse-scrollbar-thumb) transparent;
  padding: 2px 16px 10px;
  background: var(--gitpulse-surface-muted);
  border-bottom: 1px solid var(--gitpulse-border);

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: -2px;
  }
}

.expand-enter-active,
.expand-leave-active {
  max-height: 320px;
  transition:
    opacity 0.15s ease,
    transform 0.2s ease,
    max-height 0.2s ease,
    padding-top 0.2s ease,
    padding-bottom 0.2s ease;
  overflow: hidden;
  will-change: transform, opacity;
}

.expand-enter-from,
.expand-leave-to {
  max-height: 0;
  opacity: 0;
  transform: translateY(-4px);
  padding-top: 0;
  padding-bottom: 0;
}
</style>
