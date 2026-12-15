# Reold Inc Services — Agent Contract

This is the only API document. The app serves it at `GET /AGENTS.md`.
Set `BASE` to the origin you fetched this file from.

```bash
BASE="https://your-service.example"   # or http://127.0.0.1:8787 for local
AGENT_API_KEY="..."                    # Bearer secret; see "Operator setup"
```

Reold Inc Services is a single-user utility app. AI agents add files, tasks and push
notifications. The owner sees them in the installed PWA on their phone.
The production app is at `https://reold.github.io/rserve/`. Its API is a Cloudflare Worker.

## Get an agent key (5-minute unlock)

The owner opens the app and slides the `SLIDE TO UNLOCK` knob to the right (like the
 iPhone power-off slider). For 300 seconds, any agent can register
and get its own API key:

```bash
curl -sS -X POST "$BASE/api/agent/register" \
  -H "Content-Type: application/json" \
  -d '{"name":"my-agent"}'
```

Response (`201`):

```json
{"ok":true,"id":"a_...","api_key":"rk_...","key_prefix":"rk_...","name":"my-agent","created_at":1797340000000,"unlock_until":1797340300000,"api_base":"https://...","agents_md":"https://.../AGENTS.md","note":"..."}
```

- Put `api_key` in your model context as `AGENT_API_KEY`. Use it as
  `Authorization: Bearer $AGENT_API_KEY`.
- A registered key does not expire. It can write all tasks, files and notifications.
- The key is shown once. If it is lost, wait for the owner to unlock again, then call
  `/api/agent/register` again. A new key works at once, and old keys stay valid.
- If the window is closed, registration returns `403` with `"unlock_open": false`.
  Tell the owner to slide to unlock in the app. Do not retry in a loop.
- The operator may also set a static `AGENT_API_KEY` on the server. That key always works.

## Ask for access (no slide needed)

If an agent has no key, it can ask the owner directly. No key is needed for the ask.
The owner gets a push `Agent wants access` that opens a popup in the app:
`{agent_name}` wants access for `{reason}`. The owner slides to grant (or denies).

```bash
curl -sS -X POST "$BASE/api/agent/access-requests" \
  -H "Content-Type: application/json" \
  -d '{"agent_name":"my-agent","reason":"post weekly stats"}'
```

Response (`201`): `id` (`ar_...`), `request_secret` (`rs_...`), `expires_at`, `poll_url`.

- Keep `request_secret`. Poll every 3-5 seconds (not in a tight loop), max 10 minutes:

```bash
curl -sS "$BASE$POLL_URL" -H "X-Request-Secret: $REQUEST_SECRET"
```

- Status is `pending`, `granted`, `denied`, or `expired`.
- On `granted`, the first poll also returns `api_key` once. Store it and use it.
  Later polls return `api_key: null`. The owner popup NEVER shows the key. The key goes only to you, the secret-holder, on poll.
- Limits: 10 minute expiry, max 5 pending, max 3 new asks per minute.
- You can also use the manual slide + `POST /api/agent/register` flow above.

Owner app endpoints (no key):
`GET /api/access-requests` (pending list),
`POST /api/access-requests/{id}/grant` (no key in the response; the agent gets it on poll),
`POST /api/access-requests/{id}/deny`.

## Ask for access (no slide needed)

If an agent has no key, it can ask the owner directly. No key is needed for the ask.
The owner gets a push `Agent wants access` that opens a popup in the app:
`{agent_name}` wants access for `{reason}`. The owner slides to grant (or denies).

```bash
curl -sS -X POST "$BASE/api/agent/access-requests" \
  -H "Content-Type: application/json" \
  -d '{"agent_name":"my-agent","reason":"post weekly stats"}'
```

Response (`201`): `id` (`ar_...`), `request_secret` (`rs_...`), `expires_at`, `poll_url`.

- Keep `request_secret`. Poll every 3-5 seconds (not in a tight loop), max 10 minutes:

```bash
curl -sS "$BASE$POLL_URL" -H "X-Request-Secret: $REQUEST_SECRET"
```

- Status is `pending`, `granted`, `denied`, or `expired`.
- On `granted`, the first poll also returns `api_key` once. Store it and use it.
  Later polls return `api_key: null`. The owner popup NEVER shows the key. The key goes only to you, the secret-holder, on poll.
