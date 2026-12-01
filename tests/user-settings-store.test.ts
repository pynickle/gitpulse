import { describe, expect, mock, test } from 'bun:test';

import { computed, ref } from 'vue';

import * as tabGroups from '../shared/types/tab-groups';
import type { UserSettings, UserSettingsPatch } from '../shared/types/user-settings';

void mock.module('#shared/types/tab-groups', () => tabGroups);

const userSettingsUtils = await import('../shared/utils/user-settings');
void mock.module('#shared/utils/user-settings', () => userSettingsUtils);

const bundledFonts = await import('../shared/utils/bundled-fonts');
void mock.module('#shared/utils/bundled-fonts', () => bundledFonts);

const { createDefaultUserSettings, mergeUserSettingsPatch, normalizeUserSettings } =
  userSettingsUtils;
const { createInitialUserSettingsRequestState, createUserSettingsActions } =
  await import('../app/composables/user-settings/store');

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

const createDeferred = <T>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
};

const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const createSettings = (patch: UserSettingsPatch = {}): UserSettings => {
  return mergeUserSettingsPatch(createDefaultUserSettings(), patch);
};

const createHarness = (initialLogin: string | null = 'octocat') => {
  const login = ref(initialLogin);
  const settings = ref(createDefaultUserSettings());
  const confirmedSettings = ref(createDefaultUserSettings());
  const requestState = ref(createInitialUserSettingsRequestState());
  const loadRequests: Deferred<UserSettings>[] = [];
  const saveRequests: Array<{
    patch: UserSettingsPatch;
    deferred: Deferred<UserSettings>;
  }> = [];

  const store = createUserSettingsActions({
    activeLogin: computed(() => login.value),
    settings,
    confirmedSettings,
    requestState,
    api: {
      load() {
        const deferred = createDeferred<UserSettings>();
        loadRequests.push(deferred);
        return deferred.promise;
      },
      save(patch) {
        const deferred = createDeferred<UserSettings>();
        saveRequests.push({ patch, deferred });
        return deferred.promise;
      },
    },
  });

  return {
    login,
    settings,
    confirmedSettings,
    requestState,
    loadRequests,
    saveRequests,
    store,
  };
};

const markLoaded = (harness: ReturnType<typeof createHarness>, settings = createSettings()) => {
  harness.settings.value = settings;
  harness.confirmedSettings.value = settings;
  harness.requestState.value = {
    ...harness.requestState.value,
    status: 'loaded',
    activeLogin: harness.login.value,
    loadedLogin: harness.login.value,
    confirmedLogin: harness.login.value,
    loginRevision: harness.requestState.value.loginRevision + 1,
  };
};

