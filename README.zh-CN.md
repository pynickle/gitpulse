# GitPulse — GitHub 工作仪表盘

在一个集中的工作区中追踪和管理通知、Issue、PR 等，并提供基于 GitHub 搜索的自定义视图，给你更加个性化的体验。

![AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue) ![Nuxt 4](https://img.shields.io/badge/Nuxt-4-00DC82?logo=nuxt) ![Bun](https://img.shields.io/badge/Bun-000000?logo=bun)

> 👉 在线使用：**[gitpulse.euphony.ink](https://gitpulse.euphony.ink)**

---

## 🌟 特色

### ✨ 自定义视图

利用 GitHub 搜索，来打造你的专属工作区。进入视图管理页面，选择分组创建新视图，即可自由编写搜索语法，并实时查看预览效果。

### 🎯 Todo

通知常常杂乱，无法反映你的真实工作重点。将真正重要的任务加入 Todo 列表，集中处理，不再被干扰。

### 🚀 Release 时间线

关注你关心的仓库，它们发布的 Release 会汇总到同一条时间线里，按发布时间从新到旧排列。可以按标题搜索，按仓库或发布时间筛选，点开卡片就能看完整的更新日志、翻看下载资产，或者留下表情反应。

### 🌐 国际化

内置英文和简体中文，根据浏览器自动检测适合你的语言。

### 🌙 深色模式

适配深色模式，并默认与系统主题保持一致。

---

## 📱 移动端

用 [Flutter 应用](flutter/README.md) 在手机上查看 Release 时间线。关注你关心的仓库，它们发布的 Release 会汇总到同一条时间线里，按发布时间从新到旧排列——点开仓库或某条 Release，就能看更新日志、翻看下载资产。登录 [gitpulse.euphony.ink](https://gitpulse.euphony.ink)，或连接到你自己的服务器。Android 安装包在 [Releases](https://github.com/pynickle/gitpulse/releases)。

---

## ❓ 常见问题

### 🔑 GitPulse 会存储我的 token 吗？

不会。你的 token 保存在加密的服务端会话 cookie 中，不会写入数据库。唯一的短时例外是 Flutter 应用通过浏览器授权登录（Native Login Handoff）期间：批准后的凭证会以 AES-256-GCM 密文暂存在服务端存储中（最长 10 分钟），并在兑换、取消或过期时清除。

---

## 🖥️ 自部署

详情参考 [自部署指南](docs/self-hosted.md)

---

## 🙏 致谢

本项目在 [LINUX DO](https://linux.do) 社区分享和推广。

---

## ⚖️ 许可证

GNU Affero General Public License v3.0 — 详见 [LICENSE](LICENSE)。
