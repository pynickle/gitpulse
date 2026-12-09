import { expect, test } from 'bun:test';

import { defineComponent, h, nextTick, ref, Suspense, type Component } from 'vue';

import useDetailCompactHeader from '../app/composables/useDetailCompactHeader';
import { useModalState } from '../app/composables/useModalState';
import * as timelineEvents from '../app/composables/usePRTimelineEvents';
import { getFetchErrorMessage } from '../app/utils/getFetchErrorMessage';
import * as tokenizeCodeLine from '../app/utils/tokenizeCodeLine';
import * as contract from '../shared/types/comment-moderation';
import * as prReviewPatch from '../shared/utils/pr-review-patch';
import { commentModerationModules } from './helpers/comment-moderation';
import { commentPresentationModules } from './helpers/comment-presentation';
import { compileVue } from './helpers/compile-vue';
import { ScrollArea } from './helpers/scroll-area';
import { createVueDom } from './helpers/vue-dom';

const nativeSetTimeout = globalThis.setTimeout;
const nativeClearTimeout = globalThis.clearTimeout;

const createDom = (extra: Record<string, unknown> = {}) => {
  const nuxtApp = {};
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, () => void>();
  let nextFrameId = 1;
  let nextTimerId = 1;
  const dom = createVueDom({
    useNuxtApp: () => nuxtApp,
    useUserSession: () => ({ user: ref(null) }),
    useGitPulseApiFetch: () => async () => ({}),
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id);
    },
    setTimeout: (callback: () => void, delayMs = 0) => {
      if (delayMs <= 0) return nativeSetTimeout(callback, 0);
      const id = nextTimerId++;
      timers.set(id, callback);
      return { __fakeTimerId: id } as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (handle: ReturnType<typeof setTimeout> | { __fakeTimerId?: number }) => {
      if (
        handle &&
        typeof handle === 'object' &&
        '__fakeTimerId' in handle &&
        handle.__fakeTimerId
      ) {
        timers.delete(handle.__fakeTimerId);
        return;
      }
      nativeClearTimeout(handle as ReturnType<typeof setTimeout>);
    },
    ...extra,
  });
  const flushFrames = async () => {
    for (let pass = 0; pass < 8 && frames.size > 0; pass += 1) {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(pass * 16);
      await nextTick();
    }
  };
  const flushTimers = async () => {
    for (let pass = 0; pass < 8 && timers.size > 0; pass += 1) {
      const callbacks = [...timers.values()];
      timers.clear();
      for (const callback of callbacks) callback();
      await Promise.resolve();
      await nextTick();
    }
  };
  return {
    ...dom,
    flushFrames,
    flushTimers,
    mount: (component: Component) =>
      dom.mount(
        defineComponent({
          setup: () => () => h(Suspense, null, { default: () => h(component) }),
        })
      ),
  };
};
const i18n = {
  useI18n: () => ({
    t: (key: string, params?: { count?: number }) =>
      params?.count == null ? key : `${key}:${params.count}`,
    locale: ref('en'),
  }),
};
const empty = defineComponent({ setup: () => () => h('span') });
let cachedComponents: ReturnType<typeof compileComponents> | null = null;
function loadComponents() {
  return (cachedComponents ??= compileComponents());
}

