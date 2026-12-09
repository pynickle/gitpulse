import { afterAll, describe, expect, test } from 'bun:test';

import {
  parsePersonalUnlockBody,
  parseTokenAuthBody,
} from '../server/utils/auth-request-validation-utils';
import { normalizeReactionMutationBody } from '../server/utils/github-reaction-utils';
import { parseNotificationSubjectTargetsBody } from '../server/utils/notification-subject-state-validation-utils';
import { normalizeMergePullRequestBody } from '../server/utils/pr-merge-status-utils';
import { normalizeReviewerRequestBody } from '../server/utils/pr-reviewers-utils';
import {
  parseIssueAssigneesBody,
  parseIssueLabelsBody,
  parseIssueLockBody,
  parseIssueTypeBody,
  parseRepoSubscriptionBody,
  parseRequiredBodyText,
  parseReviewThreadResolveBody,
} from '../server/utils/repo-request-validation-utils';
import { parseUserSettingsPatchBody } from '../server/utils/user-settings-validation-utils';
import { patchGlobals } from './helpers/globals';

type CreateErrorInput = {
  statusCode: number;
  statusMessage: string;
  data?: unknown;
};

const restoreGlobals = patchGlobals({
  createError: (input: CreateErrorInput) => Object.assign(new Error(input.statusMessage), input),
});

afterAll(() => {
  restoreGlobals();
});

