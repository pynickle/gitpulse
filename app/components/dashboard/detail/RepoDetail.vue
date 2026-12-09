<script setup lang="ts">
import {
  BookmarkIcon,
  BookOpenIcon,
  CircleDotIcon,
  CircleMinusIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  GlobeIcon,
  LayoutGridIcon,
  LoaderCircleIcon,
  MilestoneIcon,
  TagIcon,
} from '@lucide/vue';
import { computed, ref, watch, type Component } from 'vue';
import type { LocationQueryRaw } from 'vue-router';

import type { RepositoryDetailPayload } from '#shared/types/repos';
import DashboardPagination from '~/components/dashboard/DashboardPagination.vue';
import DetailSidebarColumn from '~/components/dashboard/detail/DetailSidebarColumn.vue';
import RepoCommitList from '~/components/dashboard/detail/RepoCommitList.vue';
import RepoContributorsCard from '~/components/dashboard/detail/RepoContributorsCard.vue';
import RepoDetailHeader from '~/components/dashboard/detail/RepoDetailHeader.vue';
import RepoIssuePrList from '~/components/dashboard/detail/RepoIssuePrList.vue';
import RepoIssuePrSearchBar from '~/components/dashboard/detail/RepoIssuePrSearchBar.vue';
import RepoLanguagesCard from '~/components/dashboard/detail/RepoLanguagesCard.vue';
import RepoLatestCommitBar from '~/components/dashboard/detail/RepoLatestCommitBar.vue';
import RepoPanelNav, { type RepoPanelNavTab } from '~/components/dashboard/detail/RepoPanelNav.vue';
import RepoStatsCard from '~/components/dashboard/detail/RepoStatsCard.vue';
import SubIssuePickerModal from '~/components/dashboard/issue/SubIssuePickerModal.vue';
import LinkedPullRequestPickerModal from '~/components/dashboard/LinkedPullRequestPickerModal.vue';
import BranchSelector from '~/components/dashboard/repo-files/BranchSelector.vue';
import RepoFileTree from '~/components/dashboard/repo-files/RepoFileTree.vue';
import GitHubIcon from '~/components/ui/GitHubIcon.vue';
import MarkdownRenderer from '~/components/ui/MarkdownRenderer.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import { useDetailOverlayChrome } from '~/composables/useDetailOverlayChrome';
import { useRepoDetailSession, type RepoDetailPanel } from '~/composables/useRepoDetailSession';
import type { DashboardIssuePrEntity } from '~/utils/dashboardIssuePrCard';
import { createDashboardFileTarget } from '~/utils/dashboardUrlTarget';
import type { RepoIssuePrState } from '~/utils/repoIssuePrSearchQuery';

interface RepoStateFilterOption {
  value: RepoIssuePrState;
  label: string;
  icon: Component;
  color: string;
}

const { repository, owner, repo } = defineProps<{
  repository: RepositoryDetailPayload;
  owner: string;
  repo: string;
  detailSidebarHidden?: boolean;
}>();

const emit = defineEmits<{
  (e: 'open-issue', item: DashboardIssuePrEntity): void;
  (e: 'open-pull-request', item: DashboardIssuePrEntity): void;
  (e: 'switch-pull-request', owner: string, repo: string, pullNumber: number): void;
  (
    e: 'switch-issue',
    owner: string,
    repo: string,
    issueNumber: number,
    openInOverlay: boolean
  ): void;
}>();

type RepoDetailIcon = Component;

const { locale, t } = useI18n();
const localePath = useLocalePath();
const { opensGitHubLinks, getGitHubTargetUrl } = useGitHubLinkRouting();
const detailOverlayChrome = useDetailOverlayChrome();

