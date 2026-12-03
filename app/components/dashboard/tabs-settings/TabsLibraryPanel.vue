<script setup lang="ts">
import {
  BellIcon,
  BookBookmarkIcon,
  ChevronDownIcon,
  CircleDotIcon,
  FolderIcon,
  FolderPlusIcon,
  GitPullRequestIcon,
  GripVerticalIcon,
  ListPlusIcon,
  LockIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from '@lucide/vue';
import { nextTick, onBeforeUnmount, shallowRef, watch } from 'vue';
import type { ComponentPublicInstance } from 'vue';
import { VueDraggable } from 'vue-draggable-plus';

import type { SettingsTab, TabsSettingsPageState } from '~/composables/useTabsSettingsPage';

const { model } = defineProps<{
  model: TabsSettingsPageState;
}>();

const {
  t,
  maxGroupDepth,
  newGroup,
  childGroupName,
  activeChildCreatorGroupId,
  editingSubtitleTabId,
  editingSubtitleDraft,
  confirmingTabId,
  confirmingGroupId,
  selectedTabId,
  builtinTabs,
  customGroupRows,
  groupTabLists,
  draggableGroupRows,
  getInputValue,
  getGroupTabCount,
  getGroupDepthStyle,
  getNestedPanelStyle,
  canEditGroup,
  updateGroup,
  toggleGroupCollapsed,
  getTabSubtitle,
  getQueryPreview,
  startSubtitleEdit,
  cancelSubtitleEdit,
  saveSubtitleEdit,
  requestDeleteTab,
  confirmDeleteTab,
  requestDeleteGroup,
  cancelDeleteConfirmation,
  confirmDeleteGroup,
  handleGroupReorder,
  handleTabsChanged,
  handleCreateGroup,
  handleStartChildGroup,
  handleCancelChildGroup,
  handleCreateChildGroup,
  startNewTabInGroup,
} = model;

const subtitleInputRef = shallowRef<HTMLInputElement | null>(null);
let suppressNextRowSelection = false;
let suppressNextRowSelectionTimer: ReturnType<typeof setTimeout> | null = null;
const rowSelectionSuppressMs = 150;

const setSubtitleInputRef = (element: Element | ComponentPublicInstance | null) => {
  subtitleInputRef.value = element instanceof HTMLInputElement ? element : null;
};

const focusSubtitleInput = () => {
  void nextTick(() => {
    const input = subtitleInputRef.value;
    if (!input) {
      return;
    }

    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  });
};

watch(editingSubtitleTabId, (tabId) => {
  if (tabId) {
    focusSubtitleInput();
  }
});

const suppressNextTabRowSelection = () => {
  suppressNextRowSelection = true;
  if (suppressNextRowSelectionTimer) {
    clearTimeout(suppressNextRowSelectionTimer);
  }
  suppressNextRowSelectionTimer = setTimeout(() => {
    suppressNextRowSelection = false;
    suppressNextRowSelectionTimer = null;
  }, rowSelectionSuppressMs);
};

const selectTabFromRow = (tab: SettingsTab) => {
  if (suppressNextRowSelection) {
    suppressNextRowSelection = false;
    if (suppressNextRowSelectionTimer) {
      clearTimeout(suppressNextRowSelectionTimer);
      suppressNextRowSelectionTimer = null;
    }
    return;
  }

  model.selectTabForEdit(tab);
};

const saveSubtitleFromInput = (tab: SettingsTab, suppressRowSelection = false) => {
  if (editingSubtitleTabId.value !== tab.id) {
    return;
  }

  if (suppressRowSelection) {
    suppressNextTabRowSelection();
  }
  saveSubtitleEdit(tab);
};

onBeforeUnmount(() => {
  if (suppressNextRowSelectionTimer) {
    clearTimeout(suppressNextRowSelectionTimer);
  }
});
</script>
<template>
  <div class="library">
    <section class="builtin-strip" :aria-label="t('dashboard.tabsSettings.builtinSectionTitle')">
      <span class="builtin-strip__label">
        <LockIcon :size="12" aria-hidden="true" />
        <span>{{ t('dashboard.tabsSettings.builtinSectionTitle') }}</span>
      </span>
      <span
        v-for="tab in builtinTabs"
        :key="tab.id"
        class="builtin-pill"
        :title="t('dashboard.tabsSettings.builtinLocked')"
      >
        <BellIcon v-if="tab.id === 'notifications'" :size="13" />
        <CircleDotIcon v-else-if="tab.id === 'issues'" :size="13" />
        <GitPullRequestIcon v-else-if="tab.id === 'pulls'" :size="13" />
        <BookBookmarkIcon v-else :size="13" />
        <span>{{ tab.name }}</span>
      </span>
    </section>

    <div v-if="customGroupRows.length === 0" class="library-empty">
      <span class="library-empty__icon" aria-hidden="true"><SparklesIcon :size="26" /></span>
      <p class="library-empty__title">{{ t('dashboard.tabsSettings.customSectionEmpty') }}</p>
      <p class="library-empty__hint">{{ t('dashboard.tabsSettings.customSectionEmptyHint') }}</p>
    </div>

    <div v-else class="tree-list">
      <VueDraggable
        v-model="draggableGroupRows"
        :animation="200"
        handle=".drag-handle"
        item-key="id"
        class="tree-drag-root"
        @end="handleGroupReorder"
      >
        <article v-for="group in draggableGroupRows" :key="group.id" class="tree-group">
          <div class="tree-group-row">
            <span class="tree-depth-spacer" :style="getGroupDepthStyle(group.depth)" />
            <button
              class="gp-btn gp-btn--ghost gp-btn--small drag-handle"
              type="button"
              :aria-label="t('dashboard.tabsSettings.dragHandleGroup')"
            >
              <GripVerticalIcon :size="14" />
            </button>
            <button
              class="gp-btn gp-btn--ghost gp-btn--small tree-icon"
              type="button"
              @click="toggleGroupCollapsed(group.id)"
            >
              <ChevronDownIcon :class="{ 'is-collapsed': group.collapsed }" :size="14" />
            </button>
            <span class="group-folder-icon" aria-hidden="true">
              <FolderIcon :size="14" />
            </span>
            <div class="tree-group-main">
              <input
                class="gp-input gp-input--small tree-name-input"
                :value="group.name"
                :disabled="!canEditGroup(group)"
                @change="
                  updateGroup(group.id, { name: getInputValue($event).trim() || group.name })
                "
              />
            </div>
            <div class="tree-group-actions">
              <span class="group-view-badge">{{
                t('dashboard.tabsSettings.groupViewCount', {
                  count: getGroupTabCount(group.id),
                })
              }}</span>
              <button
                class="gp-btn gp-btn--ghost gp-btn--small tree-add tree-add-view"
                type="button"
                :title="t('dashboard.tabsSettings.addViewToGroup', { group: group.name })"
                :aria-label="t('dashboard.tabsSettings.addViewToGroup', { group: group.name })"
                @click="startNewTabInGroup(group.id)"
              >
                <ListPlusIcon :size="14" />
              </button>
              <button
                v-if="group.depth < maxGroupDepth"
                class="gp-btn gp-btn--ghost gp-btn--small tree-add"
                type="button"
                :title="t('dashboard.tabsSettings.addChildGroupTitle', { group: group.name })"
                @click="handleStartChildGroup(group.id)"
              >
                <PlusIcon :size="14" />
              </button>
              <button
                class="gp-btn gp-btn--ghost gp-btn--small tree-delete"
                type="button"
                :disabled="!canEditGroup(group)"
                :aria-label="t('dashboard.tabsSettings.deleteGroupLabel', { group: group.name })"
                @click="requestDeleteGroup(group.id)"
              >
                <TrashIcon :size="14" />
              </button>
            </div>
          </div>

          <div
            v-if="confirmingGroupId === group.id"
            class="inline-delete-confirm"
            role="alert"
            aria-live="polite"
            :style="getNestedPanelStyle(group.depth)"
          >
            <span>{{ t('dashboard.tabsSettings.deleteGroupConfirm', { group: group.name }) }}</span>
            <div class="inline-delete-confirm__actions">
              <button
                class="gp-btn gp-btn--small gp-btn--light"
                type="button"
                @click="cancelDeleteConfirmation"
              >
                {{ t('dashboard.tabsSettings.cancelDeleteButton') }}
              </button>
              <button
                class="gp-btn gp-btn--small gp-btn--danger"
                type="button"
                @click="confirmDeleteGroup(group.id)"
              >
                {{ t('dashboard.tabsSettings.confirmDeleteGroupButton') }}
              </button>
            </div>
          </div>

          <div
            v-if="activeChildCreatorGroupId === group.id"
            class="inline-child-creator"
            :style="getNestedPanelStyle(group.depth)"
          >
            <div class="inline-child-creator__label">
              {{ t('dashboard.tabsSettings.addChildGroupLabel', { group: group.name }) }}
            </div>
            <div class="inline-child-creator__controls">
              <div class="gp-control gp-control--icon-left inline-child-creator__input">
                <input
                  v-model="childGroupName"
                  class="gp-input gp-input--small"
                  type="text"
                  :placeholder="t('dashboard.tabsSettings.childGroupNamePlaceholder')"
                  @keyup.enter="handleCreateChildGroup"
                  @keyup.esc="handleCancelChildGroup"
                />
                <span class="gp-control__icon"><FolderIcon :size="14" /></span>
              </div>
              <button
                class="gp-btn gp-btn--primary gp-btn--small"
                type="button"
                :disabled="!childGroupName.trim()"
                @click="handleCreateChildGroup"
              >
                <PlusIcon :size="14" />
                <span>{{ t('dashboard.tabsSettings.createGroupButton') }}</span>
              </button>
              <button
                class="gp-btn gp-btn--ghost gp-btn--small"
                type="button"
                @click="handleCancelChildGroup"
              >
                {{ t('dashboard.tabsSettings.cancelChildGroupButton') }}
              </button>
            </div>
          </div>

          <div v-if="!group.collapsed" class="tree-tabs" :style="getNestedPanelStyle(group.depth)">
            <VueDraggable
              v-model="groupTabLists[group.id]!"
              group="custom-tabs"
              :animation="200"
              handle=".drag-handle"
              item-key="id"
              @change="() => handleTabsChanged(group.id)"
            >
              <div
                v-for="tab in groupTabLists[group.id]"
                :key="tab.id"
                class="tree-tab-row"
                :class="{ 'is-selected': selectedTabId === tab.id }"
                role="button"
                :tabindex="confirmingTabId === tab.id ? -1 : 0"
                :aria-label="t('dashboard.tabsSettings.selectViewToEdit', { view: tab.name })"
                @click="selectTabFromRow(tab)"
                @keydown.enter.self="selectTabFromRow(tab)"
              >
                <button
                  class="gp-btn gp-btn--ghost gp-btn--small drag-handle"
                  type="button"
                  :aria-label="t('dashboard.tabsSettings.dragHandleTab')"
                  @click.stop
                >
                  <GripVerticalIcon :size="14" />
                </button>
                <span class="view-glyph" aria-hidden="true"><SearchIcon :size="13" /></span>
                <div class="tree-tab-main">
                  <span>{{ tab.name }}</span>
                  <input
                    v-if="editingSubtitleTabId === tab.id"
                    :ref="setSubtitleInputRef"
                    v-model="editingSubtitleDraft"
                    class="gp-input gp-input--small tab-subtitle-input"
                    type="text"
                    :aria-label="t('dashboard.tabsSettings.editSubtitleLabel', { view: tab.name })"
                    @keydown.enter.stop.prevent="saveSubtitleFromInput(tab)"
                    @keydown.esc.stop.prevent="cancelSubtitleEdit"
                    @blur="saveSubtitleFromInput(tab, true)"
                    @click.stop
                  />
                  <button
                    v-else
                    class="tab-subtitle-button"
                    :class="{ 'is-placeholder': tab.subtitleMode === 'none' }"
                    type="button"
                    :title="getQueryPreview(tab)"
                    @click.stop="startSubtitleEdit(tab)"
                  >
                    {{
                      tab.subtitleMode === 'none'
                        ? t('dashboard.tabsSettings.noSubtitlePlaceholder')
                        : getTabSubtitle(tab)
                    }}
                  </button>
                </div>
                <div class="tree-tab-actions" @click.stop>
                  <div
                    v-if="confirmingTabId === tab.id"
                    class="tab-delete-confirm"
                    role="alert"
                    aria-live="polite"
                  >
                    <span>{{ t('dashboard.tabsSettings.deleteViewConfirm') }}</span>
                    <button
                      class="gp-btn gp-btn--ghost gp-btn--small tree-action-button"
                      type="button"
                      :aria-label="t('dashboard.tabsSettings.cancelDeleteButton')"
                      @click="cancelDeleteConfirmation"
                    >
                      <XIcon :size="14" />
                    </button>
                    <button
                      class="gp-btn gp-btn--ghost gp-btn--small tree-delete"
                      type="button"
                      :aria-label="t('dashboard.tabsSettings.confirmDeleteViewButton')"
                      @click="confirmDeleteTab(tab.id)"
                    >
                      <TrashIcon :size="14" />
                    </button>
                  </div>
                  <button
                    v-else
                    class="gp-btn gp-btn--ghost gp-btn--small tree-delete"
                    type="button"
                    :aria-label="t('dashboard.tabsSettings.deleteViewLabel', { view: tab.name })"
                    @click="requestDeleteTab(tab.id)"
                  >
                    <TrashIcon :size="14" />
                  </button>
                </div>
              </div>
            </VueDraggable>
            <button
              v-if="(groupTabLists[group.id] ?? []).length === 0"
              class="empty-drop-zone"
              type="button"
              @click="startNewTabInGroup(group.id)"
            >
              <ListPlusIcon :size="14" aria-hidden="true" />
              <span>{{ t('dashboard.tabsSettings.groupEmptyTabs') }}</span>
            </button>
          </div>
        </article>
      </VueDraggable>
    </div>

    <div class="group-creator-tile">
      <span class="group-creator-tile__icon" aria-hidden="true">
        <FolderPlusIcon :size="16" />
      </span>
      <div class="gp-control gp-control--icon-left group-creator-tile__input">
        <input
          id="new-group-name"
          v-model="newGroup.name"
          class="gp-input gp-input--small"
          type="text"
          :aria-label="t('dashboard.tabsSettings.groupNameLabel')"
          :placeholder="t('dashboard.tabsSettings.groupNamePlaceholder')"
          @keyup.enter="handleCreateGroup"
        />
        <span class="gp-control__icon"><FolderIcon :size="14" /></span>
      </div>
      <button
        class="gp-btn gp-btn--primary gp-btn--small group-create-button"
        type="button"
        :disabled="!newGroup.name.trim()"
        @click="handleCreateGroup"
      >
        <PlusIcon :size="14" />
        <span>{{ t('dashboard.tabsSettings.createGroupButton') }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

/* ------------------------------ Built-in strip ----------------------------- */

.builtin-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  margin-bottom: 1.1rem;
}

.builtin-strip__label {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  margin-right: 0.25rem;
  color: var(--gitpulse-text-subtle);
  font-size: 0.7rem;
  font-weight: 750;
  letter-spacing: 0.07em;
  text-transform: uppercase;
}

.builtin-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.28rem 0.7rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 999px;
  color: var(--gitpulse-text-muted);
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 80%, transparent);
  font-size: 0.78rem;
  font-weight: 650;
  cursor: default;
}