describe('server Zod request validation', () => {
  test('normalizes reaction mutation bodies with target-specific content rules', () => {
    expect(normalizeReactionMutationBody({ content: ' rocket ' }, 'release')).toEqual({
      content: 'rocket',
    });

    expect(() => normalizeReactionMutationBody({}, 'issue')).toThrow(
      'Invalid reaction request body'
    );
    expect(() => normalizeReactionMutationBody('rocket', 'issue')).toThrow(
      'Invalid reaction request body'
    );
    expect(() => normalizeReactionMutationBody({ content: '-1' }, 'release')).toThrow(
      'Invalid reaction request body'
    );
    expect(() =>
      normalizeReactionMutationBody({ content: 'rocket', extra: true }, 'release')
    ).toThrow('Invalid reaction request body');
  });

  test('normalizes pull request merge bodies with typed method and optional text', () => {
    expect(
      normalizeMergePullRequestBody({
        method: 'squash',
        commitTitle: '  Ship Zod validation ',
        commitMessage: ' Trim me ',
      })
    ).toEqual({
      method: 'squash',
      commitTitle: 'Ship Zod validation',
      commitMessage: 'Trim me',
    });

    expect(() => normalizeMergePullRequestBody({ method: 'fast-forward' })).toThrow(
      'Invalid pull request merge request body'
    );
    expect(() => normalizeMergePullRequestBody({ method: 'squash', commitMessage: 42 })).toThrow(
      'Invalid pull request merge request body'
    );
    expect(() => normalizeMergePullRequestBody({ method: 'squash', extra: true })).toThrow(
      'Invalid pull request merge request body'
    );
  });

  test('normalizes reviewer request bodies with strict Zod errors', () => {
    expect(
      normalizeReviewerRequestBody({
        reviewers: [' Alice ', 'alice', 'Bob'],
        teamReviewers: ['Core'],
      })
    ).toEqual({
      reviewers: ['Alice', 'Bob'],
      teamReviewers: ['Core'],
    });

    expect(() => normalizeReviewerRequestBody({ reviewers: 'alice' })).toThrow(
      'Invalid reviewer request body'
    );
    expect(() => normalizeReviewerRequestBody({ reviewers: [42] })).toThrow(
      'Invalid reviewer request body'
    );
    expect(() => normalizeReviewerRequestBody({ reviewers: [' '] })).toThrow(
      'Invalid reviewer request body'
    );
    expect(() => normalizeReviewerRequestBody({})).toThrow('Invalid reviewer request body');
    expect(() => normalizeReviewerRequestBody({ reviewers: ['alice'], extra: true })).toThrow(
      'Invalid reviewer request body'
    );
    expect(
      normalizeReviewerRequestBody({ reviewers: ['Copilot'], copilotReviewEffort: 'max' })
    ).toEqual({
      reviewers: ['Copilot'],
      teamReviewers: [],
      copilotReviewEffort: 'max',
    });
    expect(() =>
      normalizeReviewerRequestBody({ reviewers: ['alice'], copilotReviewEffort: 'max' })
    ).toThrow('Invalid reviewer request body');
    expect(() =>
      normalizeReviewerRequestBody({ reviewers: ['Copilot'], copilotReviewEffort: 'high' })
    ).toThrow('Invalid reviewer request body');
  });

  test('validates settings patches with concrete strict schemas', () => {
    const validPatch = {
      fonts: {
        appFont: 'system',
        codeFont: 'maple-mono',
        appSystemFont: '  Inter  ',
      },
      appearance: {
        shikiLightTheme: 'vitesse-light',
        shikiDarkTheme: 'nord',
      },
      notificationBehavior: {
        readMarkMode: 'delayed',
        readMarkDelaySeconds: 15,
      },
      navigation: {
        linkTarget: 'github',
      },
      tabGroups: [
        {
          id: 'default',
          name: 'General',
          parentId: null,
          collapsed: false,
          source: 'github-search',
        },
      ],
      customTabs: [
        {
          id: 'tab-1',
          groupId: 'default',
          name: 'My PRs',
          subtitle: ' Needs review ',
          subtitleMode: 'custom',
          source: 'github-search',
          query: {
            type: 'pulls',
            state: 'open',
            labels: [' review '],
            scopes: ['title', 'body'],
            archived: 'exclude',
            perPage: 20,
            draft: 'ready',
            review: 'required',
            base: ' main ',
          },
        },
      ],
      followedRepositories: [
        {
          id: ' R_kgDONew ',
          owner: ' octo ',
          name: ' widgets ',
        },
      ],
      notificationTodos: [
        {
          id: 'todo-1',
          addedAt: '2026-06-18T00:00:00.000Z',
          notification: {
            id: '123',
            unread: false,
            updated_at: '2026-06-17T12:00:00.000Z',
            subject: {
              title: ' Fix workflow ',
              type: 'Issue',
              url: ' https://api.github.com/repos/owner/repo/issues/1 ',
              number: 1,
              state: 'open',
              isAnswered: true,
              stateStatus: 'loaded',
              issueType: { name: ' Bug ', color: ' red ' },
              labels: [{ name: ' bug ', color: 'd73a4a' }],
              authorLogin: ' octocat ',
              authorAvatarUrl: ' https://avatars.githubusercontent.com/u/1?v=4 ',
              linkedPullRequestCount: 1,
              linkedPullRequest: { owner: ' owner ', repo: ' repo ', number: 9 },
            },
            repository: {
              full_name: ' owner/repo ',
              url: ' https://api.github.com/repos/owner/repo ',
              owner: {
                login: ' owner ',
                avatar_url: ' https://avatars.githubusercontent.com/u/2?v=4 ',
              },
            },
          },
        },
      ],
    };

    expect(parseUserSettingsPatchBody(validPatch)).toEqual({
      fonts: {
        appFont: 'system',
        codeFont: 'maple-mono',
        appSystemFont: 'Inter',
      },
      appearance: {
        shikiLightTheme: 'vitesse-light',
        shikiDarkTheme: 'nord',
      },
      notificationBehavior: {
        readMarkMode: 'delayed',
        readMarkDelaySeconds: 15,
      },
      navigation: {
        linkTarget: 'github',
      },
      tabGroups: [
        {
          id: 'default',
          name: 'General',
          parentId: null,
          collapsed: false,
          source: 'github-search',
        },
      ],
      customTabs: [
        {
          id: 'tab-1',
          groupId: 'default',
          name: 'My PRs',
          subtitle: 'Needs review',
          subtitleMode: 'custom',
          source: 'github-search',
          query: {
            type: 'pulls',
            state: 'open',
            labels: ['review'],
            scopes: ['title', 'body'],
            archived: 'exclude',
            perPage: 20,
            draft: 'ready',
            review: 'required',
            base: 'main',
          },
        },
      ],
      followedRepositories: [
        {
          id: 'R_kgDONew',
          owner: 'octo',
          name: 'widgets',
        },
      ],
      notificationTodos: [
        {
          id: 'todo-1',
          addedAt: '2026-06-18T00:00:00.000Z',
          notification: {
            id: '123',
            unread: false,
            updated_at: '2026-06-17T12:00:00.000Z',
            subject: {
              title: 'Fix workflow',
              type: 'Issue',
              url: 'https://api.github.com/repos/owner/repo/issues/1',
              number: 1,
              state: 'open',
              isAnswered: true,
              stateStatus: 'loaded',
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
      ],
    });

    expect(parseUserSettingsPatchBody({ fonts: { appFont: 'geist-sans' } })).toEqual({
      fonts: { appFont: 'geist-sans' },
    });
    expect(() => parseUserSettingsPatchBody({ fonts: { appFont: 'invalid' } })).toThrow(
      'Invalid settings request body'
    );
    expect(() =>
      parseUserSettingsPatchBody({ appearance: { shikiLightTheme: 'github-dark' } })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        notificationBehavior: { readMarkMode: 'unknown' },
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        notificationBehavior: { readMarkDelaySeconds: 11 },
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        navigation: { linkTarget: 'external' },
      })
    ).toThrow('Invalid settings request body');
    expect(
      parseUserSettingsPatchBody({
        navigation: { previewSingleLinkedPullRequest: false },
      })
    ).toEqual({
      navigation: { previewSingleLinkedPullRequest: false },
    });
    expect(() =>
      parseUserSettingsPatchBody({
        navigation: { linkTarget: 'github', extra: true },
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        navigation: { previewSingleLinkedPullRequest: 'yes' },
      })
    ).toThrow('Invalid settings request body');
    expect(
      parseUserSettingsPatchBody({
        navigation: { hideUnrequestedCopilot: false },
      })
    ).toEqual({
      navigation: { hideUnrequestedCopilot: false },
    });
    expect(() =>
      parseUserSettingsPatchBody({
        navigation: { hideUnrequestedCopilot: 'yes' },
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        tabGroups: [{ id: 'default', name: 'General', extra: true }],
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        customTabs: [
          {
            id: 'tab-1',
            groupId: 'default',
            name: 'My PRs',
            subtitle: 'Should not be here',
            subtitleMode: 'none',
            source: 'github-search',
            query: { type: 'issues', state: 'open' },
          },
        ],
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        customTabs: [
          {
            id: 'tab-1',
            groupId: 'default',
            name: 'My PRs',
            subtitleMode: 'none',
            source: 'github-search',
            query: { type: 'issues', sort: 'updated' },
          },
        ],
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        notificationTodos: [
          {
            id: 'todo-1',
            addedAt: '2026-06-18T00:00:00.000Z',
            notification: { id: '123' },
            extra: true,
          },
        ],
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        followedRepositories: [{ id: 'R_1', owner: 'octo', name: 'widgets', extra: true }],
      })
    ).toThrow('Invalid settings request body');
    expect(
      parseUserSettingsPatchBody({
        composer: { conversationDefaultLayout: 'tabbed' },
      })
    ).toEqual({
      composer: { conversationDefaultLayout: 'tabbed' },
    });
    expect(
      parseUserSettingsPatchBody({
        composer: { reviewInlineMobileDefaultLayout: 'split' },
      })
    ).toEqual({
      composer: { reviewInlineMobileDefaultLayout: 'split' },
    });
    expect(
      parseUserSettingsPatchBody({
        releaseTimeline: { showReactions: false, showAssetsCount: true },
      })
    ).toEqual({
      releaseTimeline: { showReactions: false, showAssetsCount: true },
    });
    expect(() =>
      parseUserSettingsPatchBody({
        releaseTimeline: { showReactions: 'no' },
      })
    ).toThrow('Invalid settings request body');
    expect(parseUserSettingsPatchBody({ releaseFollows: { view: 'detailed' } })).toEqual({
      releaseFollows: { view: 'detailed' },
    });
    expect(() => parseUserSettingsPatchBody({ releaseFollows: { view: 'grid' } })).toThrow(
      'Invalid settings request body'
    );
    expect(parseUserSettingsPatchBody({ onboarding: { notificationTodoSwipeSeen: true } })).toEqual(
      {
        onboarding: { notificationTodoSwipeSeen: true },
      }
    );
    expect(() =>
      parseUserSettingsPatchBody({ onboarding: { notificationTodoSwipeSeen: 'yes' } })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        composer: { conversationDefaultLayout: 'stacked' },
      })
    ).toThrow('Invalid settings request body');
    expect(
      parseUserSettingsPatchBody({
        fonts: { prReviewCodeFontSize: 14 },
      })
    ).toEqual({
      fonts: { prReviewCodeFontSize: 14 },
    });
    expect(() =>
      parseUserSettingsPatchBody({
        fonts: { prReviewCodeFontSize: 13.5 },
      })
    ).toThrow('Invalid settings request body');
    expect(() =>
      parseUserSettingsPatchBody({
        fonts: { prReviewCodeFontSize: 999 },
      })
    ).toThrow('Invalid settings request body');
  });

  test('validates repository mutation bodies with strict schemas', () => {
    expect(parseRequiredBodyText({ body: '  Looks good  ' }, 'Invalid comment request body')).toBe(
      'Looks good'
    );
    expect(parseIssueLabelsBody({ labels: [' bug ', 'needs triage'] })).toEqual([
      'bug',
      'needs triage',
    ]);
    expect(parseIssueLabelsBody({ labels: [] })).toEqual([]);
    expect(parseIssueTypeBody({ type: ' Bug ' })).toBe('Bug');
    expect(parseIssueTypeBody({ type: null })).toBeNull();
    expect(parseIssueAssigneesBody({ assignees: [' Alice ', 'alice', 'Bob'] })).toEqual([
      'Alice',
      'Bob',
    ]);
    expect(parseIssueLockBody({ lock_reason: 'resolved' })).toBe('resolved');
    expect(parseIssueLockBody({})).toBeUndefined();
    expect(parseReviewThreadResolveBody({ resolved: false })).toBe(false);

    expect(() => parseRequiredBodyText({ body: '' }, 'Invalid comment request body')).toThrow(
      'Invalid comment request body'
    );
    expect(() =>
      parseRequiredBodyText({ body: 'ok', extra: true }, 'Invalid comment request body')
    ).toThrow('Invalid comment request body');
    expect(() => parseIssueLabelsBody({ labels: 'bug' })).toThrow(
      'Invalid issue labels request body'
    );
    expect(() => parseIssueLabelsBody({ labels: [' '] })).toThrow(
      'Invalid issue labels request body'
    );
    expect(() => parseIssueTypeBody({ type: '' })).toThrow('Invalid issue type request body');
    expect(() => parseIssueTypeBody({ type: 'Bug', extra: true })).toThrow(
      'Invalid issue type request body'
    );
    expect(() => parseIssueAssigneesBody({ assignees: 'alice' })).toThrow(
      'Invalid issue assignees request body'
    );
    expect(() => parseIssueAssigneesBody({ assignees: [] })).toThrow(
      'Invalid issue assignees request body'
    );
    expect(() => parseIssueAssigneesBody({ assignees: [' '] })).toThrow(
      'Invalid issue assignees request body'
    );
    expect(() => parseIssueAssigneesBody({ assignees: ['alice'], extra: true })).toThrow(
      'Invalid issue assignees request body'
    );
    expect(() => parseIssueLockBody({ lock_reason: 'invalid' })).toThrow(
      'Invalid issue lock request body'
    );
    expect(() => parseReviewThreadResolveBody({ resolved: 'true' })).toThrow(
      'Invalid review thread resolve request body'
    );
  });

  test('validates route request body parsers that feed server handlers', () => {
    expect(parseTokenAuthBody({ token: '  ghp_test  ' })).toBe('ghp_test');
    expect(parsePersonalUnlockBody({ password: ' secret ', remember: true })).toEqual({
      password: 'secret',
      remember: true,
    });
    expect(parsePersonalUnlockBody({})).toEqual({ password: '', remember: false });
    expect(parseRepoSubscriptionBody({ subscribed: true, ignored: false })).toEqual({
      subscribed: true,
      ignored: false,
    });
    expect(
      parseNotificationSubjectTargetsBody({
        targets: [
          {
            key: ' issue:octocat/hello/1 ',
            owner: ' octocat ',
            repo: ' hello ',
            type: 'issues',
            number: 1,
          },
          {
            key: ' discussion:octocat/hello/2 ',
            owner: ' octocat ',
            repo: ' hello ',
            type: 'discussions',
            number: 2,
          },
        ],
      })
    ).toEqual([
      {
        key: 'issue:octocat/hello/1',
        owner: 'octocat',
        repo: 'hello',
        type: 'issues',
        number: 1,
      },
      {
        key: 'discussion:octocat/hello/2',
        owner: 'octocat',
        repo: 'hello',
        type: 'discussions',
        number: 2,
      },
    ]);

    expect(() => parseTokenAuthBody({ token: '' })).toThrow('Invalid token request body');
    expect(() => parsePersonalUnlockBody({ password: '', remember: false })).toThrow(
      'Invalid request body'
    );
    expect(() => parsePersonalUnlockBody({ remember: 'yes' })).toThrow('Invalid request body');
    expect(() => parseRepoSubscriptionBody({ subscribed: true })).toThrow(
      'Invalid subscription request body'
    );
    expect(() =>
      parseNotificationSubjectTargetsBody({
        targets: Array.from({ length: 51 }, (_, index) => ({
          key: `issue:${index}`,
          owner: 'octocat',
          repo: 'hello',
          type: 'issues',
          number: index + 1,
        })),
      })
    ).toThrow('Invalid notification subject state request body');
    expect(() =>
      parseNotificationSubjectTargetsBody({
        targets: [
          {
            key: 'issue:octocat/hello/1',
            owner: 'octocat',
            repo: 'hello',
            type: 'issues',
            number: 0,
          },
        ],
      })
    ).toThrow('Invalid notification subject state request body');
  });
});
