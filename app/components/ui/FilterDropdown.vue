<template>
  <div ref="triggerRef" class="filter-dropdown" :class="{ 'filter-dropdown--disabled': disabled }">
    <button
      ref="buttonRef"
      class="filter-dropdown-trigger"
      type="button"
      role="combobox"
      :aria-expanded="isOpen"
      :aria-haspopup="'listbox'"
      :aria-controls="listboxId"
      :aria-activedescendant="focusedIndex >= 0 ? optionId(focusedIndex) : undefined"
      :disabled="disabled"
      :aria-label="ariaLabel"
      @click="toggle"
      @keydown="onTriggerKeydown"
    >
      <span class="filter-dropdown-trigger-content">
        <component
          v-if="selectedOption?.icon || placeholderIcon"
          :is="selectedOption?.icon ?? placeholderIcon"
          :size="14"
          class="filter-dropdown-trigger-icon"
        />
        <span
          class="filter-dropdown-trigger-label"
          :class="{ 'filter-dropdown-trigger-label--placeholder': !selectedOption }"
        >
          {{ selectedOption?.label ?? placeholder }}
        </span>
      </span>
      <ChevronDownIcon
        :size="14"
        class="filter-dropdown-trigger-chevron"
        :class="{ 'filter-dropdown-trigger-chevron--open': isOpen }"
      />
    </button>

    <Teleport to="body">
      <Transition name="filter-dropdown-panel">
        <div
          v-if="isOpen"
          ref="panelRef"
          class="filter-dropdown-panel"
          :class="{ 'filter-dropdown-panel--content-width': contentWidth }"
          :style="panelStyle"
          @wheel.stop
        >
          <ScrollArea
            :id="listboxId"
            @scroll-element="listRef = $event"
            class="filter-dropdown-list"
            role="listbox"
            :aria-label="ariaLabel"
            content-class="filter-dropdown-options"
          >
            <template
              v-for="(item, idx) in options"
              :key="isSeparator(item) ? `sep-${idx}` : item.value"
            >
              <li v-if="isSeparator(item)" class="filter-dropdown-separator" role="separator" />
              <li
                v-else
                :id="optionId(idx)"
                class="filter-dropdown-option"
                :class="{
                  'filter-dropdown-option--focused': focusedIndex === idx,
                  'filter-dropdown-option--selected': item.value === modelValue,
                }"
                role="option"
                :aria-selected="item.value === modelValue"
                @mousedown.prevent
                @click="selectOption(item)"
                @mouseenter="focusedIndex = idx"
              >
                <component
                  v-if="item.icon"
                  :is="item.icon"
                  :size="14"
                  class="filter-dropdown-option-icon"
                />
                <span class="filter-dropdown-option-content">
                  <span class="filter-dropdown-option-label">{{ item.label }}</span>
                  <span v-if="item.description" class="filter-dropdown-option-description">{{
                    item.description
                  }}</span>
                </span>
                <CheckIcon
                  v-if="item.value === modelValue"
                  :size="14"
                  class="filter-dropdown-option-check"
                />
              </li>
            </template>

            <li v-if="options.length === 0" class="filter-dropdown-empty">
              <SearchIcon :size="16" />
              <span>{{ noResultsLabel }}</span>
            </li>
          </ScrollArea>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { CheckIcon, ChevronDownIcon, SearchIcon } from '@lucide/vue';
import type { Component } from 'vue';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';

import ScrollArea from '~/components/ui/ScrollArea.vue';

export interface FilterOption {
  value: string;
  label: string;
  description?: string;
  icon?: Component;
}

export interface FilterSeparator {
  type: 'separator';
}

export type FilterItem = FilterOption | FilterSeparator;