/* --------------------------------- Library -------------------------------- */

.library-empty {
  display: grid;
  place-items: center;
  gap: 0.4rem;
  padding: 2.5rem 1rem;
  margin-bottom: 1rem;
  border: 1px dashed var(--gitpulse-border-strong);
  border-radius: 12px;
  text-align: center;
}

.library-empty__icon {
  display: grid;
  width: 3rem;
  height: 3rem;
  place-items: center;
  border-radius: 50%;
  color: var(--gitpulse-accent);
  background: var(--gitpulse-accent-soft);
}

.library-empty__title {
  margin: 0.35rem 0 0;
  color: var(--gitpulse-text-strong);
  font-size: 0.95rem;
  font-weight: 750;
}

.library-empty__hint {
  margin: 0;
  max-width: 26rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.8rem;
}

.tree-list,
.tree-drag-root,
.tree-tabs {
  display: grid;
  gap: 0.6rem;
}

.tree-list {
  margin-bottom: 1rem;
}

.tree-group {
  overflow: hidden;
  border: 1px solid var(--gitpulse-border);
  border-radius: 10px;
  background: var(--gitpulse-surface);
  box-shadow: var(--gitpulse-shadow-card);
  transition: border-color 0.15s ease;
}

@include hover-only {
  .tree-group:hover {
    border-color: color-mix(in srgb, var(--gitpulse-accent) 26%, var(--gitpulse-border));
  }
}

