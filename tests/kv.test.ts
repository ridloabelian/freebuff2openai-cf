import { describe, expect, it, vi } from "vitest";
import {
  isSessionFresh,
  savePoolState,
  selectAccountForModel,
  shouldPersistSessionRefresh,
} from "../src/kv";
import { Env, FreebuffPoolState, FreebuffSessionState } from "../src/types";

function createMockKv() {
  const store = new Map<string, string>();
  const getSpy = vi.fn(async (key: string) => store.get(key) ?? null);
  const putSpy = vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  });
  const deleteSpy = vi.fn(async (key: string) => {
    store.delete(key);
  });

  const kv = {
    get: getSpy,
    put: putSpy,
    delete: deleteSpy,
    list: vi.fn(),
    getWithMetadata: vi.fn(),
  } as unknown as KVNamespace;

  return { kv, getSpy, putSpy, deleteSpy };
}

function makeEnv(kv: KVNamespace): Env {
  return { FREEBUFF_KV: kv };
}

describe("KV pool state & session freshness", () => {
  it("detects stale sessions when remainingMs has elapsed (regression test)", () => {
    const now = Date.now();
    const expiredByElapsed: FreebuffSessionState = {
      instanceId: "inst-1",
      model: "deepseek/deepseek-v4-flash",
      status: "active",
      remainingMs: 300_000,
      updatedAt: now - 400_000,
    };
    expect(isSessionFresh(expiredByElapsed)).toBe(false);

    const freshSession: FreebuffSessionState = {
      instanceId: "inst-2",
      model: "deepseek/deepseek-v4-flash",
      status: "active",
      remainingMs: 300_000,
      updatedAt: now - 5_000,
    };
    expect(isSessionFresh(freshSession)).toBe(true);

    const expiredByExpiresAt: FreebuffSessionState = {
      instanceId: "inst-3",
      model: "deepseek/deepseek-v4-flash",
      status: "active",
      expiresAt: new Date(now + 5_000).toISOString(),
      updatedAt: now,
    };
    expect(isSessionFresh(expiredByExpiresAt)).toBe(false);

    expect(
      isSessionFresh({
        instanceId: "",
        model: "deepseek/deepseek-v4-flash",
        status: "active",
        updatedAt: now,
      })
    ).toBe(false);
  });

  it("prefers matching active session, then idle account, then round-robin", async () => {
    const { kv } = createMockKv();
    const env = makeEnv(kv);
    const now = Date.now();

    const pool: FreebuffPoolState = {
      rr_index: 0,
      updated_at: new Date(now).toISOString(),
      accounts: [
        {
          id: "acct-other",
          authToken: "tok-1",
          added_at: new Date(now).toISOString(),
          session: {
            instanceId: "inst-other",
            model: "openai/gpt-6-luna",
            status: "active",
            remainingMs: 600_000,
            updatedAt: now,
          },
        },
        {
          id: "acct-idle",
          authToken: "tok-2",
          added_at: new Date(now).toISOString(),
          session: null,
        },
        {
          id: "acct-match",
          authToken: "tok-3",
          added_at: new Date(now).toISOString(),
          session: {
            instanceId: "inst-match",
            model: "deepseek/deepseek-v4-flash",
            status: "active",
            remainingMs: 600_000,
            updatedAt: now,
          },
        },
      ],
    };
    await savePoolState(env, pool);

    // Tier 1: matching active session
    const first = await selectAccountForModel(env, "deepseek/deepseek-v4-flash");
    expect(first.id).toBe("acct-match");

    // Tier 2: idle account when matching account is excluded
    const second = await selectAccountForModel(
      env,
      "deepseek/deepseek-v4-flash",
      new Set(["acct-match"])
    );
    expect(second.id).toBe("acct-idle");

    // Tier 3: fallback to remaining busy account when both above are excluded
    const third = await selectAccountForModel(
      env,
      "deepseek/deepseek-v4-flash",
      new Set(["acct-match", "acct-idle"])
    );
    expect(third.id).toBe("acct-other");
  });

  it("throttles redundant KV writes for single-account pools within 5 minutes", async () => {
    const { kv, putSpy } = createMockKv();
    const env = makeEnv(kv);
    const now = Date.now();

    await savePoolState(env, {
      rr_index: 0,
      updated_at: new Date(now).toISOString(),
      accounts: [
        {
          id: "solo",
          authToken: "tok-solo",
          added_at: new Date(now).toISOString(),
          last_used_at: new Date(now - 30_000).toISOString(),
          session: {
            instanceId: "inst-1",
            model: "deepseek/deepseek-v4-flash",
            status: "active",
            remainingMs: 600_000,
            updatedAt: now,
          },
        },
      ],
    });
    putSpy.mockClear();

    const selected = await selectAccountForModel(
      env,
      "deepseek/deepseek-v4-flash"
    );
    expect(selected.id).toBe("solo");
    expect(putSpy).not.toHaveBeenCalled();

    // When last_used_at is older than 5 minutes, it persists once
    await savePoolState(env, {
      rr_index: 0,
      updated_at: new Date(now).toISOString(),
      accounts: [
        {
          id: "solo",
          authToken: "tok-solo",
          added_at: new Date(now).toISOString(),
          last_used_at: new Date(now - 360_000).toISOString(),
        },
      ],
    });
    putSpy.mockClear();

    await selectAccountForModel(env, "deepseek/deepseek-v4-flash");
    expect(putSpy).toHaveBeenCalledTimes(1);
  });

  it("evaluates shouldPersistSessionRefresh accurately", () => {
    const now = Date.now();
    const base: FreebuffSessionState = {
      instanceId: "inst-1",
      model: "deepseek/deepseek-v4-flash",
      status: "active",
      remainingMs: 600_000,
      updatedAt: now - 10_000,
    };

    expect(
      shouldPersistSessionRefresh(base, { ...base, updatedAt: now }, null)
    ).toBe(false);
    expect(
      shouldPersistSessionRefresh(
        base,
        { ...base, updatedAt: now },
        "previous error"
      )
    ).toBe(true);
    expect(
      shouldPersistSessionRefresh(
        base,
        { ...base, instanceId: "inst-2", updatedAt: now },
        null
      )
    ).toBe(true);
    expect(
      shouldPersistSessionRefresh(
        { ...base, updatedAt: now - 70_000 },
        { ...base, updatedAt: now },
        null
      )
    ).toBe(true);
  });
});