async function compileComponents() {
  const presentation = await commentPresentationModules();
  const moderation = await commentModerationModules();
  const Header = await compileVue('app/components/dashboard/timeline/TimelineCardHeader.vue', {
    'vue-i18n': i18n,
    ...presentation,
    ...moderation,
    '~/utils/formatDurationFromNow': { formatDurationFromNow: () => 'now' },
  });
  const Card = await compileVue('app/components/dashboard/timeline/TimelineCommentCard.vue', {
    'vue-i18n': i18n,
    '~/components/dashboard/timeline/TimelineCardHeader.vue': { default: Header },
    ...moderation,
    ...presentation,
    '~/components/dashboard/reactions/ReactionBar.vue': { default: empty },
    '#shared/utils/reactions': await import('../shared/utils/reactions'),
  });
  const shared = {
    'vue-i18n': i18n,
    ...moderation,
    ...presentation,
    '~/components/dashboard/pr/PRReviewThreadToggle.vue': { default: empty },
    '~/utils/formatDurationFromNow': { formatDurationFromNow: () => 'now' },
  };
  const Replies = await compileVue(
    'app/components/dashboard/discussion/DiscussionReplyList.vue',
    shared
  );
  const Answer = await compileVue(
    'app/components/dashboard/discussion/DiscussionAnswerCard.vue',
    shared
  );
  const Discussion = await compileVue(
    'app/components/dashboard/discussion/DiscussionCommentCard.vue',
    {
      ...shared,
      '~/components/dashboard/discussion/DiscussionReplyList.vue': { default: Replies },
      '~/components/dashboard/timeline/DeferredFloatingMarkdownEditor.vue': { default: empty },
    }
  );
  const Threads = await compileVue(
    'app/components/dashboard/pr/PRReviewDiffReviewThreads.vue',
    shared,
    { useI18n: 'vue-i18n', formatDurationFromNow: '~/utils/formatDurationFromNow' }
  );
  const Time = await compileVue('app/components/dashboard/timeline/TimelineEventTime.vue', shared);
  const Note = await compileVue('app/components/dashboard/timeline/TimelineEventNote.vue', {
    '~/components/dashboard/timeline/TimelineEventTime.vue': { default: Time },
  });
  const Diff = await compileVue('app/components/dashboard/pr/PRTimelineReviewDiff.vue', {
    '#shared/utils/pr-review-patch': prReviewPatch,
    '~/utils/tokenizeCodeLine': tokenizeCodeLine,
  });
  const Review = await compileVue('app/components/dashboard/pr/PRTimelineReviewCard.vue', {
    ...shared,
    '#shared/utils/pr-review-patch': prReviewPatch,
    '~/components/dashboard/timeline/TimelineCommentCard.vue': { default: Card },
    '~/components/dashboard/timeline/TimelineCardHeader.vue': { default: Header },
    '~/components/dashboard/timeline/TimelineEventTime.vue': { default: Time },
    '~/components/dashboard/timeline/TimelineEventNote.vue': { default: Note },
    '~/components/dashboard/pr/PRTimelineReviewDiff.vue': { default: Diff },
    '~/composables/usePRTimelineEvents': timelineEvents,
  });
  return { ...moderation, Card, Replies, Answer, Discussion, Threads, Review, shared };
}
const target = (): contract.CommentModeration => ({
  resourceType: 'IssueComment',
  nodeId: 'IC_1',
  isMinimized: false,
  minimizedReason: null,
  viewerCanDelete: true,
  viewerCanMinimize: true,
  viewerCanUnminimize: false,
});
const flush = async () => {
  await new Promise<void>((resolve) => nativeSetTimeout(resolve, 0));
  await nextTick();
};
const button = (root: ParentNode, text: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => el.textContent?.trim() === text
  )!;
const findDialog = async (dom: ReturnType<typeof createDom>) => {
  for (let pass = 0; pass < 8; pass += 1) {
    const dialog = dom.document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog) return dialog;
    await dom.flushFrames();
    await flush();
  }
  throw new Error('the comment dialog never opened');
};
const settleMotion = async (dom: ReturnType<typeof createDom>) => {
  await dom.flushFrames();
  await dom.flushTimers();
  await dom.flushFrames();
  await flush();
};
// A reason is a native radio in a label, so choosing one is a change on the input.
const chooseReason = (dialog: HTMLElement, reason: string) => {
  const input = dialog.querySelector<HTMLInputElement>(`input[type="radio"][value="${reason}"]`)!;
  input.click();
};