.tree-group-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-width: 0;
  min-height: 2.85rem;
  padding: 0.6rem 1rem 0.6rem 0.75rem;
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 55%, transparent);
}

.tree-depth-spacer {
  display: block;
  flex: 0 0 auto;
}

.group-folder-icon {
  display: grid;
  width: 1.6rem;
  height: 1.6rem;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 7px;
  color: var(--gitpulse-warning);
  background: var(--gitpulse-warning-soft);
}

.view-glyph {
  display: grid;
  width: 1.5rem;
  height: 1.5rem;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 6px;
  color: var(--gitpulse-accent);
  background: var(--gitpulse-accent-soft);
}

.tree-icon {
  width: 1.65rem;
  height: 1.65rem;
  padding: 0;
}

.tree-icon svg {
  transition: transform 0.2s cubic-bezier(0.2, 0, 0, 1);
}

.tree-icon svg.is-collapsed {
  transform: rotate(-90deg);
}

.tree-group-main,
.tree-tab-main {
  min-width: 0;
  flex: 1 1 0;
}

.tree-group-actions,
.tree-tab-actions {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  justify-content: flex-end;
  gap: 0.2rem;
  max-width: max-content;
  margin-left: auto;
}

.tree-group-actions {
  padding-right: 0.1rem;
}

