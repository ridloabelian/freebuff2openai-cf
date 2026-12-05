export interface Env {
  FREEBUFF_KV: KVNamespace;
  API_KEY?: string;
  ADMIN_PASSWORD?: string;
  FREEBUFF_AUTH_BASE_URL?: string;
  CODEBUFF_API_BASE_URL?: string;
  ZEROCLICK_API_BASE_URL?: string;
  DEFAULT_MODEL?: string;
  // Optional Cloudflare AI Gateway integration
  AI_GATEWAY_CODEBUFF_URL?: string;
  AI_GATEWAY_FALLBACK_URL?: string;
  AI_GATEWAY_FALLBACK_MODEL?: string;
  AI_GATEWAY_FALLBACK_API_KEY?: string;
  CF_AIG_TOKEN?: string;
}

export type FreebuffSessionStatus =
  | "none"
  | "queued"
  | "active"
  | "ended"
  | "country_blocked"
  | "model_locked"
  | "model_unavailable"
  | "banned"
  | "ip_capped"
  | "rate_limited"
  | "spend_limited"
  | "purchase_claim_released"
  | "purchase_in_use"
  | "purchase_capacity"
  | "premium_slot_taken"
  | "superseded";

export interface FreebuffSessionState {
  instanceId: string;
  model: string;
  status: FreebuffSessionStatus | (string & {});
  expiresAt?: string;
  remainingMs?: number;
  updatedAt: number;
}

export interface FreebuffAccount {
  id: string;
  name?: string;
  email?: string;
  authToken: string;
  added_at: string;
  last_used_at?: string;
  last_error?: string | null;
  session?: FreebuffSessionState | null;
  agents_validated?: boolean;
}

export interface FreebuffPoolState {
  accounts: FreebuffAccount[];
  rr_index: number;
  updated_at: string;
}

export interface CliLoginStartResponse {
  fingerprintId: string;
  fingerprintHash: string;
  loginUrl: string;
  expiresAt: number;
  authHost: string;
}

export interface CliLoginPollResult {
  status: "pending" | "completed" | "error";
  user?: {
    id: string;
    name?: string;
    email?: string;
    authToken: string;
  };
  account?: FreebuffAccount;
  error?: string;
}

export interface FreebuffModelDef {
  id: string;
  agent_id: string;
  owned_by: string;
  upstream_model_id: string;
  session_model_id: string;
  parent_agent_id: string | null;
  aliases?: readonly string[];
  description?: string;
}

export interface FreebuffRunChain {
  runId: string;
  agentId: string;
  startedAt: string;
  payloadRunId: string;
  childRunId?: string;
  chatRunId?: string;
  chatStartedAt?: string;
}

export interface OpenAIToolCall {
  index?: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

export interface OpenAIChatMessage {
  role: "system" | "developer" | "user" | "assistant" | "tool";
  content?: string | Array<Record<string, unknown>> | null;
  name?: string;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  cache_control?: { type: string };
  [key: string]: unknown;
}

export interface OpenAIChatCompletionRequest {
  model?: string;
  messages: OpenAIChatMessage[];
  stream?: boolean;
  stop?: string | string[];
  temperature?: number;
  top_p?: number;
  max_tokens?: number;
  max_completion_tokens?: number;
  tools?: unknown[];
  tool_choice?: unknown;
  reasoning_effort?: string;
  presence_penalty?: number;
  frequency_penalty?: number;
  response_format?: unknown;
  seed?: number;
  user?: string;
  [key: string]: unknown;
}