const {
  activePanel,
  listState,
  listSort,
  listQuery,
  listStateOverridden,
  listSortOverridden,
  listKind,
  selectPanel,
  selectListState,
  selectListSort,
  submitListQuery,
  clearListQuery,
  repoDefaultBranch,
  repoCurrentBranch,
  canonicalBranch,
  currentBranchQueryValue,
  branches,
  directoryContents,
  loadingFiles,
  filesError,
  navigateToBranch,
  listItems,
  listLoading,
  listError,
  listPagination,
  listShowPagination,
  listRefresh,
  goToListPage,
  commitItems,
  commitsLoading,
  commitsError,
  commitsPagination,
  commitsShowPagination,
  commitsRefresh,
  goToCommitsPage,
  readmeContent,
  readmePath,
  loadingReadme,
  licenseInfo,
  loadingLicense,
  latestCommit,
  loadingLatestCommit,
  latestCommitError,
  refreshLatestCommit,
  languageBytes,
  loadingLanguages,
} = useRepoDetailSession({
  owner: () => owner,
  repo: () => repo,
  repository: () => repository,
});

interface AboutItem {
  label: string;
  value: string;
  href?: string;
  to?: string;
  icon: RepoDetailIcon;
}

/** All repo-detail copy lives in the locale files; this keeps template call sites terse. */
const copy = computed(() => ({
  branch: t('repoDetail.defaultBranch'),
  created: t('repoDetail.created'),
  homepage: t('repoDetail.homepage'),
  license: t('repoDetail.license'),
  milestones: t('repoDetail.milestones'),
  noDescription: t('repoDetail.noDescription'),
  readme: t('repoDetail.readme'),
  releases: t('repoDetail.releases'),
  updated: t('repoDetail.updated'),
  wiki: t('repoDetail.wiki'),
}));

const panelTabs = computed<RepoPanelNavTab<RepoDetailPanel>[]>(() => [
  {
    value: 'files',
    label: t('repoDetail.files'),
    icon: FileTextIcon,
  },
  {
    value: 'commits',
    label: t('repoDetail.commits'),
    icon: GitCommitHorizontalIcon,
  },
  {
    value: 'issues',
    label: t('repoDetail.issues'),
    icon: CircleDotIcon,
  },
  {
    value: 'pulls',
    label: t('repoDetail.pulls'),
    icon: GitPullRequestIcon,
  },
]);

const stateFilterOptions = computed<RepoStateFilterOption[]>(() => {
  const openOption: RepoStateFilterOption = {
    value: 'open',
    label: t('dashboard.filters.options.open'),
    icon: CircleDotIcon,
    color: 'var(--gitpulse-success)',
  };
  const closedOption: RepoStateFilterOption = {
    value: 'closed',
    label: t('dashboard.filters.options.closed'),
    icon: CircleMinusIcon,
    color: 'var(--gitpulse-danger)',
  };
  const allOption: RepoStateFilterOption = {
    value: 'all',
    label: t('dashboard.filters.options.all'),
    icon: LayoutGridIcon,
    color: 'var(--gitpulse-text-muted)',
  };

  if (listKind.value === 'pulls') {
    return [
      openOption,
      closedOption,
      {
        value: 'merged',
        label: t('dashboard.filters.options.merged'),
        icon: GitMergeIcon,
        color: 'var(--gitpulse-purple)',
      },
      allOption,
    ];
  }

  return [openOption, closedOption, allOption];
});

const hasActiveListSearch = computed(() => listQuery.value.trim().length > 0);

const listEmptyMessage = computed(() => {
  if (hasActiveListSearch.value) {
    return listKind.value === 'pulls'
      ? t('repoDetail.pullsSearchEmpty')
      : t('repoDetail.issuesSearchEmpty');
  }

  const state = listState.value;
  if (listKind.value === 'pulls') {
    if (state === 'closed') return t('repoDetail.pullsEmptyClosed');
    if (state === 'merged') return t('repoDetail.pullsEmptyMerged');
    if (state === 'all') return t('repoDetail.pullsEmptyAll');
    return t('repoDetail.pullsEmpty');
  }

  if (state === 'closed') return t('repoDetail.issuesEmptyClosed');
  if (state === 'all') return t('repoDetail.issuesEmptyAll');
  return t('repoDetail.issuesEmpty');
});

