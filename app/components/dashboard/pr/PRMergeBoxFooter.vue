<template>
  <div class="merge-box__actions">
    <template v-if="checklist.showMergeActions">
      <p class="sr-only" role="status" aria-live="polite">
        {{ loadingCommitDefaults ? t('prReview.mergeBox.loadingCommitDefaults') : '' }}
      </p>

      <ul
        v-if="confirming && checklist.isMultiActiveStack && checklist.landingLayers.length"
        class="merge-box__stack-layers"
      >
        <li
          v-for="layer in checklist.landingLayers"
          :key="layer.number"
          class="merge-box__stack-layer"
        >
          <span class="merge-box__stack-layer-title">{{ layer.title }}</span>{{ stackLayerGap
          }}<span class="merge-box__stack-layer-meta">
            <span class="merge-box__stack-layer-number">#{{ layer.number }}</span>{{ stackLayerGap
            }}<span class="merge-box__stack-layer-state" :data-state="layer.state">{{
              layerStateLabel(layer.state)
            }}</span>
          </span>
        </li>
      </ul>

      <div v-if="stackMergeStatusLabel" class="merge-box__stack-status" role="status">
        <p class="merge-box__stack-outcome">
          {{ stackMergeStatusLabel }}
        </p>
        <button
          v-if="stackMergePhase === 'stalled' && stackMergeId"
          type="button"
          class="merge-box__check-status-btn"
          :disabled="merging"
          @click="checkStalledStackMerge"
        >
          {{ t('prReview.mergeBox.checkStackMergeStatus') }}
        </button>
      </div>

      <div v-if="activeMergeAlert" class="merge-box__note merge-box__note--danger" role="alert">
        <CircleExclamationPointIcon :size="14" />
        <span>{{ activeMergeAlert }}</span>
      </div>

      <div v-if="!stackMergeHolding && !showCommitForm" class="merge-box__footer-row">
        <div ref="mergeControlsRef" class="merge-box__merge-controls">
          <button
            type="button"
            class="merge-box__merge-btn"
            :class="{
              'merge-box__merge-btn--confirm': confirming,
              'merge-box__merge-btn--standalone': !confirming && !showMethodMenu,
              'merge-box__merge-btn--busy': mergeButtonBusy,
            }"
            :disabled="mergeDisabled"
            :aria-busy="mergeButtonBusy || undefined"
            :title="mergeBlockedReason || undefined"
            :aria-describedby="
              !checklist.automationBadgeLabel && mergeBlockedReason ? mergeReasonId : undefined
            "
            @click="onMergeClick"
          >
            <span v-if="mergeButtonBusy" class="merge-box__spinner" aria-hidden="true" />
            <GitMergeIcon v-else :size="14" />
            <span>{{ mergeButtonLabel }}</span>
          </button>
          <button
            v-if="!confirming && showMethodMenu"
            type="button"
            class="merge-box__method-toggle"
            :disabled="mergeDisabled"
            :aria-label="t('prReview.mergeBox.selectMethod')"
            :aria-expanded="dropdownOpen"
            @click="dropdownOpen = !dropdownOpen"
          >
            <ChevronDownIcon :size="14" />
          </button>
          <button
            v-else-if="confirming"
            type="button"
            class="merge-box__cancel-btn"
            :disabled="merging"
            @click="cancelConfirm"
          >
            {{ t('prReview.mergeBox.cancel') }}
          </button>
          <div v-if="dropdownOpen" class="merge-box__method-menu" role="menu">
            <button
              v-for="method in checklist.allowedMergeMethods"
              :key="method"
              type="button"
              class="merge-box__method-option"
              role="menuitemradio"
              :aria-checked="method === selectedMethod"
              @click="selectMergeMethod(method)"
            >
              <CheckIcon
                :size="12"
                class="merge-box__method-check"
                :class="{ 'merge-box__method-check--hidden': method !== selectedMethod }"
              />
              <span>{{ methodLabel(method) }}</span>
            </button>
          </div>
        </div>

        <span v-if="checklist.automationBadgeLabel" class="merge-box__automation-pill">
          <ClockIcon :size="12" aria-hidden="true" />
          <span>{{ checklist.automationBadgeLabel }}</span>
        </span>
        <p v-else-if="mergeBlockedReason" :id="mergeReasonId" class="merge-box__blocked-reason">
          {{ mergeBlockedReason }}
        </p>
      </div>

      <form
        v-else-if="!stackMergeHolding && showCommitForm"
        class="merge-box__commit-form"
        @submit.prevent="performMerge"
        @keydown.esc.stop.prevent="cancelConfirm"
      >
        <div class="merge-box__field">
          <label class="merge-box__field-label" :for="commitTitleId">
            {{ t('prReview.mergeBox.commitTitleLabel') }}
          </label>
          <input
            :id="commitTitleId"
            v-model="commitTitle"
            class="gp-input merge-box__commit-input"
            type="text"
            :disabled="merging"
          />
        </div>
        <div class="merge-box__field">
          <label class="merge-box__field-label" :for="commitMessageId">
            {{ t('prReview.mergeBox.commitMessageLabel') }}
          </label>
          <textarea
            :id="commitMessageId"
            v-model="commitMessage"
            class="gp-textarea merge-box__commit-textarea"
            rows="4"
            :placeholder="t('prReview.mergeBox.commitMessagePlaceholder')"
            :disabled="merging"
          />
        </div>
        <div class="merge-box__form-actions">
          <button
            type="submit"
            class="merge-box__merge-btn merge-box__merge-btn--confirm"
            :disabled="merging"
          >
            <span v-if="merging" class="merge-box__spinner" aria-hidden="true" />
            <GitMergeIcon v-else :size="14" />
            <span>{{ merging ? t('prReview.mergeBox.merging') : confirmLabel }}</span>
          </button>
          <button
            type="button"
            class="merge-box__cancel-btn"
            :disabled="merging"
            @click="cancelConfirm"
          >
            {{ t('prReview.mergeBox.cancel') }}
          </button>
        </div>
      </form>
    </template>

    <div v-else-if="checklist.automationBadgeLabel" class="merge-box__footer-row">
      <span class="merge-box__automation-pill">
        <ClockIcon :size="12" aria-hidden="true" />
        <span>{{ checklist.automationBadgeLabel }}</span>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  CheckIcon,
  ChevronDownIcon,
  CircleExclamationPointIcon,
  ClockIcon,
  GitMergeIcon,
} from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import type { PRMergeMethod, PRMergeStatus } from '#shared/types/pr-merge';
import type { PullRequestStack, PullRequestStackLayerState } from '#shared/types/pulls';
import type {
  PRMergeCommitDefaults,
  PRMergePayload,
  PRStackMergeOutcome,
  PRStackMergeResult,
} from '~/composables/usePRMergeStatus';
import {
  formatPRMergeMethodLabel,
  type PRMergeBoxChecklistViewModel,
  type PRMergeBoxStackBlockedCode,
} from '~/utils/prMergeBoxViewModel';

