<script setup lang="ts">
import { ArchiveIcon, EyeIcon, GitForkIcon, LoaderCircleIcon, StarIcon, XIcon } from '@lucide/vue';
import { computed, onMounted, onUnmounted, ref, type Component } from 'vue';

import type { RepositoryDetailPayload } from '#shared/types/repos';
import GitHubIcon from '~/components/ui/GitHubIcon.vue';

const { repository, owner, repo, starCount, watchCount } = defineProps<{
  repository: RepositoryDetailPayload;
  owner: string;
  repo: string;
  starCount: number;
  watchCount: number;
}>();

const emit = defineEmits<{
  (e: 'update:starCount', value: number): void;
  (e: 'update:watchCount', value: number): void;
}>();

type WatchState = 'all' | 'default' | 'ignore';

const { t } = useI18n();
const apiFetch = useGitPulseApiFetch();
const { openRepository } = useDashboardRepositoryNavigation();

const isStarred = ref(false);
const loadingStar = ref(false);

const watchState = ref<WatchState | null>(null);
const loadingWatch = ref(false);
const showWatchDropdown = ref(false);

const languageColor = computed(() => getLanguageColor(repository.language));
const visibility = computed(() =>
  repository.private ? t('repoDetail.private') : t('repoDetail.public')
);

/** Immediate parent repository when the current repo is a fork. */
const forkedFrom = computed(() => {
  if (!repository.fork) return null;

  const parent = repository.parent;
  if (!parent) return null;

  const fullName = typeof parent.full_name === 'string' ? parent.full_name.trim() : '';
  let parentOwner = typeof parent.owner?.login === 'string' ? parent.owner.login.trim() : '';
  let parentName = typeof parent.name === 'string' ? parent.name.trim() : '';

  if ((!parentOwner || !parentName) && fullName.includes('/')) {
    const [parsedOwner = '', parsedName = ''] = fullName.split('/');
    parentOwner = parentOwner || parsedOwner.trim();
    parentName = parentName || parsedName.trim();
  }

  if (!parentOwner || !parentName) return null;

  return {
    owner: parentOwner,
    name: parentName,
    fullName: fullName || `${parentOwner}/${parentName}`,
  };
});

const openParentRepository = async () => {
  const parent = forkedFrom.value;
  if (!parent) return;
  await openRepository(parent.owner, parent.name);
};

const repoBadges = computed(() => {
  const badges: { icon: Component; label: string; tone: string }[] = [
    {
      icon: GitHubIcon,
      label: visibility.value,
      tone: repository.private ? 'muted' : 'neutral',
    },
  ];

  // When parent is known, "Forked from …" already conveys fork status — skip the badge.
  if (repository.fork && !forkedFrom.value) {
    badges.push({ icon: GitForkIcon, label: t('repoDetail.fork'), tone: 'neutral' });
  }

  if (repository.archived) {
    badges.push({ icon: ArchiveIcon, label: t('repoDetail.archived'), tone: 'muted' });
  }

  return badges;
});

const watchStateLabel = computed(() => {
  if (watchState.value === 'all') return t('repoDetail.watching');
  if (watchState.value === 'ignore') return t('repoDetail.notWatching');
  return t('repoDetail.watchNone');
});

const isSubscribedWatchState = (state: WatchState | null) => state === 'all' || state === 'ignore';

// Inline feedback for star/watch mutations; silent rollback reads as a broken button.
const actionError = ref('');
let actionErrorTimer: ReturnType<typeof setTimeout> | null = null;

const showActionError = (message: string) => {
  actionError.value = message;
  if (actionErrorTimer) clearTimeout(actionErrorTimer);
  actionErrorTimer = setTimeout(() => {
    actionError.value = '';
    actionErrorTimer = null;
  }, 5000);
};

const toggleStar = async () => {
  if (loadingStar.value) return;
  loadingStar.value = true;

  const previousState = isStarred.value;
  const previousCount = starCount;

  try {
    if (isStarred.value) {
      isStarred.value = false;
      emit('update:starCount', Math.max(0, previousCount - 1));
      await apiFetch(`/api/repos/${owner}/${repo}/star`, { method: 'DELETE' });
    } else {
      isStarred.value = true;
      emit('update:starCount', previousCount + 1);
      await apiFetch(`/api/repos/${owner}/${repo}/star`, { method: 'PUT' });
    }
  } catch (err) {
    isStarred.value = previousState;
    emit('update:starCount', previousCount);
    showActionError(getFetchErrorMessage(err, t('repoDetail.starError')));
  } finally {
    loadingStar.value = false;
  }
};