const handlePanelSelect = (value: string) => {
  const tab = panelTabs.value.find((item) => item.value === value);
  if (tab) void selectPanel(tab.value);
};

const viewAllCommits = () => {
  void selectPanel('commits');
};

const handleStateFilterTablistKeydown = (event: KeyboardEvent) => {
  handleRovingTablistKeydown(event, {
    itemCount: stateFilterOptions.value.length,
    activeIndex: listStateOverridden.value
      ? 0
      : stateFilterOptions.value.findIndex((option) => option.value === listState.value),
    onSelect: (index) => {
      const option = stateFilterOptions.value[index];
      if (option) void selectListState(option.value);
    },
  });
};

const handleIssuePrSelect = (item: DashboardIssuePrEntity) => {
  if (listKind.value === 'pulls') {
    emit('open-pull-request', item);
    return;
  }

  emit('open-issue', item);
};

const {
  pickerIssue: linkedPullRequestPickerIssue,
  isPickerVisible: isLinkedPullRequestPickerVisible,
  handleLinkedPullRequestCountClick,
  closePicker: closeLinkedPullRequestPicker,
  selectFromPicker: selectLinkedPullRequestFromPicker,
} = useLinkedPullRequestListNavigation((identity) => {
  emit('switch-pull-request', identity.owner, identity.repo, identity.number);
});
const {
  pickerIssue: subIssuePickerIssue,
  openPicker: openSubIssuePicker,
  closePicker: closeSubIssuePicker,
  selectFromPicker: selectSubIssueFromPicker,
} = useSubIssuePickerNavigation(({ owner, repo, number }) => {
  emit('switch-issue', owner, repo, number, true);
});

const localeCode = computed(() => locale.value);
const relativeTimeNow = useRelativeTimeNow();

const starCount = ref(repository.stargazers_count ?? 0);
const watchCount = ref(repository.subscribers_count ?? 0);
const languageColor = computed(() => getLanguageColor(repository.language));

watch(
  () => ({
    starCount: starCount.value,
    language: repository.language ?? null,
    languageColor: languageColor.value,
  }),
  (summary) => {
    if (!detailOverlayChrome) return;
    detailOverlayChrome.setRepoSummary(summary);
  },
  { immediate: true }
);

// SEO: dynamic title based on repository
usePageMeta(
  computed(() => repository?.name),
  {
    description: computed(() => repository?.description ?? ''),
  }
);

const buildRepoFileQuery = (path: string): LocationQueryRaw => ({
  repo: `${owner}/${repo}`,
  path,
  branch: currentBranchQueryValue.value,
});

const buildRepoFileTo = (path: string) => {
  return localePath({
    path: '/dashboard',
    query: buildRepoFileQuery(path),
  });
};

const buildRepoFileNavigation = (path: string) => {
  const target = createDashboardFileTarget(owner, repo, path, {
    branch: canonicalBranch.value,
  });

  if (opensGitHubLinks.value) {
    return {
      href: getGitHubTargetUrl(target),
    };
  }

  return {
    to: buildRepoFileTo(path),
  };
};