const {
  options,
  modelValue = '',
  placeholder = 'Select...',
  disabled = false,
  contentWidth = false,
  noResultsLabel = 'No results found',
} = defineProps<{
  options: FilterItem[];
  modelValue?: string;
  placeholder?: string;
  placeholderIcon?: Component;
  disabled?: boolean;
  contentWidth?: boolean;
  ariaLabel?: string;
  noResultsLabel?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const listboxId = `${useId()}-listbox`;

const isOpen = shallowRef(false);
const focusedIndex = shallowRef(-1);

const triggerRef = ref<HTMLDivElement | null>(null);
const buttonRef = ref<HTMLButtonElement | null>(null);
const panelRef = ref<HTMLDivElement | null>(null);
const listRef = ref<HTMLElement | null>(null);

const panelStyle = shallowRef<Record<string, string>>({});

function isSeparator(item: FilterItem): item is FilterSeparator {
  return 'type' in item && item.type === 'separator';
}

const plainOptions = computed(() => options.filter((o): o is FilterOption => !isSeparator(o)));

const selectedOption = computed(() => plainOptions.value.find((o) => o.value === modelValue));

function optionId(idx: number) {
  return `${listboxId}-option-${idx}`;
}

const PANEL_GAP = 4;
const PANEL_VIEWPORT_MARGIN = 8;
const PANEL_MAX_HEIGHT = 320;
const PANEL_MIN_HEIGHT = 140;

function updatePanelPosition() {
  const trigger = triggerRef.value;
  if (!trigger) return;
  const rect = trigger.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;

  const minWidth = Math.round(rect.width);
  let panelWidth = minWidth;
  if (contentWidth && panelRef.value) {
    // SimpleBar's positioned wrappers don't contribute intrinsic width, and a
    // narrow icon trigger (e.g. 40px) can clamp option chrome before labels get
    // any width. Measure each option's full scroll width plus label overflow.
    const currentPanelWidth = panelRef.value.getBoundingClientRect().width;
    const neededOptionWidths = [
      ...panelRef.value.querySelectorAll<HTMLElement>('.filter-dropdown-option'),
    ].map((option) => {
      const label = option.querySelector<HTMLElement>('.filter-dropdown-option-label');
      const labelOverflow = label ? Math.max(0, label.scrollWidth - label.clientWidth) : 0;
      const panelChrome = Math.max(0, currentPanelWidth - option.clientWidth);
      return panelChrome + option.scrollWidth + labelOverflow;
    });
    panelWidth = Math.max(minWidth, Math.ceil(Math.max(currentPanelWidth, ...neededOptionWidths)));
  }
  const left = Math.round(
    Math.min(
      Math.max(rect.left, PANEL_VIEWPORT_MARGIN),
      Math.max(viewportWidth - panelWidth - PANEL_VIEWPORT_MARGIN, PANEL_VIEWPORT_MARGIN)
    )
  );

  const spaceBelow = viewportHeight - rect.bottom - PANEL_GAP - PANEL_VIEWPORT_MARGIN;
  const spaceAbove = rect.top - PANEL_GAP - PANEL_VIEWPORT_MARGIN;
  const openUpward = spaceBelow < PANEL_MIN_HEIGHT && spaceAbove > spaceBelow;
  const maxHeight = Math.round(
    Math.min(PANEL_MAX_HEIGHT, Math.max(openUpward ? spaceAbove : spaceBelow, PANEL_MIN_HEIGHT))
  );

  const style: Record<string, string> = {
    position: 'fixed',
    left: `${left}px`,
    minWidth: `${minWidth}px`,
    maxWidth: `${contentWidth ? viewportWidth - PANEL_VIEWPORT_MARGIN * 2 : Math.max(viewportWidth - left - PANEL_VIEWPORT_MARGIN, minWidth)}px`,
    maxHeight: `${maxHeight}px`,
    zIndex: '9999',
  };
  if (contentWidth) {
    style.width = panelWidth > 0 ? `${panelWidth}px` : 'max-content';
    if (buttonRef.value) style.fontSize = window.getComputedStyle(buttonRef.value).fontSize;
  }
  if (openUpward) {
    style.bottom = `${Math.round(viewportHeight - rect.top + PANEL_GAP)}px`;
  } else {
    style.top = `${Math.round(rect.bottom + PANEL_GAP)}px`;
  }
  panelStyle.value = style;
}

function open() {
  if (disabled) return;
  updatePanelPosition();
  isOpen.value = true;
  if (contentWidth) nextTick(updatePanelPosition);
  focusedIndex.value = modelValue
    ? options.findIndex((o) => !isSeparator(o) && o.value === modelValue)
    : -1;
}

function close() {
  isOpen.value = false;
  focusedIndex.value = -1;
}

function toggle() {
  if (isOpen.value) close();
  else open();
}

function selectOption(option: FilterOption) {
  emit('update:modelValue', option.value);
  close();
  nextTick(() => buttonRef.value?.focus());
}

function moveFocus(direction: 1 | -1) {
  if (options.length === 0) return;
  let idx = focusedIndex.value;
  for (let attempt = 0; attempt < options.length; attempt++) {
    idx = (idx + direction + options.length) % options.length;
    const item = options[idx];
    if (item && !isSeparator(item)) {
      focusedIndex.value = idx;
      scrollToFocused();
      return;
    }
  }
}

function scrollToFocused() {
  nextTick(() => {
    const el = listRef.value?.querySelector(`#${optionId(focusedIndex.value)}`);
    el?.scrollIntoView({ block: 'nearest' });
  });
}

function onTriggerKeydown(e: KeyboardEvent) {
  switch (e.key) {
    case 'ArrowDown':
    case 'Down':
      e.preventDefault();
      if (!isOpen.value) open();
      else moveFocus(1);
      break;
    case 'ArrowUp':
    case 'Up':
      e.preventDefault();
      if (!isOpen.value) open();
      else moveFocus(-1);
      break;
    case 'Enter':
    case ' ':
      e.preventDefault();
      if (!isOpen.value) {
        open();
      } else if (focusedIndex.value >= 0) {
        const item = options[focusedIndex.value];
        if (item && !isSeparator(item)) selectOption(item);
      }
      break;
    case 'Escape':
      e.preventDefault();
      close();
      break;
    case 'Tab':
      if (isOpen.value) close();
      break;
  }
}

// Pressing a native scrollbar fires mousedown on the scrolled element with
// offsets beyond its client box — don't treat that as a click outside.
function isScrollbarPress(e: MouseEvent) {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return false;
  return e.offsetX > target.clientWidth || e.offsetY > target.clientHeight;
}

function onClickOutside(e: MouseEvent) {
  const target = e.target as Node;
  if (triggerRef.value?.contains(target)) return;
  if (panelRef.value?.contains(target)) return;
  if (isScrollbarPress(e)) return;
  close();
}

let repositionFrame: number | null = null;

function onViewportChange() {
  if (!isOpen.value || repositionFrame !== null) return;
  repositionFrame = requestAnimationFrame(() => {
    repositionFrame = null;
    if (isOpen.value) updatePanelPosition();
  });
}

onMounted(() => {
  document.addEventListener('mousedown', onClickOutside);
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('scroll', onViewportChange, true);
});

onBeforeUnmount(() => {
  if (repositionFrame !== null) cancelAnimationFrame(repositionFrame);
  document.removeEventListener('mousedown', onClickOutside);
  window.removeEventListener('resize', onViewportChange);
  window.removeEventListener('scroll', onViewportChange, true);
});

watch(
  () => modelValue,
  () => {
    if (isOpen.value) {
      focusedIndex.value = options.findIndex((o) => !isSeparator(o) && o.value === modelValue);
    }
  }
);
</script>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.filter-dropdown {
  position: relative;
  display: inline-flex;
}

.filter-dropdown--disabled {
  opacity: 0.5;
  pointer-events: none;
}

.filter-dropdown-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--gitpulse-text-strong);
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-input-border);
  border-radius: var(--gitpulse-radius-md);
  cursor: pointer;
  transition:
    border-color 0.12s ease,
    background 0.12s ease;
  white-space: nowrap;

  @include hover-only {
    &:hover:not(:disabled) {
      border-color: var(--gitpulse-border-strong);
      background: var(--gitpulse-surface-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-accent);
    outline-offset: -1px;
  }

  &:disabled {
    cursor: not-allowed;
  }
}

