<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import type {
  DiscussionComment,
  DiscussionCommentsPayload,
  DiscussionDetailPayload,
  DiscussionPageInfo,
  DiscussionRepliesPayload,
  DiscussionReply,
} from '#shared/types/discussions';
import type { DashboardNotification } from '#shared/types/notifications';
import DetailSidebarColumn from '~/components/dashboard/detail/DetailSidebarColumn.vue';
import DiscussionActions from '~/components/dashboard/discussion/DiscussionActions.vue';
import DiscussionAnswerCard from '~/components/dashboard/discussion/DiscussionAnswerCard.vue';
import DiscussionComments from '~/components/dashboard/discussion/DiscussionComments.vue';
import DiscussionHeader from '~/components/dashboard/discussion/DiscussionHeader.vue';
import FloatingMarkdownEditor from '~/components/dashboard/timeline/DeferredFloatingMarkdownEditor.vue';
import ScrollArea from '~/components/ui/ScrollArea.vue';
import { useCommentModeration } from '~/composables/useCommentModeration';
import { useDetailOverlayChrome } from '~/composables/useDetailOverlayChrome';
import { getFetchErrorMessage } from '~/utils/getFetchErrorMessage';

const { discussion } = defineProps<{
  discussion: DiscussionDetailPayload;
  detailSidebarHidden?: boolean;
  sourceNotification?: DashboardNotification | null;
}>();

const emit = defineEmits<{
  (e: 'switch-issue', owner: string, repo: string, issueNumber: number): void;
  (e: 'switch-pull-request', owner: string, repo: string, pullNumber: number): void;
  (e: 'switch-discussion', owner: string, repo: string, discussionNumber: number): void;
  (e: 'update:compact-header-visible', visible: boolean): void;
}>();

const EMPTY_PAGE_INFO: DiscussionPageInfo = {
  hasNextPage: false,
  endCursor: null,
};

const { t } = useI18n();
const apiFetch = useGitPulseApiFetch();
const detailOverlayChrome = useDetailOverlayChrome();

const discussionState = shallowRef<DiscussionDetailPayload>(cloneDiscussion(discussion));
const comments = shallowRef<DiscussionComment[]>([]);
const commentsTotalCount = shallowRef(0);
const commentsPageInfo = shallowRef<DiscussionPageInfo>({ ...EMPTY_PAGE_INFO });
const { results: moderationResults } = useCommentModeration();
watch(moderationResults, (results, previous) => {
  for (const [nodeId, result] of Object.entries(results)) {
    if (result === previous[nodeId]) continue;
    if (result.discussion?.id === discussionState.value.nodeId) {
      const snapshot = result.discussion;
      commentsTotalCount.value = snapshot.totalCount;
      discussionState.value = {
        ...discussionState.value,
        isAnswered: snapshot.isAnswered,
        answer:
          discussionState.value.answer?.nodeId === snapshot.answerId
            ? discussionState.value.answer
            : null,
      };
      comments.value = comments.value.map((comment) => ({
        ...comment,
        isAnswer: comment.nodeId === snapshot.answerId,
        replies: {
          ...comment.replies,
          totalCount:
            snapshot.parentId === comment.nodeId
              ? (snapshot.replyCount ?? comment.replies.totalCount)
              : comment.replies.totalCount,
          items: comment.replies.items.map((reply) => ({
            ...reply,
            isAnswer: reply.nodeId === snapshot.answerId,
          })),
        },
      }));
    }
    if (result.deleted) {
      comments.value = comments.value
        .filter((comment) => comment.nodeId !== nodeId)
        .map((comment) => ({
          ...comment,
          replies: {
            ...comment.replies,
            items: comment.replies.items.filter((reply) => reply.nodeId !== nodeId),
          },
        }));
      if (discussionState.value.answer?.nodeId === nodeId)
        discussionState.value = { ...discussionState.value, answer: null };
    }
  }
});
const loadingComments = shallowRef(false);
const loadingMoreComments = shallowRef(false);
const commentsError = shallowRef('');
const submittingComment = shallowRef(false);
const commentDraft = shallowRef('');
const replyDrafts = shallowRef(new Map<string, string>());
const loadingReplyIds = shallowRef(new Set<string>());
const submittingReplyIds = shallowRef(new Set<string>());
const replyErrors = shallowRef(new Map<string, string>());
const activeEditorCommentId = shallowRef<string | null>(null);
const detailScrollRef = ref<HTMLElement | null>(null);
const mainColumnRef = ref<HTMLElement | null>(null);
const detailHeaderRef = ref<HTMLElement | null>(null);
const {
  isCompactHeaderVisible,
  onScroll: onCompactHeaderScroll,
  reset: resetCompactHeader,
} = useDetailCompactHeader({
  scrollContainers: [mainColumnRef, detailScrollRef],
  headerElement: detailHeaderRef,
  thresholdSelector: '[data-detail-compact-threshold]',
});

