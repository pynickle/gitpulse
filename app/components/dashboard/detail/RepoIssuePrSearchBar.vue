<script setup lang="ts">
import { ArrowUpDownIcon, CornerDownLeftIcon, MilestoneIcon, SearchIcon, XIcon } from '@lucide/vue';
import { computed, ref, useId, useTemplateRef, watch } from 'vue';

import FilterDropdown, { type FilterItem } from '~/components/ui/FilterDropdown.vue';
import {
  DEFAULT_REPO_ISSUE_PR_SORT,
  inspectRepoIssuePrUserQuery,
  normalizeRepoIssuePrSort,
  type RepoIssuePrKind,
  type RepoIssuePrSort,
} from '~/utils/repoIssuePrSearchQuery';

const {
  kind,
  query,
  sort,
  sortOverridden = false,
  loading = false,
  totalCount = null,
  milestonesTo = null,
} = defineProps<{
  kind: RepoIssuePrKind;
  query: string;
  sort: RepoIssuePrSort;
  sortOverridden?: boolean;
  loading?: boolean;
  totalCount?: number | null;
  milestonesTo?: string | Record<string, unknown> | null;
}>();

const emit = defineEmits<{
  submit: [query: string];
  clear: [];
  'update:sort': [sort: RepoIssuePrSort];
}>();

const { t } = useI18n();
const { compact, exact } = useCompactCount();

const inputRef = useTemplateRef<HTMLInputElement>('searchInput');
const errorId = `${useId()}-syntax-error`;
const draft = ref(query);

watch(
  () => [query, kind] as const,
  ([nextQuery]) => {
    draft.value = nextQuery;
  }
);

const searchLabel = computed(() =>
  kind === 'pulls' ? t('repoDetail.searchPullsLabel') : t('repoDetail.searchIssuesLabel')
);

const searchPlaceholder = computed(() =>
  kind === 'pulls'
    ? t('repoDetail.searchPullsPlaceholder')
    : t('repoDetail.searchIssuesPlaceholder')
);

const trimmedActiveQuery = computed(() => query.trim());
const trimmedDraft = computed(() => draft.value.trim());
const hasActiveSearch = computed(() => trimmedActiveQuery.value.length > 0);
const isDirty = computed(() => trimmedDraft.value !== trimmedActiveQuery.value);
const showCount = computed(() => hasActiveSearch.value && !loading && totalCount !== null);

const syntaxError = computed(() => inspectRepoIssuePrUserQuery(draft.value).syntaxError);
const syntaxErrorMessage = computed(() =>
  syntaxError.value ? t(`dashboard.tabsSettings.syntaxDiagnostic.${syntaxError.value.code}`) : ''
);