.group-view-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  background: var(--gitpulse-accent-soft);
  color: var(--gitpulse-accent);
  font-size: 0.68rem;
  font-weight: 700;
  white-space: nowrap;
}

.tree-tab-actions {
  min-width: 1.65rem;
}

.tree-name-input {
  height: 1.85rem;
  border-color: transparent;
  border-bottom: 1px dashed transparent;
  background: transparent;
  font-weight: 700;
}

@include hover-only {
  .tree-name-input:hover:not(:disabled) {
    border-bottom-color: color-mix(in srgb, var(--gitpulse-accent) 46%, transparent);
  }
}

.tree-name-input:focus {
  border-color: var(--gitpulse-accent);
  background: var(--gitpulse-surface);
}

.tree-delete,
.tree-action-button {
  width: 1.65rem;
  height: 1.65rem;
  flex: 0 0 1.65rem;
  padding: 0;
}

.tree-delete {
  color: var(--gitpulse-danger);
}

.tree-add {
  width: 1.65rem;
  height: 1.65rem;
  padding: 0;
  color: var(--gitpulse-accent);
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 0.14s ease,
    background 0.15s ease,
    transform 0.15s ease;
}

@include hover-only {
  .tree-group-row:hover .tree-add {
    opacity: 1;
    pointer-events: auto;
  }
}

