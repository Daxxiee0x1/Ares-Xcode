# Ares Xcode

A browser-based IDE with a Monaco editor, local projects, offline access and optional real-time collaboration.

## Project layout

`src/main.jsx` loads `App.jsx` after startup recovery is available. The router keeps `Workbench.jsx` mounted while switching between the dashboard and editor.

| Directory | Contents |
| --- | --- |
| `src/projects/` | Dashboard, account, invitations, local projects and recovery |
| `src/editor/` | Monaco, languages, extensions, commands and editing tools |
| `src/ai/` | Assistant, providers, inline editing and MCP |
| `src/collaboration/` | Shared documents, cursors and discussions |
| `src/git/` | GitHub integration, source control and sync |
| `src/tools/` | Preview, terminals and developer tools |
| `src/ui/`, `src/styles/` | Shared components, appearance and styles |
| `src/pwa/`, `public/` | Service worker and static assets |
| `server/` | Node entry point (`cloud.js`), APIs, storage and WebSockets |

**Upgrading from R4–R6:** Build from the complete standalone source in a fresh release directory. The former `src/ide/` paths no longer exist; do not apply the old incremental patch. Keep the existing server environment and database. This reorganization does not require a schema migration.

## Run locally

Use Node.js 22.24 and npm 10.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:8443/`. Without a session the app starts on Sign In. Choose **Continue as guest** for local access without an account, database or environment file. Projects are stored in the browser for this origin. Export a ZIP before clearing browser storage or changing origins.

## Build

Run `npm run build` to generate the static app in `dist/`. Serve it at the site root with an `index.html` fallback for `/dashboard` and `/editor`. Offline access requires HTTPS or localhost.

## Optional cloud service

The Node.js server uses PostgreSQL, Better Auth and WebSockets. See `.env.example` for local and production settings. Keep credentials out of version control and never put secrets in `VITE_` variables.

For a shared origin, set `VITE_CLOUD_URL=same-origin` at build time. Use `npm run db:migrate` with a migration role on a new database, then `npm start` with a restricted runtime role. Run a single server process. Leave external code execution disabled unless a separate isolated service is available.

### AI providers

In **Ares AI → Provider**, name the active profile or use **Add profile** to create another. Pick a preset or Custom. Provide a base URL (e.g. `https://api.example.com/v1`), not a key in the URL. Use OpenAI Chat Completions, OpenAI Responses, Anthropic Messages or Gemini GenerateContent. For native Gemini use `https://generativelanguage.googleapis.com/v1beta`. For an OpenAI-compatible Gemini endpoint use the `/v1beta/openai` base and OpenAI Chat Completions instead. Select **Save & fetch models**, or enter a model ID and choose **Use model**. Model availability, streaming and quotas depend on the provider.

Signed-in profiles save names, endpoints, format, transport, model choices and Agent assignment in this browser per Ares account. Guests keep profiles in memory. API keys are only held in tab memory: re-enter them after reload. Never paste credentials in profile names, model IDs or URLs. Use **Agent profile** to route Agent separately from the selected chat profile. To keep autocomplete on a different provider, enable **Inline autocomplete** on that profile, then switch back to your chat profile. Only one non-Copilot profile supplies autocomplete at a time. Copilot suggestions take priority. Inline opt-in does not persist after refresh.

### AI relay on Express

- **Direct** calls the provider from the browser. The provider must allow browser CORS. Direct custom origins may also need `TOOL_ORIGINS` for browser CSP. Ollama and LM Studio on the user's machine are direct only.
- **Auto** tries Direct first. On a browser network failure the panel can offer a switch to Via Ares with consent. The model list can be fetched after confirmation. Chat messages are not retried automatically to avoid duplicate billing.
- **Via Ares** sends the key and request through the same-origin server for signed-in users. An API key is required. Set `AI_RELAY_ENABLED=1` and `AI_RELAY_ALLOW_CUSTOM=1` in the runtime environment to accept public HTTPS provider domains on port 443 without per-domain configuration. No `TOOL_ORIGINS` entry is needed for this mode. Leave `AI_RELAY_ALLOW_CUSTOM` unset for built-ins only. Unset `AI_RELAY_ENABLED` retains legacy Sybil-only support, while `0` disables relay. Restart the Node service after changing policy. `GET /api/providers?features=1` reports `relay` as `custom`, `builtins`, `sybil` or `off`.

The relay accepts model listing and structured text generation only. It rejects redirects, non-public destinations, IP literals, userinfo and query parameters. It validates DNS results and pins the approved address for each TLS connection. Rate limit `AI_RELAY_RATE_LIMIT` defaults to 60 requests per account per minute. `AI_RELAY_TIMEOUT_MS` defaults to 90000 for generation; listing is capped at 15 seconds. At most 4 requests per account and 32 overall may be in flight. Do not log request bodies or headers (especially `X-Ares-Provider-Key`, `Authorization` and cookies) in Caddy, the app or tracing tools. Limit network egress at the host as well: dynamic mode allows users to contact external services from your server. Keep Ares and infrastructure administration endpoints isolated. Test the relay locally with `node --test server/aiRelay.test.js` after `npm ci`.