const sortOptions = computed<FilterItem[]>(() => [
  {
    value: 'updated-desc',
    label: t('repoDetail.sortOptions.updatedDesc'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'created-desc',
    label: t('repoDetail.sortOptions.createdDesc'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'created-asc',
    label: t('repoDetail.sortOptions.createdAsc'),
    icon: ArrowUpDownIcon,
  },
  { type: 'separator' },
  {
    value: 'comments-desc',
    label: t('repoDetail.sortOptions.commentsDesc'),
    icon: ArrowUpDownIcon,
  },
  {
    value: 'reactions-desc',
    label: t('repoDetail.sortOptions.reactionsDesc'),
    icon: ArrowUpDownIcon,
  },
]);

const sortDropdownValue = computed(() => (sortOverridden ? '' : sort));
const isNonDefaultSort = computed(() => !sortOverridden && sort !== DEFAULT_REPO_ISSUE_PR_SORT);

const handleSubmit = () => {
  if (loading || syntaxError.value) return;

  if (!trimmedDraft.value) {
    if (hasActiveSearch.value) {
      emit('clear');
    }
    return;
  }

  emit('submit', trimmedDraft.value);
};

const handleClear = () => {
  draft.value = '';
  if (hasActiveSearch.value) {
    emit('clear');
  }
  inputRef.value?.focus();
};

const handleSortSelect = (value: string) => {
  emit('update:sort', normalizeRepoIssuePrSort(value));
};
</script>

<template>
  <div class="repo-issue-pr-search">
    <div class="repo-issue-pr-search__row">
      <form
        class="repo-issue-pr-search__form"
        :class="{ 'repo-issue-pr-search__form--invalid': Boolean(syntaxError) }"
        role="search"
        @submit.prevent="handleSubmit"
      >
        <SearchIcon :size="15" class="repo-issue-pr-search__icon" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="draft"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          spellcheck="false"
          class="repo-issue-pr-search__input"
          :placeholder="searchPlaceholder"
          :aria-label="searchLabel"
          :aria-invalid="syntaxError ? 'true' : undefined"
          :aria-describedby="syntaxError ? errorId : undefined"
        />

        <span v-if="showCount" class="repo-issue-pr-search__count" :title="exact(totalCount ?? 0)">
          {{ compact(totalCount ?? 0) }}
        </span>

        <button
          v-if="draft.length > 0"
          type="button"
          class="repo-issue-pr-search__clear"
          :aria-label="t('repoDetail.searchClear')"
          :title="t('repoDetail.searchClear')"
          @click="handleClear"
        >
          <XIcon :size="14" aria-hidden="true" />
        </button>

        <button
          type="submit"
          class="repo-issue-pr-search__submit"
          :class="{ 'repo-issue-pr-search__submit--dirty': isDirty }"
          :disabled="loading || Boolean(syntaxError)"
          :aria-label="t('repoDetail.searchSubmit')"
        >
          <span class="repo-issue-pr-search__submit-label">{{ t('repoDetail.searchSubmit') }}</span>
          <CornerDownLeftIcon
            :size="15"
            class="repo-issue-pr-search__submit-icon"
            aria-hidden="true"
          />
        </button>
      </form>

      <div class="repo-issue-pr-search__controls">
        <div
          class="repo-issue-pr-search__sort"
          :class="{
            'repo-issue-pr-search__sort--active': isNonDefaultSort,
            'repo-issue-pr-search__sort--overridden': sortOverridden,
          }"
        >
          <FilterDropdown
            :model-value="sortDropdownValue"
            :options="sortOptions"
            :placeholder="t('repoDetail.sortLabel')"
            :placeholder-icon="ArrowUpDownIcon"
            :aria-label="t('repoDetail.sortLabel')"
            :content-width="true"
            :disabled="loading"
            @update:model-value="handleSortSelect"
          />
        </div>

        <NuxtLink
          v-if="milestonesTo"
          :to="milestonesTo"
          data-testid="repo-milestones-entry"
          class="repo-issue-pr-search__milestones"
          :title="t('repoDetail.milestones')"
        >
          <MilestoneIcon :size="14" aria-hidden="true" />
          <span>{{ t('repoDetail.milestones') }}</span>
        </NuxtLink>
      </div>
    </div>

    <p v-if="syntaxErrorMessage" :id="errorId" class="repo-issue-pr-search__error" role="alert">
      {{ syntaxErrorMessage }}
    </p>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-issue-pr-search {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-width: 0;
  /* Match sticky chrome & list horizontal inset so edges align. */
  padding: 0.25rem 0.35rem 0.25rem;
}

.repo-issue-pr-search__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  min-width: 0;
}

.repo-issue-pr-search__controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  flex: 0 0 auto;
}

.repo-issue-pr-search__milestones {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  height: 2.25rem;
  padding: 0 0.7rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition:
    border-color 0.12s ease,
    background-color 0.12s ease,
    color 0.12s ease;

  @include hover-only {
    &:hover {
      border-color: var(--gitpulse-border-strong);
      background: var(--gitpulse-surface-hover);
      color: var(--gitpulse-text-strong);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 1px;
  }
}

.repo-issue-pr-search__form {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  flex: 1 1 auto;
  min-width: 0;
  height: 2.25rem;
  padding: 0 0.25rem 0 0.625rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  background: var(--gitpulse-input-bg, var(--gitpulse-surface));
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;

  &:focus-within {
    border-color: var(--gitpulse-accent);
    box-shadow: 0 0 0 2px var(--gitpulse-accent-soft);
  }

  &--invalid,
  &--invalid:focus-within {
    border-color: var(--gitpulse-danger);
    box-shadow: 0 0 0 2px var(--gitpulse-danger-soft);
  }
}

.repo-issue-pr-search__icon {
  flex: 0 0 auto;
  color: var(--gitpulse-text-muted);
}

.repo-issue-pr-search__input {
  flex: 1 1 0%;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--gitpulse-text-strong);
  font-family: var(--gitpulse-app-font-family);
  font-size: 0.875rem;
  outline: none;

  &::placeholder {
    color: var(--gitpulse-text-subtle, var(--gitpulse-text-muted));
  }

  &::-webkit-search-cancel-button {
    -webkit-appearance: none;
    appearance: none;
  }
}