const setWatchState = async (state: WatchState) => {
  if (loadingWatch.value) return;
  loadingWatch.value = true;
  showWatchDropdown.value = false;

  const previousState = watchState.value;
  const previousSubscribed = isSubscribedWatchState(previousState);

  try {
    if (state === 'default') {
      await apiFetch(`/api/repos/${owner}/${repo}/subscription`, { method: 'DELETE' });
    } else {
      await apiFetch(`/api/repos/${owner}/${repo}/subscription`, {
        method: 'PUT',
        body: { subscribed: state === 'all', ignored: state === 'ignore' },
      });
    }

    watchState.value = state;

    const nextSubscribed = isSubscribedWatchState(state);
    if (previousSubscribed !== nextSubscribed) {
      emit('update:watchCount', previousSubscribed ? Math.max(0, watchCount - 1) : watchCount + 1);
    }
  } catch (err) {
    watchState.value = previousState;
    showActionError(getFetchErrorMessage(err, t('repoDetail.watchError')));
  } finally {
    loadingWatch.value = false;
  }
};

const toggleWatchDropdown = () => {
  showWatchDropdown.value = !showWatchDropdown.value;
};

const closeWatchDropdown = () => {
  showWatchDropdown.value = false;
};

const fetchStarState = async () => {
  try {
    const data = await apiFetch<{ starred: boolean }>(`/api/repos/${owner}/${repo}/star`);
    isStarred.value = data.starred;
  } catch {
    // Silently fail - default to unstarred
  }
};

const fetchWatchState = async () => {
  try {
    const data = await apiFetch<{ subscribed: boolean; ignored: boolean }>(
      `/api/repos/${owner}/${repo}/subscription`
    );
    if (data.subscribed) {
      watchState.value = 'all';
    } else if (data.ignored) {
      watchState.value = 'ignore';
    } else {
      watchState.value = 'default';
    }
  } catch {
    watchState.value = 'default';
  }
};

// Close dropdown on outside click
const handleClickOutside = (e: MouseEvent) => {
  const target = e.target;
  if (!(target instanceof Element) || !target.closest('.watch-dropdown-wrapper')) {
    closeWatchDropdown();
  }
};

onMounted(() => {
  fetchStarState();
  fetchWatchState();
  document.addEventListener('click', handleClickOutside);
});

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside);
  if (actionErrorTimer) {
    clearTimeout(actionErrorTimer);
    actionErrorTimer = null;
  }
});
</script>