const displayDiscussion = computed<DiscussionDetailPayload>(() => ({
  ...discussionState.value,
  comments: {
    items: comments.value,
    totalCount: commentsTotalCount.value,
    pageInfo: commentsPageInfo.value,
  },
}));

const repoOwner = computed(() => displayDiscussion.value.owner ?? '');
const repoName = computed(() => displayDiscussion.value.repo ?? '');
const discussionNumber = computed(() => displayDiscussion.value.number);

const discussionReadApiBase = computed(() => {
  if (!repoOwner.value || !repoName.value || !discussionNumber.value) return '';
  return `/api/discussions/${encodeURIComponent(repoOwner.value)}/${encodeURIComponent(repoName.value)}/${discussionNumber.value}`;
});

const discussionWriteApiBase = computed(() => {
  if (!repoOwner.value || !repoName.value || !discussionNumber.value) return '';
  return `/api/repos/${encodeURIComponent(repoOwner.value)}/${encodeURIComponent(repoName.value)}/discussions/${discussionNumber.value}`;
});

const isDiscussionLocked = computed(() => displayDiscussion.value.locked);
const canComment = computed(
  () => !isDiscussionLocked.value && Boolean(discussionWriteApiBase.value)
);
const canReply = computed(() => canComment.value);
const hasOpenReplyEditor = computed(() => activeEditorCommentId.value !== null);

const visibleAnswer = computed(() => {
  const answer = displayDiscussion.value.answer;
  if (!answer || commentsContainReply(comments.value, answer)) return null;
  return answer;
});

function cloneReply(reply: DiscussionReply): DiscussionReply {
  return { ...reply, author: reply.author ? { ...reply.author } : null };
}

function cloneReplies(replies: DiscussionRepliesPayload): DiscussionRepliesPayload {
  return {
    items: replies.items.map(cloneReply),
    totalCount: replies.totalCount,
    pageInfo: { ...replies.pageInfo },
  };
}

function cloneComment(comment: DiscussionComment): DiscussionComment {
  return {
    ...cloneReply(comment),
    replies: cloneReplies(comment.replies),
  };
}

function cloneComments(payload: DiscussionCommentsPayload): DiscussionCommentsPayload {
  return {
    items: payload.items.map(cloneComment),
    totalCount: payload.totalCount,
    pageInfo: { ...payload.pageInfo },
  };
}

function cloneDiscussion(discussion: DiscussionDetailPayload): DiscussionDetailPayload {
  return {
    ...discussion,
    author: discussion.author ? { ...discussion.author } : null,
    category: discussion.category ? { ...discussion.category } : null,
    answer: discussion.answer ? cloneReply(discussion.answer) : null,
    comments: cloneComments(discussion.comments),
  };
}

function appendUniqueById<T extends { id: string }>(currentItems: T[], nextItems: T[]) {
  const seen = new Set(currentItems.map((item) => item.id));
  const uniqueNext = nextItems.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  return [...currentItems, ...uniqueNext];
}

function isSameDiscussionNode(left: DiscussionReply, right: DiscussionReply) {
  return left.id === right.id || left.nodeId === right.nodeId;
}

function commentsContainReply(items: DiscussionComment[], target: DiscussionReply) {
  return items.some((comment) => {
    if (isSameDiscussionNode(comment, target)) return true;
    return comment.replies.items.some((reply) => isSameDiscussionNode(reply, target));
  });
}

function setIdInSet(source: typeof loadingReplyIds, id: string, active: boolean) {
  const nextIds = new Set(source.value);

  if (active) {
    nextIds.add(id);
  } else {
    nextIds.delete(id);
  }

  source.value = nextIds;
}

function setReplyError(commentId: string, error: string) {
  const nextErrors = new Map(replyErrors.value);

  if (error) {
    nextErrors.set(commentId, error);
  } else {
    nextErrors.delete(commentId);
  }

  replyErrors.value = nextErrors;
}

function handleReplyEditorToggled(commentId: string, isOpen: boolean) {
  if (isOpen) {
    activeEditorCommentId.value = commentId;
    return;
  }

  if (activeEditorCommentId.value === commentId) {
    activeEditorCommentId.value = null;
  }
}

function handleReplyDraftUpdated(commentId: string, draft: string) {
  const nextDrafts = new Map(replyDrafts.value);

  if (draft) {
    nextDrafts.set(commentId, draft);
  } else {
    nextDrafts.delete(commentId);
  }

  replyDrafts.value = nextDrafts;
}

function updateComment(
  commentId: string,
  updater: (comment: DiscussionComment) => DiscussionComment
) {
  comments.value = comments.value.map((comment) =>
    comment.id === commentId ? updater(comment) : comment
  );
}

