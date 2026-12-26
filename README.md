<p align="center">
  <img src="public/ares-mail.jpg" alt="Ares Xcode — northern lights over a mountain lake" width="100%">
</p>

<h1 align="center"><img src="public/icons/ares192.png" alt="" width="34" height="34"> Ares Xcode</h1>

<p align="center">
  A browser-based IDE for writing code, previewing web projects, and editing together.
</p>

<p align="center">
  <a href="#workspace">Workspace</a> · <a href="#features">Features</a> · <a href="#technology">Technology</a>
</p>

## Workspace

Ares Xcode lets you start a project without an account. Guest projects stay in the current browser, and ZIP exports give you a portable copy. With a cloud account, you can reopen shared projects on another device and work with teammates in real time.

### Dashboard

![Guest dashboard with Orbit, Focus Timer, and Palette Studio project cards](docs/images/dashboard.png)

Choose a language, import a project, or open a recent workspace. The dashboard shows a visual preview of each sample project.

### Editor and live preview

![Orbit landing page with its HTML source in Monaco, file explorer on the left, and rendered page on the right](docs/images/editor.png)

The **Orbit** example shows a web page beside its HTML source. The file explorer, editor tabs, and terminal stay visible while you check the result.

## Features

| Area | What you can do |
| --- | --- |
| Code editor | Navigate files, search across a project, and use syntax highlighting and code suggestions in Monaco. |
| Local and offline work | Reopen cached workspaces offline and move projects between browsers with ZIP import and export. |
| Collaboration | Invite teammates to a cloud project, follow shared cursors, and discuss changes in the editor. |
| GitHub | Connect a GitHub account to work with repositories and review changes in source control. |
| Ares AI | Select different provider profiles for chat, agent tasks, and inline completion. GitHub Copilot is a separate integration. |
| Appearance | Personalize the workspace with themes and wallpapers, or switch to Focus mode. |

Cloud features depend on the hosted service. AI features depend on provider access, model availability, and account quotas. Ares keeps provider API keys in tab memory and clears them on reload.

## Technology

| Layer | Technologies |
| --- | --- |
| Interface | React, Vite, Monaco Editor |
| Offline access | Progressive Web App, service worker |
| Collaboration | Yjs, WebSockets |
| Backend | Node.js, Express, Better Auth |
| Cloud storage | PostgreSQL |
