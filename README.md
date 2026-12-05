# freebuff2openai-cf

Serverless **OpenAI-compatible API Proxy** (`/v1/chat/completions`, `/v1/models`, & `/v1/models/:model`) powered by **Freebuff / Codebuff** (`https://freebuff.com` & `https://www.codebuff.com`) running 100% on **Cloudflare Workers** + **Cloudflare KV**.

Unlike Docker or VPS-based proxies, `freebuff2openai-cf` runs entirely at the Cloudflare Edge with **zero runtime npm dependencies** and includes an interactive **`/setup` Web Dashboard** featuring:
1. **1-Click Browser OAuth Login Flow:** Uses Freebuff's CLI device/fingerprint auth endpoints (`/api/auth/cli/code` + `/api/auth/cli/status`) with live browser polling right inside `/setup` — no local CLI installation required.
2. **Multi-Account Token Pool:** Paste or connect multiple Freebuff accounts to automatically rotate across accounts and reuse active model sessions without triggering single-account session lock collisions.

---

## Key Features

- **100% Serverless on Cloudflare Edge:** Pure TypeScript using Web Fetch, Web Crypto, and Web Streams (`ReadableStream`) APIs.
- **Interactive `/setup` Web Dashboard & Security Hardening:**
  - **Option A — 1-Click Browser Login:** Opens `freebuff.com` login in a new tab, polls `/setup/auth/poll` every 2 seconds, verifies your `authToken`, and saves your account into Cloudflare KV (`FREEBUFF_KV`).
  - **Option B — Paste Auth Token(s):** Paste one or more `authToken` strings (comma or newline separated) to populate a multi-account pool.
  - **Hardened Admin Auth:** Uses stateless **HMAC-SHA256** admin session cookies (`HttpOnly; SameSite=Lax; Secure` on HTTPS, with `POST /setup/logout`), strict same-origin **CSRF** checks on mutating POST routes, strict `authHost` allowlisting (preventing SSRF), and DOM-safe `loginUrl` rendering (preventing XSS).
- **Updated Session Admission & KV Write Optimization:**
  - Uses Freebuff's current `POST /api/v1/freebuff/session/admission` endpoint (`x-freebuff-wallet-spend-limit: session`, `x-freebuff-client-version`, heartbeat `GET /api/v1/freebuff/session`), with automatic fallback to legacy `POST /api/v1/freebuff/session` when needed.
  - Accurately evaluates session TTL (`remainingMs` elapsed time), throttles redundant KV writes on cache hits and single-account pools, and recovers transparently within the same account on session-ending upstream errors (`409` / `410` / `428`).
  - Performs bounded non-blocking ad/streak warm-up (`/api/v1/ads` & `/api/v1/freebuff/streak`).
- **Full Agent-Run Chain Lifecycle:**
  - Supports **Direct Root Models** (`base2-free-*` + `context-pruner` child run) and **Gemini Child-Agent Models** (`file-picker`, `file-lister`, `file-picker-max`, `thinker-with-files-gemini` under `base2-free-deepseek-flash`).
  - Uses Cloudflare's `ctx.waitUntil(...)` to finalize agent-run steps and `FINISH` actions asynchronously without delaying streaming responses, and closes upstream streams cleanly on cancellation.
- **OpenAI API Compatibility:**
  - `GET /v1/models` — Lists all supported active Freebuff and Gemini models (with optional `?live=true` entitlement annotation).
  - `GET /v1/models/:model` — Looks up a single model by ID, legacy alias, or `custom-<slug>/` prefix.
  - `POST /v1/chat/completions` — Supports streaming (`stream: true`) and unary (`stream: false`) responses, normalized `reasoning_content`, `tools` / `tool_calls`, and raw JSON upstream fallback.