function resetDiscussionState(discussion: DiscussionDetailPayload) {
  const nextDiscussion = cloneDiscussion(discussion);
  discussionState.value = nextDiscussion;
  comments.value = nextDiscussion.comments.items;
  commentsTotalCount.value = nextDiscussion.comments.totalCount;
  commentsPageInfo.value = nextDiscussion.comments.pageInfo;
  loadingComments.value = false;
  loadingMoreComments.value = false;
  commentsError.value = '';
  submittingComment.value = false;
  commentDraft.value = '';
  replyDrafts.value = new Map();
  loadingReplyIds.value = new Set();
  submittingReplyIds.value = new Set();
  replyErrors.value = new Map();
  activeEditorCommentId.value = null;
  resetCompactHeader();
}

async function loadMoreComments() {
  if (
    !discussionReadApiBase.value ||
    !commentsPageInfo.value.hasNextPage ||
    loadingMoreComments.value
  ) {
    return;
  }

  loadingMoreComments.value = true;
  commentsError.value = '';

  try {
    const payload = await apiFetch<DiscussionCommentsPayload>(
      `${discussionReadApiBase.value}/comments`,
      {
        query: {
          cursor: commentsPageInfo.value.endCursor || undefined,
        },
      }
    );

    comments.value = appendUniqueById(comments.value, payload.items.map(cloneComment));
    commentsTotalCount.value = payload.totalCount;
    commentsPageInfo.value = { ...payload.pageInfo };
  } catch (error) {
    commentsError.value = getFetchErrorMessage(error, t('discussionDetail.commentsLoadFailed'));
  } finally {
    loadingMoreComments.value = false;
  }
}

async function loadMoreReplies(comment: DiscussionComment) {
  if (
    !discussionReadApiBase.value ||
    !comment.replies.pageInfo.hasNextPage ||
    loadingReplyIds.value.has(comment.id)
  ) {
    return;
  }

  setIdInSet(loadingReplyIds, comment.id, true);
  setReplyError(comment.id, '');

  try {
    const payload = await apiFetch<DiscussionRepliesPayload>(
      `${discussionReadApiBase.value}/comments/${encodeURIComponent(comment.id)}/replies`,
      {
        query: {
          cursor: comment.replies.pageInfo.endCursor || undefined,
        },
      }
    );

    updateComment(comment.id, (currentComment) => ({
      ...currentComment,
      replies: {
        items: appendUniqueById(currentComment.replies.items, payload.items.map(cloneReply)),
        totalCount: payload.totalCount,
        pageInfo: { ...payload.pageInfo },
      },
    }));
  } catch (error) {
    setReplyError(comment.id, getFetchErrorMessage(error, t('discussionDetail.repliesLoadFailed')));
  } finally {
    setIdInSet(loadingReplyIds, comment.id, false);
  }
}

async function submitComment(body: string) {
  if (isDiscussionLocked.value) {
    throw new Error(t('discussionDetail.lockedCommentNotice'));
  }

  if (!discussionWriteApiBase.value) {
    throw new Error(t('discussionDetail.submitCommentFailed'));
  }

  submittingComment.value = true;

  try {
    const payload = await apiFetch<{ comment?: DiscussionComment }>(
      `${discussionWriteApiBase.value}/comments`,
      {
        method: 'POST',
        body: { body },
      }
    );

    if (!payload.comment) {
      throw new Error(t('discussionDetail.submitCommentFailed'));
    }

    comments.value = appendUniqueById(comments.value, [cloneComment(payload.comment)]);
    commentsTotalCount.value = Math.max(commentsTotalCount.value + 1, comments.value.length);
  } catch (error) {
    throw new Error(getFetchErrorMessage(error, t('discussionDetail.submitCommentFailed')), {
      cause: error,
    });
  } finally {
    submittingComment.value = false;
  }
}

async function submitReply(comment: DiscussionComment, body: string) {
  if (isDiscussionLocked.value) {
    throw new Error(t('discussionDetail.lockedCommentNotice'));
  }

  if (!discussionWriteApiBase.value) {
    throw new Error(t('discussionDetail.submitReplyFailed'));
  }

  setIdInSet(submittingReplyIds, comment.id, true);
  setReplyError(comment.id, '');

  try {
    const payload = await apiFetch<{ reply?: DiscussionReply }>(
      `${discussionWriteApiBase.value}/comments/${encodeURIComponent(comment.id)}/replies`,
      {
        method: 'POST',
        body: { body },
      }
    );

    if (!payload.reply) {
      throw new Error(t('discussionDetail.submitReplyFailed'));
    }

    updateComment(comment.id, (currentComment) => ({
      ...currentComment,
      replies: {
        ...currentComment.replies,
        items: appendUniqueById(currentComment.replies.items, [cloneReply(payload.reply!)]),
        totalCount: Math.max(
          currentComment.replies.totalCount + 1,
          currentComment.replies.items.length + 1
        ),
      },
    }));
  } catch (error) {
    const message = getFetchErrorMessage(error, t('discussionDetail.submitReplyFailed'));
    setReplyError(comment.id, message);
    throw new Error(message, { cause: error });
  } finally {
    setIdInSet(submittingReplyIds, comment.id, false);
  }
}