.filter-dropdown-trigger-content {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.filter-dropdown-trigger-icon {
  flex-shrink: 0;
  color: var(--gitpulse-text-muted);
}

.filter-dropdown-trigger-label {
  overflow: hidden;
  text-overflow: ellipsis;

  &--placeholder {
    color: var(--gitpulse-text-subtle);
  }
}

.filter-dropdown-trigger-chevron {
  flex-shrink: 0;
  color: var(--gitpulse-text-muted);
  transition: transform 0.18s ease;

  &--open {
    transform: rotate(180deg);
  }
}

.filter-dropdown-list {
  flex: 1;
  min-height: 0;
  max-height: 280px;
  margin: 0;
  padding: 4px;

  overscroll-behavior: contain;
  list-style: none;
}

.filter-dropdown-separator {
  height: 1px;
  margin: 2px 0;
  background: var(--gitpulse-border);
}

.filter-dropdown-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--gitpulse-radius-md);
  cursor: pointer;
  transition: background 0.1s ease;
  user-select: none;

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-active);
    }
  }

  &--focused {
    background: var(--gitpulse-surface-active);
  }

  &--selected {
    background: var(--gitpulse-accent-soft);
  }

  &--selected.filter-dropdown-option--focused {
    background: var(--gitpulse-accent-soft);
  }
}

.filter-dropdown-option-icon {
  flex-shrink: 0;
  color: var(--gitpulse-text-muted);

  .filter-dropdown-option--selected & {
    color: var(--gitpulse-accent);
  }
}

.filter-dropdown-option-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.filter-dropdown-option-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--gitpulse-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-dropdown-panel--content-width .filter-dropdown-option-label {
  font-size: inherit;
}

.filter-dropdown-option-description {
  font-size: 11px;
  color: var(--gitpulse-text-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-dropdown-option-check {
  flex-shrink: 0;
  color: var(--gitpulse-accent);
}

.filter-dropdown-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 8px;
  color: var(--gitpulse-text-muted);
  font-size: 12px;
}

:global(.filter-dropdown-panel) {
  display: flex;
  flex-direction: column;
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
  border-radius: var(--gitpulse-radius-md);
  box-shadow: var(--gitpulse-shadow-raised);
  overflow: hidden;
}

:global(.filter-dropdown-panel-enter-active),
:global(.filter-dropdown-panel-leave-active) {
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;
}

:global(.filter-dropdown-panel-enter-from),
:global(.filter-dropdown-panel-leave-to) {
  opacity: 0;
  transform: translateY(-4px);
}

:global(.filter-dropdown-panel-enter-to),
:global(.filter-dropdown-panel-leave-from) {
  opacity: 1;
  transform: translateY(0);
}
:deep(.filter-dropdown-options) {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
</style>