<template>
  <div class="repo-detail-header__title-row">
    <GitHubIcon :size="28" class="repo-detail-header__icon" />
    <h1 class="repo-detail-header__title">{{ repository.name }}</h1>
    <div class="repo-detail-header__actions">
      <button
        type="button"
        class="repo-action-btn"
        :class="{ 'repo-action-btn--active': isStarred }"
        :disabled="loadingStar"
        @click="toggleStar"
      >
        <LoaderCircleIcon v-if="loadingStar" :size="14" class="spin-animation" />
        <StarIcon v-else :size="14" :fill="isStarred ? 'currentColor' : 'none'" />
        <span>{{ isStarred ? t('repoDetail.starred') : t('repoDetail.star') }}</span>
      </button>

      <div class="watch-dropdown-wrapper">
        <button
          type="button"
          class="repo-action-btn"
          :class="{ 'repo-action-btn--active': watchState === 'all' }"
          :disabled="loadingWatch"
          @click.stop="toggleWatchDropdown"
        >
          <LoaderCircleIcon v-if="loadingWatch" :size="14" class="spin-animation" />
          <EyeIcon v-else :size="14" />
          <span>{{ watchStateLabel }}</span>
        </button>
        <div v-if="showWatchDropdown" class="watch-dropdown">
          <button
            type="button"
            class="watch-dropdown__item"
            :class="{ 'watch-dropdown__item--active': watchState === 'all' }"
            @click="setWatchState('all')"
          >
            <EyeIcon :size="14" />
            <div class="watch-dropdown__item-content">
              <span class="watch-dropdown__item-label">{{ t('repoDetail.watchAll') }}</span>
              <span class="watch-dropdown__item-desc">
                {{ t('repoDetail.watchAllDescription') }}
              </span>
            </div>
          </button>
          <button
            type="button"
            class="watch-dropdown__item"
            :class="{ 'watch-dropdown__item--active': watchState === 'default' }"
            @click="setWatchState('default')"
          >
            <EyeIcon :size="14" />
            <div class="watch-dropdown__item-content">
              <span class="watch-dropdown__item-label">{{ t('repoDetail.watchNone') }}</span>
              <span class="watch-dropdown__item-desc">
                {{ t('repoDetail.watchDefaultDescription') }}
              </span>
            </div>
          </button>
          <button
            type="button"
            class="watch-dropdown__item"
            :class="{ 'watch-dropdown__item--active': watchState === 'ignore' }"
            @click="setWatchState('ignore')"
          >
            <XIcon :size="14" />
            <div class="watch-dropdown__item-content">
              <span class="watch-dropdown__item-label">{{ t('repoDetail.watchIgnore') }}</span>
              <span class="watch-dropdown__item-desc">
                {{ t('repoDetail.watchIgnoreDescription') }}
              </span>
            </div>
          </button>
        </div>
      </div>

      <slot name="actions" />
    </div>
  </div>

  <p v-if="actionError" class="repo-detail-header__action-error" role="alert">
    {{ actionError }}
  </p>

  <div class="repo-detail-header__identity">
    <div class="repo-detail-header__meta">
      <span class="repo-detail-header__full-name">{{ owner }}/{{ repo }}</span>
      <span v-if="repository.language" class="gp-tag gp-tag--link repo-detail-header__language">
        <span
          class="repo-detail-header__language-dot"
          :style="{ backgroundColor: languageColor }"
        />
        <span>{{ repository.language }}</span>
      </span>
      <span v-for="badge in repoBadges" :key="badge.label" class="gp-tag repo-detail-header__badge">
        <component :is="badge.icon" :size="13" />
        <span>{{ badge.label }}</span>
      </span>
    </div>

    <p v-if="forkedFrom" class="repo-detail-forked-from">
      <GitForkIcon :size="12" class="repo-detail-forked-from__icon" aria-hidden="true" />
      <span class="repo-detail-forked-from__label">{{ t('repoDetail.forkedFrom') }}</span>
      <a class="repo-detail-forked-from__link" href="#" @click.prevent="openParentRepository">
        {{ forkedFrom.fullName }}
      </a>
    </p>
  </div>

  <div v-if="repository.description" class="repo-detail-description">
    <p class="repo-detail-description__body">
      {{ repository.description }}
    </p>
  </div>
</template>

<style scoped lang="scss">
@use '~/assets/scss/pointer' as *;

.repo-detail-header__title-row {
  display: flex;
  align-items: center;
  gap: 1rem;
  margin-bottom: 1rem;
}

.repo-detail-header__icon {
  flex: 0 0 auto;
  color: var(--gitpulse-success);
}

.repo-detail-header__action-error {
  margin: -0.5rem 0 0.75rem;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--gitpulse-danger-soft);
  color: var(--gitpulse-danger);
  font-size: 12px;
}

.repo-detail-header__title {
  margin-bottom: 0;
  color: var(--gitpulse-text-strong);
  font-size: 2rem;
  font-weight: 800;
  line-height: 1.125;
  overflow-wrap: anywhere;
  letter-spacing: 0;
}

.repo-detail-header__actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-left: auto;
}