describe('user settings store', () => {
  test('defaults and normalizes navigation link targets', () => {
    expect(createDefaultUserSettings().navigation).toEqual({
      linkTarget: 'gitpulse',
      previewSingleLinkedPullRequest: true,
      hideUnrequestedCopilot: true,
    });

    expect(normalizeUserSettings({}).navigation).toEqual({
      linkTarget: 'gitpulse',
      previewSingleLinkedPullRequest: true,
      hideUnrequestedCopilot: true,
    });
    expect(normalizeUserSettings({ navigation: { linkTarget: 'github' } }).navigation).toEqual({
      linkTarget: 'github',
      previewSingleLinkedPullRequest: true,
      hideUnrequestedCopilot: true,
    });
    expect(normalizeUserSettings({ navigation: { linkTarget: 'external' } }).navigation).toEqual({
      linkTarget: 'gitpulse',
      previewSingleLinkedPullRequest: true,
      hideUnrequestedCopilot: true,
    });
    expect(
      normalizeUserSettings({ navigation: { previewSingleLinkedPullRequest: false } }).navigation
    ).toEqual({
      linkTarget: 'gitpulse',
      previewSingleLinkedPullRequest: false,
      hideUnrequestedCopilot: true,
    });
    expect(
      normalizeUserSettings({ navigation: { previewSingleLinkedPullRequest: 'yes' } }).navigation
    ).toEqual({
      linkTarget: 'gitpulse',
      previewSingleLinkedPullRequest: true,
      hideUnrequestedCopilot: true,
    });
  });

  test('hides an unrequested Copilot review unless the reader turns it off', () => {
    expect(createDefaultUserSettings().navigation.hideUnrequestedCopilot).toBe(true);
    expect(normalizeUserSettings({}).navigation.hideUnrequestedCopilot).toBe(true);
    expect(
      normalizeUserSettings({ navigation: { hideUnrequestedCopilot: false } }).navigation
        .hideUnrequestedCopilot
    ).toBe(false);
    expect(
      normalizeUserSettings({ navigation: { hideUnrequestedCopilot: 'yes' } }).navigation
        .hideUnrequestedCopilot
    ).toBe(true);
  });

  test('defaults and normalizes composer layouts without changing settings version', () => {
    expect(createDefaultUserSettings().version).toBe(1);
    expect(createDefaultUserSettings().composer).toEqual({
      conversationDefaultLayout: 'split',
      reviewInlineDefaultLayout: 'tabbed',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });

    expect(normalizeUserSettings({}).composer).toEqual({
      conversationDefaultLayout: 'split',
      reviewInlineDefaultLayout: 'tabbed',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });
    expect(normalizeUserSettings({ composer: undefined }).version).toBe(1);
    expect(
      normalizeUserSettings({
        composer: { conversationDefaultLayout: 'tabbed' },
      }).composer
    ).toEqual({
      conversationDefaultLayout: 'tabbed',
      reviewInlineDefaultLayout: 'tabbed',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });
    expect(
      normalizeUserSettings({
        composer: { reviewInlineDefaultLayout: 'split' },
      }).composer
    ).toEqual({
      conversationDefaultLayout: 'split',
      reviewInlineDefaultLayout: 'split',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });
    expect(
      normalizeUserSettings({
        composer: { conversationDefaultLayout: 'stacked', reviewInlineDefaultLayout: 'stacked' },
      }).composer
    ).toEqual({
      conversationDefaultLayout: 'split',
      reviewInlineDefaultLayout: 'tabbed',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });

    const patchedConversation = mergeUserSettingsPatch(createDefaultUserSettings(), {
      composer: { conversationDefaultLayout: 'tabbed' },
    });
    expect(patchedConversation.composer).toEqual({
      conversationDefaultLayout: 'tabbed',
      reviewInlineDefaultLayout: 'tabbed',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });

    const patchedReviewInline = mergeUserSettingsPatch(patchedConversation, {
      composer: { reviewInlineDefaultLayout: 'split' },
    });
    expect(patchedReviewInline.composer).toEqual({
      conversationDefaultLayout: 'tabbed',
      reviewInlineDefaultLayout: 'split',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });
    expect(patchedReviewInline.version).toBe(1);
  });

  test('defaults and normalizes pr review code font sizes without losing font fields', () => {
    expect(createDefaultUserSettings().fonts.prReviewCodeFontSize).toBe(12);

    expect(normalizeUserSettings({}).fonts.prReviewCodeFontSize).toBe(12);
    expect(
      normalizeUserSettings({ fonts: { prReviewCodeFontSize: 14 } }).fonts.prReviewCodeFontSize
    ).toBe(14);
    expect(
      normalizeUserSettings({ fonts: { prReviewCodeFontSize: 999 } }).fonts.prReviewCodeFontSize
    ).toBe(12);
    expect(
      normalizeUserSettings({
        fonts: { appFont: 'misans-latin' },
      }).fonts
    ).toEqual({
      appFont: 'misans-latin',
      codeFont: 'maple-mono',
      appSystemFont: undefined,
      codeSystemFont: undefined,
      prReviewCodeFontSize: 12,
    });

    const patched = mergeUserSettingsPatch(createDefaultUserSettings(), {
      fonts: { prReviewCodeFontSize: 16 },
    });
    expect(patched.fonts.prReviewCodeFontSize).toBe(16);
    expect(patched.fonts.appFont).toBe('harmonyos-sans');
    expect(patched.fonts.codeFont).toBe('maple-mono');
  });

  test('migrates retired custom tab fields during settings normalization', () => {
    const settings = normalizeUserSettings({
      customTabs: [
        {
          id: 'tab-1',
          groupId: 'default',
          name: 'Review queue',
          subtitleMode: 'auto',
          source: 'github-search',
          query: {
            endpoint: 'issues',
            type: 'issues',
            syntax: 'is:issue state:open',
            sort: 'updated',
            order: 'desc',
          },
        },
        {
          id: 'tab-2',
          groupId: 'default',
          name: 'Labels',
          subtitleMode: 'auto',
          source: 'github-search',
          query: {
            endpoint: 'labels',
            type: 'issues',
            repositoryId: '12345',
            syntax: 'bug',
          },
        },
      ],
    });

    expect(settings.customTabs[0]?.query).toEqual({
      endpoint: 'issues',
      syntax: 'is:issue state:open',
      text: undefined,
      repo: undefined,
      org: undefined,
      user: undefined,
      labels: undefined,
      author: undefined,
      assignee: undefined,
      mentions: undefined,
      commenter: undefined,
      involves: undefined,
      milestone: undefined,
      scopes: undefined,
      visibility: undefined,
      archived: undefined,
      perPage: undefined,
      type: 'issues',
      state: undefined,
    });
    expect(settings.customTabs[1]?.query.syntax).toBe('repository_id:12345 bug');
    expect(settings.customTabs[1]?.query).not.toHaveProperty('repositoryId');
    expect(settings.customTabs.map((tab) => tab.subtitleMode)).toEqual(['none', 'none']);
  });

  test('normalizes notification todo items through settings patches', () => {
    const todoAddedAt = '2026-06-18T00:00:00.000Z';
    const todoUpdatedAt = '2026-06-17T12:00:00.000Z';
    const settings = createSettings({
      notificationTodos: [
        {
          id: 'todo-1',
          addedAt: todoAddedAt,
          notification: {
            id: '123',
            unread: true,
            updated_at: todoUpdatedAt,
            reason: 'mention',
            subject: {
              title: 'Fix the failing workflow',
              type: 'Issue',
              url: 'https://api.github.com/repos/owner/repo/issues/1',
              number: 1,
              state: 'open',
              issueType: { name: ' Bug ', color: ' red ' },
              labels: [{ name: 'bug', color: 'd73a4a' }],
              authorLogin: 'octocat',
              authorAvatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
              linkedPullRequestCount: 1,
              linkedPullRequest: { owner: 'owner', repo: 'repo', number: 9 },
            },
            repository: {
              full_name: 'owner/repo',
              url: 'https://api.github.com/repos/owner/repo',
              owner: {
                login: 'owner',
                avatar_url: 'https://avatars.githubusercontent.com/u/2?v=4',
              },
            },
          },
        },
        {
          id: '',
          addedAt: todoAddedAt,
          notification: { id: '' },
        },
      ],
    } as UserSettingsPatch);

    expect(settings.notificationTodos).toEqual([
      {
        id: 'todo-1',
        addedAt: todoAddedAt,
        notification: {
          id: '123',
          unread: false,
          updated_at: todoUpdatedAt,
          reason: 'mention',
          subject: {
            title: 'Fix the failing workflow',
            type: 'Issue',
            url: 'https://api.github.com/repos/owner/repo/issues/1',
            number: 1,
            state: 'open',
            issueType: { name: 'Bug', color: 'red' },
            labels: [{ name: 'bug', color: 'd73a4a' }],
            authorLogin: 'octocat',
            authorAvatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
            linkedPullRequestCount: 1,
            linkedPullRequest: { owner: 'owner', repo: 'repo', number: 9 },
          },
          repository: {
            full_name: 'owner/repo',
            url: 'https://api.github.com/repos/owner/repo',
            owner: {
              login: 'owner',
              avatar_url: 'https://avatars.githubusercontent.com/u/2?v=4',
            },
          },
        },
      },
    ]);
  });

  test('defaults and normalizes Release Timeline visibility without changing settings version', () => {
    expect(createDefaultUserSettings().version).toBe(1);
    expect(createDefaultUserSettings().releaseTimeline).toEqual({
      showReactions: true,
      showAssetsCount: false,
    });

    expect(normalizeUserSettings({}).releaseTimeline).toEqual({
      showReactions: true,
      showAssetsCount: false,
    });
    expect(normalizeUserSettings({ releaseTimeline: undefined }).version).toBe(1);
    expect(
      normalizeUserSettings({
        releaseTimeline: { showReactions: false },
      }).releaseTimeline
    ).toEqual({
      showReactions: false,
      showAssetsCount: false,
    });
    expect(
      normalizeUserSettings({
        releaseTimeline: { showReactions: 'no' },
      }).releaseTimeline
    ).toEqual({
      showReactions: true,
      showAssetsCount: false,
    });

    const patchedOff = mergeUserSettingsPatch(createDefaultUserSettings(), {
      releaseTimeline: { showReactions: false, showAssetsCount: true },
    });
    expect(patchedOff.releaseTimeline).toEqual({
      showReactions: false,
      showAssetsCount: true,
    });

    const patchedOn = mergeUserSettingsPatch(patchedOff, {
      releaseTimeline: { showReactions: true },
    });
    expect(patchedOn.releaseTimeline).toEqual({
      showReactions: true,
      showAssetsCount: true,
    });
    expect(patchedOn.version).toBe(1);
  });

  test('defaults Followed Repository View to Compact and keeps a saved Detailed choice', () => {
    expect(createDefaultUserSettings().releaseFollows).toEqual({ view: 'compact' });
    expect(normalizeUserSettings({}).releaseFollows).toEqual({ view: 'compact' });
    expect(normalizeUserSettings({ releaseFollows: { view: 'detailed' } }).releaseFollows).toEqual({
      view: 'detailed',
    });
    expect(normalizeUserSettings({ releaseFollows: { view: 'grid' } }).releaseFollows).toEqual({
      view: 'compact',
    });

    const detailed = mergeUserSettingsPatch(createDefaultUserSettings(), {
      releaseFollows: { view: 'detailed' },
    });
    expect(detailed.releaseFollows).toEqual({ view: 'detailed' });
    expect(detailed.followedRepositories).toEqual([]);
    expect(
      mergeUserSettingsPatch(detailed, { releaseFollows: { view: 'compact' } }).releaseFollows
    ).toEqual({ view: 'compact' });
  });

  test('keeps the one-shot swipe demonstration flag per user, defaulting to unseen', () => {
    expect(createDefaultUserSettings().onboarding).toEqual({ notificationTodoSwipeSeen: false });
    expect(normalizeUserSettings({}).onboarding).toEqual({ notificationTodoSwipeSeen: false });
    expect(
      normalizeUserSettings({ onboarding: { notificationTodoSwipeSeen: true } }).onboarding
    ).toEqual({ notificationTodoSwipeSeen: true });
    expect(
      normalizeUserSettings({ onboarding: { notificationTodoSwipeSeen: 'yes' } }).onboarding
    ).toEqual({ notificationTodoSwipeSeen: false });

    const spent = mergeUserSettingsPatch(createDefaultUserSettings(), {
      onboarding: { notificationTodoSwipeSeen: true },
    });
    expect(spent.onboarding).toEqual({ notificationTodoSwipeSeen: true });

    // Another section's save must not resurrect the first visit.
    const preserved = mergeUserSettingsPatch(spent, { fonts: { appFont: 'misans-latin' } });
    expect(preserved.onboarding).toEqual({ notificationTodoSwipeSeen: true });
  });

  test('defaults and normalizes Followed Repositories through settings patches', () => {
    expect(createDefaultUserSettings().followedRepositories).toEqual([]);
    expect(normalizeUserSettings({}).followedRepositories).toEqual([]);
    expect(normalizeUserSettings({ followedRepositories: undefined }).followedRepositories).toEqual(
      []
    );

    const normalized = normalizeUserSettings({
      followedRepositories: [
        { id: 'R_new', owner: ' octo ', name: ' widgets ' },
        { id: 'R_new', owner: 'octo', name: 'duplicate' },
        { id: '', owner: 'octo', name: 'invalid' },
        { id: 'R_old', owner: 'hubot', name: 'scripts' },
      ],
    });
    expect(normalized.followedRepositories).toEqual([
      { id: 'R_new', owner: 'octo', name: 'widgets' },
      { id: 'R_old', owner: 'hubot', name: 'scripts' },
    ]);

    const patched = mergeUserSettingsPatch(createDefaultUserSettings(), {
      followedRepositories: [{ id: 'R_one', owner: 'octo', name: 'one' }],
    });
    expect(patched.followedRepositories).toEqual([{ id: 'R_one', owner: 'octo', name: 'one' }]);

    const preserved = mergeUserSettingsPatch(patched, { fonts: { appFont: 'misans-latin' } });
    expect(preserved.followedRepositories).toEqual([{ id: 'R_one', owner: 'octo', name: 'one' }]);
    expect(preserved.fonts.appFont).toBe('misans-latin');
  });

  test('ignores stale load responses after the active login changes', async () => {
    const harness = createHarness('octocat');

    const firstLoad = harness.store.loadSettings();
    expect(harness.loadRequests).toHaveLength(1);
    expect(harness.requestState.value.status).toBe('loading');

    harness.login.value = 'hubot';
    const secondLoad = harness.store.loadSettings();
    expect(harness.loadRequests).toHaveLength(2);

    harness.loadRequests[0]?.resolve(createSettings({ fonts: { appFont: 'misans-latin' } }));
    await expect(firstLoad).resolves.toBeNull();
    expect(harness.settings.value.fonts.appFont).toBe('harmonyos-sans');
    expect(harness.requestState.value.loadedLogin).toBeNull();

    harness.loadRequests[1]?.resolve(createSettings({ fonts: { codeFont: 'jetbrains-mono' } }));
    await expect(secondLoad).resolves.toMatchObject({
      fonts: { codeFont: 'jetbrains-mono' },
    });
    expect(harness.settings.value.fonts.codeFont).toBe('jetbrains-mono');
    expect(harness.requestState.value.loadedLogin).toBe('hubot');
  });

  test('rolls back the latest optimistic save when it fails', async () => {
    const harness = createHarness('octocat');
    const confirmed = createSettings({ fonts: { appFont: 'harmonyos-sans' } });
    markLoaded(harness, confirmed);

    const save = harness.store.updateSettings({ fonts: { appFont: 'misans-latin' } });
    await tick();

    expect(harness.settings.value.fonts.appFont).toBe('misans-latin');
    expect(harness.requestState.value.status).toBe('saving');
    expect(harness.saveRequests).toHaveLength(1);

    harness.saveRequests[0]?.deferred.reject(new Error('write failed'));
    await expect(save).resolves.toBeNull();

    expect(harness.settings.value.fonts.appFont).toBe('harmonyos-sans');
    expect(harness.requestState.value.status).toBe('error');
    expect(harness.requestState.value.pendingSaves).toBe(0);
    expect(harness.requestState.value.error).toBe('write failed');
  });

  test('persists appearance settings with optimistic save normalization', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness);

    const save = harness.store.updateAppearance({
      shikiLightTheme: 'vitesse-light',
      shikiDarkTheme: 'nord',
    });
    await tick();

    expect(harness.settings.value.appearance).toEqual({
      shikiLightTheme: 'vitesse-light',
      shikiDarkTheme: 'nord',
    });
    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.saveRequests[0]?.patch).toEqual({
      appearance: {
        shikiLightTheme: 'vitesse-light',
        shikiDarkTheme: 'nord',
      },
    });

    harness.saveRequests[0]?.deferred.resolve(
      createSettings({
        appearance: {
          shikiLightTheme: 'vitesse-light',
          shikiDarkTheme: 'nord',
        },
      })
    );
    await expect(save).resolves.toMatchObject({
      appearance: {
        shikiLightTheme: 'vitesse-light',
        shikiDarkTheme: 'nord',
      },
    });
  });

  test('persists notification behavior settings with optimistic save normalization', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness);

    const save = harness.store.updateNotificationBehavior({
      readMarkMode: 'immediate',
      readMarkDelaySeconds: 15,
    });
    await tick();

    expect(harness.settings.value.notificationBehavior).toEqual({
      readMarkMode: 'immediate',
      readMarkDelaySeconds: 15,
    });
    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.saveRequests[0]?.patch).toEqual({
      notificationBehavior: {
        readMarkMode: 'immediate',
        readMarkDelaySeconds: 15,
      },
    });

    harness.saveRequests[0]?.deferred.resolve(
      createSettings({
        notificationBehavior: {
          readMarkMode: 'immediate',
          readMarkDelaySeconds: 15,
        },
      })
    );
    await expect(save).resolves.toMatchObject({
      notificationBehavior: {
        readMarkMode: 'immediate',
        readMarkDelaySeconds: 15,
      },
    });
  });

  test('persists composer settings with optimistic save normalization', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness);

    const save = harness.store.updateComposer({ conversationDefaultLayout: 'tabbed' });
    await tick();

    expect(harness.settings.value.composer).toEqual({
      conversationDefaultLayout: 'tabbed',
      reviewInlineDefaultLayout: 'tabbed',
      conversationMobileDefaultLayout: 'tabbed',
      reviewInlineMobileDefaultLayout: 'tabbed',
    });
    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.saveRequests[0]?.patch).toEqual({
      composer: {
        conversationDefaultLayout: 'tabbed',
      },
    });

    harness.saveRequests[0]?.deferred.resolve(
      createSettings({
        composer: {
          conversationDefaultLayout: 'tabbed',
          reviewInlineDefaultLayout: 'tabbed',
        },
      })
    );
    await expect(save).resolves.toMatchObject({
      composer: {
        conversationDefaultLayout: 'tabbed',
        reviewInlineDefaultLayout: 'tabbed',
      },
    });
  });

  test('persists Release Timeline settings with optimistic save normalization', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness);

    const save = harness.store.updateReleaseTimeline({
      showReactions: false,
      showAssetsCount: true,
    });
    await tick();

    expect(harness.settings.value.releaseTimeline).toEqual({
      showReactions: false,
      showAssetsCount: true,
    });
    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.saveRequests[0]?.patch).toEqual({
      releaseTimeline: {
        showReactions: false,
        showAssetsCount: true,
      },
    });

    harness.saveRequests[0]?.deferred.resolve(
      createSettings({
        releaseTimeline: {
          showReactions: false,
        },
      })
    );
    await expect(save).resolves.toMatchObject({
      releaseTimeline: {
        showReactions: false,
      },
    });
  });

  test('persists navigation settings with optimistic save normalization', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness);

    const save = harness.store.updateNavigation({ linkTarget: 'github' });
    await tick();

    expect(harness.settings.value.navigation).toEqual({
      linkTarget: 'github',
      previewSingleLinkedPullRequest: true,
      hideUnrequestedCopilot: true,
    });
    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.saveRequests[0]?.patch).toEqual({
      navigation: {
        linkTarget: 'github',
      },
    });

    harness.saveRequests[0]?.deferred.resolve(
      createSettings({
        navigation: {
          linkTarget: 'github',
        },
      })
    );
    await expect(save).resolves.toMatchObject({
      navigation: {
        linkTarget: 'github',
      },
    });
  });

  test('does not run queued saves for a previous login after a login switch', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness);

    const firstSave = harness.store.updateSettings({ fonts: { appFont: 'misans-latin' } });
    await tick();
    const secondSave = harness.store.updateSettings({ fonts: { codeFont: 'jetbrains-mono' } });
    await tick();

    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.requestState.value.pendingSaves).toBe(2);

    harness.login.value = 'hubot';
    harness.store.handleLoginChanged();
    expect(harness.requestState.value.activeLogin).toBe('hubot');
    expect(harness.requestState.value.pendingSaves).toBe(0);

    harness.saveRequests[0]?.deferred.resolve(
      createSettings({ fonts: { appFont: 'misans-latin' } })
    );

    await expect(firstSave).resolves.toMatchObject({
      fonts: { appFont: 'misans-latin' },
    });
    await expect(secondSave).resolves.toBeNull();

    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.settings.value).toEqual(createDefaultUserSettings());
    expect(harness.requestState.value.loadedLogin).toBeNull();
  });

  test('starts saves for a new login without waiting for a hung previous save', async () => {
    const harness = createHarness('octocat');
    markLoaded(harness, createSettings({ fonts: { appFont: 'harmonyos-sans' } }));

    const firstSave = harness.store.updateSettings({ fonts: { appFont: 'misans-latin' } });
    await tick();

    expect(harness.saveRequests).toHaveLength(1);
    expect(harness.requestState.value.status).toBe('saving');

    harness.login.value = 'hubot';
    harness.store.handleLoginChanged();
    markLoaded(harness, createSettings({ fonts: { codeFont: 'fira-code' } }));

    const secondSave = harness.store.updateSettings({ fonts: { codeFont: 'jetbrains-mono' } });
    await tick();

    expect(harness.saveRequests).toHaveLength(2);
    expect(harness.saveRequests[1]?.patch).toEqual({ fonts: { codeFont: 'jetbrains-mono' } });
    expect(harness.settings.value.fonts.appFont).toBe('harmonyos-sans');
    expect(harness.settings.value.fonts.codeFont).toBe('jetbrains-mono');

    harness.saveRequests[0]?.deferred.reject(new Error('stale write failed'));
    await expect(firstSave).resolves.toBeNull();

    expect(harness.settings.value.fonts.codeFont).toBe('jetbrains-mono');
    expect(harness.requestState.value.activeLogin).toBe('hubot');
    expect(harness.requestState.value.loadedLogin).toBe('hubot');
    expect(harness.requestState.value.error).toBeNull();

    harness.saveRequests[1]?.deferred.resolve(
      createSettings({ fonts: { codeFont: 'jetbrains-mono' } })
    );
    await expect(secondSave).resolves.toMatchObject({
      fonts: { codeFont: 'jetbrains-mono' },
    });

    expect(harness.settings.value.fonts.codeFont).toBe('jetbrains-mono');
    expect(harness.requestState.value.status).toBe('loaded');
    expect(harness.requestState.value.pendingSaves).toBe(0);
    expect(harness.requestState.value.error).toBeNull();
  });
});