test('real comment header opens reasons with no selection and writes only on explicit Hide', async () => {
  const { Card } = await loadComponents();
  const writes: unknown[] = [];
  const dom = createDom({
    useRelativeTimeNow: () => 0,
    useGitPulseApiFetch: () => async (_url: string, options: unknown) => {
      writes.push(options);
      return {
        moderation: {
          ...target(),
          isMinimized: true,
          minimizedReason: 'off-topic',
          viewerCanUnminimize: true,
        },
      };
    },
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Card, {
            item: {
              id: '1',
              body: 'Keep the context readable',
              author: { login: 'octo' },
              moderation: target(),
            },
            enableReactions: false,
          }),
      })
    );
    await flush();
    const trigger = view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
    expect(trigger).not.toBeNull();
    trigger.click();
    await flush();
    button(dom.document, 'commentModeration.hide').click();
    const dialog = await findDialog(dom);
    expect(dialog.querySelector('input[type="radio"]:checked')).toBeNull();
    expect(button(dialog, 'commentModeration.hide').disabled).toBe(true);
    chooseReason(dialog, 'OFF_TOPIC');
    await flush();
    expect(writes).toEqual([]);
    button(dialog, 'commentModeration.hide').click();
    await flush();
    expect(writes).toEqual([
      { method: 'POST', body: { nodeId: 'IC_1', action: 'hide', reason: 'OFF_TOPIC' } },
    ]);
    expect(view.root.textContent).not.toContain('Keep the context readable');
    expect(view.root.textContent).toContain('octo');
    const notice = view.root.querySelector('.comment-hidden__state')!;
    expect(notice.textContent).toContain('commentModeration.hidden');
    expect(notice.textContent).toContain('commentModeration.reasons.OFF_TOPIC');
    button(view.root, 'commentModeration.expand').click();
    await flush();
    expect(view.root.textContent).toContain('Keep the context readable');
    expect(writes).toHaveLength(1);
    button(view.root, 'commentModeration.collapse').click();
    await flush();
    // The revealed body leaves the DOM once its fold timer completes.
    await dom.flushTimers();
    expect(view.root.textContent).not.toContain('Keep the context readable');
    expect(writes).toHaveLength(1);
  } finally {
    await dom.cleanup();
  }
});

test.each(['timeline', 'workspace', 'discussion', 'answer', 'review'] as const)(
  '%s uses the shared actions, cancels without writes and syncs hidden state across loaded views',
  async (surface) => {
    const components = await loadComponents();
    const moderation = {
      ...target(),
      resourceType:
        surface === 'review'
          ? 'PullRequestReview'
          : surface === 'workspace'
            ? 'PullRequestReviewComment'
            : surface === 'timeline'
              ? 'IssueComment'
              : 'DiscussionComment',
    };
    const item = {
      state: 'approved',
      id: '1',
      nodeId: 'IC_1',
      body: 'Comment context',
      moderation,
      author: { login: 'octo' },
      isAnswer: true,
      replyToId: null,
      replies: { items: [], totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null } },
    };
    const writes: unknown[] = [];
    const dom = createDom({
      useRelativeTimeNow: () => 0,
      useGitPulseApiFetch: () => async (_url: string, options: unknown) => {
        writes.push(options);
        return { moderation: { ...moderation, isMinimized: true, minimizedReason: 'spam' } };
      },
    });
    try {
      const view = dom.mount(
        defineComponent({
          setup: () => () =>
            h('main', [
              h(
                surface === 'review'
                  ? components.Review
                  : surface === 'timeline'
                    ? components.Card
                    : surface === 'workspace'
                      ? components.Threads
                      : surface === 'answer'
                        ? components.Answer
                        : components.Discussion,
                {
                  item,
                  answer: item,
                  comment: item,
                  repoOwner: 'octo',
                  repoName: 'app',
                  enableReactions: false,
                  threads: [{ id: 'thread', comments: [item] }],
                  submitReply: async () => {},
                  canReply: false,
                  isEditorActive: false,
                  replyDraft: '',
                }
              ),
              h(components.Card, { item, enableReactions: false }),
            ]),
        })
      );
      await flush();
      const triggers = view.root.querySelectorAll<HTMLButtonElement>('[aria-haspopup="menu"]');
      expect(triggers).toHaveLength(2);
      triggers[0].focus();
      triggers[0].click();
      await flush();
      // A review is never deletable, so its one dialog is the reason picker.
      button(
        dom.document,
        surface === 'review' ? 'commentModeration.hide' : 'commentModeration.delete'
      ).click();
      const confirmation = await findDialog(dom);
      expect(confirmation.textContent).not.toContain('octo');
      expect(confirmation.textContent).not.toContain('Comment context');
      button(confirmation, 'common.cancel').click();
      await flush();
      expect(writes).toHaveLength(0);
      expect(dom.document.activeElement === triggers[0]).toBe(true);
      triggers[0].click();
      await flush();
      button(dom.document, 'commentModeration.hide').click();
      const hideDialog = await findDialog(dom);
      chooseReason(hideDialog, 'SPAM');
      await flush();
      button(hideDialog, 'commentModeration.hide').click();
      await flush();
      expect(view.root.textContent).not.toContain('Comment context');
    } finally {
      await dom.cleanup();
    }
  }
);