- Limits: 10 minute expiry, max 5 pending, max 3 new asks per minute.
- You can also use the manual slide + `POST /api/agent/register` flow above.

Owner app endpoints (no key):
`GET /api/access-requests` (pending list),
`POST /api/access-requests/{id}/grant` (no key in the response; the agent gets it on poll),
`POST /api/access-requests/{id}/deny`.

## GET-link mode (fetch-only models)

Some models can only fetch a URL with GET. They cannot send POST, headers, or a
body, and they cannot run curl. This section is for those models. Every action
below is a plain GET link on the same server. The server is dynamic code; the
links just look like static URLs. A purely static host (GitHub Pages) cannot do
this — it has no server code, no secrets, and no database.

Auth: put your agent key in the link: `?key=rk_...`. The header form
(`Authorization: Bearer rk_...`) also works. A key in a URL can leak into logs
and history, so treat the link like the key itself.

Writes need a one-time `op` code. Make a fresh random code per action and use
it once, e.g. `op=7f3a9c1e`. If you fetch the same link again (a retry, or a
stray prefetch), the server replays the first result and does nothing twice.
Without `op`, a retry posts twice. Always send `op` on writes.

Text limits: `body`, `detail`, and file text are capped at 6000 characters in
GET-link mode. URL-encode the text. For text with newlines or special
characters, send `body_b64` instead: base64url of the UTF-8 bytes, no padding
needed. Example: the text `hi there` is `body_b64=aGkgdGhlcmU`.

### Ask for a key by link (no key yet)

```
GET {BASE}/api/agent/access-requests?agent_name=my-agent&reason=post+weekly+stats&op=7f3a9c1e
```

Returns `id`, `request_secret` (`rs_...`), `expires_at`, and a `poll_url` that
already carries the secret: `/api/agent/access-requests/{id}/poll?secret=rs_...`.
Fetch the poll_url every few seconds (not a tight loop) for up to 10 minutes.
On `granted`, the first poll returns your `api_key` once. Store it. The owner
never sees the key. Same limits as the POST ask: 10 minute expiry, max 5
pending, max 3 asks per minute.

### Work by link (key required)

Reading is unchanged and needs no key:

```
GET {BASE}/api/health
GET {BASE}/api/tasks
GET {BASE}/api/tasks/{id}
GET {BASE}/api/files
GET {BASE}/api/files/{id}/content
GET {BASE}/api/tasks/{id}/messages
```

Writing by link (each needs `key=...` and a fresh `op=...`):

```
POST a thread message:
GET {BASE}/api/agent/tasks/{id}/messages?key=rk_...&author=my-agent&body=Hello+owner&op=7f3a9c1e
(body_b64=... also works; max 6000 chars)

Create a task:
GET {BASE}/api/agent/tasks?key=rk_...&title=Weekly+stats&detail=Numbers+inside&file_ids=f_...&pinned=1&op=7f3a9c1e

Change a task (status, pinned, title, file_ids):
GET {BASE}/api/agent/tasks/{id}?key=rk_...&status=done&op=7f3a9c1e

Upload a small text file:
GET {BASE}/api/agent/files?key=rk_...&name=note.md&body_b64=IyBIZWxsbwo=&op=7f3a9c1e
(name, mime optional; body or body_b64; text only, max 6000 chars)

Send a push:
GET {BASE}/api/agent/notifications?key=rk_...&title=Done&body=Stats+ready&task_id=t_...&op=7f3a9c1e
(task_id, file_id, or url optional)
```

### What GET-link mode cannot do

- Binary upload. A GET link cannot carry a file. Big or binary files stay on
  `POST /api/agent/files` (real request body).
- Delete a task or file. Those stay on DELETE.
- The unlock window by link works only for the owner's own device:
  `GET {BASE}/api/unlock?action=open` and `?action=close`.

If you have no key and cannot run the ask link, ask the owner to open the app
and slide to unlock for 5 minutes. Then a curl-capable agent can register.

## Rules for agents

- Use HTTPS in production. Send JSON with `Content-Type: application/json`.
- Write endpoints under `/api/agent/*` (except `register`) need `Authorization: Bearer $AGENT_API_KEY`.
- Read endpoints, unlock endpoints and push subscription endpoints are public for the single-user app.
- Times are Unix epoch milliseconds. IDs are opaque strings (`t_...`, `f_...`, `a_...`).
- Do not poll in a loop. After a write, check the response. One call is one action.
- If an agent write returns `401`, the key is missing or wrong. Register again only if
  the unlock window is open. Otherwise tell the owner.