- **Cloudflare AI Gateway Native Collaboration:**
  - **Custom Provider Ready:** Supports `custom-<slug>/<model>` prefixes (`custom-freebuff/deepseek/deepseek-v4-flash`) and normalized `/compat/chat/completions` & `/v1/chat/completions` routing.
  - **Built-in AI Gateway Auto-Fallback:** Optionally forwards requests to Cloudflare AI Gateway (`AI_GATEWAY_FALLBACK_URL`) when all Freebuff accounts are busy or rate-limited, protected by an `X-Freebuff-Proxy-Hop` loop guard.
  - **Outbound Observability:** Optionally routes upstream Codebuff calls through AI Gateway (`AI_GATEWAY_CODEBUFF_URL`) with automatic `cf-aig-metadata` telemetry headers.

---

## Project Structure

```text
freebuff2openai-cf/
├── .github/workflows/ci.yml    # Automated typecheck, Vitest & Wrangler build CI
├── package.json
├── tsconfig.json
├── wrangler.toml
├── .dev.vars.example
├── src/
│   ├── index.ts                # Worker entry point, CORS, AI Gateway fallback & route dispatcher
│   ├── types.ts                # TypeScript interfaces (Env, Pool, Sessions, OpenAI)
│   ├── kv.ts                   # Cloudflare KV multi-account pool, TTL freshness & write throttling
│   ├── freebuff/
│   │   ├── auth.ts             # CLI device OAuth flow (/api/auth/cli/code & /status) & SSRF allowlist
│   │   ├── models.ts           # Active model registry, legacy aliases, custom-provider prefix parser
│   │   └── client.ts           # Admission protocol, waiting room, ads, agent-runs & AI Gateway telemetry
│   ├── converters/
│   │   └── openai.ts           # Buffy system prompt, SSE ReadableStream & unary accumulator
│   └── ui/
│       └── setup.ts            # Hardened /setup Web Dashboard & admin endpoints
└── tests/
    ├── models.test.ts          # Model registry, alias resolution & agent validation tests
    ├── kv.test.ts              # Session TTL regression, pool selection & KV write throttling tests
    ├── openai-converter.test.ts# Normalization, reasoning, tool_calls & SSE cancellation tests
    └── worker-and-setup.test.ts# End-to-end Worker API, admission fallback, recovery & /setup security tests
```

---

## Supported Models (`/v1/models`)

### 1. Direct Root Models (`parent_agent_id: null`)

| Model ID | Freebuff Agent ID | Legacy Aliases / Notes |
| :--- | :--- | :--- |
| `deepseek/deepseek-v4-flash` | `base2-free-deepseek-flash` | **Default** DeepSeek V4.1 Flash (`deepseek/deepseek-v4.1-flash`) |
| `openai/gpt-6-luna` | `base2-free-luna-6` | High-reasoning root model (`openai/gpt-5.6-luna`) |
| `openai/gpt-6.1-terra` | `base2-free-gpt-6-1-terra` | OpenAI GPT-6.1 Terra full-access root model |
| `upstage/solar-mini4` | `base2-free-solar-mini4` | Fast unmetered Upstage Solar Mini 4 |
| `upstage/solar-pro4` | `base2-free-solar-pro4` | Unmetered Upstage Solar Pro 4 |
| `meta/muse-spark-1.3-contributor` | `base2-free-muse-spark-1-3` | Meta Muse Spark 1.3 (`meta/muse-spark-1.2-contributor`) |
| `mimo/mimo-v2.5` | `base2-free-mimo` | Always-available unlimited fallback model |
| `anthropic/claude-fable-5.1` | `base2-free-fable` | Claude Fable 5.1 trial root (`anthropic/claude-fable-5`) |

### 2. Gemini Child-Agent Free Models

All Gemini helper child agents run under the active `base2-free-deepseek-flash` root (`session_model_id: "deepseek/deepseek-v4-flash"`):

| Model ID | Child Agent ID | Legacy Aliases / Notes |
| :--- | :--- | :--- |
| `google/gemini-3.5-flash-lite` | `file-picker-max` | Gemini 3.5 Flash Lite helper subagent |
| `google/gemini-3.1-flash-lite` | `file-lister` | Gemini 3.1 Flash Lite (`google/gemini-3.1-flash-lite-preview`) |
| `google/gemini-2.5-flash-lite` | `file-picker` | Gemini 2.5 Flash Lite helper subagent |
| `google/gemini-3.1-pro-preview` | `thinker-with-files-gemini` | Gemini 3.1 Pro Preview thinker subagent |