const {
  owner,
  repo,
  pullNumber,
  status,
  stack = null,
  checklist,
  loading,
  statusError,
  mergeError,
  resetToken = 0,
  fetchCommitDefaults,
  clearCommitDefaults,
  mergePullRequest,
  mergeStack,
  resumeStackMergePoll,
  setMergeError,
} = defineProps<{
  owner: string;
  repo: string;
  pullNumber: number;
  status: PRMergeStatus;
  stack?: PullRequestStack | null;
  checklist: PRMergeBoxChecklistViewModel;
  loading: boolean;
  statusError: string | null;
  mergeError: string | null;
  resetToken?: number;
  fetchCommitDefaults: () => Promise<PRMergeCommitDefaults | null>;
  clearCommitDefaults: () => void;
  mergePullRequest: (
    owner: string,
    repo: string,
    pullNumber: number,
    payload: PRMergePayload
  ) => Promise<boolean>;
  mergeStack: (
    owner: string,
    repo: string,
    pullNumber: number,
    payload: PRMergePayload
  ) => Promise<PRStackMergeResult | null>;
  resumeStackMergePoll: (
    owner: string,
    repo: string,
    pullNumber: number,
    id: string
  ) => Promise<PRStackMergeResult | null>;
  setMergeError: (message: string) => void;
}>();

const emit = defineEmits<{
  merged: [];
}>();

const { t } = useI18n();