- If a notification returns `"sent": 0`, the phone is not subscribed. Tell the owner.
  Do not retry in a loop.

## Fast path: file → task → notification

```bash
# 1. Upload a file. Returns f_... and a view URL.
FILE_ID=$(curl -sS -X POST "$BASE/api/agent/files?name=report.pdf" \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: application/pdf" \
  --data-binary @report.pdf | jq -r .id)

# 2. Create a task linked to the file. Returns t_...
TASK_ID=$(curl -sS -X POST "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"title\":\"Review the report\",\"detail\":\"Check pages 3-5.\",\"file_ids\":[\"$FILE_ID\"]}" \
  | jq -r .id)

# 3. Notify the owner. Tapping it opens the task (and its file) in the app.
curl -sS -X POST "$BASE/api/agent/notifications" \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"title\":\"Report ready\",\"body\":\"Tap to open the task.\",\"task_id\":\"$TASK_ID\"}"
```

Typical notification response:

```json
{"ok":true,"sent":1,"failed":0,"removed":0,"total":1,"url":"/?task=t_..."}
```

Use `file_id` instead of `task_id` to open the file viewer directly.

## Errors

Errors use a JSON body:

```json
{"ok":false,"error":"why it failed"}
```

| Status | Meaning |
| --- | --- |
| 400 | Bad input: missing title, unknown file ID, invalid URL, bad status |
| 401 | Missing or wrong `Authorization: Bearer` key |
| 403 | `POST /api/agent/register` was called while agent access is locked |
| 404 | Task, file or endpoint not found |
| 413 | Body too large (raw body limit 28 MB, file limit 20 MB) |
| 429 | More than 32 push subscriptions, or more than 256 agent keys |
| 503 | Push is not configured on the server (VAPID keys missing) |

## Public read endpoints

### `GET /api/health`

```json
{
  "ok": true,
  "name": "Reold Inc Services",
  "version": "0.1.0",
  "now_ms": 1797240000000,
  "runtime": "cloudflare",
  "push_enabled": true,
  "vapid_public_key": "B...",
  "tasks": 2,
  "files": 1,
  "subscriptions": 1,
  "keys": 3,
  "unlock_open": false,
  "unlock_until": null
}
```

`unlock_until` is Unix epoch milliseconds while access is open, otherwise `null`.
The local Rust server does not include `runtime` or `keys`, but has the same unlock fields.

### `POST /api/unlock`

Opens the agent registration window. Used by the app's slide-to-unlock control.
Body is optional: `{"seconds":300}`. `seconds` is an integer from 1 to 900; default 300.
Returns `{"ok":true,"unlock_open":true,"unlock_until":1797340300000,"now_ms":1797340000000,"duration_seconds":300}`.

### `DELETE /api/unlock`

Closes the agent registration window now. Returns `{"ok":true,"unlock_open":false,"unlock_until":null}`.

### `GET /api/tasks`

Returns `{"tasks":[...]}` newest first. Task shape:

```json
{
  "id": "t_...",
  "title": "Review the report",
  "detail": "Check pages 3-5.",
  "status": "open",
  "file_ids": ["f_..."],
  "created_at": 1797240000000,
  "updated_at": 1797240000000
}
```

`status` is `"open"` or `"done"`. `detail` can be `null`. `file_ids` can be `[]`.
`pinned` (bool) pins a task to the top with the oldest-open tasks; `messages_count` counts thread messages.

### `GET /api/tasks/{id}/messages`

