<template>
  <div class="dashboard-main-card" :class="{ 'dashboard-main-card--narrow': isNarrowViewport }">
    <div v-if="showTitleRow || showFilterPills" class="dashboard-tabs-header">
      <div v-if="showTitleRow" class="dashboard-tabs-header__lead">
        <h2 class="dashboard-tab-title">{{ title }}</h2>
        <span
          v-if="showCustomSubtitle && subtitle"
          class="dashboard-tab-subtitle"
          :title="subtitle"
        >
          · {{ subtitle }}
        </span>
      </div>
      <div v-if="showFilterPills" class="dashboard-tab-actions">
        <FilterPills
          :current-tab="activeFilterSource"
          :filters="visibleFilters"
          @update="emit('update-filters', $event)"
        />
      </div>
    </div>

    <div class="dashboard-list-card-content">
      <div v-if="loading || !error" class="dashboard-list-shell">
        <ScrollArea
          class="dashboard-list-scroll"
          :class="{
            'dashboard-list-scroll--loading': listContentState === 'loading',
          }"
          axis="both"
          content-class="dashboard-list-content"
        >
          <DashboardLoadingList v-if="listContentState === 'loading'" :current-tab="currentTab" />

          <template v-else>
            <NotificationSubjectEnrichmentNotice
              v-if="notificationSubjectEnrichmentFailed"
              :refreshing="notificationSubjectEnrichmentRetrying"
              @retry="emit('retry-enrichment')"
            />

            <div v-if="listContentState === 'empty'" class="dashboard-empty-state">
              {{ emptyMessage }}
            </div>

            <template v-else-if="currentTab === 'todos'">
              <div
                v-for="todo in filteredTodoItems"
                :key="todo.id"
                class="dashboard-list-row"
                role="button"
                tabindex="0"
                @click="emit('open-todo', todo.notification)"
                @keydown="handleListRowKeydown($event, () => emit('open-todo', todo.notification))"
              >
                <AsyncNotificationItem
                  :notification="todo.notification"
                  :force-read="true"
                  :show-reason="false"
                  :show-mark-as-read="false"
                  todo-action="remove"
                  @todo-action="emit('remove-todo', todo.id)"
                  @linked-pull-request-count-click="emit('linked-pull-request-count-click', $event)"
                  @sub-issues-open="emit('sub-issues-open', $event)"
                />
              </div>
            </template>

            <template v-else-if="currentTab === 'notifications'">
              <NotificationTodoSwipeGuideCard
                :visible="swipeGuideCardVisible"
                @dismiss="dismissSwipeGuideCard"
              />

              <div
                v-for="notification in filteredNotifications"
                :key="notification.id"
                class="dashboard-list-row"
                role="button"
                tabindex="0"
                @click="emit('open-notification', notification)"
                @keydown="
                  handleListRowKeydown($event, () => emit('open-notification', notification))
                "
              >
                <NotificationTodoSwipeRow
                  :is-todo="isNotificationTodo(notification)"
                  :enabled="isNarrowViewport"
                  :guiding="swipeGuideRowId === String(notification.id)"
                  :toggle-todo="() => toggleNotificationTodo(notification)"
                >
                  <AsyncNotificationItem
                    :notification="notification"
                    :mark-as-read="markNotificationAsRead"
                    :todo-action="isNotificationTodo(notification) ? 'remove' : 'add'"
                    :hide-todo-control="replacesTodoControl"
                    @todo-action="toggleNotificationTodo"
                    @linked-pull-request-count-click="
                      emit('linked-pull-request-count-click', $event)
                    "
                    @sub-issues-open="emit('sub-issues-open', $event)"
                  />
                </NotificationTodoSwipeRow>
              </div>
            </template>

            <template v-else-if="selectedCustomTab">
              <div
                v-for="issue in issues"
                :key="issue.id"
                class="dashboard-list-row"
                role="button"
                tabindex="0"
                @click="emit('open-search-result', issue)"
                @keydown="handleListRowKeydown($event, () => emit('open-search-result', issue))"
              >
                <AsyncIssuePrNotificationItem
                  v-if="
                    selectedCustomTab.query.endpoint === 'issues' ||
                    !selectedCustomTab.query.endpoint
                  "
                  :item="issue"
                  @linked-pull-request-count-click="emit('linked-pull-request-count-click', $event)"
                  @sub-issues-open="emit('sub-issues-open', $event)"
                />
                <AsyncGenericSearchItem
                  v-else
                  :item="issue"
                  :endpoint="selectedCustomTab.query.endpoint"
                />
              </div>
            </template>

            <template v-else-if="currentTab === 'issues'">
              <div
                v-for="issue in issues"
                :key="issue.id"
                class="dashboard-list-row"
                role="button"
                tabindex="0"
                @click="emit('open-issue', issue)"
                @keydown="handleListRowKeydown($event, () => emit('open-issue', issue))"
              >
                <AsyncIssuePrNotificationItem
                  :item="issue"
                  @linked-pull-request-count-click="emit('linked-pull-request-count-click', $event)"
                  @sub-issues-open="emit('sub-issues-open', $event)"
                />
              </div>
            </template>

            <template v-else-if="currentTab === 'pulls'">
              <div
                v-for="pull in pulls"
                :key="pull.id"
                class="dashboard-list-row"
                role="button"
                tabindex="0"
                @click="emit('open-pull-request', pull)"
                @keydown="handleListRowKeydown($event, () => emit('open-pull-request', pull))"
              >
                <AsyncIssuePrNotificationItem :item="pull" />
              </div>
            </template>

            <template v-else-if="currentTab === 'repos'">
              <div v-for="repo in repos" :key="repo.id" class="dashboard-list-row">
                <AsyncRepoItem :repo="repo" />
              </div>
            </template>
          </template>
        </ScrollArea>
      </div>

      <div v-else class="dashboard-error-state">
        <PageErrorState
          :title="t('dashboard.error.title')"
          :description="error ?? ''"
          @retry="emit('retry')"
        />
      </div>
    </div>

    <div v-if="showPagination" class="dashboard-pagination-footer">
      <DashboardPagination
        :pagination="pagination"
        :current-page-only="currentTab === 'notifications' && notificationUsesBatchedFetch"
        :comfortable-hit-targets="comfortablePaginationHitTargets"
        @change="emit('page-change', $event)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';