// A reveal is a keyboard affordance rather than a tint: a reader tabbing into the
// row must still find the control on a device that has no pointer to hover with.
.tree-group-row:focus-within .tree-add {
  opacity: 1;
  pointer-events: auto;
}

.tree-add:focus-visible {
  background: var(--gitpulse-accent-soft);
  transform: translateY(-1px);
}

@include hover-only {
  .tree-add:hover {
    background: var(--gitpulse-accent-soft);
    transform: translateY(-1px);
  }
}

.tree-add.tree-add-view {
  color: var(--gitpulse-success);
}

.tree-add.tree-add-view:focus-visible {
  background: var(--gitpulse-success-soft);
}

@include hover-only {
  .tree-add.tree-add-view:hover {
    background: var(--gitpulse-success-soft);
  }
}

.inline-child-creator,
.inline-delete-confirm {
  display: grid;
  gap: 0.45rem;
  padding: 0.55rem 0.65rem 0.65rem;
  margin: 0.6rem 0.7rem 0.55rem;
  border: 1px dashed color-mix(in srgb, var(--gitpulse-accent) 30%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--gitpulse-accent) 8%, transparent);
}

.inline-delete-confirm {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-color: color-mix(in srgb, var(--gitpulse-danger) 30%, transparent);
  color: var(--gitpulse-danger);
  background: var(--gitpulse-danger-soft);
  font-size: 0.76rem;
  font-weight: 650;
}

