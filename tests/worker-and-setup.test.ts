import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { verifyTokenAndGetProfile } from "../src/freebuff/auth";
import { savePoolState } from "../src/kv";
import { Env, FreebuffAccount } from "../src/types";

function createMemoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
    list: vi.fn(),
    getWithMetadata: vi.fn(),
  } as unknown as KVNamespace;
}

function createMockCtx() {
  const pending: Promise<unknown>[] = [];
  const ctx: ExecutionContext = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    passThroughOnException() {},
  };
  return {
    ctx,
    async flush() {
      await Promise.allSettled(pending);
    },
  };
}

function createTestEnv(overrides: Partial<Env> = {}): Env {
  return {
    FREEBUFF_KV: createMemoryKv(),
    API_KEY: "test-api-key",
    ADMIN_PASSWORD: "super-secret-admin-pass",
    FREEBUFF_AUTH_BASE_URL: "https://freebuff.com",
    CODEBUFF_API_BASE_URL: "https://www.codebuff.com",
    ZEROCLICK_API_BASE_URL: "https://zeroclick.dev",
    ...overrides,
  };
}

function sseResponse(content: string, id = "msg_ok"): Response {
  const body =
    `data: ${JSON.stringify({
      id,
      choices: [{ index: 0, delta: { content }, finish_reason: "stop" }],
    })}\n\n` + "data: [DONE]\n\n";
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Worker API routes, upstream protocol & /setup security", () => {
  it("serves healthz, /v1/models, and /v1/models/:model", async () => {
    const env = createTestEnv();
    const { ctx } = createMockCtx();

    const healthRes = await worker.fetch(
      new Request("https://proxy.example/healthz"),
      env,
      ctx
    );
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    expect(health.version).toBe("1.2.0");

    const singleRes = await worker.fetch(
      new Request("https://proxy.example/v1/models/deepseek/deepseek-v4-flash", {
        headers: { Authorization: "Bearer test-api-key" },
      }),
      env,
      ctx
    );
    expect(singleRes.status).toBe(200);
    const single = (await singleRes.json()) as Record<string, unknown>;
    expect(single.id).toBe("deepseek/deepseek-v4-flash");

    const missingRes = await worker.fetch(
      new Request("https://proxy.example/v1/models/unknown/model", {
        headers: { Authorization: "Bearer test-api-key" },
      }),
      env,
      ctx
    );
    expect(missingRes.status).toBe(404);
  });

  it("uses POST /api/v1/freebuff/session/admission with required wallet header and falls back on 404/405", async () => {
    const env = createTestEnv();
    const account: FreebuffAccount = {
      id: "acct-1",
      authToken: "fb-token-1",
      added_at: new Date().toISOString(),
      agents_validated: true,
    };
    await savePoolState(env, {
      accounts: [account],
      rr_index: 0,
      updated_at: new Date().toISOString(),
    });

    const seenAdmissionHeaders: Array<Record<string, string>> = [];
    let admissionCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      const method = init?.method || "GET";

      if (url.endsWith("/api/v1/freebuff/session") && method === "GET") {
        return new Response(JSON.stringify({ status: "none" }), { status: 404 });
      }
      if (url.endsWith("/api/v1/ads") || url.endsWith("/api/v1/freebuff/streak")) {
        return new Response(JSON.stringify({ ads: [] }), { status: 200 });
      }
      if (url.endsWith("/api/v1/freebuff/session/admission")) {
        admissionCalls++;
        const h = new Headers(init?.headers);
        seenAdmissionHeaders.push({
          model: h.get("x-freebuff-model") || "",
          wallet: h.get("x-freebuff-wallet-spend-limit") || "",
          version: h.get("x-freebuff-client-version") || "",
        });
        if (admissionCalls === 1) {
          return new Response(
            JSON.stringify({
              status: "active",
              instanceId: "inst-admission-1",
              model: "deepseek/deepseek-v4-flash",
              remainingMs: 600_000,
            }),
            { status: 200 }
          );
        }
        return new Response("Not Found", { status: 404 });
      }
      if (url.endsWith("/api/v1/freebuff/session") && method === "POST") {
        return new Response(
          JSON.stringify({
            status: "active",
            instanceId: "inst-legacy-2",
            model: "deepseek/deepseek-v4-flash",
            remainingMs: 600_000,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/v1/agent-runs")) {
        const parsed = JSON.parse(String(init?.body || "{}")) as {
          action?: string;
        };
        if (parsed.action === "START") {
          return new Response(JSON.stringify({ runId: "run-123" }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/api/v1/agent-runs/") && url.endsWith("/steps")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith("/api/v1/chat/completions")) {
        return sseResponse("Admission works!");
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const { ctx, flush } = createMockCtx();
    const res1 = await worker.fetch(
      new Request("https://proxy.example/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-key",
        },
        body: JSON.stringify({
          model: "deepseek/deepseek-v4-flash",
          messages: [{ role: "user", content: "hi" }],
        }),
      }),
      env,
      ctx
    );
    await flush();
    expect(res1.status).toBe(200);
    expect(seenAdmissionHeaders[0]).toEqual({
      model: "deepseek/deepseek-v4-flash",
      wallet: "session",
      version: "0.2.38",
    });

    // Clear session in KV and verify legacy POST /session fallback when admission returns 404
    await savePoolState(env, {
      accounts: [{ ...account, session: null }],
      rr_index: 0,
      updated_at: new Date().toISOString(),
    });
    const { ctx: ctx2, flush: flush2 } = createMockCtx();
    const res2 = await worker.fetch(
      new Request("https://proxy.example/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-key",
        },
        body: JSON.stringify({
          model: "deepseek/deepseek-v4-flash",
          messages: [{ role: "user", content: "hi again" }],
        }),
      }),
      env,
      ctx2
    );
    await flush2();
    expect(res2.status).toBe(200);
    const json2 = (await res2.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(json2.choices[0].message.content).toBe("Admission works!");
  });

  it("recovers within a single-account pool on 409/410/428 session-ending errors", async () => {
    for (const [statusCode, errPayload] of [
      [409, JSON.stringify({ error: "session_model_mismatch" })],
      [410, JSON.stringify({ error: "session_expired" })],
      [428, JSON.stringify({ error: "waiting_room_required" })],
    ] as const) {
      const env = createTestEnv();
      await savePoolState(env, {
        accounts: [
          {
            id: "solo-acct",
            authToken: "fb-solo",
            added_at: new Date().toISOString(),
            agents_validated: true,
            session: {
              instanceId: "stale-inst",
              model: "deepseek/deepseek-v4-flash",
              status: "active",
              remainingMs: 600_000,
              updatedAt: Date.now(),
            },
          },
        ],
        rr_index: 0,
        updated_at: new Date().toISOString(),
      });

      let completionAttempt = 0;
      let sessionAlive = true;

      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = typeof input === "string" ? input : input.url;
        const method = init?.method || "GET";

        if (url.endsWith("/api/v1/freebuff/session") && method === "GET") {
          if (sessionAlive) {
            return new Response(
              JSON.stringify({
                status: "active",
                instanceId: "stale-inst",
                model: "deepseek/deepseek-v4-flash",
                remainingMs: 600_000,
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ status: "none" }), {
            status: 404,
          });
        }
        if (url.endsWith("/api/v1/freebuff/session/admission")) {
          sessionAlive = true;
          return new Response(
            JSON.stringify({
              status: "active",
              instanceId: "fresh-inst",
              model: "deepseek/deepseek-v4-flash",
              remainingMs: 600_000,
            }),
            { status: 200 }
          );
        }
        if (url.endsWith("/api/v1/ads") || url.endsWith("/api/v1/freebuff/streak")) {
          return new Response(JSON.stringify({ ads: [] }), { status: 200 });
        }
        if (url.endsWith("/api/v1/agent-runs")) {
          const parsed = JSON.parse(String(init?.body || "{}")) as {
            action?: string;
          };
          return new Response(
            JSON.stringify(
              parsed.action === "START" ? { runId: "run-rec" } : { ok: true }
            ),
            { status: 200 }
          );
        }
        if (url.includes("/api/v1/agent-runs/") && url.endsWith("/steps")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.endsWith("/api/v1/chat/completions")) {
          completionAttempt++;
          if (completionAttempt === 1) {
            sessionAlive = false;
            return new Response(errPayload, { status: statusCode });
          }
          return sseResponse(`Recovered after ${statusCode}`);
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`);
      });

      const { ctx, flush } = createMockCtx();
      const res = await worker.fetch(
        new Request("https://proxy.example/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer test-api-key",
          },
          body: JSON.stringify({
            model: "deepseek/deepseek-v4-flash",
            messages: [{ role: "user", content: "retry test" }],
          }),
        }),
        env,
        ctx
      );
      await flush();

      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        choices: Array<{ message: { content: string } }>;
      };
      expect(data.choices[0].message.content).toBe(
        `Recovered after ${statusCode}`
      );
      expect(completionAttempt).toBe(2);
    }
  });

  it("preserves 429 rate_limited errors and triggers AI Gateway fallback with loop guard", async () => {
    const envNoFallback = createTestEnv();
    await savePoolState(envNoFallback, {
      accounts: [
        {
          id: "acct-rl",
          authToken: "fb-rl",
          added_at: new Date().toISOString(),
          agents_validated: true,
        },
      ],
      rr_index: 0,
      updated_at: new Date().toISOString(),
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      const method = init?.method || "GET";
      if (url.endsWith("/api/v1/freebuff/session") && method === "GET") {
        return new Response(JSON.stringify({ status: "none" }), { status: 404 });
      }
      if (url.endsWith("/api/v1/ads") || url.endsWith("/api/v1/freebuff/streak")) {
        return new Response(JSON.stringify({ ads: [] }), { status: 200 });
      }
      if (url.endsWith("/api/v1/freebuff/session/admission")) {
        return new Response(
          JSON.stringify({
            status: "rate_limited",
            message: "Daily quota reached",
          }),
          { status: 429 }
        );
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const { ctx } = createMockCtx();
    const rlRes = await worker.fetch(
      new Request("https://proxy.example/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-key",
        },
        body: JSON.stringify({
          model: "deepseek/deepseek-v4-flash",
          messages: [{ role: "user", content: "hi" }],
        }),
      }),
      envNoFallback,
      ctx
    );
    expect(rlRes.status).toBe(429);

    // Test AI Gateway fallback loop guard: X-Freebuff-Proxy-Hop blocks fallback
    const envWithFallback = createTestEnv({
      AI_GATEWAY_FALLBACK_URL:
        "https://gateway.ai.cloudflare.com/v1/acct/gw/compat/chat/completions",
      AI_GATEWAY_FALLBACK_MODEL: "workers-ai/@cf/meta/llama-3.3-70b",
    });

    const hopBlockedRes = await worker.fetch(
      new Request("https://proxy.example/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-key",
          "X-Freebuff-Proxy-Hop": "1",
        },
        body: JSON.stringify({
          model: "deepseek/deepseek-v4-flash",
          messages: [{ role: "user", content: "hi" }],
        }),
      }),
      envWithFallback,
      ctx
    );
    expect(hopBlockedRes.status).toBe(401);

    // Without hop header, empty pool forwards to AI Gateway with X-Freebuff-Proxy-Hop: 1
    const fallbackFetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "gw-ok", choices: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const gwRes = await worker.fetch(
      new Request("https://proxy.example/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-key",
        },
        body: JSON.stringify({
          model: "custom-freebuff/deepseek/deepseek-v4-flash",
          messages: [{ role: "user", content: "hi" }],
        }),
      }),
      envWithFallback,
      ctx
    );
    expect(gwRes.status).toBe(200);
    expect(gwRes.headers.get("X-Freebuff-Fallback")).toBe(
      "cloudflare-ai-gateway"
    );
    const gwHeaders = new Headers(fallbackFetchSpy.mock.calls.at(-1)?.[1]?.headers);
    expect(gwHeaders.get("X-Freebuff-Proxy-Hop")).toBe("1");
  });

  it("verifies Freebuff auth tokens accurately for 401, 404, and 500", async () => {
    const env = createTestEnv();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Server Error", { status: 500 }));

    const r401 = await verifyTokenAndGetProfile(env, "tok-bad");
    expect(r401.valid).toBe(false);

    const r404 = await verifyTokenAndGetProfile(env, "tok-idle");
    expect(r404).toMatchObject({ valid: true, session: null });

    const r500 = await verifyTokenAndGetProfile(env, "tok-err");
    expect(r500.valid).toBe(false);
    expect(r500.error).toMatch(/500/);
  });

  it("enforces HMAC admin cookies, logout, CSRF origin guard, SSRF guard, and XSS-safe /setup HTML", async () => {
    const env = createTestEnv();
    const { ctx } = createMockCtx();

    // 1. Raw ADMIN_PASSWORD inside cookie is rejected (401)
    const rawCookieRes = await worker.fetch(
      new Request("https://proxy.example/setup/status", {
        headers: {
          Accept: "application/json",
          Cookie: `fb_admin_token=${env.ADMIN_PASSWORD}`,
        },
      }),
      env,
      ctx
    );
    expect(rawCookieRes.status).toBe(401);

    // 2. Login issues HMAC cookie (never equal to ADMIN_PASSWORD)
    const form = new FormData();
    form.set("password", env.ADMIN_PASSWORD!);
    const loginRes = await worker.fetch(
      new Request("https://proxy.example/setup/login", {
        method: "POST",
        headers: { Origin: "https://proxy.example" },
        body: form,
      }),
      env,
      ctx
    );
    expect(loginRes.status).toBe(303);
    const setCookie = loginRes.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain("fb_admin_token=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).not.toContain(env.ADMIN_PASSWORD!);

    const cookiePair = setCookie.split(";")[0];

    // 3. Authenticated /setup HTML contains no unsafe innerHTML loginUrl sink
    const uiRes = await worker.fetch(
      new Request("https://proxy.example/setup", {
        headers: { Cookie: cookiePair },
      }),
      env,
      ctx
    );
    expect(uiRes.status).toBe(200);
    const html = await uiRes.text();
    expect(html).not.toContain("linkWrap.innerHTML");
    expect(html).toContain('document.createElement("a")');

    // 4. SSRF check: disallowed authHost is rejected with 400 without calling upstream fetch
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ssrfRes = await worker.fetch(
      new Request(
        "https://proxy.example/setup/auth/poll?fingerprintId=fb-1&fingerprintHash=h1&expiresAt=999999&authHost=https://169.254.169.254",
        {
          headers: {
            Accept: "application/json",
            Cookie: cookiePair,
          },
        }
      ),
      env,
      ctx
    );
    expect(ssrfRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();

    // 5. CSRF check: cross-origin POST rejected with 403
    const csrfRes = await worker.fetch(
      new Request("https://proxy.example/setup/tokens", {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          Cookie: cookiePair,
          Accept: "application/json",
        },
        body: JSON.stringify({ tokens: "abc" }),
      }),
      env,
      ctx
    );
    expect(csrfRes.status).toBe(403);

    // 6. Logout clears cookie
    const logoutRes = await worker.fetch(
      new Request("https://proxy.example/setup/logout", {
        method: "POST",
        headers: {
          Origin: "https://proxy.example",
          Cookie: cookiePair,
        },
      }),
      env,
      ctx
    );
    expect(logoutRes.status).toBe(303);
    expect(logoutRes.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });
});
