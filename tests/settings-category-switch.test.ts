import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { defineComponent, h, nextTick, onMounted, shallowRef } from 'vue';

import { compileVue } from './helpers/compile-vue';
import { categoryRows, SettingsCategoryNav, svgStub } from './helpers/settings-category-nav';
import { createVueDom } from './helpers/vue-dom';

const OverlayFrame = defineComponent({
  props: [
    'loading',
    'loadingTitle',
    'loadingSubtitle',
    'backLabel',
    'homeLabel',
    'showHomeButton',
    'contentClass',
  ],
  setup:
    (_props, { slots }) =>
    () =>
      h('div', { class: 'frame' }, slots.default?.()),
});

const scrollTops: number[] = [];

const ScrollArea = defineComponent({
  props: ['axis', 'disabled', 'contentClass', 'media'],
  emits: ['scrollElement', 'scroll'],
  setup: (_props, { slots, emit }) => {
    onMounted(() => {
      emit('scrollElement', {
        scrollTo: (options: { top: number }) => scrollTops.push(options.top),
      });
    });

    return () => h('div', { class: 'scroll-area' }, slots.default?.());
  },
});

const FilterDropdown = defineComponent({
  props: ['modelValue', 'options', 'placeholder', 'ariaLabel'],
  emits: ['update:modelValue'],
  setup: () => () => h('div', { class: 'filter-dropdown' }),
});

const FontPickerModal = defineComponent({
  props: ['isVisible', 'title', 'modelValue', 'bundledFonts'],
  emits: ['close', 'update:modelValue'],
  setup: () => () => h('div', { class: 'font-picker' }),
});

const navigationUpdates: Array<Record<string, unknown>> = [];
const releaseTimelineUpdates: Array<Record<string, unknown>> = [];
const fontUpdates: Array<Record<string, unknown>> = [];

const createSettingsState = () => ({
  fonts: {
    appFont: 'harmonyos-sans',
    appSystemFont: '',
    codeFont: 'maple-mono',
    codeSystemFont: '',
    prReviewCodeFontSize: 12,
  },
  appearance: { shikiLightTheme: 'github-light', shikiDarkTheme: 'github-dark' },
  composer: {
    conversationDefaultLayout: 'tabbed',
    reviewInlineDefaultLayout: 'tabbed',
    conversationMobileDefaultLayout: 'tabbed',
    reviewInlineMobileDefaultLayout: 'tabbed',
  },
  notificationBehavior: { readMarkMode: 'delayed', readMarkDelaySeconds: 3 },
  navigation: {
    linkTarget: 'gitpulse',
    previewSingleLinkedPullRequest: true,
    hideUnrequestedCopilot: true,
  },
  releaseTimeline: { showReactions: true, showAssetsCount: false },
});

const settingsState = shallowRef(createSettingsState());
const loadingState = shallowRef(false);
const errorState = shallowRef('');

const userSettingsModule = {
  builtinAppFontOptions: [{ id: 'harmonyos-sans', label: 'HarmonyOS Sans' }],
  builtinCodeFontOptions: [{ id: 'maple-mono', label: 'Maple Mono' }],
  shikiLightThemeOptions: [{ id: 'github-light', label: 'GitHub Light' }],
  shikiDarkThemeOptions: [{ id: 'github-dark', label: 'GitHub Dark' }],
  useUserSettings: () => ({
    settings: settingsState,
    loading: loadingState,
    error: errorState,
    loadSettings: async () => {},
    updateFonts: async (fonts: Record<string, unknown>) => {
      fontUpdates.push(fonts);
    },
    updateAppearance: async () => {},
    updateComposer: async () => {},
    updateNavigation: async (navigation: Record<string, unknown>) => {
      navigationUpdates.push(navigation);
    },
    updateNotificationBehavior: async () => {},
    updateReleaseTimeline: async (releaseTimeline: Record<string, unknown>) => {
      releaseTimelineUpdates.push(releaseTimeline);
    },
  }),
};

const settingsTypes = {
  COMPOSER_LAYOUT_IDS: ['tabbed', 'split'],
  NOTIFICATION_READ_MARK_DELAY_SECONDS: [3, 5],
  PR_REVIEW_CODE_FONT_SIZES: [12, 14],
};

const appAutoImports = {
  useI18n: () => ({ t: (key: string) => key }),
  usePageMeta: () => {},
  useNavigationRouting: () => ({
    goBackToPreviousPage: async () => {},
    goToDashboardHome: async () => {},
    shouldShowHomeButton: shallowRef(false),
  }),
};

const i18nAutoImports = { useI18n: '~test/app-autoimports' };

const SettingsFontField = await compileVue(
  'app/components/dashboard/settings/SettingsFontField.vue',
  {
    '@lucide/vue': { SearchIcon: svgStub },
    '#shared/utils/user-settings': { normalizeSystemFontFamily: (value: string) => value },
    '~/components/ui/FontPickerModal.vue': { default: FontPickerModal },
    '~test/app-autoimports': appAutoImports,
  }
);

