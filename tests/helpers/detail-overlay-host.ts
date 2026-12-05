import { ref, shallowRef, type Ref } from 'vue';

import type {
  DetailOverlayHostActions,
  DetailOverlayHostModel,
} from '../../app/composables/useDashboardDetails';
import type { DiscussionDetailPayload } from '../../shared/types/discussions';
import type { IssueDetailPayload } from '../../shared/types/issues';
import type { DashboardNotification } from '../../shared/types/notifications';
import type { PullRequestDetailViewModel } from '../../shared/types/pulls';
import type { ReleaseDetailPayload } from '../../shared/types/releases';
import type { RepositoryDetailPayload } from '../../shared/types/repos';

export interface MutableDetailOverlayPaneState<TData> {
  visible: Ref<boolean>;
  data: Ref<TData | null>;
  error: Ref<string>;
  loading: Ref<boolean>;
  key: Ref<string>;
}

export interface MutableDetailOverlayHostModel extends DetailOverlayHostModel {
  panes: {
    issue: MutableDetailOverlayPaneState<IssueDetailPayload>;
    pullRequest: MutableDetailOverlayPaneState<PullRequestDetailViewModel>;
    discussion: MutableDetailOverlayPaneState<DiscussionDetailPayload>;
    release: MutableDetailOverlayPaneState<ReleaseDetailPayload>;
    repository: MutableDetailOverlayPaneState<RepositoryDetailPayload>;
  };
  isPullRequestReviewRoute: Ref<boolean>;
  sourceNotification: Ref<DashboardNotification | null>;
  actions: DetailOverlayHostActions;
}

const createPane = <TData>(): MutableDetailOverlayPaneState<TData> => ({
  visible: ref(false),
  data: shallowRef<TData | null>(null),
  error: ref(''),
  loading: ref(false),
  key: ref(''),
});

const noop = () => {};

export const createDetailOverlayHostModel = (
  actions: Partial<DetailOverlayHostActions> = {}
): MutableDetailOverlayHostModel => ({
  panes: {
    issue: createPane<IssueDetailPayload>(),
    pullRequest: createPane<PullRequestDetailViewModel>(),
    discussion: createPane<DiscussionDetailPayload>(),
    release: createPane<ReleaseDetailPayload>(),
    repository: createPane<RepositoryDetailPayload>(),
  },
  isPullRequestReviewRoute: ref(false),
  sourceNotification: shallowRef<DashboardNotification | null>(null),
  actions: {
    back: noop,
    home: noop,
    retry: noop,
    switchIssue: noop,
    switchPullRequest: noop,
    switchDiscussion: noop,
    openIssue: noop,
    openPullRequest: noop,
    openPullRequestReview: noop,
    closePullRequestReview: noop,
    ...actions,
  },
});
