<script setup lang="ts">
import {
  ChevronRightIcon,
  FileIcon,
  FolderIcon,
  LoaderCircleIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
} from '@lucide/vue';
import { computed, nextTick, onActivated, ref, watch } from 'vue';

import ScrollArea from '~/components/ui/ScrollArea.vue';
import type { RepoContentItem } from '~/composables/useRepoFiles';

interface FolderTreeNode {
  name: string;
  path: string;
  type: 'directory' | 'file';
  children: FolderTreeNode[];
  loaded: boolean;
  expanded: boolean;
  size?: number;
}

const { owner, repo, currentPath, branch, items, hasFile, loading } = defineProps<{
  owner: string;
  repo: string;
  currentPath: string;
  branch?: string;
  items: RepoContentItem[];
  hasFile: boolean;
  loading: boolean;
}>();

const emit = defineEmits<{
  navigate: [path: string, view: 'blob' | 'tree'];
  'update:collapsed': [collapsed: boolean];
}>();

const { t } = useI18n();
const apiFetch = useGitPulseApiFetch();

const treeNodes = ref<FolderTreeNode[]>([]);
const collapsedDirectories = ref(new Set<string>());
const sidebarCollapsed = ref(false);
const treeLoading = ref(false);
const treeScrollElement = ref<HTMLElement | null>(null);
const treeRequestId = ref(0);

const treeScrollPositions = useState<Record<string, number>>(
  'repo-file-tree-scroll-positions',
  () => ({})
);

const treeScrollKey = computed(() => ['repo-tree', owner, repo, branch || 'default'].join(':'));

const setSidebarCollapsed = (collapsed: boolean) => {
  sidebarCollapsed.value = collapsed;
  emit('update:collapsed', collapsed);
};

const saveTreeScrollPosition = () => {
  treeScrollPositions.value = {
    ...treeScrollPositions.value,
    [treeScrollKey.value]: treeScrollElement.value?.scrollTop ?? 0,
  };
};

const restoreTreeScrollPosition = async () => {
  await nextTick();
  const element = treeScrollElement.value;
  if (!element) return;

  element.scrollTop = treeScrollPositions.value[treeScrollKey.value] ?? element.scrollTop;
};

watch(treeScrollElement, (element) => {
  if (element) void restoreTreeScrollPosition();
});

const buildTreeFromItems = (contents: RepoContentItem[]): FolderTreeNode[] => {
  const nodes: FolderTreeNode[] = [];

  for (const item of contents) {
    const isDir = item.type === 'dir';
    nodes.push({
      name: item.name,
      path: item.path,
      type: isDir ? 'directory' : 'file',
      children: [],
      loaded: !isDir,
      expanded: false,
      size: isDir ? undefined : item.size,
    });
  }

  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return nodes;
};

const applyNodeChildren = (node: FolderTreeNode, contents: RepoContentItem[]) => {
  const children = buildTreeFromItems(contents);
  node.children = children;
  collapsedDirectories.value = new Set([
    ...collapsedDirectories.value,
    ...children.filter((child) => child.type === 'directory').map((child) => child.path),
  ]);
  node.loaded = true;
};

const seedNodeFromCurrentDirectory = (node: FolderTreeNode) => {
  if (node.path !== currentPath || hasFile) {
    return false;
  }

  if (loading) {
    return true;
  }

  applyNodeChildren(node, items);
  return true;
};

const loadTreeChildren = async (node: FolderTreeNode) => {
  if (node.loaded) return;
  if (seedNodeFromCurrentDirectory(node)) return;

  try {
    const encodedPath = node.path.split('/').map(encodeURIComponent).join('/');
    const refQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';
    const response = await apiFetch<RepoContentItem[]>(
      `/api/repos/${owner}/${repo}/contents/${encodedPath}${refQuery}`
    );

    if (Array.isArray(response)) {
      applyNodeChildren(node, response);
    }
  } catch {
    node.loaded = true;
  }
};