---

## Quick Start Guide

### Step 1: Clone & Install

```bash
git clone https://github.com/ridloabelian/freebuff2openai-cf.git
cd freebuff2openai-cf
npm install
```

### Step 2: Create Cloudflare KV Namespace & Set Secrets

1. Create the `FREEBUFF_KV` namespace:
   ```bash
   npx wrangler kv namespace create FREEBUFF_KV
   ```
   Update the `id` under `[[kv_namespaces]]` in `wrangler.toml`.

2. Set your `API_KEY` (used by OpenAI clients) and `ADMIN_PASSWORD` (protects `/setup`):
   ```bash
   npx wrangler secret put API_KEY
   npx wrangler secret put ADMIN_PASSWORD
   ```

### Step 3: Verify & Deploy to Cloudflare Workers

```bash
npm run typecheck
npm test
npm run build
npm run deploy
```

### Step 4: Connect Your Freebuff Account(s) via `/setup`

1. Open `https://freebuff2openai-cf.<your-subdomain>.workers.dev/setup` in your browser.
2. Enter your `ADMIN_PASSWORD` to unlock the dashboard.
3. **Option A (1-Click Browser Login):** Click **"1. Login with Freebuff (Open Browser)"**, sign in on the opened Freebuff tab, and watch the `/setup` dashboard automatically save your account to KV.
4. **Option B (Paste Token):** Paste one or more `authToken` strings into the textarea and click **"Save Token(s) to Pool"**.

---

## Client Configuration (Cursor / Cline / Roo Code / OpenCode)

- **Base URL:** `https://freebuff2openai-cf.<your-subdomain>.workers.dev/v1`
- **API Key:** Your `API_KEY` secret value
- **Model ID:** `deepseek/deepseek-v4-flash`, `openai/gpt-6-luna`, `google/gemini-3.1-pro-preview`, etc.

### Quick Test via `curl`

```bash
curl https://freebuff2openai-cf.<your-subdomain>.workers.dev/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -d '{
    "model": "deepseek/deepseek-v4-flash",
    "messages": [
      {"role": "user", "content": "Hello from Cloudflare Workers!"}
    ],
    "stream": true
  }'
```

Look up a single model:

```bash
curl https://freebuff2openai-cf.<your-subdomain>.workers.dev/v1/models/deepseek/deepseek-v4-flash \
  -H "Authorization: Bearer YOUR_API_KEY"
```

---

## Collaborating with Cloudflare AI Gateway

### `freebuff2openai-cf` vs. Cloudflare AI Gateway

Both run on Cloudflare's edge network, but they solve **different layers** of the AI stack and are designed to work together:

| Layer / Feature | `freebuff2openai-cf` (This Worker) | Cloudflare AI Gateway |
| :--- | :--- | :--- |
| **Primary Role** | **Protocol Adapter & Session Orchestrator** | **Observability, Caching & Multi-Provider Router** |
| **What It Does** | Translates proprietary Freebuff/Codebuff internals (CLI OAuth, admission & waiting-room polling, session locks, ad/streak warm-up, and `agent-runs` chains) into standard OpenAI `/v1/chat/completions`. | Sits in front of standard AI APIs to provide prompt/response logging, token analytics, response caching, rate limiting, and provider fallbacks. |
| **Can It Talk to Freebuff Directly?** | **Yes** (purpose-built for Freebuff/Codebuff). | **No** (does not understand Freebuff sessions or `agent-runs`). |
| **State Management** | Multi-account token & session pool in `FREEBUFF_KV`. | Managed analytics, cache storage, and dynamic routing rules. |

```text
[Client: Cursor / Cline / App]
       │
       ▼
[Cloudflare AI Gateway]  ──(1. Primary: Custom Provider)──► [Worker: freebuff2openai-cf] ──► [Freebuff / Codebuff]
       │
       └──(2. Auto-Fallback if busy/error)──► [Workers AI / Google AI Studio / OpenRouter / OpenAI]
```

---

### Mode 1: Put Cloudflare AI Gateway in Front of `freebuff2openai-cf` (Custom Provider)