const aboutItems = computed(() => {
  const items: AboutItem[] = [];

  if (repository.homepage) {
    const url = repository.homepage.startsWith('http')
      ? repository.homepage
      : `https://${repository.homepage}`;
    items.push({
      label: copy.value.homepage,
      value: repository.homepage,
      href: url,
      icon: GlobeIcon,
    });
  }

  if (licenseInfo.value?.name && licenseInfo.value.path) {
    const licensePath = licenseInfo.value.path;
    items.push({
      label: copy.value.license,
      value: licenseInfo.value.name,
      icon: FileTextIcon,
      ...buildRepoFileNavigation(licensePath),
    });
  }

  items.push({
    label: copy.value.releases,
    value: t('releasesPage.viewReleases'),
    icon: TagIcon,
    to: localePath({
      path: '/dashboard/releases',
      query: { repo: `${owner}/${repo}` },
    }),
  });

  items.push({
    label: copy.value.milestones,
    value: t('milestonesPage.viewMilestones'),
    icon: MilestoneIcon,
    to: milestonesRoute.value ?? undefined,
  });

  // Only public wikis are readable: there is no wiki REST API, so the wiki
  // page scrapes the public wiki HTML and raw wiki host.
  if (repository.has_wiki && !repository.private) {
    items.push({
      label: copy.value.wiki,
      value: t('wikiPage.viewWiki'),
      icon: BookOpenIcon,
      to: localePath({
        path: '/dashboard/wiki',
        query: { repo: `${owner}/${repo}` },
      }),
    });
  }

  items.push({
    label: copy.value.branch,
    value: repository.default_branch || t('branchesPage.viewBranches'),
    icon: GitBranchIcon,
    to: localePath({
      path: '/dashboard/branches',
      query: { repo: `${owner}/${repo}` },
    }),
  });

  items.push({
    label: copy.value.created,
    value: formatDate(repository.created_at),
    icon: BookmarkIcon,
  });

  items.push({
    label: copy.value.updated,
    value: formatDate(repository.updated_at),
    icon: BookmarkIcon,
  });

  return items;
});

const milestonesRoute = computed(() => {
  if (!owner || !repo) return null;
  const resolved = resolveNavigationEntryRoute({
    type: 'milestones-list',
    data: { owner, repo },
  });
  return localePath({ path: resolved.path, query: resolved.query });
});

const formatDate = (value?: string | null) => {
  if (!value) return '-';
  return formatDurationFromNow(value, localeCode.value, relativeTimeNow.value);
};
</script>

