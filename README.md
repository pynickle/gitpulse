# GitPulse — GitHub Work Dashboard

Track and manage notifications, issues, PRs, and more in a centralized workspace, with custom views powered by GitHub search for a more personalized experience.

![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue) ![Nuxt 4](https://img.shields.io/badge/Nuxt-4-00DC82?logo=nuxt) ![Bun](https://img.shields.io/badge/Bun-000000?logo=bun)

> 👉 Try it online: **[gitpulse.euphony.ink](https://gitpulse.euphony.ink)**

---

## 🌟 Features

### ✨ Custom Views

Leverage GitHub search to build your own workspace. Go to the view management page, select a group, and create a new view – you can freely write search syntax and see live previews.

### 🎯 Todo

Notifications can be cluttered and don't always reflect your real priorities. Add truly important tasks to your Todo list and focus on them without distractions.

### 🚀 Release Timeline

Follow the repositories you care about and all their releases land in one feed, newest first. Search by title, filter by repository or publish date, and click a card to read the full changelog, browse the assets, or leave a reaction.

### 🌐 Internationalization

Built-in English and Simplified Chinese, with automatic language detection based on your browser settings.

### 🌙 Dark Mode

Fully supports dark mode and defaults to following your system theme.

---

## 📱 Mobile

The [Flutter app](flutter/README.md) keeps the Release Timeline on your phone. Follow the repositories you care about and their releases land in one feed, newest first – open a repository or a release to read the changelog and browse the assets. Sign in at [gitpulse.euphony.ink](https://gitpulse.euphony.ink) or your own server, and install the Android build from [Releases](https://github.com/pynickle/gitpulse/releases).

---

## ❓ FAQ

### 🔑 Does GitPulse store my token?

No. Your token is kept in an encrypted server-side session cookie and is not written to a database. The only exception is during the Flutter app's browser sign-in (Native Login Handoff), where the approved grant is briefly staged in server storage as AES-256-GCM ciphertext for up to 10 minutes and cleared upon redemption, cancellation, or expiry.

---

## 🖥️ Self-hosting

For details, see the [Self-hosting Guide](docs/self-hosted.md).

---

## 🙏 Acknowledgements

This project was shared and promoted on [LINUX DO](https://linux.do).

---

## ⚖️ License

GNU Affero General Public License v3.0 – see [LICENSE](LICENSE) for details.