### Editor suggestions

In Python files, type `import `, `from math import ` or `os.` to open local suggestions. Press **Ctrl+Space** to request the list manually. The list uses common Python names, selected library members and project symbols, not a running Python interpreter or an inventory of installed packages.

For AI ghost text, open **Ares AI → Provider**, select a model, enable **Inline autocomplete** and click **Use model**. This opt-in sends nearby code to the selected provider while typing. Use **Alt+\\** or the Inline AI status button to request a suggestion at the cursor. Press **Tab** to accept ghost text or use the arrow keys to select a dropdown item first. Switching projects turns AI autocomplete off. Copilot suggestions are a separate integration from Copilot chat.

### GitHub Copilot inline and Next Edit Suggestions (optional)

Use Node 22.24. From the standalone release directory run `npm ci --prefix server/copilot` (in addition to the main `npm ci`). Set `COPILOT_SUGGESTIONS=1` in the Node service environment and restart the app. No extra port, database migration or provider API key is needed. The existing `--copilot` flag controls SDK chat separately.

With GitHub sign-in configured and suggestions enabled, choose **Continue with GitHub** on the standard Ares sign-in screen. Select **Open GitHub** to sign in, then **Connect Copilot** to authorize the device separately. Enter the code only at github.com/login/device. Once authorized, open **View details** to enable suggestions and finish setup. Switching projects in the same tab keeps the device connected. Inline and NES settings are remembered separately for each project for this connection. Enabling suggestions on the dashboard opts in the first project only. For another project, enable suggestions under **Ares AI → Provider**. No chat model is required.

Auto reconnect is off by default. When enabled it retries an interrupted status check up to three times (2, 4 and 8 seconds) within the same session, without storing credentials. Expiration, reload and disconnect require a new device authorization.

Alternatively, sign in to Ares, open Ares AI → Provider → GitHub Copilot (or expand GitHub Copilot · Inline & NES under a different chat provider). Connect, authorize the device at github.com/login/device, then opt into inline and optionally Next Edit Suggestions. Use Tab to jump/accept and Escape to dismiss. Alt+\ requests a completion. NES predicts replacements or deletions in the active file only. The native connection overrides other inline providers; chat selection stays independent. GitHub account entitlements and organization policies apply.

While enabled, Ares sends the active document (up to 200,000 UTF-16 units, excluding sensitive paths) to a server-side GitHub Copilot Language Server for suggestions. This includes unsaved changes. Only use with code approved for sharing. The browser uses authenticated POSTs; the server communicates over stdio, using one private temporary home and process per session. Ares permits one session per account, four total, 10 minutes without suggestion requests or eight hours maximum. Disconnect, sign out or close the tab to end it. Device authorization may need repeating. Do not log request/response bodies. Use a restricted service account and system resource limits; private directories are not an OS sandbox. Review GitHub terms and hosting policy before enabling shared deployments.

### Email sign-in

**Only for installations predating the OTP profile migration:** Back up PostgreSQL, then run `npm run db:migrate` from this release with the migration role before starting the updated server. This adds nullable `user.username` and `session.otpLogin` fields plus a case-insensitive unique index. Existing accounts and projects are retained.

After email verification, users without a username choose a unique username (3–24 letters a–z, digits or underscores), display name and avatar color. An unfinished setup resumes on reload. Once saved, subsequent OTP sign-ins go directly to the dashboard. Google and GitHub sign-ins do not require this step.

Verify your sending domain in Resend. Set `RESEND_API_KEY` (sending access only) and `MAIL_FROM` (e.g. `noreply@mail.example.com`) in the **server** environment, remove `SMTP_URL`, then restart Node. Ares sends OTPs via `https://api.resend.com/emails` on port 443. Leaving either required value blank disables email sign-in. Check `/api/providers` for `email`, then test delivery to an address you control.

Both messages include HTML and plain text. Set `APP_URL` to the public HTTPS origin: the dashboard link, `/ares-mail.jpg` banner and `/icons/mail-*.png` images resolve there. Codes and invitation actions remain readable when images are blocked.

### Project invitations

Set `INVITE_MAIL=1` in the server environment and restart Node to enable Resend alongside the in-app inbox. If omitted, invitation mail is enabled when mail is configured. Explicit `INVITE_MAIL=0` keeps invitations in-app only. `/api/providers` reports OTP availability, not the invitation mail setting.

Pending means the invitation is stored, not that an email was delivered. Only verified accounts receive invitations. If the account was verified later or mail was disabled, use **Share → Resend** after enabling delivery. Resending does not extend the original seven-day expiry. Check Resend delivery logs for actual delivery status. The email opens `/dashboard#invitations` and never grants access by itself.

On the dashboard and in the editor, the envelope counts pending invitations; the bell counts unseen invitations on this browser plus unread messages in the current editor. The inbox refreshes every 30 seconds while visible, on return to the tab, and on demand. No schema migration is required for this update from R3.