const selectedMethod = shallowRef<PRMergeMethod>(checklist.allowedMergeMethods[0] ?? 'merge');
const dropdownOpen = shallowRef(false);
const confirming = shallowRef(false);
const merging = shallowRef(false);
/** The confirm step is open but its Default Commit Message is still being read. */
const loadingCommitDefaults = shallowRef(false);
const commitTitle = shallowRef('');
const commitMessage = shallowRef('');
const prefillTitle = shallowRef('');
const prefillMessage = shallowRef('');
const stackMergePhase = shallowRef<PRStackMergeOutcome | null>(null);
const stackMergeId = shallowRef<string | null>(null);
/** The flex row's gap is visual only; the text still needs a separator between fields. */
const stackLayerGap = ' ';
const mergeControlsRef = ref<HTMLElement | null>(null);
const commitTitleId = useId();
const commitMessageId = useId();
const mergeReasonId = useId();
let identityVersion = 0;

/** GitHub hides the method picker when there is nothing to choose between. */
const showMethodMenu = computed(() => checklist.allowedMergeMethods.length > 1);

/** A method the repository or branch ruleset disables can never stay selected. */
watch(
  () => checklist.allowedMergeMethods,
  (methods) => {
    if (!methods.includes(selectedMethod.value)) {
      selectedMethod.value = methods[0] ?? 'merge';
    }
  }
);

const methodLabel = (method: PRMergeMethod) => formatPRMergeMethodLabel(method, t);

const reasonText = (code: PRMergeBoxStackBlockedCode | null) =>
  code ? t(`prReview.mergeBox.unavailableReason_${code}`) : '';

const layerStateLabel = (state: PullRequestStackLayerState) =>
  t(`prReview.stackDetail.state.${state}`);

/** A running Stack Merge is the merge button's spinner; only an outcome needs a line. */
const stackMergeStatusLabel = computed(() => {
  switch (stackMergePhase.value) {
    case 'landed':
      return t('prReview.mergeBox.stackMergeLanded');
    case 'queued':
      return t('prReview.mergeBox.stackMergeQueued');
    case 'stalled':
      return t('prReview.mergeBox.stackMergeStalled');
    default:
      return '';
  }
});

const activeMergeAlert = computed(
  () =>
    mergeError ||
    (stackMergePhase.value === 'failed' ? t('prReview.mergeBox.stackMergeFailed') : '')
);

/** A landed, queued, or stalled Stack Merge stays on its outcome until resolved or resumed. */
const stackMergeHolding = computed(() => {
  const phase = stackMergePhase.value;
  return phase === 'landed' || phase === 'queued' || phase === 'stalled';
});

/** The button is working on the reader's own request: a merge, or the text its form opens on. */
const mergeButtonBusy = computed(() => merging.value || loadingCommitDefaults.value);

const mergeDisabled = computed(() => {
  if (mergeButtonBusy.value || loading || Boolean(statusError)) {
    return true;
  }

  if (checklist.stackMergeBlockedCode) {
    return true;
  }

  // Only enable once GitHub has positively confirmed mergeability:
  // mergeable === null means the check is still running.
  if (status.mergeable !== true) {
    return true;
  }

  return (
    status.mergeableState === 'dirty' ||
    status.mergeableState === 'blocked' ||
    status.mergeableState === 'behind'
  );
});

/** Concise inline hint beside a disabled Merge button. */
const mergeBlockedReason = computed(() => {
  if (!mergeDisabled.value) return '';
  if (checklist.stackMergeBlockedCode) {
    return reasonText(checklist.stackMergeBlockedCode);
  }
  if (status.mergeableState === 'behind') {
    return t('prReview.mergeBox.mergeBehindHint');
  }
  return '';
});

const confirmLabel = computed(() => {
  switch (selectedMethod.value) {
    case 'squash':
      return t('prReview.mergeBox.confirmSquash');
    case 'rebase':
      return t('prReview.mergeBox.confirmRebase');
    default:
      return t('prReview.mergeBox.confirmMerge');
  }
});

const mergeButtonLabel = computed(() => {
  if (merging.value) {
    return t('prReview.mergeBox.merging');
  }

  // The confirm form is not on screen yet, so the button still answers the request
  // the reader made with it.
  if (confirming.value && !loadingCommitDefaults.value) {
    return confirmLabel.value;
  }

  return methodLabel(selectedMethod.value);
});

const showCommitForm = computed(
  () =>
    confirming.value &&
    !loadingCommitDefaults.value &&
    selectedMethod.value !== 'rebase' &&
    checklist.landingLayers.length <= 1
);

