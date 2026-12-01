<script setup lang="ts">
import { CircleExclamationPointIcon, LoaderCircleIcon, XIcon } from '@lucide/vue';
import { computed, ref, useId, watch } from 'vue';

import type { RepositoryMilestone } from '#shared/types/milestones';
import { extractMilestoneCalendarDate, serializeMilestoneDueOn } from '#shared/utils/milestones';
import ScrollArea from '~/components/ui/ScrollArea.vue';

const {
  isVisible,
  mode,
  milestone = null,
  saving,
  error = '',
} = defineProps<{
  isVisible: boolean;
  mode: 'create' | 'edit';
  milestone?: RepositoryMilestone | null;
  saving: boolean;
  error?: string;
}>();

const emit = defineEmits<{
  close: [];
  submit: [payload: { title: string; due_on: string | null; description: string }];
  'dismiss-error': [];
}>();

const { t } = useI18n();
const panelRef = ref<HTMLElement | null>(null);
const titleId = useId();
const titleInputId = `${titleId}-title`;
const dueInputId = `${titleId}-due`;
const descInputId = `${titleId}-desc`;

const titleDraft = ref('');
const dueDateDraft = ref('');
const descriptionDraft = ref('');
const validationError = ref('');

const syncDrafts = () => {
  validationError.value = '';
  if (mode === 'edit' && milestone) {
    titleDraft.value = milestone.title;
    dueDateDraft.value = extractMilestoneCalendarDate(milestone.due_on) ?? '';
    descriptionDraft.value = milestone.description ?? '';
    return;
  }

  titleDraft.value = '';
  dueDateDraft.value = '';
  descriptionDraft.value = '';
};

watch(
  () => [isVisible, mode, milestone?.number] as const,
  ([visible]) => {
    if (visible) {
      syncDrafts();
    }
  },
  { immediate: true }
);

const activeError = computed(() => validationError.value || error);

const modalTitle = computed(() =>
  mode === 'edit' ? t('milestonesPage.form.editTitle') : t('milestonesPage.form.createTitle')
);

const submitLabel = computed(() => {
  if (saving) {
    return mode === 'edit' ? t('milestonesPage.form.saving') : t('milestonesPage.form.creating');
  }
  return mode === 'edit' ? t('milestonesPage.form.save') : t('milestonesPage.form.create');
});

const close = () => {
  if (!saving) {
    validationError.value = '';
    emit('close');
  }
};

const dismissError = () => {
  validationError.value = '';
  emit('dismiss-error');
};

const clearDueDate = () => {
  dueDateDraft.value = '';
};

const handleSubmit = () => {
  if (saving) return;

  const trimmedTitle = titleDraft.value.trim();
  if (!trimmedTitle) {
    validationError.value = t('milestonesPage.form.titleRequired');
    return;
  }

  validationError.value = '';
  const dueOn = dueDateDraft.value.trim() ? serializeMilestoneDueOn(dueDateDraft.value) : null;

  emit('submit', {
    title: trimmedTitle,
    due_on: dueOn,
    description: descriptionDraft.value,
  });
};

const { handleKeydown } = useModalLifecycle({
  open: () => isVisible,
  panel: panelRef,
  onRequestClose: close,
});
</script>

<template>
  <Teleport to="body">
    <Transition name="label-modal">
      <div v-if="isVisible" class="label-editor-overlay" @click.self="close">
        <form
          ref="panelRef"
          class="label-editor-panel milestone-form-panel"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          @keydown="handleKeydown"
          @submit.prevent="handleSubmit"
        >
          <div class="label-editor-header">
            <h3 :id="titleId" class="label-editor-title">{{ modalTitle }}</h3>
            <button
              type="button"
              class="label-editor-close"
              :aria-label="t('milestonesPage.form.cancel')"
              :disabled="saving"
              @click="close"
            >
              <XIcon :size="16" />
            </button>
          </div>

          <ScrollArea class="label-editor-content">
            <div v-if="activeError" class="label-editor-error" role="alert">
              <CircleExclamationPointIcon :size="14" />
              <span>{{ activeError }}</span>
              <button
                type="button"
                class="label-editor-error-dismiss"
                :aria-label="t('milestonesPage.form.dismissError')"
                @click="dismissError"
              >
                <XIcon :size="12" />
              </button>
            </div>

            <div class="milestone-form-fields">
              <div class="milestone-form-field">
                <label :for="titleInputId" class="milestone-form-label">
                  {{ t('milestonesPage.form.titleLabel') }}
                </label>
                <input
                  :id="titleInputId"
                  v-model="titleDraft"
                  data-testid="milestone-form-title"
                  type="text"
                  class="milestone-form-input"
                  :placeholder="t('milestonesPage.form.titlePlaceholder')"
                  :disabled="saving"
                  @input="validationError = ''"
                />
              </div>

              <div class="milestone-form-field">
                <label :for="dueInputId" class="milestone-form-label">
                  {{ t('milestonesPage.form.dueDateLabel') }}
                </label>
                <div class="milestone-form-date-row">
                  <input
                    :id="dueInputId"
                    v-model="dueDateDraft"
                    data-testid="milestone-form-due"
                    type="date"
                    class="milestone-form-input milestone-form-date-input"
                    :disabled="saving"
                  />
                  <button
                    v-if="dueDateDraft"
                    type="button"
                    data-testid="milestone-form-clear-due"
                    class="milestone-form-clear-btn"
                    :disabled="saving"
                    @click="clearDueDate"
                  >
                    {{ t('milestonesPage.form.clearDueDate') }}
                  </button>
                </div>
              </div>

              <div class="milestone-form-field">
                <label :for="descInputId" class="milestone-form-label">
                  {{ t('milestonesPage.form.descriptionLabel') }}
                </label>
                <textarea
                  :id="descInputId"
                  v-model="descriptionDraft"
                  data-testid="milestone-form-description"
                  class="milestone-form-textarea"
                  rows="4"
                  :placeholder="t('milestonesPage.form.descriptionPlaceholder')"
                  :disabled="saving"
                />
              </div>
            </div>
          </ScrollArea>

          <div class="label-editor-footer">
            <button type="button" class="label-btn-cancel" :disabled="saving" @click="close">
              {{ t('milestonesPage.form.cancel') }}
            </button>
            <button
              type="submit"
              data-testid="milestone-form-submit"
              class="label-btn-save"
              :disabled="saving"
            >
              <LoaderCircleIcon v-if="saving" class="spin-animation" :size="14" />
              <span>{{ submitLabel }}</span>
            </button>
          </div>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use '~/assets/scss/modal-shell';

.milestone-form-panel {
  max-width: 460px;
}

.milestone-form-fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 6px 8px 10px;
}

.milestone-form-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.milestone-form-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--gitpulse-text-strong);
}

.milestone-form-input,
.milestone-form-textarea {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid var(--gitpulse-input-border);
  border-radius: 6px;
  background: var(--gitpulse-input-bg);
  color: var(--gitpulse-text-strong);
  font-size: 13px;
  font-family: inherit;
  line-height: 1.45;
  transition: border-color 0.12s ease;

  &:focus {
    outline: none;
    border-color: var(--gitpulse-accent);
  }

  &:disabled {
    opacity: 0.6;
  }
}

.milestone-form-textarea {
  resize: vertical;
  min-height: 92px;
}

.milestone-form-date-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.milestone-form-date-input {
  flex: 1;
  min-width: 0;
}

.milestone-form-clear-btn {
  flex-shrink: 0;
  padding: 6px 10px;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;

  @include hover-only {
    &:hover:not(:disabled) {
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text-strong);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 1px;
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}
</style>
