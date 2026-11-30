# Domain Docs

How engineering skills consume this repository's domain documentation.

## Before exploring

Read the root `GLOSSARY-MAP.md`, then the glossaries and ADRs that touch the area you are about to work in.

- **Web app**, and any decision shared by more than one client or binding the server: root `GLOSSARY.md` and `docs/adr/`.
- **Flutter client**: `flutter/GLOSSARY.md` and `flutter/docs/adr/`.
- **Browser extension**: no glossary and no ADR directory until the first term or decision. Until then, read the root glossary and `docs/adr/`.

If one of these files does not exist yet, proceed silently. Domain modeling creates it when a term or a decision is resolved.

The next ADR number is one higher than the highest number in `docs/adr/` and `flutter/docs/adr/` together. A new Flutter-only ADR still takes that global number and is filed under `flutter/docs/adr/`. Numbers are not restarted per directory and are not reused.

## Layout

```
/
|-- GLOSSARY-MAP.md
|-- GLOSSARY.md
|-- docs/adr/                 shared decisions and Web app decisions
|-- flutter/
|   |-- GLOSSARY.md
|   `-- docs/adr/             decisions that bind only the Flutter client
`-- extension/                extension-only ADR directory when the first one exists
```

## Vocabulary

Use domain terms as defined in the glossary for the context you are in. Avoid synonyms that the glossary explicitly rejects.

If a required concept is missing, reconsider whether it belongs to the project or record the gap for domain modeling.

## ADR conflicts

Explicitly surface output that contradicts an existing ADR rather than silently overriding the decision.