/** The default text GitHub forms for a method. Rebase keeps every commit's own message. */
const commitDefaultsFor = (defaults: PRMergeCommitDefaults | null, method: PRMergeMethod) => {
  if (method === 'merge') return defaults?.merge ?? null;
  if (method === 'squash') return defaults?.squash ?? null;
  return null;
};

const resetCommitForm = () => {
  commitTitle.value = '';
  commitMessage.value = '';
  prefillTitle.value = '';
  prefillMessage.value = '';
};

const resetInteractionState = () => {
  dropdownOpen.value = false;
  confirming.value = false;
  stackMergePhase.value = null;
  stackMergeId.value = null;
  loadingCommitDefaults.value = false;
  resetCommitForm();
  clearCommitDefaults();
};

/** Fills only the fields the reader has not typed into while the defaults were loading. */
const applyCommitDefaults = (loadedDefaults: PRMergeCommitDefaults | null) => {
  const defaults = commitDefaultsFor(loadedDefaults, selectedMethod.value);
  if (!defaults) return;

  if (commitTitle.value === '') {
    commitTitle.value = defaults.title;
    prefillTitle.value = defaults.title;
  }

  if (commitMessage.value === '') {
    commitMessage.value = defaults.message;
    prefillMessage.value = defaults.message;
  }
};

const selectMergeMethod = (method: PRMergeMethod) => {
  selectedMethod.value = method;
  dropdownOpen.value = false;
  confirming.value = false;
};

const cancelConfirm = () => {
  if (merging.value) {
    return;
  }

  confirming.value = false;
};

const applyStackMergeResult = (result: PRStackMergeResult | null, version: number) => {
  if (version !== identityVersion || !result) return;
  if (result.id) {
    stackMergeId.value = result.id;
  }
  stackMergePhase.value = result.outcome;
  if (result.outcome === 'failed' && result.message) {
    setMergeError(result.message);
  }
  if (result.outcome === 'landed') {
    emit('merged');
  }
  confirming.value = false;
};

const checkStalledStackMerge = async () => {
  if (merging.value || !stackMergeId.value) return;
  const id = stackMergeId.value;
  const version = identityVersion;
  merging.value = true;
  stackMergePhase.value = 'in-progress';
  try {
    const result = await resumeStackMergePoll(owner, repo, pullNumber, id);
    applyStackMergeResult(result, version);
  } finally {
    if (version === identityVersion) {
      merging.value = false;
    }
  }
};

const performMerge = async () => {
  if (merging.value) {
    return;
  }

  // Only a field the reader changed is sent. An untouched field keeps GitHub's own
  // default, which is the text we would otherwise have to reproduce byte for byte.
  // More than one Layer keeps each Layer's own Default Commit Message.
  const includeCommitText = !checklist.isMultiActiveStack || checklist.landingLayers.length === 1;
  const title =
    includeCommitText && showCommitForm.value && commitTitle.value !== prefillTitle.value
      ? commitTitle.value.trim()
      : '';
  const message =
    includeCommitText && showCommitForm.value && commitMessage.value !== prefillMessage.value
      ? commitMessage.value.trim()
      : '';
  const payload: PRMergePayload = {
    method: selectedMethod.value,
    ...(title ? { commitTitle: title } : {}),
    ...(message ? { commitMessage: message } : {}),
  };

  const version = identityVersion;
  merging.value = true;
  try {
    if (checklist.isMultiActiveStack && stack) {
      if (stack.history !== 'linear') return;

      stackMergePhase.value = 'in-progress';
      const result = await mergeStack(owner, repo, pullNumber, payload);
      applyStackMergeResult(result, version);
      return;
    }

    const succeeded = await mergePullRequest(owner, repo, pullNumber, payload);
    if (version !== identityVersion) return;

    if (succeeded) {
      emit('merged');
      confirming.value = false;
    }
  } finally {
    if (version === identityVersion) {
      merging.value = false;
    }
  }
};

