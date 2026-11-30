---
status: accepted
---

# Web styles are scoped SCSS on the Foundation Layer

Web chrome is native CSS and Vue `<style scoped lang="scss">`. Tone and type come from `--gitpulse-*` Foundation Layer tokens and from semantic `.gp-*` Control Layer primitives. `@primer/css` stays scoped to `.markdown-body` in `MarkdownRenderer.vue` and is not used for app chrome.

`app/assets/scss/reset.scss` is the only `@layer`, named `reset`. It sets `box-sizing: border-box` and leaves `list-style` on bare `ul` and `ol`. A UI list opts into `list-style: none` on its own selector. Global styles and Vue scoped styles stay unlayered, so they win over `@layer reset` by cascade order.

Spacing, type, and color belong to the component that uses them.