import type { LinkedPullRequestCountClickPayload } from '#shared/types/linked-pull-requests';
import type { DashboardNotification } from '#shared/types/notifications';
import type { SubIssueIdentity } from '#shared/types/sub-issues';
import type { NotificationTodoItem } from '#shared/types/user-settings';
import DashboardLoadingList from '~/components/dashboard/DashboardLoadingList.vue';
import DashboardPagination from '~/components/dashboard/DashboardPagination.vue';
import FilterPills from '~/components/dashboard/filters/FilterPills.vue';
import NotificationSubjectEnrichmentNotice from '~/components/dashboard/NotificationSubjectEnrichmentNotice.vue';
import NotificationTodoSwipeGuideCard from '~/components/dashboard/NotificationTodoSwipeGuideCard.vue';
import NotificationTodoSwipeRow from '~/components/dashboard/NotificationTodoSwipeRow.vue';
import PageErrorState from '~/components/ui/PageErrorState.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import type { CustomTab } from '~/composables/useCustomTabs';
import {
  applyNotificationLocalFilters,
  filterAndSortNotificationTodos,
  type DashboardFilterSource,
  type DashboardFilterSourceState,
  type DashboardRouteFilters,
} from '~/composables/useDashboardFilters';
import type { DashboardTab } from '~/composables/useDashboardTabs';
import type {
  DashboardListEntity,
  DashboardPaginationMeta,
  DashboardRepo,
} from '~/composables/useGithubData';
import type { NotificationTodoToggleResult } from '~/composables/useNotificationTodos';
import { getNotificationSubjectEnrichmentPresentation } from '~/utils/getNotificationSubjectEnrichmentPresentation';
import { shouldReplaceNotificationTodoControl } from '~/utils/shouldReplaceNotificationTodoControl';

const AsyncNotificationItem = defineAsyncComponent(
  () => import('~/components/dashboard/NotificationItem.vue')
);
const AsyncIssuePrNotificationItem = defineAsyncComponent(
  () => import('~/components/dashboard/IssuePrNotificationItem.vue')
);
const AsyncGenericSearchItem = defineAsyncComponent(
  () => import('~/components/dashboard/GenericSearchItem.vue')
);
const AsyncRepoItem = defineAsyncComponent(() => import('~/components/dashboard/RepoItem.vue'));

