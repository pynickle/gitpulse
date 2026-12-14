<script setup lang="ts">
import { ArrowLeftIcon, FileIcon, FolderIcon, HouseIcon, LoaderCircleIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import type { LocationQueryRaw } from 'vue-router';

import FloatingRefreshButton from '~/components/dashboard/FloatingRefreshButton.vue';
import BranchSelector from '~/components/dashboard/repo-files/BranchSelector.vue';
import RepoFileCodeViewer from '~/components/dashboard/repo-files/RepoFileCodeViewer.vue';
import RepoFileDirectoryListing from '~/components/dashboard/repo-files/RepoFileDirectoryListing.vue';
import RepoFileTreeSidebar from '~/components/dashboard/repo-files/RepoFileTreeSidebar.vue';
import PageErrorState from '~/components/ui/PageErrorState.vue';

import {
  createDashboardRepositoryTarget,
  type GitHubFileDashboardView,
} from '../../../utils/dashboardUrlTarget';

const { owner, repo } = defineProps<{
  owner: string;
  repo: string;
}>();

const { t } = useI18n();
const localePath = useLocalePath();
const apiFetch = useGitPulseApiFetch();
const router = useRouter();
const { opensGitHubLinks, openGitHubTarget } = useGitHubLinkRouting();
const { goBackToPreviousPage, goToDashboardHome, shouldShowHomeButton } = useNavigationRouting();

const {
  branches,
  currentBranch,
  defaultBranch,
  directoryContents,
  fileContent,
  currentPath,
  currentRefreshKey,
  currentFreshnessUrl,
  loading,
  error,
  navigateToBranch,
  navigateToPath,
  retry,
} = useRepoFiles();

interface FreshnessResponse {
  signature: string;
  pollIntervalMs?: number;
}

const sidebarCollapsed = ref(false);
const wordWrap = ref(false);
const copied = ref(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const markCopied = () => {
  copied.value = true;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copied.value = false;
  }, 2000);
};

const fetchContentFreshness = async () => {
  if (!currentFreshnessUrl.value) {
    return null;
  }

  return apiFetch<FreshnessResponse>(currentFreshnessUrl.value);
};

const refreshState = useRefreshableView({
  refresh: retry,
  checkFreshness: fetchContentFreshness,
  freshnessKey: currentRefreshKey,
  enabled: computed(() => Boolean(owner && repo)),
});
const {
  hasNewContent: refreshHasNewContent,
  refreshing: refreshRefreshing,
  checking: refreshChecking,
  refreshNow,
} = refreshState;

const canonicalBranch = computed(() => currentBranch.value || defaultBranch.value || undefined);
const currentBranchQueryValue = computed(() => {
  return canonicalBranch.value && canonicalBranch.value !== defaultBranch.value
    ? canonicalBranch.value
    : undefined;
});

const fileBytes = computed(() => decodeRepoFileBase64(fileContent.value?.content));
const isBinaryFile = computed(
  () => Boolean(fileContent.value) && isBinaryRepoFile(fileBytes.value)
);
const lineCount = computed(() => {
  if (!fileContent.value || isBinaryFile.value) return 0;
  const text = decodeRepoFileText(fileBytes.value);
  return text ? text.split('\n').length : 0;
});
const fileName = computed(() => {
  if (!currentPath.value) return '';
  const parts = currentPath.value.split('/');
  return parts[parts.length - 1] || '';
});
const itemCount = computed(() => directoryContents.value.length);

const goBack = async () => {
  await goBackToPreviousPage();
};

const goHome = async () => {
  await goToDashboardHome();
};

const openRepoOnGitHub = () => {
  if (!opensGitHubLinks.value) return false;

  openGitHubTarget(createDashboardRepositoryTarget(owner, repo, currentBranchQueryValue.value));
  return true;
};

const navigateToRepoDetail = async () => {
  if (openRepoOnGitHub()) return;

  const query: LocationQueryRaw = {
    tab: 'repos',
    repo: `${owner}/${repo}`,
    branch: currentBranchQueryValue.value,
  };
  await router.push({ path: localePath('/dashboard'), query });
};

const openFilePath = async (path: string, view: GitHubFileDashboardView) => {
  const destination = resolveRepoFileDestination({
    opensGitHubLinks: opensGitHubLinks.value,
    owner,
    repo,
    path,
    view,
    currentBranch: currentBranch.value,
    defaultBranch: defaultBranch.value,
  });

  if (destination.kind === 'gitpulse') {
    await navigateToPath(path, destination.branch);
  } else if (destination.kind === 'github') {
    openGitHubTarget(destination.target);
  }
};
</script>

