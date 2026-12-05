import { FreebuffModelDef } from "../types";

export const CONTEXT_PRUNER_AGENT_ID = "context-pruner";
export const DEFAULT_FREEBUFF_MODEL_ID = "deepseek/deepseek-v4-flash";

/**
 * Full registry of active Freebuff / Codebuff supported models (Dec 2026) and
 * their agent mappings, including backward-compatible aliases for retired IDs.
 */
export const FREEBUFF_MODELS: readonly FreebuffModelDef[] = [
  // 1. Direct Root Models (parent_agent_id: null)
  {
    id: "deepseek/deepseek-v4-flash",
    agent_id: "base2-free-deepseek-flash",
    owned_by: "freebuff",
    upstream_model_id: "deepseek/deepseek-v4-flash",
    session_model_id: "deepseek/deepseek-v4-flash",
    parent_agent_id: null,
    aliases: ["deepseek/deepseek-v4.1-flash"],
    description: "DeepSeek V4.1 Flash — Default fast Freebuff coding model",
  },
  {
    id: "openai/gpt-6-luna",
    agent_id: "base2-free-luna-6",
    owned_by: "freebuff",
    upstream_model_id: "openai/gpt-6-luna",
    session_model_id: "openai/gpt-6-luna",
    parent_agent_id: null,
    aliases: ["openai/gpt-5.6-luna"],
    description: "OpenAI GPT-6 Luna — High-reasoning Freebuff root model",
  },
  {
    id: "openai/gpt-6.1-terra",
    agent_id: "base2-free-gpt-6-1-terra",
    owned_by: "freebuff",
    upstream_model_id: "openai/gpt-6.1-terra",
    session_model_id: "openai/gpt-6.1-terra",
    parent_agent_id: null,
    description: "OpenAI GPT-6.1 Terra — Full-access Freebuff root model",
  },
  {
    id: "upstage/solar-mini4",
    agent_id: "base2-free-solar-mini4",
    owned_by: "upstage",
    upstream_model_id: "upstage/solar-mini4",
    session_model_id: "upstage/solar-mini4",
    parent_agent_id: null,
    description: "Upstage Solar Mini 4 — Fast unmetered Freebuff root model",
  },
  {
    id: "upstage/solar-pro4",
    agent_id: "base2-free-solar-pro4",
    owned_by: "upstage",
    upstream_model_id: "upstage/solar-pro4",
    session_model_id: "upstage/solar-pro4",
    parent_agent_id: null,
    description: "Upstage Solar Pro 4 — Unmetered Freebuff reasoning model",
  },
  {
    id: "meta/muse-spark-1.3-contributor",
    agent_id: "base2-free-muse-spark-1-3",
    owned_by: "meta",
    upstream_model_id: "meta/muse-spark-1.3-contributor",
    session_model_id: "meta/muse-spark-1.3-contributor",
    parent_agent_id: null,
    aliases: ["meta/muse-spark-1.2-contributor"],
    description: "Meta Muse Spark 1.3 Contributor — Freebuff root model",
  },
  {
    id: "mimo/mimo-v2.5",
    agent_id: "base2-free-mimo",
    owned_by: "freebuff",
    upstream_model_id: "mimo/mimo-v2.5",
    session_model_id: "mimo/mimo-v2.5",
    parent_agent_id: null,
    description: "MiMo V2.5 — Always-available unlimited fallback model",
  },
  {
    id: "anthropic/claude-fable-5.1",
    agent_id: "base2-free-fable",
    owned_by: "freebuff",
    upstream_model_id: "anthropic/claude-fable-5.1",
    session_model_id: "anthropic/claude-fable-5.1",
    parent_agent_id: null,
    aliases: ["anthropic/claude-fable-5"],
    description: "Anthropic Claude Fable 5.1 — Freebuff trial root model",
  },

  // 2. Gemini Child-Agent Free Models (run under active DeepSeek V4 Flash root)
  {
    id: "google/gemini-3.5-flash-lite",
    agent_id: "file-picker-max",
    owned_by: "google",
    upstream_model_id: "google/gemini-3.5-flash-lite",
    session_model_id: "deepseek/deepseek-v4-flash",
    parent_agent_id: "base2-free-deepseek-flash",
    description: "Google Gemini 3.5 Flash Lite (via file-picker-max child agent)",
  },
  {
    id: "google/gemini-3.1-flash-lite",
    agent_id: "file-lister",
    owned_by: "google",
    upstream_model_id: "google/gemini-3.1-flash-lite",
    session_model_id: "deepseek/deepseek-v4-flash",
    parent_agent_id: "base2-free-deepseek-flash",
    aliases: ["google/gemini-3.1-flash-lite-preview"],
    description: "Google Gemini 3.1 Flash Lite (via file-lister child agent)",
  },
  {
    id: "google/gemini-2.5-flash-lite",
    agent_id: "file-picker",
    owned_by: "google",
    upstream_model_id: "google/gemini-2.5-flash-lite",
    session_model_id: "deepseek/deepseek-v4-flash",
    parent_agent_id: "base2-free-deepseek-flash",
    description: "Google Gemini 2.5 Flash Lite (via file-picker child agent)",
  },
  {
    id: "google/gemini-3.1-pro-preview",
    agent_id: "thinker-with-files-gemini",
    owned_by: "google",
    upstream_model_id: "google/gemini-3.1-pro-preview",
    session_model_id: "deepseek/deepseek-v4-flash",
    parent_agent_id: "base2-free-deepseek-flash",
    description:
      "Google Gemini 3.1 Pro Preview (via thinker-with-files-gemini child agent)",
  },
];