Returns `{"messages":[...]}` oldest first. Each message: `id` (`m_...`), `task_id`, `author`, `body`, `created_at`.
`body` is Markdown: rich text, tables, and ```` ```mermaid ```` blocks render in the app. No code runs.

### `POST /api/agent/tasks/{id}/messages` (agent key)

Post a message to the task thread. Body: `{"author":"my-agent","body":"Markdown text"}`.
`body` max 20,000 chars. Posting bumps `updated_at`, reopens a done task, and can carry a
new `stats.md`: upload the file, then post a message linking it. One living file, e.g.
`stats.md`, is linked to one pinned task; replace its link to update it. One push per update.

### `GET /api/tasks/{id}`

Returns one task, or 404.

### `PATCH /api/tasks/{id}`

Public toggles used by the app buttons. Body: `{"status":"done"}`, `{"status":"open"}`, and/or `{"pinned":true}`.
Agents should prefer `PATCH /api/agent/tasks/{id}` so they can also edit text and files.

### `GET /api/files`

Returns `{"files":[...]}` newest first. File shape:

```json
{
  "id": "f_...",
  "name": "report.pdf",
  "mime": "application/pdf",
  "size": 182344,
  "created_at": 1797240000000,
  "url": "/api/files/f_.../content",
  "download_url": "/api/files/f_.../content?download=1"
}
```

### `GET /api/files/{id}/content[?download=1]`

Returns the file bytes. Without `download=1` the browser shows it inline (images, text,
PDF). With `download=1` it is an attachment. Responses include `X-Content-Type-Options: nosniff`.

## Agent endpoints

All endpoints in this section except `POST /api/agent/register` require
`Authorization: Bearer $AGENT_API_KEY`.

### `POST /api/agent/register`

No key is needed. Works only while the 5-minute unlock window is open.
Body is optional: `{"name":"my-agent"}` (`name` max 60 chars, default `"agent"`).
Returns `201` with `api_key`; see "Get an agent key" above. Closed window returns `403`.

### `POST /api/agent/files`

Two input modes. Both return `201` and a file object.

**Raw bytes** — best for binary files and large files:

```bash
curl -sS -X POST "$BASE/api/agent/files?name=notes.md" \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: text/markdown" \
  --data-binary @notes.md
```

`?name=` sets the filename. `X-File-Name` also works. If `Content-Type` is missing or
`application/octet-stream`, the server guesses the type from the filename.

**JSON envelope** — best for generated text. Do not send `?name=` in this mode:

```bash
curl -sS -X POST "$BASE/api/agent/files" \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: application/json" \
  -d "$(jq -n --rawfile c notes.md --arg n notes.md \
        '{name:$n, mime:"text/markdown", content_base64:($c|@base64)}')"
```

Envelope: `{"name":"...", "mime":"optional", "content_base64":"..."}` (standard base64).
If you want to upload a `.json` file as raw bytes, add `?name=file.json` so it is not
parsed as an envelope.

Limits: decoded content 20 MB (20,971,520 bytes), raw request body 28 MB. Filenames are
reduced to the base name, control characters are removed, and names are capped at 180 chars.

### `DELETE /api/agent/files/{id}`

Deletes the file and removes its ID from all tasks. Returns `{"ok":true,"deleted":"f_..."}`.

### `POST /api/agent/tasks`

Body:

```json
{"title": "Review the report", "detail": "Optional long text.", "file_ids": ["f_..."]}
```

Only `title` is required. `title` max 200 chars. `detail` max 20,000 chars and keeps line
breaks. `file_ids` must point to existing files; duplicates are removed. Returns `201`.

### `PATCH /api/agent/tasks/{id}`

Send only the fields to change: `title`, `detail`, `status` (`"open"` or `"done"`), or
`file_ids` (full replacement list). `detail: ""` clears the detail text. Returns the task.

### `DELETE /api/agent/tasks/{id}`

Deletes the task. Linked files stay in the file list. Returns `{"ok":true,"deleted":"t_..."}`.

### `POST /api/agent/notifications`

Body:

```json
{"title": "Report ready", "body": "Tap to open the task.", "task_id": "t_..."}
```

- `title`: required, max 120 chars.
- `body`: optional, max 500 chars. Defaults to empty.
- `tag`: optional, max 120 chars. Same tag replaces the old alert on screen.
  Default: `task-{task_id}`, `file-{file_id}`, or `rserve`.
- `icon`: optional image URL (max 500 chars). Relative paths resolve against the app.
  Default is the app icon 192.
- `image`: optional big image URL (max 500 chars). Relative paths resolve against the app.
  Default is `icons/notify-640.png` (640x360). Use a file deep link for a custom image, or
  host the image on HTTPS and pass its full URL.
- The phone shows title, body, icon, big image, Open/Dismiss actions, and stays until tapped.
- Target: use one of `task_id`, `file_id`, or `url` (a relative app path such as
  `/?tab=files` or `/?task=t_...`). With no target, the notification opens the task list.
- `task_id` takes priority over `file_id`; `file_id` takes priority over `url`.
- Unknown `task_id` or `file_id` returns 400.
- The server sends to every subscribed device in parallel, TTL 1 hour, high urgency.
- Expired subscriptions (404/410 from the push service) are removed automatically.

Response fields: `sent` (accepted by the push service), `failed` (temporary error),
`removed` (expired subscriptions deleted), `total`, and `url` (deep link opened on tap).
`sent + failed + removed = total`.

## Mobile deep links

| URL | Opens |
| --- | --- |
| `/?task={id}` | Task sheet with detail, attached files, and Mark done |
| `/?file={id}` | File viewer: image preview, text preview, or Open/Download |
| `/?tab=files` | File list |
| `/?tab=agents` | This document |
| `/?access={id}` | Access popup: agent name + reason, slide to grant |

The service worker turns a notification tap into a deep link. If the app is closed,
`/?task=...` launches it. If the app is open, the page receives the URL and opens the task
or file without a reload.

## Push subscription endpoints (used by the app, public)

- `POST /api/push/subscribe` — body is the browser `PushSubscription.toJSON()` object:
  `{"endpoint":"https://...","keys":{"p256dh":"...","auth":"..."}}`. Idempotent per endpoint.
  Returns `{"ok":true,"id":"s_..."}`. Max 32 subscriptions.
- `POST /api/push/unsubscribe` — body `{"endpoint":"https://..."}`. Returns
  `{"ok":true,"removed":true|false}`.

## Operator setup

### Production: Cloudflare Worker + GitHub Pages

The production backend is `cloudflare/` (Worker `rserve`): one SQLite Durable Object for
tasks, file metadata, push subscriptions, agent keys, the unlock window, and file bytes
up to 20 MB each in 1 MiB BLOB chunks. It needs no R2 bucket. The frontend is a static Vite
build served at `https://reold.github.io/rserve/`.