const {
  currentTab,
  selectedCustomTab,
  notifications,
  notificationTodos,
  issues,
  pulls,
  repos,
  notificationFilterState,
  todoFilterState,
  loading,
  error,
  pagination,
  hasActiveFilters,
  isNarrowViewport,
  isNotificationTodo,
} = defineProps<{
  showTitleRow: boolean;
  showCustomSubtitle: boolean;
  showFilterPills: boolean;
  title: string;
  subtitle?: string;
  activeFilterSource: DashboardFilterSource;
  visibleFilters: DashboardRouteFilters;
  hasActiveFilters: boolean;
  currentTab: DashboardTab;
  selectedCustomTab: CustomTab | null;
  notifications: DashboardNotification[];
  notificationTodos: NotificationTodoItem[];
  issues: DashboardListEntity[];
  pulls: DashboardListEntity[];
  repos: DashboardRepo[];
  notificationFilterState: DashboardFilterSourceState;
  todoFilterState: DashboardFilterSourceState;
  loading: boolean;
  error: string | null;
  pagination: DashboardPaginationMeta;
  notificationUsesBatchedFetch: boolean;
  notificationSubjectEnrichmentFailed: boolean;
  notificationSubjectEnrichmentRetrying: boolean;
  isNarrowViewport: boolean;
  comfortablePaginationHitTargets: boolean;
  markNotificationAsRead: (notification: DashboardNotification) => boolean | Promise<boolean>;
  isNotificationTodo: (notification: DashboardNotification) => boolean;
  toggleNotificationTodo: (
    notification: DashboardNotification
  ) => Promise<NotificationTodoToggleResult>;
}>();

const emit = defineEmits<{
  'update-filters': [patch: Partial<DashboardRouteFilters>];
  retry: [];
  'retry-enrichment': [];
  'page-change': [page: number];
  'open-todo': [notification: DashboardNotification];
  'open-notification': [notification: DashboardNotification];
  'open-search-result': [item: DashboardListEntity];
  'open-issue': [item: DashboardListEntity];
  'open-pull-request': [item: DashboardListEntity];
  'remove-todo': [id: string];
  'linked-pull-request-count-click': [payload: LinkedPullRequestCountClickPayload];
  'sub-issues-open': [issue: SubIssueIdentity];
}>();

const { t } = useI18n();
const { settings, loaded: settingsLoaded, updateOnboarding } = useUserSettings();

const filteredNotifications = computed(() => {
  return applyNotificationLocalFilters(
    notifications,
    notificationFilterState.notificationAdapter.local
  );
});

const filteredTodoItems = computed(() => {
  return filterAndSortNotificationTodos(notificationTodos, todoFilterState);
});

const showPagination = computed(() => {
  if (error && !loading) {
    return false;
  }

  const { hasPrev, hasNext, totalPages } = pagination;
  return hasPrev || hasNext || (totalPages != null && totalPages > 1);
});

/** Rows the active tab would render; custom tabs share the `issues` list. */
const listRowCount = computed(() => {
  const rowCounts: Record<DashboardTab, number> = {
    todos: filteredTodoItems.value.length,
    notifications: filteredNotifications.value.length,
    issues: issues.length,
    pulls: pulls.length,
    repos: repos.length,
  };

  return rowCounts[currentTab];
});

const listContentState = computed(() =>
  resolveDashboardListContentState({
    loading,
    rowCount: listRowCount.value,
  })
);

// ── Narrow notification swipe ───────────────────────────────────────────────
// On a narrow touch viewport the row's todo control is gone and the right swipe owns
// the action; a narrow desktop window keeps the control, so it never meets the
// swipe-only treatment.
const finePointer = useFinePointer();
const replacesTodoControl = computed(() =>
  shouldReplaceNotificationTodoControl({
    narrow: isNarrowViewport,
    finePointer: finePointer.value,
  })
);

/** Null until the settings answer, so the guide never fires off a default value. */
const swipeGuideSeen = computed(() =>
  settingsLoaded.value ? settings.value.onboarding.notificationTodoSwipeSeen : null
);

/** The row the first-visit demonstration may use: the first one that would add. */
const swipeGuideTarget = computed(() => {
  if (currentTab !== 'notifications') return null;
  return filteredNotifications.value.find((item) => !isNotificationTodo(item)) ?? null;
});