const SettingsAppearancePanel = await compileVue(
  'app/components/dashboard/settings/SettingsAppearancePanel.vue',
  {
    '#shared/types/user-settings': settingsTypes,
    '#shared/utils/user-settings': { normalizeSystemFontFamily: (value: string) => value },
    '~/components/dashboard/settings/SettingsFontField.vue': { default: SettingsFontField },
    '~/components/ui/FilterDropdown.vue': { default: FilterDropdown },
    '~/composables/useUserSettings': userSettingsModule,
    '~test/app-autoimports': appAutoImports,
  },
  i18nAutoImports
);

const SettingsNotificationsPanel = await compileVue(
  'app/components/dashboard/settings/SettingsNotificationsPanel.vue',
  {
    '#shared/types/user-settings': settingsTypes,
    '~/components/ui/FilterDropdown.vue': { default: FilterDropdown },
    '~/composables/useUserSettings': userSettingsModule,
    '~test/app-autoimports': appAutoImports,
  },
  i18nAutoImports
);

const SettingsNavigationPanel = await compileVue(
  'app/components/dashboard/settings/SettingsNavigationPanel.vue',
  {
    '@lucide/vue': {
      CheckIcon: svgStub,
      LayoutPanelLeftIcon: svgStub,
    },
    '~/components/ui/GitHubIcon.vue': { default: svgStub },
    '~/composables/useUserSettings': userSettingsModule,
    '~test/app-autoimports': appAutoImports,
  },
  i18nAutoImports
);

const SettingsPage = await compileVue(
  'app/pages/dashboard/settings.vue',
  {
    '@lucide/vue': {
      BellIcon: svgStub,
      ChevronLeftIcon: svgStub,
      LinkIcon: svgStub,
      PaletteIcon: svgStub,
    },
    '~/components/dashboard/overlay/DashboardOverlayFrame.vue': { default: OverlayFrame },
    '~/components/dashboard/settings/SettingsCategoryNav.vue': { default: SettingsCategoryNav },
    '~/components/dashboard/settings/SettingsAppearancePanel.vue': {
      default: SettingsAppearancePanel,
    },
    '~/components/dashboard/settings/SettingsNotificationsPanel.vue': {
      default: SettingsNotificationsPanel,
    },
    '~/components/dashboard/settings/SettingsNavigationPanel.vue': {
      default: SettingsNavigationPanel,
    },
    '~/components/ui/ScrollArea.vue': { default: ScrollArea },
    '~/composables/useUserSettings': userSettingsModule,
    '~test/app-autoimports': appAutoImports,
  },
  {
    useI18n: '~test/app-autoimports',
    usePageMeta: '~test/app-autoimports',
    useNavigationRouting: '~test/app-autoimports',
  }
);

const APPEARANCE_CONTENT = 'dashboard.settings.appFontSection';
const NOTIFICATIONS_CONTENT = 'dashboard.settings.notificationReadSection';
const NAVIGATION_CONTENT = 'dashboard.settings.linkTargetSection';

let dom: ReturnType<typeof createVueDom>;

const mountPage = async () => {
  const { root } = dom.mount(defineComponent({ setup: () => () => h(SettingsPage) }));
  await nextTick();

  return root;
};

const clickCategory = async (root: ParentNode, index: number) => {
  categoryRows(root)[index]?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await nextTick();
};