.inline-delete-confirm__actions {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 0.35rem;
}

.inline-child-creator__label {
  color: var(--gitpulse-accent);
  font-size: 0.72rem;
  font-weight: 750;
}

.inline-child-creator__controls {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.inline-child-creator__input {
  flex: 1 1 12rem;
}

.tree-tabs {
  min-width: 0;
  padding: 0.55rem 1rem 0.7rem 0.7rem;
  margin-right: 0.7rem;
  border-top: 1px solid color-mix(in srgb, var(--gitpulse-border) 60%, transparent);
}

.tree-tab-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.55rem;
  min-width: 0;
  min-height: 2.5rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--gitpulse-surface);
  cursor: pointer;
  transition:
    border-color 0.15s ease,
    background 0.15s ease,
    box-shadow 0.15s ease;
}

.tree-tab-row:focus-visible {
  border-color: color-mix(in srgb, var(--gitpulse-accent) 24%, transparent);
  background: var(--gitpulse-accent-soft);
}

@include hover-only {
  .tree-tab-row:hover {
    border-color: color-mix(in srgb, var(--gitpulse-accent) 24%, transparent);
    background: var(--gitpulse-accent-soft);
  }
}

.tree-tab-row.is-selected {
  border-color: var(--gitpulse-accent);
  background: var(--gitpulse-accent-soft);
  box-shadow: inset 3px 0 0 var(--gitpulse-accent);
}

