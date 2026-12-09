# Glossary Map

## Contexts

- [Web app](./GLOSSARY.md): the Nuxt dashboard, its server, and the terms every client shares
- [Flutter client](./flutter/GLOSSARY.md): the phone client — installation choices and on-device timeline retention
- Browser extension: navigation into the Web app. It has no glossary until it has a term of its own.

## Relationships

- **Web app → Flutter client**: one GitPulse backend serves both. **Account Identity**, **Release Follow**, and **Timeline Refresh Baseline** are shared terms in the root glossary. The Flutter client keeps **Device Preferences** and its **Saved Visible Timeline** on the device.
- **Web app → browser extension**: the extension opens a Web app URL and does not call Web App API endpoints.
