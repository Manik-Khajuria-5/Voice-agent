# Voice Agent — System Design

## Context
Greenfield project (`/home/manikkhajuria/Voice agent` is empty). Goal: a general-purpose voice assistant.
- Next.js app (frontend + backend in one), login, conversation history in Postgres.
- Each conversation gets its own agent running in an **E2B sandbox**, spun up on start and killed on finish.
- Users can also talk over the **phone via Twilio**: both inbound (call our number) and outbound ("Call me" button).
- Pipeline: **streaming STT → LLM → streaming TTS** (Deepgram → Claude → ElevenLabs/Cartesia).

---

## 1. High-level architecture

Layered view (user's diagram, with agreed changes: per-conversation sandbox, browser direct WS, Next.js control plane, storage via API):

```
 ┌─ Client Channels ───────────────────────────────┐
 │  Browser (web mic)            Phone (PSTN)       │
 └──────┬───────────────────────────┬───────────────┘
        │ direct WSS                ▼
        │               ┌─ Telephony Gateway ─┐        ┌─ Control Plane (Next.js) ──────────┐
        │               │ Twilio Media Streams│──webhook▶ auth · start/end convo · history UI │
        │               └─────────┬───────────┘        │ Twilio webhooks · internal API     │
        ▼                         ▼ μ-law WSS          └───────┬──────────────┬─────────────┘
 ┌─ Agent Backend: 1 E2B sandbox per conversation ─┐◀─ create/kill ┘              │
 │  Agent Runtime   (WS server, transports, turns) │                             │
 │  Context Manager (memory, summaries, token budget)│── save turns / load ctx ──▶│
 │  LLM + Tools     (Claude streaming)             │                             ▼
 │  STT + TTS       (Deepgram, Cartesia/ElevenLabs)│              ┌─ Persistent Storage (Postgres) ─┐
 └─────────────────────────────────────────────────┘              │ sessions · history · memory     │
                                                                  └─────────────────────────────────┘
```

Detailed view:

```
                ┌──────────────────────── Next.js app (Vercel or container) ────────────────────────┐
 Browser ──────▶│ UI (React)   Auth (Better Auth)   API routes:                                     │
   │            │   /api/conversations (start/end/list)   /api/twilio/* (webhooks)                  │
   │            │   /api/internal/* (sandbox → backend: save turns, load context)                   │
   │            └──────┬──────────────────────────┬─────────────────────────┬──────────────────────┘
   │                   │ Drizzle ORM              │ E2B SDK (create/kill)   │ Twilio SDK
   │                   ▼                          ▼                         ▼
   │            ┌─────────────┐        ┌──────────────────────────┐   ┌──────────┐
   │            │ Postgres    │        │ E2B sandbox (1 per conv) │◀──│ Twilio   │◀── Phone user
   │            │ (Neon)      │        │  agent-runtime WS :8080  │   │ Media    │
   │            └─────────────┘        │  Deepgram ⇄ Claude ⇄ TTS │   │ Streams  │
   │                                   └──────────────────────────┘   └──────────┘
   └──── WebSocket audio (wss://8080-<sandboxId>.e2b.app/web?token=…) ──┘
```

**Key decision:** Next.js on serverless cannot hold long-lived WebSockets. So **audio never goes through Next.js**. The sandbox itself exposes a WebSocket server on port 8080 (E2B gives each sandbox port a public host via `sandbox.getHost(8080)`). Browser and Twilio connect **directly to the sandbox**. Next.js only does control-plane work: auth, starting/stopping sandboxes, webhooks, history.

---

## 2. Components

### 2.1 Next.js app (`apps/web`)
- **Auth (decided):** Better Auth (library, runs in Next.js, users/sessions in our Neon DB via Drizzle adapter). Sign-in: **Google**, **email + password** (verification/reset emails via Resend), **phone OTP** (`phoneNumber` plugin, SMS via Twilio). The verified `user.phoneNumber` is what inbound calls match on, so a separate `phone_numbers` table is not needed.
- **Pages:** `/login`, `/` (talk button + live transcript), `/history`, `/history/[id]`, `/settings` (link phone number, voice choice).
- **Control API:**
  - `POST /api/conversations` → create conversation row, spin sandbox, return `{ conversationId, wsUrl, token }`.
  - `POST /api/conversations/[id]/end` → mark ended, kill sandbox.
  - `GET /api/conversations` / `[id]` → history + transcript.
  - Phone OTP send/verify handled by Better Auth's `phoneNumber` plugin routes under `/api/auth/*`.
  - `POST /api/calls/outbound` → "Call me".
- **Twilio webhooks:** `/api/twilio/voice` (inbound), `/api/twilio/status` (call ended). Always validate `X-Twilio-Signature`.
- **Internal API (sandbox → backend):** `/api/internal/turns` (append messages), `/api/internal/context` (load user profile + memory), `/api/internal/end`. Auth = per-conversation JWT. The sandbox **never gets DB credentials**.

### 2.2 Session orchestrator (`apps/web/lib/orchestrator.ts`)
One module owns the sandbox lifecycle:
```
startConversation(userId, channel):
  conv = insert conversations(status='starting')
  token = signJWT({convId, userId}, ttl=1h)
  sbx = Sandbox.create('voice-agent', { timeoutMs: 30min, envs: {CONV_ID, TOKEN, BACKEND_URL, API keys}, metadata:{convId} })
  wait for agent health (GET https://<host>/health)
  update conv(status='active', sandbox_id=sbx.id)
  return { wsUrl: wss://<sbx.getHost(8080)>, token }

endConversation(convId, reason):
  Sandbox.kill(sandbox_id); update conv(status='ended', ended_at, end_reason)
  enqueue summarizeConversation(convId)   // Claude writes summary + memory facts
```
Stop triggers: user clicks End, browser WS closes, Twilio `status=completed`, agent idle 60s, E2B hard timeout (safety net). A **janitor cron** (Vercel Cron, every 5 min) kills sandboxes whose conversation is ended or has no heartbeat for >2 min (`Sandbox.list()` + metadata).

### 2.3 Agent runtime inside E2B (`packages/agent`, custom E2B template)
Node/TypeScript process started by the template's start command, listening on `:8080`.
- **Transports** (same pipeline, different adapters):
  - `/web` — browser sends PCM16 16kHz frames; receives TTS audio + transcript events (JSON).
  - `/twilio` — Twilio Media Streams JSON frames, μ-law 8kHz base64; reply with `media` + `mark` + `clear` events.
- **Pipeline:**
  1. Deepgram streaming STT (with endpointing/VAD, `utterance_end`).
  2. On final user utterance → Claude streaming (`claude-haiku-5-5` for latency; Sonnet 5.5 option) with system prompt + memory + recent turns.
  3. Sentence-chunk the LLM stream → streaming TTS (Cartesia/ElevenLabs) → audio back to the client.
  4. **Barge-in:** if user speech is detected while agent speaks → stop TTS, send `clear` (Twilio) / `stop` (web), mark turn `interrupted`, save only the spoken part.
- **Context Manager** (`packages/agent/src/context.ts`): builds the prompt each turn = system prompt + user profile + relevant memories + last conversation summaries + current turns; trims to a token budget (summarize older turns in long calls); tracks interrupted/partial assistant text so history matches what was actually spoken.
- **Persistence:** after every turn, POST to `/api/internal/turns` (retry queue in memory; flush on shutdown). Heartbeat every 30s.
- On startup: GET `/api/internal/context` → user name, preferences, last N conversation summaries / memory facts.

### 2.4 Twilio flows
**Inbound:** user calls our number →
1. Twilio → `POST /api/twilio/voice` (From, CallSid).
2. Look up user by verified `user.phoneNumber` (Better Auth). Unknown → `<Say>` "please sign up" + hang up (or guest mode).
3. `startConversation(userId, 'phone_in')` (~1–2s; use `<Say>Connecting…</Say>` first if needed).
4. Return TwiML: `<Connect><Stream url="wss://<sandboxHost>/twilio"><Parameter name="token" value="…"/></Stream></Connect>`.
5. Call ends → `/api/twilio/status` → `endConversation`.

**Outbound ("Call me"):** `POST /api/calls/outbound` → `startConversation(userId,'phone_out')` → `twilio.calls.create({ to: user phone, from: our number, twiml: <Connect><Stream…>, statusCallback })`.

**Phone linking:** Better Auth `phoneNumber` plugin OTP (SMS via Twilio); only verified numbers can be used (prevents someone calling and getting another user's history).

### 2.5 Context layer (history + memory per user)
- **Identity:** sandbox JWT carries `{convId, userId}`; internal API takes userId only from the verified JWT. Every message hangs off a conversation, which hangs off a user.
- **3 tiers:** (1) working memory = turns in sandbox RAM; (2) `messages` table = every turn, written right after it happens; (3) long-term = `conversations.summary` + `memories` facts.
- **Start:** `GET /api/internal/context` → profile, memories, last 3 summaries (optional: resume last conversation's messages).
- **Per turn:** append locally → `POST /api/internal/turns` with `seq`; unique `(conversation_id, seq)` makes retries safe. Assistant text saved = what was actually spoken (truncated + `interrupted=true` on barge-in).
- **Prompt build:** system + profile + memories + past summaries + rolling summary of old turns + last K turns, under a token budget; compress oldest turns with Haiku when over.
- **End:** backend job → title + summary; extract memory ops (add/update/delete) against existing memories to avoid duplicates.
- **Failure:** in-sandbox retry queue, flush on close; janitor ends orphaned conversations and still runs the summary.
- **Memory extraction is automatic** (decided); users can view/delete memories in settings.
- **Layered memory loaded at start (~1.5k tokens):** user profile → last 3 conversation summaries. Raw messages never bulk-loaded into E2B.

### 2.5b Agent packaging & deployment (not published anywhere)
- Code lives in `packages/agent`; `pnpm build` bundles it with esbuild into one file `dist/agent.js`.
- **E2B custom template** `e2b/e2b.Dockerfile` (Node base, `COPY dist/agent.js`) + `e2b/e2b.toml` (`start_cmd = node /app/agent.js`, `ready_cmd` = health check on :8080). `e2b template build` runs on E2B infra and snapshots the sandbox with the agent already running.
- Each call: `Sandbox.create('voice-agent-<env>', { envs })` → boots the snapshot in ~1s, agent already listening. Per-call config (CONV_ID, TOKEN, BACKEND_URL, API keys) comes from env vars.
- Templates per environment: `voice-agent-dev`, `voice-agent-prod`. Running calls keep their version; new calls get the latest build.
- Rebuild: `pnpm template:build` locally; later a GitHub Action rebuilds on changes to `packages/agent` on `main`.
- Local dev: `AGENT_MODE=local` → orchestrator skips E2B and returns `ws://localhost:8080`; agent runs via `pnpm --filter agent dev`.

### 2.6 On-demand retrieval / RAG (phase after core — decided)
Rule: **E2B decides *when* to search; the main backend does indexing, storage and search.** Sandbox stays stateless.
- **Tool in agent:** `search_past_conversations({query, from?, to?})`. Claude calls it only when context is missing; agent speaks a filler ("let me check…") while it runs; results cached in sandbox for the call.
- **Endpoint:** `POST /api/internal/search` → userId from JWT → embed query → pgvector + keyword search `WHERE user_id=$1` (+ date/topic filters) → top ~20 → rerank → return top 3–5 snippets (~300 tokens).
- **Indexing:** end-of-call background job (Inngest/Trigger.dev or queue table + cron — not a Vercel request) chunks turns + summary, embeds, stores in `message_chunks(id, user_id, conversation_id, content, embedding vector, created_at)`; also stores `topics[]` on conversations.
- **Prefetch:** keyword trigger on Deepgram partial transcripts ("remember", "last time", "you said") starts the search before the user finishes.
- Empty result → Claude says it doesn't recall; never invents.

---

## 3. Database schema (Postgres on **Neon** — decided; Drizzle, `packages/db`)
Single Postgres for relational data + pgvector (RAG) + full-text search. Later if needed: Upstash Redis (rate limits, phone→user cache), Cloudflare R2 (recordings, uploads).
```
users(id, email, name, created_at)                 + Better Auth tables (session, account, verification)
conversations(id, user_id, channel[web|phone_in|phone_out], status[starting|active|ended|failed],
              sandbox_id, twilio_call_sid, started_at, ended_at, end_reason,
              title, summary, duration_sec)
messages(id, conversation_id, seq, role[user|assistant|system], content,
         started_at, ended_at, interrupted bool)   INDEX(conversation_id, seq)
memories(id, user_id, fact, source_conversation_id, created_at)   -- long-term memory across convos
usage_events(id, conversation_id, kind[stt|llm|tts|twilio|e2b], quantity, unit, cost_usd)
```

---

## 4. Repo layout (pnpm monorepo)
```
apps/web/             Next.js app (UI, API routes, orchestrator, Twilio webhooks)
packages/db/          Drizzle schema + migrations + client
packages/agent/       Agent runtime (WS server, transports, pipeline) — runs in E2B
packages/shared/      Shared types: WS event protocol, JWT claims
e2b/                  e2b.Dockerfile + e2b.toml (template "voice-agent", builds packages/agent)
```

---

## 5. Security & reliability
- Per-conversation JWT, short TTL, checked by sandbox on WS connect and by internal API.
- Twilio signature validation on every webhook.
- API keys for Deepgram/Anthropic/TTS passed as sandbox env vars (sandbox runs only our code; rotate keys; never send to browser).
- Rate limits: max 1 active conversation per user, max minutes/day per user.
- Cost guard: E2B `timeoutMs` 30 min hard cap + janitor cron.
- Latency target: <1s voice-to-voice. Keep sandbox region close to Deepgram/Anthropic; consider a **warm pool** of 1–2 pre-created sandboxes if cold start (~1s) hurts phone pickup.

> Honest note: for a general assistant, one sandbox per conversation costs more and adds startup latency vs. a shared WS server (e.g. on Fly.io). It gives you strong isolation and a clean path to code/tool execution later. The design keeps the agent runtime host-agnostic so it can move off E2B without changes.

---

## 6. Working rules (apply to every commit)
- **No comments anywhere in the codebase**: no `//`, `/* */`, JSDoc, TODOs, or `#` comments in Dockerfiles/YAML/shell. Code must explain itself through names. Check with a grep over staged files before each commit.
- **No AI attribution anywhere**: no `Co-Authored-By`, no "Generated with", nothing in code, commits or PR text.
- **Commit messages**: 1–2 lines, conventional style (`feat(agent): …`).
- **Size**: each commit ≈300 changed lines or less (`git diff --cached --shortstat`). `pnpm-lock.yaml` and generated Drizzle migration SQL are excluded from the count but are committed together with the change that produced them.
- Each commit builds and its tests pass.
- First step before code: `git init`, save this plan as `docs/PLAN.md` (commit 1), and update the `commit-rules` memory with the no-comments rule and this plan's path.

## 7. Commit breakdown (~44 commits, ≈300 lines each)

**Phase 0 — Plan**
1. `docs: add system design plan` — `docs/PLAN.md`

**Phase 1 — Scaffold + auth**
2. `chore: set up pnpm monorepo` — workspace, base tsconfig, lint/format, `.gitignore`, `.env.example`
3. `feat(web): scaffold Next.js app` — App Router, Tailwind, root layout, home page
4. `feat(db): add Drizzle client and auth tables` — Neon client, users + Better Auth tables, drizzle config
5. `feat(db): add conversation, message and memory tables` — + migration
6. `feat(web): configure Better Auth` — server config, Drizzle adapter, auth route handler, Google + email/password
7. `feat(web): add login and signup pages` — pages + session-protected routes
7a. `feat(web): add email verification and password reset` — Resend
7b. `feat(web): add phone OTP sign-in` — Better Auth `phoneNumber` plugin, SMS via Twilio

**Phase 2 — Text-only agent (local)**
8. `feat(shared): add WS event protocol and token claims` — `packages/shared`
9. `feat(web): add internal token auth and context endpoint` — JWT sign/verify, `/api/internal/context`
10. `feat(web): add turn and end internal endpoints` — idempotent on `(conversation_id, seq)`
11. `feat(agent): add WS server with health and token check`
12. `feat(agent): add backend client with retry queue`
13. `feat(agent): add context manager` — prompt building, token budget
14. `feat(agent): add Claude streaming text loop`
15. `test: cover context manager and internal endpoints`

**Phase 3 — Voice in browser (local)**
16. `feat(agent): add Deepgram streaming STT`
17. `feat(agent): add streaming TTS with sentence chunking`
18. `feat(agent): add voice pipeline with barge-in`
19. `feat(web): add mic capture worklet`
20. `feat(web): add audio playback and talk screen` — live transcript

**Phase 4 — E2B**
21. `feat(e2b): add voice-agent sandbox template` — esbuild bundle script, `e2b.Dockerfile`, `e2b.toml`, `template:build` script
22. `feat(web): add sandbox orchestrator` — start/end conversation, `AGENT_MODE=local` bypass
23. `feat(web): wire conversation start and end to UI`
24. `feat(web): add heartbeat and janitor cron`
24a. `ci: rebuild E2B template on agent changes` — GitHub Action, dev/prod templates

**Phase 5 — History + memory**
25. `feat(web): add history list and transcript pages`
26. `feat(web): add post-call summary job` — job runner (Inngest) + title/summary
27. `feat(web): add automatic memory extraction` — add/update/delete ops
28. `feat(web): add memory settings page`

**Phase 6 — Twilio**
29. `feat(web): add phone linking in settings` — Google/email users verify a number via the same `phoneNumber` plugin
30. `feat(agent): add Twilio media stream transport` — μ-law codec, `clear`/`mark`
31. `feat(web): add inbound call webhook` — signature validation, caller lookup
32. `feat(web): add outbound call and status callback`

**Phase 7 — RAG (on-demand search)**
33. `feat(db): add pgvector and message chunks`
34. `feat(web): add conversation indexing job` — chunk + embed
35. `feat(web): add internal search endpoint` — hybrid search + rerank
36. `feat(agent): add past conversation search tool` — filler + in-call cache
37. `feat(agent): prefetch search from partial transcripts`

**Phase 8 — Hardening**
38. `feat(web): add rate limits and minute caps`
39. `feat(web): add usage and cost tracking`
40. `feat(web): add warm sandbox pool`
41. `feat(web): add call error and reconnect states`

If a commit grows past ~300 lines while building, it is split (e.g. `…part 1/2`) rather than enlarged.

---

## 8. Verification
- Every commit: build + tests pass; grep staged files for comments; `git log -1` shows no attribution; shortstat ≈300 or less.
- Phase 2: `wscat` to local agent, send text, confirm reply + rows in `messages`.
- Phase 3: talk in browser against local agent; measure voice-to-voice latency; test interruption.
- Phase 4: start convo in UI → sandbox shows in `e2b sandbox list` → end → sandbox gone; kill browser tab → janitor cleans up.
- Phase 7: seed a past conversation mentioning a book → new call, ask "what book did I mention?" → logs show tool call + `/api/internal/search` hit, answer correct; search with another user's token never returns it.
- Phase 6: `ngrok` for webhooks; call Twilio number from verified phone → hear agent; click "Call me" → phone rings; hang up → conversation `ended`, sandbox killed, transcript visible in history.