<template>
  <section class="repo-file-view">
    <header class="repo-file-view__header">
      <div class="repo-file-view__identity">
        <div class="repo-file-view__nav-buttons">
          <button
            type="button"
            class="repo-file-view__nav-button"
            :aria-label="t('repoFileView.back')"
            :title="t('repoFileView.back')"
            @click="goBack"
          >
            <ArrowLeftIcon :size="16" aria-hidden="true" />
          </button>
          <button
            v-if="shouldShowHomeButton"
            type="button"
            class="repo-file-view__nav-button"
            :aria-label="t('repoFileView.home')"
            :title="t('repoFileView.home')"
            @click="goHome"
          >
            <HouseIcon :size="16" aria-hidden="true" />
          </button>
        </div>
        <FileIcon
          v-if="fileContent"
          :size="18"
          class="repo-file-view__header-icon"
          aria-hidden="true"
        />
        <FolderIcon v-else :size="18" class="repo-file-view__header-icon" aria-hidden="true" />
        <div class="repo-file-view__title-block">
          <button
            type="button"
            class="repo-file-view__detail-link"
            :aria-label="t('repoFileView.backToRepo')"
            :title="t('repoFileView.backToRepo')"
            @click="navigateToRepoDetail"
          >
            {{ owner }}/{{ repo }}
          </button>
          <h1 v-if="fileName" class="repo-file-view__title">{{ fileName }}</h1>
        </div>
      </div>

      <div class="repo-file-view__summary">
        <BranchSelector
          :branches="branches"
          :current-branch="currentBranch"
          :default-branch="defaultBranch"
          :loading="loading && branches.length === 0"
          @select="navigateToBranch"
        />
        <span v-if="fileContent && !loading" class="repo-file-view__summary-pill">
          {{ formatRepoFileSize(fileContent.size) }}
        </span>
        <span v-if="!isBinaryFile && lineCount > 0" class="repo-file-view__summary-pill">
          {{ t('repoFileView.lines', { count: lineCount }) }}
        </span>
        <span v-if="!fileContent && !loading" class="repo-file-view__summary-pill">
          {{ t('repoFileView.items', { count: itemCount }) }}
        </span>
      </div>
    </header>

    <div
      :class="[
        'repo-file-view__grid',
        { 'repo-file-view__grid--sidebar-collapsed': sidebarCollapsed },
      ]"
    >
      <RepoFileTreeSidebar
        :owner="owner"
        :repo="repo"
        :current-path="currentPath"
        :branch="canonicalBranch"
        :items="directoryContents"
        :has-file="Boolean(fileContent)"
        :loading="loading"
        @navigate="openFilePath"
        @update:collapsed="sidebarCollapsed = $event"
      />

      <div class="repo-file-view__content">
        <div v-if="loading" class="repo-file-view__loading">
          <LoaderCircleIcon :size="24" class="spin-animation" />
        </div>

        <PageErrorState
          v-else-if="error"
          :title="t('repoFileView.loadError')"
          :description="error"
          @retry="retry"
        />

        <RepoFileDirectoryListing
          v-else-if="!fileContent"
          :items="directoryContents"
          :current-path="currentPath"
          @navigate="openFilePath"
        />

        <RepoFileCodeViewer
          v-else-if="fileContent"
          :file="fileContent"
          :word-wrap="wordWrap"
          :copied="copied"
          @update:word-wrap="wordWrap = $event"
          @copy="markCopied"
        />
      </div>
    </div>

    <FloatingRefreshButton
      :has-new-content="refreshHasNewContent"
      :refreshing="refreshRefreshing"
      :checking="refreshChecking"
      :disabled="loading"
      :label="t('dashboard.actions.refresh')"
      @refresh="refreshNow"
    />
  </section>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-file-view {
  height: 100%;
  min-height: 0;
  background: var(--gitpulse-surface);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.repo-file-view__header {
  min-height: 3.25rem;
  padding: 0.45rem 0.75rem;
  border-bottom: 1px solid var(--gitpulse-border);
  background: var(--gitpulse-surface-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex: none;
}

.repo-file-view__identity,
.repo-file-view__summary {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.repo-file-view__header-icon {
  flex: none;
  color: var(--gitpulse-text-muted);
}

.repo-file-view__title-block {
  min-width: 0;
}

.repo-file-view__title {
  margin-bottom: 0;
  color: var(--gitpulse-text-strong);
  font-size: 0.9rem;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.repo-file-view__detail-link {
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--gitpulse-text-muted);
  display: block;
  overflow: hidden;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
  transition: color 0.1s ease;

  &:focus-visible {
    color: var(--gitpulse-info);
  }

  @include hover-only {
    &:hover {
      color: var(--gitpulse-info);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-info);
    outline-offset: 2px;
  }
}

.repo-file-view__summary {
  flex: none;
  justify-content: flex-end;
}

.repo-file-view__summary-pill {
  min-height: 1.65rem;
  padding: 0.18rem 0.5rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 999px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text-muted);
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.72rem;
  font-weight: 700;
}

.repo-file-view__nav-buttons {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  margin-right: 0.5rem;
  padding: 0.125rem;
  border-radius: 8px;
  background: var(--gitpulse-surface);
  border: 1px solid var(--gitpulse-border);
}

.repo-file-view__nav-button {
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
  flex-shrink: 0;
  transition:
    background 0.1s ease,
    color 0.1s ease;

  @include hover-only {
    &:hover {
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text-strong);
    }
  }
}

.repo-file-view__grid {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: var(--file-sidebar-width, 15.5rem) minmax(0, 1fr);
  transition: grid-template-columns 0.22s cubic-bezier(0.4, 0, 0.2, 1);
}

.repo-file-view__grid--sidebar-collapsed {
  --file-sidebar-width: 2.75rem;
}

.repo-file-view__grid > * {
  min-width: 0;
  min-height: 0;
}

.repo-file-view__content {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.repo-file-view__loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--gitpulse-text-muted);
}

@media (max-width: 900px) {
  .repo-file-view__grid {
    grid-template-columns: var(--file-sidebar-width, 12rem) minmax(0, 1fr);
  }
}
</style>
