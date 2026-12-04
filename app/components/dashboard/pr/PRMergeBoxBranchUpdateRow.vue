<template>
  <div class="merge-box__row merge-box__currency" :class="`merge-box__row--${currencyRow.tone}`">
    <span class="merge-box__row-icon">
      <component :is="currencyIcon" :size="13" />
    </span>
    <p class="merge-box__row-title">{{ currencyRow.title }}</p>
    <div v-if="showBranchUpdate" class="merge-box__update">
      <div v-if="branchUpdateError" class="merge-box__note merge-box__note--danger" role="alert">
        <CircleExclamationPointIcon :size="14" />
        <span>{{ branchUpdateError }}</span>
      </div>
      <div ref="updateControlsRef" class="merge-box__merge-controls">
        <button
          type="button"
          class="merge-box__merge-btn merge-box__merge-btn--secondary"
          :class="{
            'merge-box__merge-btn--confirm': updateConfirming,
            'merge-box__merge-btn--standalone': !updateConfirming && !rebaseUpdateAllowed,
            'merge-box__merge-btn--busy': updating,
          }"
          :disabled="branchUpdateDisabled"
          :aria-busy="updating || undefined"
          @click="onBranchUpdateClick"
        >
          <span
            v-if="updating"
            class="merge-box__spinner merge-box__spinner--branch"
            aria-hidden="true"
          />
          <GitMergeIcon v-else :size="13" />
          <span>{{ branchUpdateButtonLabel }}</span>
        </button>
        <button
          v-if="!updateConfirming && rebaseUpdateAllowed"
          type="button"
          class="merge-box__method-toggle merge-box__method-toggle--secondary"
          :disabled="branchUpdateDisabled"
          :aria-label="t('prReview.mergeBox.selectUpdateMethod')"
          :aria-expanded="updateMenuOpen"
          @click="toggleBranchUpdateMenu"
        >
          <ChevronDownIcon :size="14" />
        </button>
        <button
          v-else-if="updateConfirming"
          type="button"
          class="merge-box__cancel-btn"
          :disabled="updating"
          @click="cancelBranchUpdate"
        >
          {{ t('prReview.mergeBox.cancel') }}
        </button>
        <div v-if="updateMenuOpen" class="merge-box__method-menu" role="menu">
          <button
            type="button"
            class="merge-box__method-option"
            role="menuitemradio"
            :aria-checked="updateMethod === 'merge'"
            @click="selectBranchUpdateMethod('merge')"
          >
            <CheckIcon
              :size="12"
              class="merge-box__method-check"
              :class="{ 'merge-box__method-check--hidden': updateMethod !== 'merge' }"
            />
            <span>{{ t('prReview.mergeBox.updateWithMerge') }}</span>
          </button>
          <button
            type="button"
            class="merge-box__method-option"
            role="menuitemradio"
            :aria-checked="updateMethod === 'rebase'"
            @click="selectBranchUpdateMethod('rebase')"
          >
            <CheckIcon
              :size="12"
              class="merge-box__method-check"
              :class="{ 'merge-box__method-check--hidden': updateMethod !== 'rebase' }"
            />
            <span>{{ t('prReview.mergeBox.updateWithRebase') }}</span>
          </button>
        </div>
      </div>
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
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import type { PRBranchUpdateMethod, PRBranchUpdatePayload } from '~/composables/usePRMergeStatus';
import type { PRMergeBoxRow } from '~/utils/prMergeBoxViewModel';

const {
  owner,
  repo,
  pullNumber,
  currencyRow,
  showBranchUpdate,
  branchMergeabilityKnown,
  rebaseUpdateAllowed,
  headSha,
  statusError,
  branchUpdateError,
  resetToken = 0,
  updateBranch,
} = defineProps<{
  owner: string;
  repo: string;
  pullNumber: number;
  currencyRow: PRMergeBoxRow;
  showBranchUpdate: boolean;
  branchMergeabilityKnown: boolean;
  rebaseUpdateAllowed: boolean;
  headSha: string | null;
  statusError: string | null;
  branchUpdateError: string | null;
  resetToken?: number;
  updateBranch: (payload: PRBranchUpdatePayload) => Promise<boolean>;
}>();