.repo-issue-pr-search__count {
  flex: 0 0 auto;
  padding: 0.125rem 0.45rem;
  border-radius: 999px;
  background: var(--gitpulse-surface-muted);
  color: var(--gitpulse-text-muted);
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  white-space: nowrap;
}

.repo-issue-pr-search__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 1.625rem;
  height: 1.625rem;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--gitpulse-text-muted);
  cursor: pointer;
  transition:
    color 0.12s ease,
    background-color 0.12s ease;

  @include hover-only {
    &:hover {
      color: var(--gitpulse-text-strong);
      background: var(--gitpulse-surface-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 1px;
  }
}

.repo-issue-pr-search__submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  flex: 0 0 auto;
  height: 1.75rem;
  padding: 0 0.65rem;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: var(--gitpulse-surface-muted, var(--gitpulse-surface));
  color: var(--gitpulse-text);
  font-family: var(--gitpulse-app-font-family);
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition:
    color 0.12s ease,
    background-color 0.12s ease,
    border-color 0.12s ease;

  @include hover-only {
    &:hover:not(:disabled) {
      color: var(--gitpulse-text-strong);
      border-color: var(--gitpulse-border-strong);
      background: var(--gitpulse-surface-hover);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-accent));
    outline-offset: 1px;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &--dirty {
    border-color: var(--gitpulse-primary-solid);
    background: var(--gitpulse-primary-solid);
    color: #fff;

    @include hover-only {
      &:hover:not(:disabled) {
        border-color: var(--gitpulse-primary-solid-hover);
        background: var(--gitpulse-primary-solid-hover);
        color: #fff;
      }
    }

    &:active:not(:disabled) {
      border-color: var(--gitpulse-primary-solid-hover);
      background: var(--gitpulse-primary-solid-hover);
    }
  }
}

.repo-issue-pr-search__submit-icon {
  display: none;
  flex-shrink: 0;
}

.repo-issue-pr-search__sort {
  flex: 0 0 auto;
}

.repo-issue-pr-search__sort :deep(.filter-dropdown-trigger) {
  height: 2.25rem;
  border-radius: 8px;
}

.repo-issue-pr-search__sort--overridden :deep(.filter-dropdown-trigger) {
  opacity: 0.6;
}

.repo-issue-pr-search__error {
  margin: 0;
  padding: 0 0.25rem;
  color: var(--gitpulse-danger);
  font-size: 0.75rem;
  line-height: 1.35;
}

@media (max-width: 1024px) {
  .repo-issue-pr-search__form {
    flex: 1 1 12rem;
    height: 2.5rem;
    padding: 0 0.25rem 0 0.625rem;
  }

  .repo-issue-pr-search__milestones {
    height: 2.5rem;
  }

  .repo-issue-pr-search__count {
    display: none;
  }

  .repo-issue-pr-search__clear {
    width: 2rem;
    height: 2rem;
  }

  .repo-issue-pr-search__submit {
    width: 2rem;
    height: 2rem;
    padding: 0;
  }

  .repo-issue-pr-search__submit-label {
    display: none;
  }

  .repo-issue-pr-search__submit-icon {
    display: inline-flex;
  }

  .repo-issue-pr-search__sort :deep(.filter-dropdown-trigger) {
    width: 2.5rem;
    min-width: 2.5rem;
    height: 2.5rem;
    padding: 0;
    justify-content: center;
  }

  .repo-issue-pr-search__sort--active :deep(.filter-dropdown-trigger) {
    border-color: color-mix(in srgb, var(--gitpulse-accent) 55%, var(--gitpulse-border));
    background: var(--gitpulse-accent-soft);
    color: var(--gitpulse-accent);
  }

  .repo-issue-pr-search__sort--active :deep(.filter-dropdown-trigger-icon) {
    color: var(--gitpulse-accent);
  }

  .repo-issue-pr-search__sort :deep(.filter-dropdown-trigger-content) {
    flex: 0 0 auto;
    justify-content: center;
  }

  .repo-issue-pr-search__sort :deep(.filter-dropdown-trigger-label),
  .repo-issue-pr-search__sort :deep(.filter-dropdown-trigger-chevron) {
    display: none;
  }
}
</style>
