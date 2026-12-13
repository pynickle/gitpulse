import * as shikiPlugin from '@comark/plugin-shiki/core';
import * as comarkVue from '@comark/vue';
import * as icons from '@lucide/vue';
import * as comark from 'comark';
import linkify from 'comark/plugins/linkify';
import security from 'comark/plugins/security';
import * as Vue from 'vue';

import * as deferredElementLoad from '../../app/components/ui/deferredElementLoad';
import * as autolinks from '../../app/composables/useGitHubAutolinks';
import * as settings from '../../app/composables/useUserSettings';
import * as markdownContext from '../../app/utils/markdownRepoPathUtils';
import * as shikiLanguage from '../../app/utils/shikiLanguage';
import * as avatarUrl from '../../shared/utils/github-avatar-url';
import * as colorModeMedia from '../../shared/utils/markdown-color-mode-source-media';
import * as mermaidPreviewHeight from '../../shared/utils/mermaid-preview-height';
import { compileVue } from './compile-vue';
import { githubProfileLinkModules } from './github-profile-link';

// Load production presentation too: the moderation tests observe the real Markdown
// document and avatar, rather than replacing comment content with a test component.
export async function commentPresentationModules() {
  const proseModules = {
    '@lucide/vue': icons,
    '../../utils/markdownRepoPathUtils': markdownContext,
    './deferredElementLoad': deferredElementLoad,
    '~/components/ui/MermaidBlock.vue': {
      default: Vue.defineComponent({
        props: { code: String },
        setup: (props) => () => Vue.h('div', { class: 'diagram' }, props.code),
      }),
    },
    '#shared/utils/markdown-color-mode-source-media': colorModeMedia,
    '#shared/utils/mermaid-preview-height': mermaidPreviewHeight,
  };
  const Link = await compileVue('app/components/ui/MarkdownRendererProseA.vue', proseModules);
  const Media = await compileVue('app/components/ui/MarkdownRendererProseMedia.vue', proseModules);
  const Code = await compileVue(
    'app/components/ui/MarkdownRendererProseMermaidWrapper.vue',
    proseModules
  );
  const Markdown = await compileVue(
    'app/components/ui/MarkdownRenderer.vue',
    {
      vue: {
        ...Vue,
        resolveComponent: (name: string) =>
          name === 'MarkdownDocument' ? comarkVue.MarkdownDocument : Vue.resolveComponent(name),
      },
      comark,
      '@comark/plugin-shiki/core': shikiPlugin,
      '~/utils/shikiLanguage': shikiLanguage,
      '@comark/vue': comarkVue,
      'comark/plugins/linkify': { default: linkify },
      'comark/plugins/security': { default: security },
      '~/components/ui/MarkdownRendererProseA.vue': { default: Link },
      '~/components/ui/MarkdownRendererProseMedia.vue': { default: Media },
      '~/components/ui/MarkdownRendererProseMermaidWrapper.vue': { default: Code },
      '~/composables/useGitHubAutolinks': autolinks,
      '~/composables/useUserSettings': settings,
      '../../utils/markdownRepoPathUtils': markdownContext,
    },
    { watch: 'vue', loadShikiLanguage: '~/utils/shikiLanguage' }
  );
  const Avatar = await compileVue('app/components/ui/GitHubAvatar.vue', {
    vue: {
      ...Vue,
      resolveComponent: (name: string) => (name === 'NuxtImg' ? 'img' : Vue.resolveComponent(name)),
    },
    '@lucide/vue': icons,
    '#shared/utils/github-avatar-url': avatarUrl,
    './deferredElementLoad': deferredElementLoad,
  });
  return {
    ...githubProfileLinkModules,
    '@lucide/vue': icons,
    '~/components/ui/GitHubAvatar.vue': { default: Avatar },
    '~/components/ui/MarkdownRenderer.vue': { default: Markdown },
  };
}