<template>
  <div class="repo-detail-layout">
    <div class="detail-columns" :class="{ 'detail-columns--sidebar-hidden': detailSidebarHidden }">
      <div class="detail-main-column">
        <section class="repo-detail-header">
          <RepoDetailHeader
            v-model:star-count="starCount"
            v-model:watch-count="watchCount"
            :repository="repository"
            :owner="owner"
            :repo="repo"
          >
            <template #actions>
              <BranchSelector
                :branches="branches"
                :current-branch="repoCurrentBranch"
                :default-branch="repoDefaultBranch"
                :loading="loadingFiles"
                @select="navigateToBranch"
              />
            </template>
          </RepoDetailHeader>

          <div class="repo-about">
            <div class="repo-about__grid">
              <div v-for="item in aboutItems" :key="item.label" class="repo-about__item">
                <component :is="item.icon" :size="14" class="repo-about__item-icon" />
                <span class="repo-about__item-label">{{ item.label }}:</span>
                <NuxtLinkLocale
                  v-if="item.to"
                  :to="item.to"
                  class="repo-about__item-value repo-about__item-value--link"
                >
                  {{ item.value }}
                </NuxtLinkLocale>
                <a
                  v-else-if="item.href"
                  :href="item.href"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="repo-about__item-value repo-about__item-value--link"
                >
                  {{ item.value }}
                  <ExternalLinkIcon :size="10" />
                </a>
                <span v-else class="repo-about__item-value">{{ item.value }}</span>
              </div>
            </div>
          </div>

          <hr />

          <div class="repo-detail-section">
            <div class="repo-detail-section__chrome">
              <RepoPanelNav
                :tabs="panelTabs"
                :model-value="activePanel"
                :label="t('repoDetail.panelSwitch')"
                @update:model-value="handlePanelSelect"
              />

              <div class="repo-detail-subtoolbar">
                <RepoLatestCommitBar
                  v-if="activePanel === 'files'"
                  :commit="latestCommit"
                  :loading="loadingLatestCommit"
                  :error="latestCommitError"
                  :all-commits-in-app="!opensGitHubLinks"
                  @retry="refreshLatestCommit"
                  @view-all-commits="viewAllCommits"
                />

                <div v-else-if="activePanel === 'commits'" class="repo-detail-list-toolbar">
                  <div
                    v-if="repoCurrentBranch"
                    class="repo-detail-commits-branch"
                    :title="repoCurrentBranch"
                  >
                    <GitBranchIcon
                      :size="13"
                      class="repo-detail-commits-branch__icon"
                      aria-hidden="true"
                    />
                    <span class="repo-detail-commits-branch__name">{{ repoCurrentBranch }}</span>
                  </div>

                  <!-- Always reserve pagination height so loading ↔ ready does not jump. -->
                  <div
                    class="repo-detail-list-toolbar__pagination"
                    :class="{
                      'repo-detail-list-toolbar__pagination--hidden':
                        !commitsShowPagination && !commitsLoading,
                      'is-loading': commitsLoading,
                    }"
                    :aria-hidden="!commitsShowPagination && !commitsLoading"
                  >
                    <DashboardPagination
                      v-if="commitsShowPagination || commitsLoading"
                      :pagination="commitsPagination"
                      @change="goToCommitsPage"
                    />
                  </div>
                </div>

                <div v-else class="repo-detail-list-toolbar">
                  <ScrollArea
                    class="repo-detail-state-filters"
                    :class="{ 'repo-detail-state-filters--overridden': listStateOverridden }"
                    role="tablist"
                    :aria-label="t('repoDetail.stateFilter')"
                    @keydown="handleStateFilterTablistKeydown"
                    axis="x"
                    content-class="repo-detail-state-filters__flow"
                  >
                    <button
                      v-for="(option, optionIndex) in stateFilterOptions"
                      :key="option.value"
                      type="button"
                      role="tab"
                      class="repo-detail-state-filters__option"
                      :class="{
                        'is-active': !listStateOverridden && listState === option.value,
                      }"
                      :aria-selected="!listStateOverridden && listState === option.value"
                      :tabindex="
                        (!listStateOverridden ? listState === option.value : optionIndex === 0)
                          ? 0
                          : -1
                      "
                      :disabled="listLoading"
                      :style="
                        !listStateOverridden && listState === option.value
                          ? { '--state-color': option.color }
                          : undefined
                      "
                      @click="selectListState(option.value)"
                    >
                      <component
                        :is="option.icon"
                        :size="13"
                        class="repo-detail-state-filters__icon"
                      />
                      <span>{{ option.label }}</span>
                    </button>
                  </ScrollArea>

                  <!-- Always reserve pagination height so loading ↔ ready does not jump. -->
                  <div
                    class="repo-detail-list-toolbar__pagination"
                    :class="{
                      'repo-detail-list-toolbar__pagination--hidden':
                        !listShowPagination && !listLoading,
                      'is-loading': listLoading,
                    }"
                    :aria-hidden="!listShowPagination && !listLoading"
                  >
                    <DashboardPagination
                      v-if="listShowPagination || listLoading"
                      :pagination="listPagination"
                      @change="goToListPage"
                    />
                  </div>
                </div>
              </div>
            </div>

            <template v-if="activePanel === 'files'">
              <RepoFileTree
                :owner="owner"
                :repo="repo"
                :items="directoryContents"
                :loading="loadingFiles"
                :error="filesError"
                :current-branch="repoCurrentBranch"
                :default-branch="repoDefaultBranch"
              />

              <div class="repo-readme">
                <h2 class="repo-readme__title">
                  <BookmarkIcon :size="18" />
                  <span>{{ copy.readme }}</span>
                </h2>
                <div v-if="loadingReadme" class="repo-readme__loading">
                  <LoaderCircleIcon :size="20" class="spin-animation" />
                </div>
                <div v-else-if="readmeContent" class="repo-readme__content">
                  <MarkdownRenderer
                    :value="readmeContent"
                    :repo-owner="owner"
                    :repo-name="repo"
                    :base-path="readmePath ?? undefined"
                    :branch="repoCurrentBranch || undefined"
                  />
                </div>
                <div v-else class="repo-readme__empty">
                  {{ copy.noDescription }}
                </div>
              </div>
            </template>

            <RepoCommitList
              v-else-if="activePanel === 'commits'"
              :items="commitItems"
              :loading="commitsLoading"
              :error="commitsError"
              :empty-message="t('repoDetail.commitsEmpty')"
              @retry="commitsRefresh"
            />

            <template v-else>
              <RepoIssuePrSearchBar
                :kind="listKind"
                :query="listQuery"
                :sort="listSort"
                :sort-overridden="listSortOverridden"
                :loading="listLoading"
                :total-count="listPagination.totalCount"
                :milestones-to="milestonesRoute"
                @submit="submitListQuery"
                @clear="clearListQuery"
                @update:sort="selectListSort"
              />

              <RepoIssuePrList
                :kind="listKind"
                :items="listItems"
                :loading="listLoading"
                :error="listError"
                :empty-message="listEmptyMessage"
                :has-active-search="hasActiveListSearch"
                @select="handleIssuePrSelect"
                @retry="listRefresh"
                @clear-search="clearListQuery"
                @linked-pull-request-count-click="handleLinkedPullRequestCountClick"
                @sub-issues-open="openSubIssuePicker"
              />
            </template>
          </div>
        </section>
      </div>

      <DetailSidebarColumn :hidden="detailSidebarHidden">
        <ScrollArea class="sidebar-scroll" media="(min-width: 1025px)">
          <div class="repo-sidebar">
            <RepoStatsCard
              :star-count="starCount"
              :watch-count="watchCount"
              :forks-count="repository.forks_count ?? 0"
              :open-issues-count="repository.open_issues_count ?? 0"
            />

            <RepoLanguagesCard :language-bytes="languageBytes" :loading="loadingLanguages" />

            <RepoContributorsCard :owner="owner" :repo="repo" />

            <a
              v-if="repository.html_url"
              :href="repository.html_url"
              target="_blank"
              rel="noopener noreferrer"
              class="sidebar-github-link"
            >
              <GitHubIcon :size="14" aria-hidden="true" />
              <span>{{ t('detailActions.viewOnGithub') }}</span>
              <ExternalLinkIcon :size="12" aria-hidden="true" />
            </a>
          </div>
        </ScrollArea>
      </DetailSidebarColumn>
    </div>
  </div>

  <LinkedPullRequestPickerModal
    :is-visible="isLinkedPullRequestPickerVisible"
    :owner="linkedPullRequestPickerIssue?.owner ?? ''"
    :repo="linkedPullRequestPickerIssue?.repo ?? ''"
    :number="linkedPullRequestPickerIssue?.number ?? 1"
    @close="closeLinkedPullRequestPicker"
    @select="selectLinkedPullRequestFromPicker"
  />
  <SubIssuePickerModal
    v-if="subIssuePickerIssue"
    :issue="subIssuePickerIssue"
    @close="closeSubIssuePicker"
    @select="selectSubIssueFromPicker"
  />