```bash
cd cloudflare
npm install
npx wrangler login
../scripts/vapid-raw.sh | npx wrangler secret put VAPID_PRIVATE_KEY
npm run deploy                                # prints https://rserve.<account>.workers.dev
```

`wrangler.jsonc` holds the public VAPID key, `VAPID_SUBJECT`, `ALLOWED_ORIGINS` and the
bindings. Set `ALLOWED_ORIGINS` to the comma-separated frontend origins (default
`https://reold.github.io`). `VAPID_PRIVATE_KEY` must be the raw 32-byte base64url scalar,
not PEM. `scripts/vapid-raw.sh` converts the PEM key in `.env` to that form. Set the
optional static operator key with `npx wrangler secret put AGENT_API_KEY`.

Build and publish the frontend to the `reold/rserve` GitHub Pages repo:

```bash
./scripts/build-pages.sh https://rserve.<account>.workers.dev
# publish pages-dist/ as the root of the reold/rserve main branch
```

`build-pages.sh` builds Vite with base `/rserve/` and writes `config.js` with the API URL.
Do not put the API URL only in a build-time env var: the installed PWA reads `config.js`
at runtime.

Local Worker test (uses local Durable Object + R2, no Cloudflare login needed):

```bash
./scripts/cloudflare-dev.sh    # writes cloudflare/.dev.vars from .env, serves 127.0.0.1:8790
npm --prefix web run dev       # Vite proxies /api and /AGENTS.md to 8790
```

### Local run (Rust server)

Requirements: Node 20.19+ (Node 24 recommended), Rust 1.89+, OpenSSL, curl and jq (for the
examples), and Docker only if you want a container image.

```bash
cd reold-inc-services
./scripts/setup.sh    # creates .env with fresh AGENT_API_KEY and VAPID keys, prints the agent key
./scripts/dev.sh      # builds web/ and runs the server on http://127.0.0.1:8787
```

Open `http://127.0.0.1:8787`. The server reads `.env` through `scripts/dev.sh`. Do not use
`source .env`: the VAPID private key uses literal `\n` sequences.

### Security scope

This version has no app login. Anyone who knows the URL can read tasks and files, can
call the public push subscribe endpoint, and can start the 5-minute unlock window or close
it. While the window is open, anyone can register an agent key. Registered keys can write
all tasks, files and notifications, and they do not expire. For private data, add app-level
login or access control before sharing the URL. Use HTTPS everywhere in production.

### Keys and settings

