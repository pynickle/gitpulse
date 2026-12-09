# Unify application-controlled scrolling with SimpleBar

Application-controlled scroll containers in the main web app share one `simplebar-vue`
integration — lists, panels, overlays, dropdowns, and code browsing — rather than the
mix of SimpleBar and native scrollbars the surfaces had drifted into. Scrollbar
thickness, color, hover feedback, and automatic hiding are shared appearance, not a
per-surface style.

Document-level scrolling, native textareas, and scrollable content generated from
Markdown remain explicit exceptions. SimpleBar supports direct attachment to neither
body nor textarea, and generated content needs separate treatment rather than ordinary
Vue component substitution. Requiring identical scrollbars everywhere was rejected in
favor of consistent application-controlled containers with bounded exceptions.

Native textarea scrollbars and scrollable Markdown code blocks and tables use CSS
to approximate the same colors and thickness. Browser differences are acceptable;
automatic hiding is not required for these native exceptions. Document-level
scrolling keeps its scrolling and scrollbar visibility.

## The shared component

One shared `ScrollArea` component backed by `simplebar-vue` centralizes
the library stylesheet, defaults, and scrollbar appearance. Both vertical and
horizontal application-controlled scrolling use this component. Do not initialize
SimpleBar globally on arbitrary DOM nodes or generated Markdown.

The component provides access to its actual scrolling HTMLElement and forwards
scroll notifications from that element. Callers that need geometry, observers,
scroll positions, or virtualized content use that element rather than the component
shell. Its availability and replacement are observable so consumers can bind
and clean up correctly during mounting and responsive layout changes. Feature
modules continue to own virtualization, pagination, scroll anchoring, position
restoration, and editor-preview synchronization.

The existing scroll boundaries, sticky headers, focus behavior, dropdown
keyboard navigation, and sheet gestures stay. In particular, narrow Detail Overlays
keep their existing outer scroll ownership and do not acquire an extra independently
scrolling Detail Sidebar. PR Review Workspace retains Unified Diff horizontal
scrolling with stationary line numbers as required by ADR 0008; release overlays
retain the lifecycle and gesture boundaries in ADR 0010.

A container that needs fixed bands and its own scrollport disables the frame's
`ScrollArea` through `is-flush` or `is-clipped` rather than nesting a second
`ScrollArea` inside one: the frame's content has no definite height, so a nested
`ScrollArea` never becomes a scrollport and `position: sticky` inside it has nothing
to stick against. That failure is silent.

Verify behavior at the scrolling-element boundary, especially virtualized ranges,
file navigation, scroll restoration and anchoring, keyboard navigation, and editor
synchronization.

Reference: [SimpleBar documentation](https://github.com/Grsmto/simplebar/blob/master/packages/simplebar/README.md).