Register your deployed `freebuff2openai-cf` Worker as a **Custom Provider** in Cloudflare AI Gateway to get full prompt logging, caching, rate limiting, and dynamic routing:

1. In the **Cloudflare Dashboard**, go to **AI > AI Gateway > Custom Providers** (or use the REST API) and create a provider:
   - **Name:** `Freebuff Worker Proxy`
   - **Slug:** `freebuff` (referenced as `custom-freebuff` in AI Gateway)
   - **Base URL:** `https://freebuff2openai-cf.<your-subdomain>.workers.dev`
2. Call `freebuff2openai-cf` through **AI Gateway's Unified API (`/compat/chat/completions`)**:
   ```bash
   curl https://gateway.ai.cloudflare.com/v1/<CF_ACCOUNT_ID>/<GATEWAY_ID>/compat/chat/completions \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer YOUR_API_KEY" \
     -d '{
       "model": "custom-freebuff/deepseek/deepseek-v4-flash",
       "messages": [{"role": "user", "content": "Hello via Cloudflare AI Gateway!"}],
       "stream": true
     }'
   ```
   *(Note: `freebuff2openai-cf` automatically strips `custom-<slug>/` prefixes from model IDs and normalizes `/compat` and `/v1` paths).*

3. Or use the **Provider-Specific Endpoint** as your OpenAI SDK `baseURL`:
   ```text
   https://gateway.ai.cloudflare.com/v1/<CF_ACCOUNT_ID>/<GATEWAY_ID>/custom-freebuff/v1
   ```

---

### Mode 2: Built-in Auto-Fallback from `freebuff2openai-cf` to Cloudflare AI Gateway

If you connect your IDE/client directly to `freebuff2openai-cf`, you can configure `freebuff2openai-cf` to automatically fall back to Cloudflare AI Gateway whenever all Freebuff accounts in your KV pool are busy or fail:

1. Configure `AI_GATEWAY_FALLBACK_URL` and `AI_GATEWAY_FALLBACK_MODEL` in [`wrangler.toml`](wrangler.toml):
   ```toml
   [vars]
   AI_GATEWAY_FALLBACK_URL = "https://gateway.ai.cloudflare.com/v1/<CF_ACCOUNT_ID>/<GATEWAY_ID>/compat/chat/completions"
   AI_GATEWAY_FALLBACK_MODEL = "workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast"
   ```
2. Set your fallback provider API key (and optional Authenticated AI Gateway token):
   ```bash
   npx wrangler secret put AI_GATEWAY_FALLBACK_API_KEY
   npx wrangler secret put CF_AIG_TOKEN
   ```
   When triggered, responses include the header `X-Freebuff-Fallback: cloudflare-ai-gateway` and attach `cf-aig-metadata` with the fallback reason. Fallback requests include `X-Freebuff-Proxy-Hop: 1` and refuse recursive `custom-*` loops when `AI_GATEWAY_FALLBACK_MODEL` is unset.

---

### Mode 3: Outbound Observability (`freebuff2openai-cf` -> AI Gateway -> Codebuff)

To log and inspect the raw upstream calls that `freebuff2openai-cf` makes to `https://www.codebuff.com/api/v1/chat/completions` inside your Cloudflare AI Gateway dashboard:

1. Create a Custom Provider in Cloudflare AI Gateway with slug `codebuff` and Base URL `https://www.codebuff.com`.
2. Set `AI_GATEWAY_CODEBUFF_URL` in [`wrangler.toml`](wrangler.toml):
   ```toml
   [vars]
   AI_GATEWAY_CODEBUFF_URL = "https://gateway.ai.cloudflare.com/v1/<CF_ACCOUNT_ID>/<GATEWAY_ID>/custom-codebuff"
   ```
   `freebuff2openai-cf` will automatically attach `cf-aig-metadata` (containing `account_id`, `agent_id`, and `model`) to every upstream completion request.

---

## Local Development & Testing

```bash
cp .dev.vars.example .dev.vars
npm run typecheck
npm test
npm run dev
```

Then visit `http://localhost:8787/setup`.