const swipeGuideTargetId = computed(() => {
  const target = swipeGuideTarget.value;
  return target ? String(target.id) : null;
});

/**
 * The demonstration slides the card, so it must not start while the card is still
 * growing. Everything that can still arrive — labels, the type badge, the counts — comes
 * with the subject enrichment, which marks a subject `pending` for exactly as long as
 * that is true. A subject-less notification has nothing left to load, so it is ready.
 */
const swipeGuideTargetReady = computed(() => {
  const target = swipeGuideTarget.value;
  return target ? !getNotificationSubjectEnrichmentPresentation(target.subject).isPending : false;
});

const {
  guidingRowId: swipeGuideRowId,
  guideCardVisible: swipeGuideCardVisible,
  dismissGuideCard: dismissSwipeGuideCard,
} = useNotificationTodoSwipeGuide({
  // Only where the gesture replaced the control: a narrow mouse window still shows the
  // button, and teaching a swipe beside a visible button would be a second answer.
  narrowTouchList: replacesTodoControl,
  onNotificationsTab: computed(() => currentTab === 'notifications'),
  loaded: computed(() => listContentState.value !== 'loading'),
  targetReady: swipeGuideTargetReady,
  addableRowId: swipeGuideTargetId,
  seen: swipeGuideSeen,
  updateOnboarding,
});

const emptyMessage = computed(() => {
  const filtered = hasActiveFilters;
  const messages: Record<'customTab' | DashboardTab, string> = {
    todos: filtered ? t('dashboard.todos.emptyFiltered') : t('dashboard.todos.empty'),
    notifications: filtered
      ? t('dashboard.notifications.emptyFiltered')
      : t('dashboard.notifications.empty'),
    issues: filtered ? t('dashboard.issues.emptyFiltered') : t('dashboard.issues.empty'),
    pulls: filtered ? t('dashboard.pulls.emptyFiltered') : t('dashboard.pulls.empty'),
    repos: filtered ? t('dashboard.repos.emptyFiltered') : t('dashboard.repos.empty'),
    customTab: filtered ? t('dashboard.customTab.emptyFiltered') : t('dashboard.customTab.empty'),
  };

  return messages[selectedCustomTab ? 'customTab' : currentTab];
});

/**
 * Keyboard activation for list rows. Rows are divs with role="button" (real
 * buttons would nest the cards' inner mark-as-read/todo buttons illegally),
 * so Enter/Space must be wired manually. The currentTarget guard keeps inner
 * button presses from also opening the row.
 */
const handleListRowKeydown = (event: KeyboardEvent, open: () => void) => {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
  event.preventDefault();
  open();
};
</script>

<style scoped lang="scss">
.dashboard-main-card {
  position: relative;
  display: flex;
  width: 100%;
  max-width: 54rem;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
  border: 1px solid var(--gitpulse-border);
  border-radius: var(--gitpulse-radius-xl);
  background-color: var(--gitpulse-surface);
  color: var(--gitpulse-text);
  box-shadow: var(--gitpulse-shadow-card);
}

.dashboard-tabs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1.25rem 1.5rem 0.75rem;
  min-width: 0;
}

.dashboard-tabs-header__lead {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  min-width: 0;
  flex: 1 1 auto;
}

.dashboard-tab-title {
  margin-bottom: 0;
  font-size: 1.25rem;
  font-weight: 700;
  line-height: 1.125;
  color: var(--gitpulse-text-strong);
  letter-spacing: -0.01em;
  flex-shrink: 0;
}

.dashboard-tab-subtitle {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--gitpulse-text-muted);
  font-size: 0.78rem;
  font-weight: 500;
}

.dashboard-tab-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  flex-shrink: 0;
  min-width: 0;

  :deep(.filter-pills) {
    flex-wrap: nowrap;
  }
}

.dashboard-list-card-content {
  display: flex;
  min-height: 0;
  padding: 0.25rem 1.5rem 0.75rem;
  flex: 1;
}

.dashboard-main-card:has(.dashboard-pagination-footer) .dashboard-list-card-content {
  padding-bottom: 0;
}