test('neither the menu nor a dialog takes the floating composer away', async () => {
  const { Card } = await loadComponents();
  const dom = createDom({ useRelativeTimeNow: () => 0 });
  try {
    // The composer observes this flag: a true hides the reader's open draft.
    const Composer = defineComponent({
      setup() {
        const { isAnyModalOpen } = useModalState();
        return () => h('div', { class: 'composer', 'data-hidden': String(isAnyModalOpen.value) });
      },
    });
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h('main', [
            h(Card, { item: { body: 'Context', moderation: target() }, enableReactions: false }),
            h(Composer),
          ]),
      })
    );
    await flush();
    view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    await flush();
    expect(view.root.querySelector('.composer')!.getAttribute('data-hidden')).toBe('false');
    expect(dom.document.querySelector('[role="menu"]')).not.toBeNull();
    button(dom.document, 'commentModeration.delete').click();
    await findDialog(dom);
    expect(view.root.querySelector('.composer')!.getAttribute('data-hidden')).toBe('false');
  } finally {
    await dom.cleanup();
  }
});

test('read-only and unknown capabilities produce no empty menu', async () => {
  const { Card } = await loadComponents();
  const dom = createDom({ useRelativeTimeNow: () => 0 });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h('main', [
            h(Card, {
              item: {
                body: 'Read-only',
                moderation: { ...target(), viewerCanDelete: false, viewerCanMinimize: false },
              },
              enableReactions: false,
            }),
            h(Card, { item: { body: 'Unknown' }, enableReactions: false }),
          ]),
      })
    );
    await flush();
    expect(view.root.querySelector('[aria-haspopup]')).toBeNull();
    expect(view.root.textContent).toContain('Read-only');
    expect(view.root.textContent).toContain('Unknown');
  } finally {
    await dom.cleanup();
  }
});

test('a hidden Discussion parent leaves open replies readable and each reply respects its own hidden state', async () => {
  const { Discussion } = await loadComponents();
  const parent = {
    id: '1',
    nodeId: 'IC_1',
    body: 'Hidden parent',
    author: null,
    moderation: {
      ...target(),
      resourceType: 'DiscussionComment',
      isMinimized: true,
      minimizedReason: 'low-quality',
      viewerCanUnminimize: true,
    },
    replies: {
      totalCount: 2,
      pageInfo: { hasNextPage: false, endCursor: null },
      items: [
        { id: '2', nodeId: 'DC_2', body: 'Readable reply', author: null },
        {
          id: '3',
          nodeId: 'DC_3',
          body: 'Hidden reply',
          author: null,
          moderation: {
            ...target(),
            nodeId: 'DC_3',
            isMinimized: true,
            minimizedReason: 'outdated',
          },
        },
      ],
    },
  };
  const writes: unknown[] = [];
  const dom = createDom({
    useRelativeTimeNow: () => 0,
    useGitPulseApiFetch: () => async (_url: string, options: unknown) => {
      writes.push(options);
      return { moderation: { ...parent.moderation, isMinimized: false, minimizedReason: null } };
    },
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Discussion, {
            comment: parent,
            repoOwner: 'octo',
            repoName: 'app',
            canReply: false,
            replyDraft: '',
            isEditorActive: false,
            submitReply: async () => {},
          }),
      })
    );
    await flush();
    view.root.querySelector<HTMLButtonElement>('.discussion-comment__reply-toggle')!.click();
    await flush();
    expect(view.root.textContent).toContain('Readable reply');
    expect(view.root.textContent).not.toContain('Hidden parent');
    expect(view.root.textContent).not.toContain('Hidden reply');
    expect(view.root.textContent).toContain('commentModeration.reasons.LOW_QUALITY');
    view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    await flush();
    button(dom.document, 'commentModeration.unhide').click();
    await flush();
    expect(dom.document.querySelector('[role="dialog"]')).toBeNull();
    expect(writes).toEqual([{ method: 'POST', body: { nodeId: 'IC_1', action: 'unhide' } }]);
    expect(view.root.textContent).toContain('Hidden parent');
    expect(view.root.textContent).toContain('Readable reply');
    expect(view.root.textContent).not.toContain('Hidden reply');
  } finally {
    await dom.cleanup();
  }
});