.repo-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--gitpulse-border);
  border-radius: 6px;
  background: var(--gitpulse-surface);
  color: var(--gitpulse-text-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background 0.12s ease,
    border-color 0.12s ease,
    color 0.12s ease;

  // The starred / watching wash is its own state. The idle hover must not
  // reach it, or the accent border and label drain to the neutral hover.
  @include hover-only {
    &:hover:not(:disabled):not(&--active) {
      background: var(--gitpulse-surface-hover);
      border-color: var(--gitpulse-border-strong);
      color: var(--gitpulse-text-strong);
    }
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &--active {
    background: var(--gitpulse-surface-active);
    border-color: var(--gitpulse-accent);
    color: var(--gitpulse-accent);

    @include hover-only {
      &:hover:not(:disabled) {
        background: color-mix(in srgb, var(--gitpulse-accent) 22%, var(--gitpulse-surface));
        border-color: var(--gitpulse-accent);
        color: var(--gitpulse-accent);
      }
    }
  }
}

.watch-dropdown-wrapper {
  position: relative;
}

.watch-dropdown {
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 100;
  min-width: 200px;
  margin-top: 4px;
  border: 1px solid var(--gitpulse-border);
  border-radius: 8px;
  background: var(--gitpulse-surface);
  box-shadow: var(--gitpulse-shadow-raised);
}

.watch-dropdown__item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: none;
  background: transparent;
  color: var(--gitpulse-text-muted);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.12s ease,
    color 0.12s ease;

  // surface-hover is nearly the panel color in light mode, so a row hover
  // painted with it reads as nothing. The current choice keeps its accent
  // and only deepens, instead of swapping to that wash.
  @include hover-only {
    &:hover:not(&--active) {
      background: var(--gitpulse-surface-active);
      color: var(--gitpulse-text-strong);
    }
  }

  &--active {
    background: var(--gitpulse-surface-active);
    color: var(--gitpulse-accent);

    @include hover-only {
      &:hover {
        background: color-mix(in srgb, var(--gitpulse-accent) 22%, var(--gitpulse-surface));
        color: var(--gitpulse-accent);
      }
    }
  }

  &:first-child {
    border-radius: 8px 8px 0 0;
  }

  &:last-child {
    border-radius: 0 0 8px 8px;
  }
}

.watch-dropdown__item-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.watch-dropdown__item-label {
  font-weight: 600;
}

.watch-dropdown__item-desc {
  color: var(--gitpulse-text-muted);
  font-size: 11px;
}

/* Full-name + badges (+ optional forked-from) share one vertical margin so
   fork and non-fork headers keep the same rhythm into the description. */
.repo-detail-header__identity {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.4rem;
  margin-bottom: 0.85rem;
}

.repo-detail-header__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  min-width: 0;
}

.repo-detail-header__full-name {
  margin-bottom: 0;
  color: var(--gitpulse-text-muted);
  font-size: 1rem;
  font-weight: 500;
  line-height: 1.25;
}

.repo-detail-header__language,
.repo-detail-header__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-weight: 600;
}

.repo-detail-header__language-dot {
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 999px;
}

.repo-detail-forked-from {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  column-gap: 0.35rem;
  row-gap: 0.15rem;
  max-width: 100%;
  margin: 0;
  padding: 0;
  font-size: 0.8125rem;
  line-height: 1.4;
  color: var(--gitpulse-text-muted);
}

.repo-detail-forked-from__icon {
  flex: 0 0 auto;
  opacity: 0.8;
  /* Optical align with the smaller caption text. */
  transform: translateY(0.5px);
}

.repo-detail-forked-from__label {
  flex: 0 0 auto;
  color: var(--gitpulse-text-muted);
}

.repo-detail-forked-from__link {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--gitpulse-text-strong);
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  transition: color 0.16s ease;

  @include hover-only {
    &:hover {
      color: var(--gitpulse-accent-hover);
      text-decoration: underline;
    }
  }

  &:focus-visible {
    outline: 2px solid var(--gitpulse-focus-ring, var(--gitpulse-link));
    outline-offset: 2px;
    border-radius: 2px;
  }
}

.repo-detail-description {
  max-width: 54rem;
  margin-bottom: 1rem;
}

.repo-detail-description__body {
  margin-bottom: 0;
  color: var(--gitpulse-text-strong);
  font-size: 1rem;
  line-height: 1.6;
}

@media screen and (max-width: 1024px) {
  .repo-detail-header__title-row {
    flex-wrap: wrap;
  }

  .repo-detail-header__actions {
    width: 100%;
    margin-top: 0.5rem;
    margin-left: 0;
    flex-wrap: wrap;
  }
}
</style>
