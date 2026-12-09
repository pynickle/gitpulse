<script setup lang="ts">
import { SearchIcon } from '@lucide/vue';
import { nextTick, shallowRef, useTemplateRef } from 'vue';

import { normalizeSystemFontFamily } from '#shared/utils/user-settings';
import FontPickerModal from '~/components/ui/FontPickerModal.vue';

const { label, pickerLabel, displayName, pickerValue, bundledFonts } = defineProps<{
  label: string;
  pickerLabel: string;
  displayName: string;
  pickerValue: string;
  bundledFonts: { id: string; label: string; source?: 'bundled' | 'system' }[];
}>();

const emit = defineEmits<{
  commitSystemFont: [systemFont: string];
  selectFont: [fontId: string];
}>();

const editing = shallowRef(false);
const draft = shallowRef('');
const initial = shallowRef('');
const pickerOpen = shallowRef(false);
const inputRef = useTemplateRef<HTMLInputElement>('input');

const focusEditableFontInput = (input: HTMLInputElement | null) => {
  if (!input) return;

  input.focus({ preventScroll: true });
  const cursorPosition = input.value.length;
  input.setSelectionRange(cursorPosition, cursorPosition);
};

const startEditing = () => {
  draft.value = displayName;
  initial.value = displayName;
  editing.value = true;
  void nextTick(() => focusEditableFontInput(inputRef.value));
};

const applyInput = () => {
  editing.value = false;
  const systemFont = normalizeSystemFontFamily(draft.value);
  if (!systemFont || systemFont === normalizeSystemFontFamily(initial.value)) {
    return;
  }

  emit('commitSystemFont', systemFont);
};

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Enter') {
    applyInput();
  } else if (event.key === 'Escape') {
    editing.value = false;
  }
};
</script>

<template>
  <div class="settings__font-field">
    <label class="settings__label">{{ label }}</label>
    <div class="settings__font-input-row">
      <input
        v-if="editing"
        ref="input"
        v-model="draft"
        class="settings__font-input"
        type="text"
        @blur="applyInput"
        @keydown="handleKeydown"
      />
      <span v-else class="settings__font-value" @click="startEditing">{{ displayName }}</span>
      <button
        class="settings__font-picker-btn"
        type="button"
        :aria-label="pickerLabel"
        @click="pickerOpen = true"
      >
        <SearchIcon :size="14" />
      </button>
    </div>
    <FontPickerModal
      :is-visible="pickerOpen"
      :title="pickerLabel"
      :model-value="pickerValue"
      :bundled-fonts="bundledFonts"
      @close="pickerOpen = false"
      @update:model-value="emit('selectFont', $event)"
    />
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;
@use './settings-controls';

.settings__font-input-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.settings__font-value {
  flex: 1;
  height: 2.35rem;
  padding: 0 0.75rem;
  display: flex;
  align-items: center;
  border: 1px solid var(--gitpulse-input-border);
  border-radius: 6px;
  background: var(--gitpulse-surface-muted);
  color: var(--gitpulse-text-strong);
  font-size: 0.82rem;
  font-weight: 500;
  cursor: text;
  transition: border-color 0.15s ease;

  @include hover-only {
    &:hover {
      border-color: var(--gitpulse-border-strong);
    }
  }
}

.settings__font-input {
  flex: 1;
  height: 2.35rem;
  padding: 0 0.75rem;
  border: 1px solid var(--gitpulse-accent);
  border-radius: 6px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text-strong);
  font-size: 0.82rem;
  font-weight: 500;
  outline: none;
  box-shadow: 0 0 0 3px var(--gitpulse-accent-soft);
}

.settings__font-picker-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.35rem;
  height: 2.35rem;
  padding: 0;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text-muted);
  cursor: pointer;
  transition: all 0.15s ease;

  @include hover-only {
    &:hover {
      border-color: var(--gitpulse-border-strong);
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text);
    }
  }
}
</style>
