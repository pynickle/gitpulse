<script setup lang="ts">
import { ArrowLeftIcon, FileIcon, FolderIcon } from '@lucide/vue';
import { computed } from 'vue';

import ScrollArea from '~/components/ui/ScrollArea.vue';
import type { RepoContentItem } from '~/composables/useRepoFiles';

const { items, currentPath } = defineProps<{
  items: RepoContentItem[];
  currentPath: string;
}>();

const emit = defineEmits<{
  navigate: [path: string, view: 'blob' | 'tree'];
}>();

const { t } = useI18n();

const sortedItems = computed(() => {
  const directories = items
    .filter((item) => item.type === 'dir')
    .sort((left, right) => left.name.localeCompare(right.name));
  const files = items
    .filter((item) => item.type === 'file')
    .sort((left, right) => left.name.localeCompare(right.name));

  return [...directories, ...files];
});

const navigateUp = () => {
  const segments = currentPath.split('/').filter(Boolean);
  segments.pop();
  emit('navigate', segments.join('/'), 'tree');
};

const navigateToItem = (item: RepoContentItem) => {
  emit('navigate', item.path, item.type === 'dir' ? 'tree' : 'blob');
};
</script>

<template>
  <ScrollArea v-if="sortedItems.length" class="repo-file-view__file-list">
    <div class="repo-file-view__file-list-header">
      <span class="repo-file-view__file-list-col--name">
        {{ t('repoFileView.name') }}
      </span>
      <span class="repo-file-view__file-list-col--size">
        {{ t('repoFileView.size') }}
      </span>
    </div>

    <button
      v-if="currentPath"
      type="button"
      class="repo-file-view__file-item repo-file-view__file-item--parent"
      @click="navigateUp"
    >
      <ArrowLeftIcon :size="14" class="repo-file-view__file-icon" aria-hidden="true" />
      <span class="repo-file-view__file-name">..</span>
      <span class="repo-file-view__file-size">{{ t('repoFileView.backToParent') }}</span>
    </button>

    <button
      v-for="item in sortedItems"
      :key="item.path"
      type="button"
      :class="[
        'repo-file-view__file-item',
        { 'repo-file-view__file-item--dir': item.type === 'dir' },
      ]"
      @click="navigateToItem(item)"
    >
      <FolderIcon
        v-if="item.type === 'dir'"
        :size="14"
        class="repo-file-view__file-icon repo-file-view__file-icon--dir"
        aria-hidden="true"
      />
      <FileIcon
        v-else
        :size="14"
        class="repo-file-view__file-icon repo-file-view__file-icon--file"
        aria-hidden="true"
      />
      <span class="repo-file-view__file-name">{{ item.name }}</span>
      <span class="repo-file-view__file-size">
        {{ item.type === 'file' ? formatRepoFileSize(item.size) : '' }}
      </span>
    </button>
  </ScrollArea>

  <div v-else class="repo-file-view__empty">
    <p>{{ t('repoFileView.emptyDirectory') }}</p>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-file-view__file-list {
  flex: 1;
}

.repo-file-view__empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--gitpulse-text-muted);
  font-size: 0.85rem;
}

.repo-file-view__file-list-header {
  display: flex;
  align-items: center;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--gitpulse-border);
  background: var(--gitpulse-surface-muted);
  color: var(--gitpulse-text-muted);
  font-size: 0.72rem;
  font-weight: 700;
}

.repo-file-view__file-list-col--name {
  flex: 1;
  min-width: 0;
}

.repo-file-view__file-list-col--size {
  width: 6rem;
  text-align: right;
  flex: none;
}

.repo-file-view__file-item {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 0;
  border-bottom: 1px solid var(--gitpulse-border);
  background: transparent;
  color: var(--gitpulse-text-strong);
  font-size: 0.82rem;
  text-align: left;
  cursor: pointer;
  transition: background 0.1s ease;

  &:last-child {
    border-bottom: 0;
  }

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
    }
  }
}

.repo-file-view__file-item--parent {
  color: var(--gitpulse-text-muted);
  font-weight: 600;
}

.repo-file-view__file-icon {
  flex-shrink: 0;
}

.repo-file-view__file-icon--dir {
  color: var(--gitpulse-accent);
}

.repo-file-view__file-icon--file {
  color: var(--gitpulse-text-muted);
}

.repo-file-view__file-name {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  flex: 1;
  min-width: 0;
  color: var(--gitpulse-text-strong);
  font-size: 0.82rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.repo-file-view__file-size {
  width: 6rem;
  text-align: right;
  flex: none;
  color: var(--gitpulse-text-muted);
  font-size: 0.72rem;
}
</style>