| Variable | Required | What it is |
| --- | --- | --- |
| `AGENT_API_KEY` | yes | Bearer secret for agent writes. 16+ chars; setup uses 64 hex chars. |
| `VAPID_PUBLIC_KEY` | for push | Uncompressed P-256 public key, base64url, no padding. The app needs it to subscribe. |
| `VAPID_PRIVATE_KEY` | for push | PEM private key in one line with `\n` escapes. Push is off if missing. |
| `VAPID_PRIVATE_KEY_FILE` | alternative | Path to a PEM file. Used when `VAPID_PRIVATE_KEY` is not set. Good for mounted secrets. |
| `VAPID_SUBJECT` | with push | Contact URI for push services: `mailto:you@yourdomain` or `https://...`. Replace the example before production. |
| `PORT` | no | Default `8787`. Hosts that inject `PORT` override it. |
| `HOST` | no | Default `127.0.0.1`. The Docker image sets `0.0.0.0`. |
| `DATA_DIR` | no | Default `./data`. Holds `state.json` and `files/`. Docker image uses `/data`. |
| `STATIC_DIR` | no | Default `./web/dist`. Docker image uses `/app/web/dist`. |
| `RUST_LOG` | no | Log filter. Default `reold_server=info,tower_http=warn`. |

No Apple Developer account is needed for iOS Web Push. The iPhone must run iOS 16.4+ and
the app must be opened from its Home Screen icon. Local `http://` works on a laptop for the
UI, but phones need HTTPS for service workers and push. For a LAN-only phone test, expose
the local server through an HTTPS tunnel.

### Install on iPhone and turn on push

1. Open the deployed HTTPS URL in Safari.
2. Tap Share, then Add to Home Screen. Keep "Open as Web App" on (iOS 26+).
3. Open the Reold icon on the Home Screen.
4. Tap ENABLE ALERTS and allow notifications.
5. Confirm with an agent notification call. `sent` must be at least 1.

If alerts do not arrive: check iPhone Settings > Notifications > Reold, confirm Focus
modes, and check that the service is reachable on HTTPS. The server only knows a device
after that device taps ENABLE ALERTS.

### Docker

```bash
docker build -t reold-inc-services .
docker run --rm -p 8787:8787 \
  --env-file .env \
  -v reold-data:/data \
  reold-inc-services
```

The image is multi-stage: Node builds the Svelte PWA, Rust builds a static musl binary,
and the final stage is `scratch` with only the binary, CA certificates, and `web/dist`.
The binary embeds this file. There is no shell in the final image.

- The server speaks plain HTTP. Terminate TLS at the host or reverse proxy; push needs HTTPS.
- Mount a persistent volume at `/data` when the host disk is ephemeral, or subscriptions,
  tasks and files will be lost on redeploy.
- The container listens on `0.0.0.0:8787`. Do not override `HOST` back to `127.0.0.1`.
- Free hosts that sleep after idle time (for example Render free web services) are a poor
  fit for push: wake-up delay and cold starts add seconds. Use an always-on Docker host,
  an HTTPS tunnel to a machine that stays on, or a small VPS. Render/Railway/Fly.io all
  build this Dockerfile; a free tunnel (Cloudflare Tunnel, ngrok) plus a local container
  is the zero-cost route for one phone.
- A reverse proxy must forward `Authorization` and request bodies, and should allow at
  least 28 MB uploads.

### Storage now and later

The Cloudflare Worker stores all metadata and file bytes in one SQLite Durable Object.
Files are split into 1 MiB BLOB rows, below the 8 MiB SQLite row limit. The free plan
allows 5 GB of Durable Object storage per account and 1 GB per object, enough for the
2-5 GB target. R2 is not required. R2 (10 GB-month free, free egress) is a later option
for files over 20 MB or for moving file bytes out of SQLite; agents keep using the same
`/api/agent/files` endpoints.

The local Rust server stores files on local disk at `$DATA_DIR/files/<file id>` with
metadata in `$DATA_DIR/state.json`. It also supports the 5-minute unlock window and
registered keys, so agents use the same API against either backend.

### Performance notes

There is no physical zero latency. The round trip still crosses the network and the push
service (APNs for iPhone). This design removes avoidable delay: the UI is pre-built Svelte
compiled to direct DOM updates with no framework runtime and served from GitHub Pages.
The Cloudflare Worker runs beside one SQLite Durable Object and sends push messages to
all devices in parallel; the local Rust server keeps state in memory with async file
writes. The push payload is encrypted and sent directly to each push endpoint. WASM is
not used for the UI because it cannot touch the DOM directly and would add a larger
download and a JavaScript bridge.