const revealCurrentPath = async () => {
  if (!currentPath) return;

  const parts = currentPath.split('/').filter(Boolean);
  let currentNodes = treeNodes.value;

  for (let index = 0; index < parts.length; index += 1) {
    const partPath = parts.slice(0, index + 1).join('/');
    const node = currentNodes.find((candidate) => candidate.path === partPath);

    if (!node || node.type !== 'directory') break;

    if (!node.loaded) {
      await loadTreeChildren(node);
    }

    if (!node.loaded) {
      return;
    }

    if (collapsedDirectories.value.has(partPath)) {
      const nextCollapsed = new Set(collapsedDirectories.value);
      nextCollapsed.delete(partPath);
      collapsedDirectories.value = nextCollapsed;
    }

    node.expanded = true;
    currentNodes = node.children;
  }
};

const applyRootTreeItems = async (contents: RepoContentItem[]) => {
  const nodes = buildTreeFromItems(contents);
  treeNodes.value = nodes;
  collapsedDirectories.value = new Set(
    nodes.filter((node) => node.type === 'directory').map((node) => node.path)
  );
  await revealCurrentPath();
  await restoreTreeScrollPosition();
};

const seedRootTreeFromCurrentDirectory = async () => {
  if (currentPath || hasFile || !branch) {
    return false;
  }

  if (loading) {
    treeLoading.value = true;
    return true;
  }

  await applyRootTreeItems(items);
  treeLoading.value = false;
  return true;
};

const loadRootTree = async () => {
  const requestId = treeRequestId.value + 1;
  treeRequestId.value = requestId;
  treeLoading.value = true;

  if (!branch) {
    treeLoading.value = false;
    return;
  }

  if (await seedRootTreeFromCurrentDirectory()) {
    return;
  }

  try {
    const refQuery = branch ? `?ref=${encodeURIComponent(branch)}` : '';
    const response = await apiFetch<RepoContentItem[]>(
      `/api/repos/${owner}/${repo}/contents${refQuery}`
    );

    if (requestId !== treeRequestId.value) return;

    if (Array.isArray(response)) {
      await applyRootTreeItems(response);
    }
  } catch {
    if (requestId === treeRequestId.value) {
      treeNodes.value = [];
    }
  } finally {
    if (requestId === treeRequestId.value) {
      treeLoading.value = false;
      await restoreTreeScrollPosition();
    }
  }
};

const findNodeByPath = (nodes: FolderTreeNode[], path: string): FolderTreeNode | null => {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children.length > 0) {
      const found = findNodeByPath(node.children, path);
      if (found) return found;
    }
  }
  return null;
};

const expandDirectoryChain = async (node: FolderTreeNode) => {
  let currentNode: FolderTreeNode | undefined = node;

  while (currentNode?.type === 'directory') {
    const nextCollapsed = new Set(collapsedDirectories.value);
    nextCollapsed.delete(currentNode.path);
    collapsedDirectories.value = nextCollapsed;

    if (!currentNode.loaded) {
      await loadTreeChildren(currentNode);
    }

    if (!isSingleChildDirectoryChain(currentNode)) {
      return;
    }

    currentNode = currentNode.children[0];
  }
};

const toggleDirectory = async (path: string) => {
  const nextCollapsed = new Set(collapsedDirectories.value);
  const shouldExpand = nextCollapsed.has(path);

  if (shouldExpand) {
    nextCollapsed.delete(path);
  } else {
    nextCollapsed.add(path);
  }

  collapsedDirectories.value = nextCollapsed;

  const node = findNodeByPath(treeNodes.value, path);
  if (node && node.type === 'directory' && shouldExpand) {
    await expandDirectoryChain(node);
  }
};

const visibleTreeRows = computed(() =>
  compactRepoFileTreeRows(treeNodes.value, (path) => collapsedDirectories.value.has(path))
);

const countFiles = (node: FolderTreeNode): number =>
  node.type === 'file' ? 1 : node.children.reduce((total, child) => total + countFiles(child), 0);