// The staged swap resolves over animation frames. Wait for the outcome instead of guessing
// a delay: the assertions that follow are what actually check the result.
const waitUntil = async (predicate: () => boolean) => {
  const deadline = Date.now() + 2000;
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const panelText = (root: ParentNode) => root.textContent ?? '';

const currentRows = (root: ParentNode) =>
  categoryRows(root)
    .filter((row) => row.getAttribute('aria-current') === 'page')
    .map((row) => row.textContent ?? '');

beforeEach(() => {
  scrollTops.length = 0;
  navigationUpdates.length = 0;
  releaseTimelineUpdates.length = 0;
  fontUpdates.length = 0;
  settingsState.value = createSettingsState();
  loadingState.value = false;
  errorState.value = '';
  dom = createVueDom();
});

afterEach(async () => {
  await dom.cleanup();
});

describe('settings category switch', () => {
  test('opens on the first category', async () => {
    const root = await mountPage();

    expect(panelText(root)).toContain(APPEARANCE_CONTENT);
    expect(panelText(root)).not.toContain(NOTIFICATIONS_CONTENT);
  });

  test('holds the outgoing category on screen while it animates away, then shows the picked one', async () => {
    const root = await mountPage();

    await clickCategory(root, 1);

    // The swap is staged, so the panel that is leaving keeps the stage: the two never
    // stack, and the incoming category never pops in over the outgoing one.
    expect(panelText(root)).toContain(APPEARANCE_CONTENT);
    expect(panelText(root)).not.toContain(NOTIFICATIONS_CONTENT);
    expect(root.querySelectorAll('.settings__content')).toHaveLength(1);

    await waitUntil(() => panelText(root).includes(NOTIFICATIONS_CONTENT));

    expect(panelText(root)).not.toContain(APPEARANCE_CONTENT);
    expect(root.querySelectorAll('.settings__content')).toHaveLength(1);
  });

  test('scrolls the incoming category to the top only after the old panel has left', async () => {
    const root = await mountPage();

    await clickCategory(root, 1);

    // The panel still on screen keeps its reading position while it fades away.
    expect(scrollTops).toEqual([]);

    await waitUntil(() => scrollTops.length > 0);

    expect(scrollTops).toEqual([0]);
  });

  test('switches back to a category it has already shown', async () => {
    const root = await mountPage();

    await clickCategory(root, 2);
    await waitUntil(() => panelText(root).includes(NAVIGATION_CONTENT));
    expect(panelText(root)).toContain(NAVIGATION_CONTENT);

    await clickCategory(root, 0);
    await waitUntil(() => panelText(root).includes(APPEARANCE_CONTENT));

    expect(panelText(root)).not.toContain(NAVIGATION_CONTENT);
  });

  test('follows the row the reader picked', async () => {
    const root = await mountPage();

    await clickCategory(root, 2);
    await waitUntil(() => panelText(root).includes(NAVIGATION_CONTENT));

    expect(currentRows(root)).toEqual([
      expect.stringContaining('dashboard.settings.navigationTitle'),
    ]);
    expect(panelText(root)).toContain('dashboard.settings.navigationTitle');
  });

  test('saves an app font the reader types over the current name', async () => {
    const root = await mountPage();
    const value = root.querySelector<HTMLElement>('.settings__font-value');
    expect(value?.textContent).toContain('HarmonyOS Sans');
    value?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await nextTick();

    const input = root.querySelector<HTMLInputElement>('.settings__font-input');
    expect(input?.value).toBe('HarmonyOS Sans');
    if (!input) {
      throw new Error('missing app font input');
    }

    input.value = 'JetBrains Mono';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    input.dispatchEvent(new dom.window.FocusEvent('blur', { bubbles: true }));
    await nextTick();

    expect(fontUpdates).toEqual([{ appFont: 'system', appSystemFont: 'JetBrains Mono' }]);
  });

  test('saves the release asset count visibility choice', async () => {
    const root = await mountPage();
    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="dashboard.settings.releaseTimelineShowAssetsCountLabel"]'
    );
    expect(input?.checked).toBe(false);
    if (!input) {
      throw new Error('missing release asset count toggle');
    }

    input.checked = true;
    const previousInputElement = globalThis.HTMLInputElement;
    globalThis.HTMLInputElement = dom.window.HTMLInputElement;
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    globalThis.HTMLInputElement = previousInputElement;
    await nextTick();

    expect(releaseTimelineUpdates).toEqual([{ showAssetsCount: true }]);
  });

  test('shows the single linked pull request list until the reader turns it off', async () => {
    const root = await mountPage();

    await clickCategory(root, 2);
    await waitUntil(() =>
      panelText(root).includes('dashboard.settings.previewSingleLinkedPullRequestLabel')
    );

    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="dashboard.settings.previewSingleLinkedPullRequestLabel"]'
    );
    expect(input?.checked).toBe(true);
    if (!input) {
      throw new Error('missing single linked pull request preview toggle');
    }

    input.checked = false;
    // The handler's `instanceof HTMLInputElement` reads this realm, not happy-dom's.
    const previousInputElement = globalThis.HTMLInputElement;
    globalThis.HTMLInputElement = dom.window.HTMLInputElement;
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    globalThis.HTMLInputElement = previousInputElement;
    await nextTick();

    expect(navigationUpdates).toEqual([{ previewSingleLinkedPullRequest: false }]);
  });

  test('hides an unrequested Copilot review until the reader turns it off', async () => {
    navigationUpdates.length = 0;
    const root = await mountPage();

    await clickCategory(root, 2);
    await waitUntil(() =>
      panelText(root).includes('dashboard.settings.hideUnrequestedCopilotLabel')
    );

    const input = root.querySelector<HTMLInputElement>(
      'input[aria-label="dashboard.settings.hideUnrequestedCopilotLabel"]'
    );
    expect(input?.checked).toBe(true);
    if (!input) {
      throw new Error('missing unrequested Copilot hiding toggle');
    }

    input.checked = false;
    const previousInputElement = globalThis.HTMLInputElement;
    globalThis.HTMLInputElement = dom.window.HTMLInputElement;
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    globalThis.HTMLInputElement = previousInputElement;
    await nextTick();

    expect(navigationUpdates).toEqual([{ hideUnrequestedCopilot: false }]);
  });
});