export const DEFAULT_MODEL_DEF: FreebuffModelDef = FREEBUFF_MODELS[0];

/**
 * Resolve a requested model string to its `FreebuffModelDef`.
 * Supports exact match (`provider/model`), configured legacy aliases,
 * short alias (`model`), Cloudflare AI Gateway Custom Provider prefixes
 * (`custom-<slug>/...` or `freebuff/...`), or default fallback.
 */
export function resolveFreebuffModel(
  requested?: string | null,
  defaultModelId = DEFAULT_FREEBUFF_MODEL_ID
): FreebuffModelDef {
  const rawTarget = (
    requested ||
    defaultModelId ||
    DEFAULT_FREEBUFF_MODEL_ID
  ).trim();

  // Strip optional Cloudflare AI Gateway Custom Provider prefix (e.g. "custom-freebuff/..." or "freebuff/...")
  const target = rawTarget.replace(/^(?:custom-[a-z0-9_-]+|freebuff)\//i, "");

  // 1. Exact ID match
  const exact = FREEBUFF_MODELS.find((m) => m.id === target);
  if (exact) {
    return exact;
  }

  // 2. Exact / case-insensitive ID or alias match
  const lower = target.toLowerCase();
  const aliasOrCaseMatch = FREEBUFF_MODELS.find(
    (m) =>
      m.id.toLowerCase() === lower ||
      Boolean(m.aliases?.some((alias) => alias.toLowerCase() === lower))
  );
  if (aliasOrCaseMatch) {
    return aliasOrCaseMatch;
  }

  // 3. Short suffix match (e.g., "deepseek-v4-flash" or "deepseek-v4.1-flash")
  const suffixMatch = FREEBUFF_MODELS.find(
    (m) =>
      m.id.toLowerCase().endsWith(`/${lower}`) ||
      Boolean(
        m.aliases?.some((alias) => alias.toLowerCase().endsWith(`/${lower}`))
      )
  );
  if (suffixMatch) {
    return suffixMatch;
  }

  throw new Error(
    `Unsupported Freebuff model: "${rawTarget}". Call GET /v1/models for the list of supported models.`
  );
}

export interface OpenAIModelObject {
  id: string;
  object: "model";
  created: number;
  owned_by: string;
  agent_id: string;
  session_model_id: string;
  parent_agent_id: string | null;
  aliases?: readonly string[];
  upstream_entitled?: boolean;
}

/**
 * Format a single `FreebuffModelDef` as an OpenAI model object.
 */
export function formatOpenAIModelObject(
  m: FreebuffModelDef,
  discoveredUpstreamIds?: Set<string> | null
): OpenAIModelObject {
  return {
    id: m.id,
    object: "model" as const,
    created: 1735689600,
    owned_by: m.owned_by,
    agent_id: m.agent_id,
    session_model_id: m.session_model_id,
    parent_agent_id: m.parent_agent_id,
    ...(m.aliases && m.aliases.length > 0 ? { aliases: [...m.aliases] } : {}),
    ...(discoveredUpstreamIds
      ? {
          upstream_entitled:
            discoveredUpstreamIds.has(m.id) ||
            Boolean(m.aliases?.some((a) => discoveredUpstreamIds.has(a))) ||
            m.id === DEFAULT_FREEBUFF_MODEL_ID ||
            m.id === "mimo/mimo-v2.5" ||
            m.parent_agent_id !== null,
        }
      : {}),
  };
}

/**
 * Build the OpenAI-compatible `/v1/models` response payload.
 */
export function buildOpenAIModelsResponse(
  discoveredUpstreamIds?: Set<string> | null
): {
  object: "list";
  data: OpenAIModelObject[];
} {
  return {
    object: "list",
    data: FREEBUFF_MODELS.map((m) =>
      formatOpenAIModelObject(m, discoveredUpstreamIds)
    ),
  };
}

/**
 * Build the `/api/agents/validate` payload used to register local agent definitions
 * with the Codebuff backend before starting a run chain.
 */
export function buildAgentValidationPayload(): {
  agentDefinitions: Array<Record<string, unknown>>;
} {
  const modelsByAgent = new Map<string, FreebuffModelDef>();
  const spawnableByAgent = new Map<string, Set<string>>();

  for (const model of FREEBUFF_MODELS) {
    if (!modelsByAgent.has(model.agent_id)) {
      modelsByAgent.set(model.agent_id, model);
    }
    if (!spawnableByAgent.has(model.agent_id)) {
      spawnableByAgent.set(model.agent_id, new Set());
    }
    spawnableByAgent.get(model.agent_id)!.add(CONTEXT_PRUNER_AGENT_ID);

    if (model.parent_agent_id) {
      if (!spawnableByAgent.has(model.parent_agent_id)) {
        spawnableByAgent.set(model.parent_agent_id, new Set());
      }
      spawnableByAgent.get(model.parent_agent_id)!.add(model.agent_id);
    }
  }

  const definitions: Array<Record<string, unknown>> = [];

  for (const [agentId, model] of modelsByAgent.entries()) {
    const spawnable = Array.from(spawnableByAgent.get(agentId) || []).sort();
    definitions.push(
      createAgentDefinition({
        agentId,
        modelId: model.upstream_model_id,
        displayName: `Freebuff ${model.upstream_model_id}`,
        spawnableAgents: spawnable,
      })
    );
  }

  definitions.push(
    createAgentDefinition({
      agentId: CONTEXT_PRUNER_AGENT_ID,
      modelId: DEFAULT_FREEBUFF_MODEL_ID,
      displayName: "Context Pruner",
      spawnableAgents: [],
    })
  );

  return { agentDefinitions: definitions };
}

function createAgentDefinition(params: {
  agentId: string;
  modelId: string;
  displayName: string;
  spawnableAgents: string[];
}): Record<string, unknown> {
  return {
    id: params.agentId,
    publisher: "codebuff",
    model: params.modelId,
    displayName: params.displayName,
    spawnerPrompt: "Freebuff OpenAI-compatible orchestrator",
    inputSchema: {
      prompt: {
        type: "string",
        description: "A coding task to complete",
      },
      params: {
        type: "object",
        properties: {},
        required: [],
      },
    },
    outputMode: "last_message",
    includeMessageHistory: true,
    toolNames: params.spawnableAgents.length > 0 ? ["spawn_agents"] : [],
    spawnableAgents: params.spawnableAgents,
    systemPrompt: "Act as a helpful coding assistant.",
  };
}