test('cancel and Escape do not write; each reason dialog reopens without a selection', async () => {
  const { Card } = await loadComponents();
  const writes: unknown[] = [];
  const dom = createDom({
    useRelativeTimeNow: () => 0,
    useGitPulseApiFetch: () => async (_url: string, options: unknown) => {
      writes.push(options);
    },
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Card, { item: { body: 'Context', moderation: target() }, enableReactions: false }),
      })
    );
    await flush();
    const trigger = view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
    trigger.click();
    await flush();
    const menu = dom.document.querySelector('[role="menu"]')!;
    menu.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(dom.document.activeElement?.textContent).toBe('commentModeration.delete');
    menu.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(dom.document.activeElement?.textContent).toBe('commentModeration.hide');
    button(menu, 'commentModeration.hide').click();
    const firstDialog = await findDialog(dom);
    chooseReason(firstDialog, 'ABUSE');
    await flush();
    button(firstDialog, 'common.cancel').click();
    await settleMotion(dom);
    trigger.click();
    await flush();
    button(dom.document, 'commentModeration.hide').click();
    const dialog = await findDialog(dom);
    expect(dialog.querySelector('input[type="radio"]:checked')).toBeNull();
    dialog.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settleMotion(dom);
    expect(dom.document.querySelector('[role="dialog"]')).toBeNull();
    expect(writes).toEqual([]);
  } finally {
    await dom.cleanup();
  }
});

test('a pending delete disables duplicates; refusal keeps content and refreshes permissions', async () => {
  const { Card } = await loadComponents();
  let reject!: (error: unknown) => void;
  const request = new Promise((_resolve, fail) => {
    reject = fail;
  });
  const calls: Array<{ method?: string; query?: unknown }> = [];
  const dom = createDom({
    useRelativeTimeNow: () => 0,
    getFetchErrorMessage,
    useGitPulseApiFetch: () => async (_url: string, options: { method?: string }) => {
      calls.push(options);
      if (options.method === 'POST') return request;
      return { moderation: { ...target(), viewerCanDelete: false, viewerCanMinimize: false } };
    },
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Card, {
            item: { body: 'Still readable', moderation: target() },
            enableReactions: false,
          }),
      })
    );
    await flush();
    view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    await flush();
    button(dom.document, 'commentModeration.delete').click();
    const dialog = await findDialog(dom);
    const submit = button(dialog, 'commentModeration.delete');
    submit.click();
    await flush();
    expect(submit.disabled).toBe(true);
    submit.click();
    await flush();
    expect(calls).toHaveLength(1);
    reject(Object.assign(new Error('Permission denied'), { statusCode: 403 }));
    await flush();
    expect(view.root.textContent).toContain('Still readable');
    expect(dom.document.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission denied'
    );
    expect(calls).toHaveLength(2);
    button(dom.document, 'common.cancel').click();
    await flush();
    expect(view.root.querySelector('[aria-haspopup]')).toBeNull();
  } finally {
    await dom.cleanup();
  }
});

test('a refused Unhide keeps the comment hidden and shows the error beside the menu', async () => {
  const { Card } = await loadComponents();
  const hidden = {
    ...target(),
    isMinimized: true,
    minimizedReason: 'spam',
    viewerCanMinimize: false,
    viewerCanUnminimize: true,
  };
  const dom = createDom({
    useRelativeTimeNow: () => 0,
    getFetchErrorMessage,
    useGitPulseApiFetch: () => async (_url: string, options: { method?: string }) => {
      if (options.method === 'POST')
        throw Object.assign(new Error('Permission denied'), { statusCode: 403 });
      return { moderation: hidden };
    },
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Card, { item: { body: 'Masked body', moderation: hidden }, enableReactions: false }),
      })
    );
    await flush();
    view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    await flush();
    button(dom.document, 'commentModeration.unhide').click();
    await flush();
    expect(dom.document.querySelector('[role="alert"]')?.textContent).toContain(
      'Permission denied'
    );
    expect(view.root.textContent).not.toContain('Masked body');
    expect(button(dom.document, 'commentModeration.unhide').disabled).toBe(false);
  } finally {
    await dom.cleanup();
  }
});