</template>

<style scoped lang="scss">
@use '~/assets/scss/detail-sidebar-columns' as *;
@use '~/assets/scss/pointer' as *;
@use '~/assets/scss/sidebar-github-link' as *;

.repo-detail-layout {
  /* Page-level scroll lives on the parent detail pane so sticky chrome can pin
     under the overlay header, not under an inner column scroller. */
  min-height: 100%;
}

.repo-detail-layout :deep(.detail-columns) {
  align-items: flex-start;
  margin-bottom: 0;
}

@include detail-sidebar-columns('.repo-detail-layout');

.repo-detail-layout :deep(.detail-main-column) {
  min-width: 0;
  overflow: visible;
}

.repo-detail-layout :deep(.detail-sidebar-column) {
  /*
    Pin flush with the pane top and hold the gap under the header with padding
    instead of a sticky inset. A top inset only applies while the grid row is
    taller than this column: when the main column swaps to a short loading
    panel the row shrinks to the sidebar's own height, the inset is clamped and
    the sidebar rides 0.75rem higher until the panel's data lands.
  */
  --repo-detail-sidebar-extra-top-gap: 0.75rem;

  position: sticky;
  top: 0;
  /*
    Fit inside the page-scroll pane, not the full viewport:
    overlay header (~3.8rem) + pane top gap (0.75rem) + pane bottom padding (2rem) + buffer.
    The gap is padding now, so the cap grows by it and the visible scroll area
    keeps the size the old 7.25rem subtraction produced.
    Previous 100vh - 4.5rem was ~2rem too tall and clipped the Links card.
  */
  --repo-detail-sidebar-max-height: calc(
    100dvh - 7.25rem + var(--repo-detail-sidebar-extra-top-gap)
  );
  max-height: var(--repo-detail-sidebar-max-height);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding-top: var(--repo-detail-sidebar-extra-top-gap);
  padding-right: 1rem;
  box-sizing: border-box;
}