const onMergeClick = async () => {
  if (mergeDisabled.value) {
    return;
  }

  if (confirming.value) {
    await performMerge();
    return;
  }

  dropdownOpen.value = false;
  resetCommitForm();
  stackMergePhase.value = null;
  stackMergeId.value = null;
  confirming.value = true;

  // Rebase writes one commit per change, each keeping its own message: no form.
  // A Stack Merge of more than one Layer keeps each Layer's own message too.
  if (selectedMethod.value === 'rebase' || checklist.landingLayers.length > 1) {
    return;
  }

  // Read on every open: the pull request's own text may have moved since the last
  // one, and the answer is only shown, never sent unchanged. The form waits for it,
  // so the button that asked for it carries the progress until the text is in hand.
  const version = identityVersion;
  const method = selectedMethod.value;
  loadingCommitDefaults.value = true;
  let loadedDefaults: PRMergeCommitDefaults | null = null;
  try {
    loadedDefaults = await fetchCommitDefaults();
  } finally {
    if (version === identityVersion) {
      loadingCommitDefaults.value = false;
    }
  }

  // The reader may have cancelled or switched method while the request was in flight.
  if (version !== identityVersion || !confirming.value || selectedMethod.value !== method) {
    return;
  }

  applyCommitDefaults(loadedDefaults);
};

const isEventNode = (value: EventTarget | null): value is Node =>
  !!value && typeof value === 'object' && 'nodeType' in value;

const onDocumentClick = (event: MouseEvent) => {
  const target = event.target;
  const containsTarget = Boolean(
    mergeControlsRef.value && isEventNode(target) && mergeControlsRef.value.contains(target)
  );
  if (dropdownOpen.value && !containsTarget) {
    dropdownOpen.value = false;
  }
};

watch(
  () => [owner, repo, pullNumber] as const,
  () => {
    identityVersion += 1;
    resetInteractionState();
    merging.value = false;
    selectedMethod.value = checklist.allowedMergeMethods[0] ?? 'merge';
  }
);

watch(
  () => resetToken,
  () => {
    resetInteractionState();
  }
);

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
});

onBeforeUnmount(() => {
  identityVersion += 1;
  document.removeEventListener('click', onDocumentClick);
});
</script>

<style scoped lang="scss">
@use './merge-box-shared' as *;

@include merge-box-note;
@include merge-box-split-controls;
@include merge-box-spinner;

/* ── Zone 2: Dedicated Merge Footer ── */
.merge-box__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 16px;
  background: var(--gitpulse-surface-muted);
  border-radius: 0 0 12px 12px;
}

.merge-box__footer-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.merge-box__blocked-reason {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--gitpulse-text-muted);
  flex: 1;
  min-width: 180px;
}

.merge-box__automation-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border: 1px solid var(--gitpulse-border);
  border-radius: 999px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text-muted);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
}

.merge-box__stack-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.merge-box__check-status-btn {
  @include merge-box-secondary-button;
}

.merge-box__commit-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
}

.merge-box__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.merge-box__field-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--gitpulse-text-muted);
}

.merge-box__commit-input,
.merge-box__commit-textarea {
  width: 100%;
  padding: 7px 10px;
  font-size: 12px;
  font-family: inherit;
  color: var(--gitpulse-text-strong);
  background: var(--gitpulse-input-bg);
  border: 1px solid var(--gitpulse-input-border);
  border-radius: 8px;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;

  &::placeholder {
    color: var(--gitpulse-text-subtle);
  }

  &:focus {
    outline: none;
    border-color: var(--gitpulse-focus-ring);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--gitpulse-focus-ring) 24%, transparent);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.merge-box__commit-textarea {
  font-family: var(--gitpulse-code-font-family);
  line-height: 1.5;
  resize: vertical;
  min-height: 84px;
}

.merge-box__stack-layers {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.merge-box__stack-layer {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 7px 10px;
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--gitpulse-text-strong);
}

.merge-box__stack-layer-title {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.merge-box__stack-layer-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.merge-box__stack-layer-number {
  flex-shrink: 0;
  font-family: var(--gitpulse-code-font-family);
  font-size: 11px;
  color: var(--gitpulse-text-subtle);
}

.merge-box__stack-layer-state {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--gitpulse-surface-muted);
  font-size: 10.5px;
  font-weight: 600;
  color: var(--gitpulse-text-muted);

  &[data-state='open'] {
    background: var(--gitpulse-success-soft);
    color: var(--gitpulse-success);
  }

  &[data-state='merged'] {
    background: var(--gitpulse-purple-soft);
    color: var(--gitpulse-purple);
  }

  &[data-state='closed'] {
    background: var(--gitpulse-danger-soft);
    color: var(--gitpulse-danger);
  }
}

.merge-box__stack-outcome {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
}

.merge-box__form-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 2px;

  .merge-box__cancel-btn {
    margin-left: 0;
  }
}
</style>