const emit = defineEmits<{
  branchUpdated: [];
}>();

const { t } = useI18n();

const updateMethod = shallowRef<PRBranchUpdateMethod>('merge');
const updateMenuOpen = shallowRef(false);
const updateConfirming = shallowRef(false);
const updating = shallowRef(false);
const updateControlsRef = ref<HTMLElement | null>(null);
let identityVersion = 0;

const currencyIcon = computed(() => {
  switch (currencyRow.icon) {
    case 'clock':
      return ClockIcon;
    case 'alert':
      return CircleExclamationPointIcon;
    default:
      return CheckIcon;
  }
});

const branchUpdateDisabled = computed(
  () => !branchMergeabilityKnown || updating.value || Boolean(statusError)
);

const branchUpdateButtonLabel = computed(() => {
  if (updating.value) {
    return t('prReview.mergeBox.updating');
  }
  if (updateConfirming.value) {
    return updateMethod.value === 'rebase'
      ? t('prReview.mergeBox.confirmRebaseBranch')
      : t('prReview.mergeBox.confirmUpdateBranch');
  }
  return updateMethod.value === 'rebase'
    ? t('prReview.mergeBox.rebaseBranch')
    : t('prReview.mergeBox.updateBranch');
});

const selectBranchUpdateMethod = (method: PRBranchUpdateMethod) => {
  updateMethod.value = method;
  updateMenuOpen.value = false;
  updateConfirming.value = false;
};

const cancelBranchUpdate = () => {
  if (updating.value) {
    return;
  }
  updateConfirming.value = false;
};

const toggleBranchUpdateMenu = () => {
  if (branchUpdateDisabled.value || updateConfirming.value) {
    return;
  }
  updateMenuOpen.value = !updateMenuOpen.value;
};

const performBranchUpdate = async () => {
  if (updating.value) {
    return;
  }

  if (!headSha) {
    return;
  }

  const version = identityVersion;
  updating.value = true;
  try {
    const succeeded = await updateBranch({
      method: updateMethod.value,
      expectedHeadOid: headSha,
    });
    if (version !== identityVersion) return;
    if (succeeded) {
      emit('branchUpdated');
    }
  } finally {
    if (version === identityVersion) {
      updating.value = false;
      updateConfirming.value = false;
    }
  }
};

const onBranchUpdateClick = async () => {
  if (branchUpdateDisabled.value) {
    return;
  }

  if (updateConfirming.value) {
    await performBranchUpdate();
    return;
  }

  updateMenuOpen.value = false;
  updateConfirming.value = true;
};

const isEventNode = (value: EventTarget | null): value is Node =>
  !!value && typeof value === 'object' && 'nodeType' in value;

const onDocumentClick = (event: MouseEvent) => {
  const target = event.target;
  const containsTarget = Boolean(
    updateControlsRef.value && isEventNode(target) && updateControlsRef.value.contains(target)
  );
  if (updateMenuOpen.value && !containsTarget) {
    updateMenuOpen.value = false;
  }
};

watch(
  () => [owner, repo, pullNumber] as const,
  () => {
    identityVersion += 1;
    updateMenuOpen.value = false;
    updateConfirming.value = false;
    updating.value = false;
    updateMethod.value = 'merge';
  }
);

watch(
  () => resetToken,
  () => {
    updateMenuOpen.value = false;
    updateConfirming.value = false;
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
@include merge-box-row-base;
@include merge-box-split-controls;
@include merge-box-spinner;

.merge-box__currency {
  flex-wrap: wrap;

  .merge-box__row-title {
    flex: 1;
    min-width: 180px;
  }
}

.merge-box__update {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  flex-shrink: 0;
  gap: 8px;
  margin-left: auto;
}
</style>