.repo-detail-header {
  max-width: 68rem;
  padding: 0.75rem 1rem 2.5rem 0;
}

/* The header section wraps the whole main column, so this readability cap is
   lifted while the Detail Sidebar is hidden and the main column is expected
   to fill the overlay width. */
.repo-detail-layout .detail-columns--sidebar-hidden .repo-detail-header {
  max-width: none;
}

.repo-about {
  margin-bottom: 1rem;
}

.repo-detail-section {
  min-width: 0;
}

/*
  Sticky under the overlay page header (scrollport is the detail pane).
  Frosted shelf so list cards / file tree pass underneath without blending into the bar.
  Always on for Files + Issues/PRs so panel switches keep the same chrome footprint.
*/
.repo-detail-section__chrome {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  position: sticky;
  top: 0;
  z-index: 5;
  /* Extend slightly upward into the reduced pane padding for a flush header seam. */
  margin: -0.35rem 0 0.5rem;
  padding: 0.5rem 0.35rem 0.55rem;
  border: 1px solid color-mix(in srgb, var(--gitpulse-border) 92%, transparent);
  border-radius: 10px;
  background: color-mix(
    in srgb,
    var(--gitpulse-surface) 94%,
    var(--gitpulse-surface-muted, var(--gitpulse-surface))
  );
  backdrop-filter: blur(12px) saturate(1.2);
  -webkit-backdrop-filter: blur(12px) saturate(1.2);
  box-shadow:
    0 1px 0 color-mix(in srgb, var(--gitpulse-border) 55%, transparent),
    0 4px 12px -8px color-mix(in srgb, var(--gitpulse-text-strong, #111) 18%, transparent);

  &::after {
    content: '';
    position: absolute;
    left: 0.5rem;
    right: 0.5rem;
    top: 100%;
    height: 0.55rem;
    pointer-events: none;
    background: linear-gradient(
      to bottom,
      color-mix(in srgb, var(--gitpulse-surface) 40%, transparent),
      transparent
    );
  }
}

html.dark .repo-detail-section__chrome {
  border-color: color-mix(in srgb, var(--gitpulse-border) 100%, transparent);
  background: color-mix(in srgb, var(--gitpulse-surface) 90%, #000);
  box-shadow:
    0 1px 0 color-mix(in srgb, var(--gitpulse-border) 70%, transparent),
    0 6px 16px -10px rgba(0, 0, 0, 0.5);
}

/*
  Fixed subtoolbar footprint so Files (commit bar) and Issues/PRs (filters)
  keep the same chrome height when switching panels.
*/
.repo-detail-subtoolbar {
  --repo-subtoolbar-height: 2.125rem;

  display: flex;
  align-items: center;
  box-sizing: content-box;
  height: var(--repo-subtoolbar-height);
  min-height: var(--repo-subtoolbar-height);
  max-height: var(--repo-subtoolbar-height);
  min-width: 0;
  width: 100%;
  padding: 0.35rem 0.15rem 0;
  overflow: hidden;
}

.repo-detail-list-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 0.5rem 0.75rem;
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  min-width: 0;
  width: 100%;
  padding: 0;
}

.repo-detail-commits-branch {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  flex: 0 1 auto;
  height: 1.75rem;
  padding: 0 0.55rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: var(--gitpulse-surface-muted, var(--gitpulse-surface));
  color: var(--gitpulse-text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
}

.repo-detail-commits-branch__icon {
  flex-shrink: 0;
}

.repo-detail-commits-branch__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--gitpulse-code-font-family, monospace);
}

.repo-detail-state-filters {
  height: 100%;
  min-width: 0;
  flex: 1 1 auto;
  /* Keep first option off the chrome edge (active/hover fill needs breathing room). */
  padding: 0 0.1rem 0 0.2rem;

  &--overridden {
    opacity: 0.65;
  }
}

:deep(.repo-detail-state-filters__flow) {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 0.2rem;
}

.repo-detail-state-filters__option {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  height: 1.75rem;
  padding: 0 0.55rem;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  font-family: var(--gitpulse-app-font-family);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition:
    color 0.12s ease,
    background 0.12s ease;

  @include hover-only {
    &:hover:not(.is-active):not(:disabled) {
      color: var(--gitpulse-text);
      background: var(--gitpulse-surface-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-link));
    outline-offset: 1px;
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  &.is-active {
    color: var(--state-color, var(--gitpulse-text-strong));
    background: color-mix(in srgb, var(--state-color, var(--gitpulse-text-muted)) 14%, transparent);
  }
}

.repo-detail-state-filters__icon {
  flex-shrink: 0;
}

.repo-detail-list-toolbar__pagination {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-left: auto;
  flex: 0 0 auto;
  height: 100%;
  /* Keep the same footprint whether pagination is real, loading, or hidden. */
  min-width: 7.5rem;

  &--hidden {
    visibility: hidden;
    pointer-events: none;
  }

  &.is-loading {
    pointer-events: none;
    opacity: 0.45;
  }
}

.repo-about__grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1.5rem;
}

.repo-about__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.repo-about__item-icon {
  color: var(--gitpulse-text-muted);
  flex-shrink: 0;
}

.repo-about__item-label {
  color: var(--gitpulse-text-muted);
  font-weight: 500;
}

.repo-about__item-value {
  color: var(--gitpulse-text-strong);
}

.repo-about__item-value--link {
  color: var(--gitpulse-link);
  text-decoration: none;

  @include hover-only {
    &:hover {
      text-decoration: underline;
    }
  }
}

.repo-readme {
  margin-top: 1.5rem;
}

.repo-readme__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 1rem;
  color: var(--gitpulse-text-strong);
  font-size: 1.125rem;
  font-weight: 800;
  line-height: 1.125;
}

.repo-readme__loading {
  display: flex;
  justify-content: center;
  padding: 3rem;
  color: var(--gitpulse-text-muted);
}

.repo-readme__content {
  // Let MarkdownRenderer handle its own styles
}

.repo-readme__empty {
  padding: 2rem;
  color: var(--gitpulse-text-muted);
  font-size: 13px;
  text-align: center;
}

.sidebar-scroll {
  flex: 1 1 auto;
  min-height: 0;
  max-height: var(--repo-detail-sidebar-max-height);
  overscroll-behavior: contain;
  padding: 0 0.75rem 0.75rem 0;
}

.repo-sidebar {
  display: flex;
  flex-direction: column;
}

@include sidebar-github-link;

@media screen and (max-width: 1024px) {
  .repo-detail-layout :deep(.detail-columns) {
    display: block;
  }

  .repo-detail-layout :deep(.detail-main-column) {
    width: 100%;
    max-height: none;
    overflow: visible;
    position: static;
    display: block;
    min-height: 0;
  }

  .repo-detail-layout :deep(.detail-columns > .detail-sidebar-column) {
    display: none;
  }

  .repo-detail-header {
    padding-right: 0;
    padding-bottom: 2rem;
  }
}
</style>
