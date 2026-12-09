import { describe, expect, test } from 'bun:test';

import {
  CircleCheckIcon,
  CircleDotIcon,
  CircleMinusIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
} from '@lucide/vue';

import {
  DASHBOARD_NOTIFICATION_SUBJECT_TYPES,
  getDashboardSubjectStateVisual,
  getDashboardSubjectTypeVisual,
} from '../app/utils/getDashboardSubjectStateVisual';
import { shouldShowNotificationSubjectNumber } from '../app/utils/shouldShowNotificationSubjectNumber';

describe('dashboard Notification item presentation', () => {
  test('hides release ids from notification metadata', () => {
    expect(shouldShowNotificationSubjectNumber({ type: 'Release', number: 123456 })).toBe(false);
  });

  test('keeps user-facing numbers for issue-like notification subjects', () => {
    expect(shouldShowNotificationSubjectNumber({ type: 'Issue', number: 42 })).toBe(true);
    expect(shouldShowNotificationSubjectNumber({ type: 'PullRequest', number: 7 })).toBe(true);
    expect(shouldShowNotificationSubjectNumber({ type: 'Discussion', number: 3 })).toBe(true);
  });

  test('every notification subject type filter option resolves an icon', () => {
    expect(DASHBOARD_NOTIFICATION_SUBJECT_TYPES.length).toBeGreaterThan(0);

    for (const subjectType of DASHBOARD_NOTIFICATION_SUBJECT_TYPES) {
      expect(getDashboardSubjectTypeVisual(subjectType.value).icon).toBeDefined();
    }
  });

  test('uses draft icon for open draft pull requests', () => {
    expect(
      getDashboardSubjectStateVisual({
        isPullRequest: true,
        state: 'open',
        draft: true,
      })
    ).toMatchObject({
      icon: GitPullRequestDraftIcon,
      state: 'draft',
      label: 'Draft pull request',
    });

    expect(
      getDashboardSubjectStateVisual({
        isPullRequest: true,
        state: 'open',
        draft: false,
      }).icon
    ).toBe(GitPullRequestIcon);
  });

  test('distinguishes completed issues from other closed issues and reopened issues', () => {
    const visual = (state: 'open' | 'closed', stateReason?: string | null) =>
      getDashboardSubjectStateVisual({
        isPullRequest: false,
        subjectType: 'Issue',
        state,
        stateReason,
      });

    expect(visual('closed', 'completed')).toMatchObject({
      icon: CircleCheckIcon,
      state: 'closed',
      label: 'Completed issue',
      isCompleted: true,
      color: 'var(--gitpulse-purple)',
    });
    for (const reason of ['not_planned', 'duplicate', null, undefined]) {
      expect(visual('closed', reason).icon).toBe(CircleMinusIcon);
      expect(visual('closed', reason).color).toBe('var(--gitpulse-danger)');
    }
    expect(visual('open', 'completed').icon).toBe(CircleDotIcon);
  });
});