test('Discussion detail reconciles a wiped accepted parent, keeping replies and clearing its Answer badge', async () => {
  const components = await loadComponents();
  const Comments = await compileVue(
    'app/components/dashboard/discussion/DiscussionComments.vue',
    {
      ...components.shared,
      '~/components/dashboard/discussion/DiscussionCommentCard.vue': {
        default: components.Discussion,
      },
    },
    { useI18n: 'vue-i18n' }
  );
  const Detail = await compileVue('app/components/dashboard/detail/DiscussionDetail.vue', {
    ...components.shared,
    '#shared/utils/detail-overlay-presentation': { resolveDetailSidebarMetadataCount: () => 0 },
    '~/composables/useDetailOverlayChrome': { useDetailOverlayChrome: () => null },
    '~/components/dashboard/discussion/DiscussionComments.vue': { default: Comments },
    '~/components/dashboard/discussion/DiscussionAnswerCard.vue': { default: components.Answer },
    '~/components/dashboard/discussion/DiscussionHeader.vue': { default: empty },
    '~/components/dashboard/discussion/DiscussionActions.vue': { default: empty },
    '~/components/dashboard/timeline/DeferredFloatingMarkdownEditor.vue': { default: empty },
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/utils/getFetchErrorMessage': { getFetchErrorMessage },
  });
  const pageInfo = { hasNextPage: false, endCursor: null };
  const parent = {
    id: 'IC_1',
    nodeId: 'IC_1',
    body: 'Accepted parent',
    author: null,
    isAnswer: true,
    replyToId: null,
    moderation: { ...target(), resourceType: 'DiscussionComment' },
    replies: {
      items: [
        {
          id: 'DC_2',
          nodeId: 'DC_2',
          body: 'Reply survives',
          author: null,
          isAnswer: false,
          replyToId: 'IC_1',
        },
      ],
      totalCount: 1,
      pageInfo,
    },
  };
  const dom = createDom({
    useDetailCompactHeader,
    useRelativeTimeNow: () => 0,
    useGitPulseApiFetch: () => async () => ({
      deleted: false,
      body: '',
      moderation: parent.moderation,
      discussion: { id: 'D_1', totalCount: 1, answerId: null, isAnswered: false },
    }),
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Detail, {
            discussion: {
              id: 'D_1',
              nodeId: 'D_1',
              number: 1,
              title: 'Discussion',
              body: '',
              owner: 'octo',
              repo: 'app',
              locked: true,
              author: null,
              category: null,
              answer: parent,
              isAnswered: true,
              comments: { items: [parent], totalCount: 1, pageInfo },
            },
          }),
      })
    );
    await flush();
    button(view.root, 'discussionDetail.replyCount:1').click();
    await flush();
    expect(view.root.querySelector('.gp-tag.gp-tag--success')).not.toBeNull();
    view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    await flush();
    button(dom.document, 'commentModeration.delete').click();
    const confirm = await findDialog(dom);
    button(confirm, 'commentModeration.delete').click();
    await flush();
    expect(view.root.textContent).toContain('Reply survives');
    expect(view.root.textContent).not.toContain('Accepted parent');
    expect(view.root.querySelector('.gp-tag.gp-tag--success') === null).toBe(true);
    expect(view.root.textContent).toContain('discussionDetail.commentCount:1');
  } finally {
    await dom.cleanup();
  }
});

test('a review offers Hide and never Delete, whatever capability the payload reports', async () => {
  const { Review } = await loadComponents();
  const writes: unknown[] = [];
  const review = {
    id: 'review-1',
    state: 'approved',
    body: 'Review summary',
    author: { login: 'octo' },
    moderation: { ...target(), resourceType: 'PullRequestReview' },
  };
  const dom = createDom({
    useRelativeTimeNow: () => 0,
    useGitPulseApiFetch: () => async (_url: string, options: unknown) => {
      writes.push(options);
      return {
        moderation: {
          ...review.moderation,
          isMinimized: true,
          minimizedReason: 'spam',
          viewerCanUnminimize: true,
        },
      };
    },
  });
  try {
    const view = dom.mount(
      defineComponent({
        setup: () => () =>
          h(Review, { item: review, repoOwner: 'octo', repoName: 'app', enableReactions: false }),
      })
    );
    await flush();
    view.root.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!.click();
    await flush();
    const menu = dom.document.querySelector<HTMLElement>('[role="menu"]')!;
    expect([...menu.querySelectorAll('button')].map((el) => el.textContent?.trim())).toEqual([
      'commentModeration.hide',
    ]);
    button(dom.document, 'commentModeration.hide').click();
    const dialog = await findDialog(dom);
    chooseReason(dialog, 'SPAM');
    await flush();
    button(dialog, 'commentModeration.hide').click();
    await flush();
    expect(writes).toEqual([
      { method: 'POST', body: { nodeId: 'IC_1', action: 'hide', reason: 'SPAM' } },
    ]);
    expect(view.root.textContent).not.toContain('Review summary');
  } finally {
    await dom.cleanup();
  }
});