watch(
  isCompactHeaderVisible,
  (visible) => {
    emit('update:compact-header-visible', visible);
  },
  { immediate: true }
);

watch(
  () => ({
    available: Boolean(discussionWriteApiBase.value),
    locked: isDiscussionLocked.value,
    inlineReplyOpen: hasOpenReplyEditor.value,
  }),
  (state) => {
    if (!detailOverlayChrome) return;
    detailOverlayChrome.setComposerAvailability({
      available: state.available,
      locked: state.locked,
    });
    detailOverlayChrome.setInlineReplyOpen(state.inlineReplyOpen);
  },
  { immediate: true }
);

watch(
  () => discussion,
  (discussion) => resetDiscussionState(discussion),
  { immediate: true }
);
</script>

<template>
  <ScrollArea
    @scroll-element="detailScrollRef = $event"
    class="detail-scroll"
    @scroll="onCompactHeaderScroll"
    media="(max-width: 1024px)"
  >
    <div class="detail-columns" :class="{ 'detail-columns--sidebar-hidden': detailSidebarHidden }">
      <ScrollArea
        @scroll-element="mainColumnRef = $event"
        class="detail-main-column"
        @scroll="onCompactHeaderScroll"
        media="(min-width: 1025px)"
      >
        <div ref="detailHeaderRef" class="detail-header-boundary">
          <DiscussionHeader
            :discussion="displayDiscussion"
            :repo-owner="repoOwner"
            :repo-name="repoName"
          />
        </div>

        <DiscussionAnswerCard
          v-if="visibleAnswer"
          :answer="visibleAnswer"
          :repo-owner="repoOwner"
          :repo-name="repoName"
        />

        <DiscussionComments
          :comments="comments"
          :total-count="commentsTotalCount"
          :repo-owner="repoOwner"
          :repo-name="repoName"
          :can-reply="canReply"
          :loading="loadingComments"
          :loading-more="loadingMoreComments"
          :has-next-page="commentsPageInfo.hasNextPage"
          :error="commentsError"
          :reply-errors="replyErrors"
          :reply-drafts="replyDrafts"
          :loading-reply-ids="loadingReplyIds"
          :submitting-reply-ids="submittingReplyIds"
          :submit-reply="submitReply"
          :active-editor-comment-id="activeEditorCommentId"
          @load-more-comments="loadMoreComments"
          @load-more-replies="loadMoreReplies"
          @reply-draft-updated="handleReplyDraftUpdated"
          @reply-editor-toggled="handleReplyEditorToggled"
        />

        <FloatingMarkdownEditor
          v-if="canComment"
          v-show="!hasOpenReplyEditor"
          v-model="commentDraft"
          class="discussion-detail__composer"
          :repo-owner="repoOwner"
          :repo-name="repoName"
          :placeholder="t('discussionDetail.commentPlaceholder')"
          :submit-label="t('discussionDetail.submitComment')"
          :submitting-label="t('discussionDetail.submittingComment')"
          :submitting="submittingComment"
          :submit="submitComment"
        />
      </ScrollArea>

      <DetailSidebarColumn :hidden="detailSidebarHidden">
        <ScrollArea class="sidebar-scroll" media="(min-width: 1025px)">
          <DiscussionActions
            :discussion="displayDiscussion"
            :source-notification="sourceNotification"
          />
        </ScrollArea>
      </DetailSidebarColumn>
    </div>
  </ScrollArea>
</template>

<style scoped lang="scss">
@use '~/assets/scss/detail-sidebar-columns' as *;

.detail-scroll {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.detail-scroll :deep(.detail-columns) {
  height: 100%;
  min-height: 0;
  align-items: stretch;
  margin-bottom: 0;
}

@include detail-sidebar-columns('.detail-scroll');

.detail-scroll :deep(.detail-main-column) {
  height: 100%;
  min-height: 0;
  min-width: 0;
}

.detail-header-boundary {
  display: flow-root;
}

.detail-scroll :deep(.detail-sidebar-column) {
  height: 100%;
  min-height: 0;
  overflow: hidden;
  padding-right: 1rem;
}

.sidebar-scroll {
  height: 100%;
  padding-right: 0.75rem;
}

.discussion-detail__composer {
  position: sticky;
  bottom: 0;
  padding-top: 0.5rem;
  z-index: 6;
}

@include detail-sidebar-stacking('.detail-scroll');
</style>
