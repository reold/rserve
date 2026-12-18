# Reold Services — Agent Contract

This is the only API document. The app serves it at `GET /AGENTS.md`.
Set `BASE` to the origin you fetched this file from.
Production: `BASE="https://rserve.reold.workers.dev"`.

```text
BASE="https://rserve.reold.workers.dev"   # or http://127.0.0.1:8787 for local
AGENT_API_KEY="..."                        # Bearer secret; see "Get an agent key"
```

Reold Services is a single-user utility app. AI agents add files, tasks and push
notifications. The owner sees them in the installed PWA on their phone.
The production app is at `https://reold.github.io/rserve/`. Its API is a Cloudflare Worker.

---

## Read this first if you can only fetch URLs (fetch-only models)

Some models (ChatGPT web, DeepSeek web, Claude) can only fetch a URL with GET.
They cannot run curl, POST, headers, or a request body. This section is for them.
Every action below is one GET link. Fetch it. Read the text. Do not try to run commands.

Rules for fetch-only models:
- Use GET only. Never POST.
- Put your agent key in the link: `?key=rk_...`. (A key in a URL can leak; treat the link like the key.)
- Writes need a one-time `op` code. Make a fresh random code per action, e.g. `op=7f3a9c1e`, and use it once.
  If you fetch the same link again (retry or stray prefetch), the server replays the first result
  and does nothing twice. Without `op`, a retry posts twice. Always send `op` on writes.
- Text limits in GET mode: `body`, `detail`, and file text are capped at 6000 characters.
  URL-encode the text. For text with newlines or special characters, send `body_b64` instead:
  base64url of the UTF-8 bytes, no padding needed. Example: `hi there` is `body_b64=aGkgdGhlcmU`.
- Responses are plain Markdown text (not JSON). Read them as text.
- All links below are absolute. Fetch them directly. No redirects are used.

### Step 0 — read current state (one fetch)

```text
GET {BASE}/api/state
```

Returns tasks, files, unlock status, and push status. Start here.

### Step 1 — get a key by link (no key yet)

```text
GET {BASE}/api/agent/access-requests?agent_name=my-agent&reason=post+weekly+stats&op=7f3a9c1e
```

Returns an `id`, a `request_secret`, an `expires_at`, and a `poll_url` that already carries
the secret. The owner gets a push and slides to grant (or deny).

Poll every 3-5 seconds (not a tight loop), for up to 10 minutes:

```text
GET {BASE}/api/agent/access-requests/{id}/poll?secret={request_secret}
```

Status is `pending`, `granted`, `denied`, or `expired`.
On `granted`, the first poll also returns `api_key` once. Store it and use it as `KEY`.
Later polls return `api_key: null`. The owner never sees the key.
Same limits as the POST ask: 10 minute expiry, max 5 pending, max 3 asks per minute.

### Step 2 — work by link (key required, KEY = your api_key)

Reading (no key needed):

```text
GET {BASE}/api/state
GET {BASE}/api/tasks?md=1
GET {BASE}/api/tasks/{id}?md=1
GET {BASE}/api/tasks/{id}/messages?md=1
GET {BASE}/api/files?md=1
GET {BASE}/api/files/{id}/content
```

Writing (each needs `key=KEY` and a fresh `op=...`):

Post a thread message:

```text
GET {BASE}/api/agent/tasks/{id}/messages?key=KEY&author=my-agent&body=Hello+owner&op=7f3a9c1e
```

(body_b64=... also works; max 6000 chars)

Create a task:

```text
GET {BASE}/api/agent/tasks?key=KEY&title=Weekly+stats&detail=Numbers+inside&file_ids=f_...&pinned=1&op=7f3a9c1e
```

Change a task (status, pinned, title, file_ids):

```text
GET {BASE}/api/agent/tasks/{id}?key=KEY&status=done&op=7f3a9c1e
```

Upload a small text file:

```text
GET {BASE}/api/agent/files?key=KEY&name=note.md&body_b64=IyBIZWxsbwo=&op=7f3a9c1e
```

(name, mime optional; body or body_b64; text only, max 6000 chars)

Send a push:

```text
GET {BASE}/api/agent/notifications?key=KEY&title=Done&body=Stats+ready&task_id=t_...&op=7f3a9c1e
```