.dashboard-pagination-footer {
  position: sticky;
  bottom: 0;
  z-index: 1;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  padding: 0.5rem 1.5rem;
  background: var(--gitpulse-surface);

  @media (display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui) {
    padding-bottom: max(0.5rem, env(safe-area-inset-bottom));
  }

  :deep(.dashboard-pagination) {
    flex: 0 0 auto;
    width: auto;
    min-height: 0;
    justify-content: center;
    margin: 0;
  }

  :deep(.dashboard-pagination__list) {
    flex-grow: 0;
  }
}

.dashboard-list-shell {
  width: 100%;
  height: 100%;
  min-height: 0;
  flex: 1;
}

.dashboard-list-scroll {
  min-height: 0;
  height: 100%;
}

// The skeleton list sizes itself to the scrollport and clips its surplus cards there; the
// real list keeps the auto-height content that makes it scroll.
.dashboard-list-scroll--loading :deep(.dashboard-list-content) {
  height: 100%;
}

.dashboard-list-row {
  margin-bottom: 1rem;
  margin-right: 1rem;
  cursor: pointer;
  border-radius: 12px;

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-link));
    outline-offset: 2px;
  }
}

.dashboard-empty-state {
  display: flex;
  min-height: 12rem;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  color: var(--gitpulse-text-muted);
  font-size: 0.875rem;
  text-align: center;
}

/* The failure block sits where the list normally does, so the shell keeps its
   height and the card does not collapse around the message. */
.dashboard-error-state {
  display: flex;
  flex: 1;
  width: 100%;
  min-height: 0;
  overflow: hidden;
}

.dashboard-main-card--narrow :deep(.dashboard-list-scroll) {
  overflow-x: hidden;
}

.dashboard-main-card--narrow .dashboard-empty-state {
  overflow-wrap: anywhere;
}

@media (max-width: 860px) {
  // The class that marks the narrow frame comes from the chrome snapshot, so it can
  // land after the first paint. Fill through the viewport query instead, and grow the card
  // down the block axis rather than through a percentage height: a chain that starts from
  // the chrome-driven class can collapse the card to the skeleton's height and lift the
  // pagination footer with it.
  .dashboard-main-card {
    height: auto;
    flex: 1 1 auto;
    min-height: 0;
  }

  // The panel carries one inset on narrow. The in-card title row is gone, so nothing
  // needs the wider lead-in it left; 0.5rem here plus the row card's own 0.25rem margin
  // puts a row 0.75rem inside the panel's top and left edges. The right keeps a wider
  // inset for the overlay scrollbar, below.
  .dashboard-list-card-content {
    padding: 0.5rem;
  }

  .dashboard-pagination-footer {
    padding: 0.75rem;

    @media (display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui) {
      padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
    }
  }

  // Keep exactly one scrollbar track's width here instead of the wide 1rem row margin:
  // the overlay thumb is 10px wide and sits inside the panel, so the row has to stand
  // off it by that much on top of its own 0.25rem margin. The pagination footer's
  // `:last-child` `margin-bottom: 0` rule below carries higher specificity and stays effective.
  .dashboard-list-row,
  :deep(.dashboard-loading-list > .dashboard-loading-list__row) {
    margin-block-end: 0.5rem;
    margin-right: var(--gitpulse-scrollbar-track-size);
  }

  // A row inside the narrow column may never widen it; the subject wraps instead.
  .dashboard-list-row {
    max-width: 100%;
    min-width: 0;
  }

  // The in-card title row is unmounted on narrow by the chrome snapshot, which lands
  // after the first paint. Hide it through the viewport query as well, or a narrow
  // surface draws the wide lead-in before hydration swaps it out.
  .dashboard-tabs-header {
    display: none;
  }

  // Row titles step down one size: the action column is a single-button width here, so
  // the shortened line is the whole gain the row needs. Prefix with `.dashboard-main-card`
  // so specificity (0,3,0) beats async row cards' scoped `1rem` rule (0,2,0).
  .dashboard-main-card :deep(.dashboard-list-card__title),
  .dashboard-main-card :deep(.dashboard-list-card__subject) {
    font-size: 0.875rem;
  }
}

.dashboard-main-card:has(.dashboard-pagination-footer)
  .dashboard-list-scroll
  :deep(.dashboard-list-content > .dashboard-list-row:last-child) {
  margin-bottom: 0;
}
</style>