.tree-tab-main span,
.tab-subtitle-button {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-tab-main > span {
  font-weight: 650;
}

.tab-subtitle-button {
  width: 100%;
  padding: 0;
  border: 0;
  color: var(--gitpulse-text-muted);
  background: transparent;
  font-size: 0.78rem;
  text-align: left;
  cursor: text;
}

.tab-subtitle-button:focus-visible {
  color: var(--gitpulse-accent);
  outline: none;
  text-decoration: underline;
  text-underline-offset: 2px;
}

@include hover-only {
  .tab-subtitle-button:hover {
    color: var(--gitpulse-accent);
    outline: none;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}

.tab-subtitle-button.is-placeholder {
  color: var(--gitpulse-text-subtle);
  font-style: italic;
}

.tab-subtitle-input {
  height: 1.75rem;
  padding-inline: 0.45rem;
}

.tab-delete-confirm {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 0.2rem;
  color: var(--gitpulse-danger);
  font-size: 0.72rem;
  font-weight: 700;
  white-space: nowrap;
}

.empty-drop-zone {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  width: 100%;
  padding: 0.65rem;
  border: 1px dashed var(--gitpulse-border-strong);
  border-radius: 8px;
  color: var(--gitpulse-text-muted);
  background: transparent;
  font-size: 0.8rem;
  cursor: pointer;
  transition:
    color 0.15s ease,
    border-color 0.15s ease,
    background 0.15s ease;
}

@include hover-only {
  .empty-drop-zone:hover {
    border-color: color-mix(in srgb, var(--gitpulse-success) 50%, transparent);
    color: var(--gitpulse-success);
    background: var(--gitpulse-success-soft);
  }
}

/* ----------------------------- Group creator tile -------------------------- */

.group-creator-tile {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.65rem 0.8rem;
  border: 1px dashed var(--gitpulse-border-strong);
  border-radius: 10px;
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 50%, transparent);
  transition:
    border-color 0.15s ease,
    background 0.15s ease;
}

@include hover-only {
  .group-creator-tile:focus-within {
    border-color: color-mix(in srgb, var(--gitpulse-accent) 50%, transparent);
    background: var(--gitpulse-surface);
  }
}

.group-creator-tile__icon {
  display: grid;
  width: 1.9rem;
  height: 1.9rem;
  flex: 0 0 auto;
  place-items: center;
  border-radius: 8px;
  color: var(--gitpulse-warning);
  background: var(--gitpulse-warning-soft);
}

.group-creator-tile__input {
  flex: 1 1 12rem;
}

.group-create-button {
  flex: 0 0 auto;
  gap: 0.45rem;
  font-weight: 700;
}

/* ------------------------------- Drag-and-drop ----------------------------- */

.drag-handle {
  flex: 0 0 auto;
  padding: 0 0.15rem;
  cursor: grab;
  color: var(--gitpulse-text-subtle);
  opacity: 0;
  transition: opacity 0.15s ease;
}

@include hover-only {
  .tree-group-row:hover .drag-handle,
  .tree-tab-row:hover .drag-handle {
    opacity: 1;
  }
}

// The keyboard's reveal, kept outside the gate for the same reason as `.tree-add`.
.tree-group-row:focus-within .drag-handle,
.tree-tab-row:focus-within .drag-handle {
  opacity: 1;
}

.drag-handle:active {
  cursor: grabbing;
}

// SortableJS stamps these classes on the dragged row after Vue has rendered it.
:deep(.sortable-ghost) {
  opacity: 0.4;
  background: var(--gitpulse-accent-soft);
}

:deep(.sortable-chosen) {
  opacity: 0.85;
  box-shadow: var(--gitpulse-shadow-card-hover);
}

:deep(.sortable-drag) {
  opacity: 0.9;
}

@media (max-width: 820px) {
  .tree-tabs {
    margin-left: 0.85rem !important;
    padding-left: 0.7rem;
  }
}

/* -------------------------------- Dark mode -------------------------------- */

html.dark .builtin-pill {
  background: var(--gitpulse-surface-muted);
}

html.dark .tree-group {
  background: var(--gitpulse-surface-raised);
}

html.dark .tree-group-row {
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 70%, transparent);
}

html.dark .tree-tab-row,
html.dark .inline-child-creator {
  background: var(--gitpulse-surface);
}

html.dark .group-creator-tile {
  background: color-mix(in srgb, var(--gitpulse-surface-muted) 65%, transparent);
}

@include hover-only {
  html.dark .group-creator-tile:focus-within {
    background: var(--gitpulse-surface-raised);
  }
}

html.dark .tab-subtitle-button {
  color: var(--gitpulse-text-subtle);
}

html.dark .library-empty,
html.dark .empty-drop-zone {
  color: var(--gitpulse-text-subtle);
}
</style>