const isCurrentPath = (path: string) => currentPath === path;

watch(
  () => currentPath,
  async () => {
    await revealCurrentPath();
    await restoreTreeScrollPosition();
  }
);

watch(
  treeScrollKey,
  async () => {
    treeNodes.value = [];
    collapsedDirectories.value = new Set();
    await loadRootTree();
  },
  { immediate: true }
);

watch(
  () => [currentPath, branch, loading, items, hasFile] as const,
  async () => {
    if (await seedRootTreeFromCurrentDirectory()) {
      return;
    }

    if (!loading && currentPath && treeNodes.value.length === 0 && !treeLoading.value && branch) {
      await loadRootTree();
      return;
    }

    if (!loading) {
      await revealCurrentPath();
      await restoreTreeScrollPosition();
    }
  }
);

onActivated(() => {
  void restoreTreeScrollPosition();
});
</script>

<template>
  <aside
    :class="['repo-file-view__sidebar', { 'repo-file-view__sidebar--collapsed': sidebarCollapsed }]"
  >
    <button
      v-if="sidebarCollapsed"
      type="button"
      class="repo-file-view__collapsed-handle"
      :aria-label="t('repoFileView.expandSidebar')"
      :title="t('repoFileView.expandSidebar')"
      @click="setSidebarCollapsed(false)"
    >
      <PanelLeftOpenIcon :size="16" aria-hidden="true" />
    </button>

    <template v-else>
      <div class="repo-file-view__sidebar-header">
        <h2 class="repo-file-view__sidebar-title">{{ t('repoFileView.fileTree') }}</h2>
        <button
          type="button"
          class="repo-file-view__collapse-button"
          :aria-label="t('repoFileView.collapseSidebar')"
          :title="t('repoFileView.collapseSidebar')"
          @click="setSidebarCollapsed(true)"
        >
          <PanelLeftCloseIcon :size="14" aria-hidden="true" />
        </button>
      </div>

      <div v-if="treeLoading" class="repo-file-view__tree-loading">
        <LoaderCircleIcon :size="16" class="spin-animation" />
        <span>{{ t('repoFileView.loadingTree') }}</span>
      </div>

      <ScrollArea
        v-else
        class="repo-file-view__tree"
        @scroll-element="treeScrollElement = $event"
        @scroll="saveTreeScrollPosition"
      >
        <button
          type="button"
          :class="[
            'repo-file-view__tree-root',
            { 'repo-file-view__tree-root--active': !currentPath },
          ]"
          @click="emit('navigate', '', 'tree')"
        >
          <FolderIcon :size="14" aria-hidden="true" />
          <span class="repo-file-view__tree-label">{{ t('repoFileView.root') }}</span>
        </button>

        <template v-for="row in visibleTreeRows" :key="row.node.path">
          <div v-if="row.node.type === 'directory'" class="repo-file-view__tree-group">
            <button
              type="button"
              :class="[
                'repo-file-view__tree-directory',
                { 'repo-file-view__tree-directory--active': isCurrentPath(row.node.path) },
              ]"
              :style="{ paddingLeft: `${0.45 + row.depth * 0.9}rem` }"
              :aria-expanded="!collapsedDirectories.has(row.collapsePath)"
              :aria-label="
                collapsedDirectories.has(row.collapsePath)
                  ? t('repoFileView.expandDirectory', { name: row.label })
                  : t('repoFileView.collapseDirectory', { name: row.label })
              "
              :title="row.label"
              @click="emit('navigate', row.node.path, 'tree')"
            >
              <ChevronRightIcon
                :size="14"
                :class="[
                  'repo-file-view__tree-chevron',
                  {
                    'repo-file-view__tree-chevron--expanded': !collapsedDirectories.has(
                      row.collapsePath
                    ),
                  },
                ]"
                aria-hidden="true"
                @click.stop="toggleDirectory(row.collapsePath)"
              />
              <FolderIcon :size="14" aria-hidden="true" />
              <span class="repo-file-view__tree-label">{{ row.label }}</span>
              <span v-if="row.node.children.length" class="repo-file-view__tree-count">
                {{ countFiles(row.node) }}
              </span>
            </button>
          </div>

          <button
            v-else
            type="button"
            :class="[
              'repo-file-view__tree-file',
              { 'repo-file-view__tree-file--active': isCurrentPath(row.node.path) },
            ]"
            :style="{ paddingLeft: `${1.2 + row.depth * 0.9}rem` }"
            @click="emit('navigate', row.node.path, 'blob')"
          >
            <FileIcon :size="14" aria-hidden="true" />
            <span class="repo-file-view__tree-label">{{ row.node.name }}</span>
          </button>
        </template>
      </ScrollArea>
    </template>
  </aside>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-file-view__sidebar {
  height: 100%;
  border-right: 1px solid var(--gitpulse-border);
  background: var(--gitpulse-surface-muted);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.repo-file-view__sidebar--collapsed {
  background: var(--gitpulse-surface);
}

.repo-file-view__collapsed-handle {
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--gitpulse-text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

@include hover-only {
  .repo-file-view__collapsed-handle:hover {
    background: var(--gitpulse-info-soft);
    color: var(--gitpulse-info);
  }
}

.repo-file-view__sidebar-header {
  min-height: 2.5rem;
  padding: 0.45rem 0.6rem;
  border-bottom: 1px solid var(--gitpulse-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.repo-file-view__sidebar-title {
  margin: 0;
  color: var(--gitpulse-text-strong);
  font-size: 0.82rem;
  font-weight: 700;
}

.repo-file-view__collapse-button {
  width: 1.75rem;
  height: 1.75rem;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

@include hover-only {
  .repo-file-view__collapse-button:hover {
    background: var(--gitpulse-surface-hover);
    color: var(--gitpulse-text-strong);
  }
}

.repo-file-view__tree-loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.75rem;
}

.repo-file-view__tree {
  flex: 1;
  padding: 0.35rem;
}

.repo-file-view__tree-root {
  width: 100%;
  min-height: 2rem;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--gitpulse-text-strong);
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0 0.45rem;
  text-align: left;
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 600;
}

.repo-file-view__tree-root--active {
  background: var(--gitpulse-info-soft);
}

@include hover-only {
  .repo-file-view__tree-root:hover {
    background: var(--gitpulse-info-soft);
  }
}

.repo-file-view__tree-directory,
.repo-file-view__tree-file {
  width: 100%;
  min-height: 2rem;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--gitpulse-text-strong);
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0 0.45rem;
  text-align: left;
  cursor: pointer;
}

.repo-file-view__tree-file {
  min-height: 2.15rem;
  margin-top: 0.08rem;
  border-left: 3px solid transparent;
}

.repo-file-view__tree-group + .repo-file-view__tree-group,
.repo-file-view__tree-file + .repo-file-view__tree-group {
  margin-top: 0.15rem;
}

.repo-file-view__tree-chevron {
  transition: transform 0.15s ease;
  flex-shrink: 0;
  cursor: pointer;
}

.repo-file-view__tree-directory--active,
.repo-file-view__tree-file--active {
  background: var(--gitpulse-info-soft);
}

@include hover-only {
  .repo-file-view__tree-directory:hover,
  .repo-file-view__tree-file:hover {
    background: var(--gitpulse-info-soft);
  }
}

.repo-file-view__tree-directory--active {
  border-left: 3px solid var(--gitpulse-info);
  font-weight: 700;
}

.repo-file-view__tree-file--active {
  border-left-color: var(--gitpulse-info);
  font-weight: 700;
}

.repo-file-view__tree-chevron--expanded {
  transform: rotate(90deg);
}

.repo-file-view__tree-label {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.75rem;
}

.repo-file-view__tree-count {
  color: var(--gitpulse-text-muted);
  font-size: 0.68rem;
  font-weight: 700;
}
</style>