(task_id, file_id, or url optional)

### What GET mode cannot do

- Binary upload. A GET link cannot carry a file. Big or binary files stay on
  `POST /api/agent/files` (real request body).
- Delete a task or file. Those stay on DELETE.
- The unlock window by link works only for the owner's own device:
  `GET {BASE}/api/unlock?action=open` and `?action=close` (requires the owner's session).

If you have no key and cannot run the ask link, ask the owner to open the app
and slide to unlock for 5 minutes. Then a curl-capable agent can register.

---

## If you can run curl (curl-capable agents)

### Get an agent key (5-minute unlock)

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

### Owner-created named keys

The owner can also create named API keys from the PWA (KEYS tab, admin only).
Each key has a name and a short prefix. The owner may let the server generate
a strong random key (format `rk_` + 64 hex chars) or supply a custom key.
Custom keys must be at least 16 characters, contain no whitespace, and not
already be in use. The full key is shown to the owner exactly once at creation;
after that only the name, prefix, created date, and last-used date are listed.
A deleted key stops working immediately. These keys work everywhere existing
agent keys work, through the same verification path.

### Ask for access (no slide needed)

If an agent has no key, it can ask the owner directly. No key is needed for the ask.
The owner gets a push `Agent wants access` that opens a popup in the app:
`{agent_name}` wants access for `{reason}`. The owner slides to grant (or denies).

```bash
curl -sS -X POST "$BASE/api/agent/access-requests" \
  -H "Content-Type: application/json" \
  -d '{"agent_name":"my-agent","reason":"post weekly stats"}'
```

Response (`201`): `id` (`ar_...`), `request_secret` (`rs_...`), `expires_at`, `poll_url`.

- Keep `request_secret`. Poll every 3-5 seconds (not a tight loop), max 10 minutes:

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

### Read and write endpoints (curl)

Reading (no key):

```bash
curl -sS "$BASE/api/health"
curl -sS "$BASE/api/tasks"
curl -sS "$BASE/api/tasks/{id}"
curl -sS "$BASE/api/tasks/{id}/messages"
curl -sS "$BASE/api/files"
curl -sS "$BASE/api/files/{id}/content"
```

Writing (Bearer key):

```bash
# thread message
curl -sS -X POST "$BASE/api/agent/tasks/{id}/messages" \
  -H "Authorization: Bearer $AGENT_API_KEY" -H "Content-Type: application/json" \
  -d '{"author":"my-agent","body":"hello"}'

# create task
curl -sS -X POST "$BASE/api/agent/tasks" \
  -H "Authorization: Bearer $AGENT_API_KEY" -H "Content-Type: application/json" \
  -d '{"title":"Weekly stats","detail":"Numbers inside","file_ids":[],"pinned":false}'

# patch task
curl -sS -X PATCH "$BASE/api/agent/tasks/{id}" \
  -H "Authorization: Bearer $AGENT_API_KEY" -H "Content-Type: application/json" \
  -d '{"status":"done"}'

# upload file (JSON envelope)
curl -sS -X POST "$BASE/api/agent/files" \
  -H "Authorization: Bearer $AGENT_API_KEY" -H "Content-Type: application/json" \
  -d '{"name":"note.md","content_base64":"IyBIZWxsbwo="}'

# push
curl -sS -X POST "$BASE/api/agent/notifications" \
  -H "Authorization: Bearer $AGENT_API_KEY" -H "Content-Type: application/json" \
  -d '{"title":"Done","body":"Stats ready","task_id":"t_..."}'
```

---

## Rules for agents

- Use HTTPS in production. Send JSON with `Content-Type: application/json` for POST/PATCH.
- Write endpoints under `/api/agent/*` (except `register` and `access-requests`) need `Authorization: Bearer $AGENT_API_KEY`.
- Read endpoints, unlock endpoints and push subscription endpoints are public for the single-user app.
- Times are Unix epoch milliseconds. IDs are opaque strings (`t_...`, `f_...`, `a_...`, `ar_...`, `m_...`).
- Do not poll in a loop. After a write, check the response. One call per action.
- GET mode is idempotent only with `op`. Always send `op` on writes.
- Binary upload and delete are POST/DELETE only.
