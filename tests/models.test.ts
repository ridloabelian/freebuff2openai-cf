import { describe, expect, it } from "vitest";
import {
  buildAgentValidationPayload,
  buildOpenAIModelsResponse,
  DEFAULT_FREEBUFF_MODEL_ID,
  formatOpenAIModelObject,
  FREEBUFF_MODELS,
  resolveFreebuffModel,
} from "../src/freebuff/models";

describe("Freebuff model registry & resolution", () => {
  it("resolves default model when input is empty or undefined", () => {
    expect(resolveFreebuffModel(undefined).id).toBe(DEFAULT_FREEBUFF_MODEL_ID);
    expect(resolveFreebuffModel("").id).toBe(DEFAULT_FREEBUFF_MODEL_ID);
    expect(resolveFreebuffModel(null, "openai/gpt-6-luna").id).toBe(
      "openai/gpt-6-luna"
    );
  });

  it("resolves active root models and Cloudflare AI Gateway custom prefixes", () => {
    expect(
      resolveFreebuffModel("custom-freebuff/deepseek/deepseek-v4-flash").id
    ).toBe("deepseek/deepseek-v4-flash");
    expect(resolveFreebuffModel("freebuff/openai/gpt-6-luna").id).toBe(
      "openai/gpt-6-luna"
    );
    expect(resolveFreebuffModel("solar-pro4").id).toBe("upstage/solar-pro4");
    expect(resolveFreebuffModel("upstage/solar-mini4").agent_id).toBe(
      "base2-free-solar-mini4"
    );
    expect(resolveFreebuffModel("openai/gpt-6.1-terra").agent_id).toBe(
      "base2-free-gpt-6-1-terra"
    );
  });

  it("resolves legacy aliases to active Freebuff models", () => {
    expect(resolveFreebuffModel("deepseek/deepseek-v4.1-flash").id).toBe(
      "deepseek/deepseek-v4-flash"
    );
    expect(resolveFreebuffModel("openai/gpt-5.6-luna")).toMatchObject({
      id: "openai/gpt-6-luna",
      agent_id: "base2-free-luna-6",
    });
    expect(resolveFreebuffModel("anthropic/claude-fable-5")).toMatchObject({
      id: "anthropic/claude-fable-5.1",
      agent_id: "base2-free-fable",
    });
    expect(
      resolveFreebuffModel("meta/muse-spark-1.2-contributor")
    ).toMatchObject({
      id: "meta/muse-spark-1.3-contributor",
      agent_id: "base2-free-muse-spark-1-3",
    });
    expect(
      resolveFreebuffModel("google/gemini-3.1-flash-lite-preview")
    ).toMatchObject({
      id: "google/gemini-3.1-flash-lite",
      agent_id: "file-lister",
    });
  });

  it("routes all Gemini child-agent models under active base2-free-deepseek-flash", () => {
    const geminiModels = FREEBUFF_MODELS.filter(
      (m) => m.parent_agent_id !== null
    );
    expect(geminiModels.length).toBe(4);
    for (const model of geminiModels) {
      expect(model.parent_agent_id).toBe("base2-free-deepseek-flash");
      expect(model.session_model_id).toBe("deepseek/deepseek-v4-flash");
    }

    const geminiPro = resolveFreebuffModel("google/gemini-3.1-pro-preview");
    expect(geminiPro.agent_id).toBe("thinker-with-files-gemini");
    expect(geminiPro.parent_agent_id).toBe("base2-free-deepseek-flash");
  });

  it("throws on unsupported model names", () => {
    expect(() => resolveFreebuffModel("nonexistent/model-99")).toThrow(
      /Unsupported Freebuff model/
    );
  });

  it("formats single model and full /v1/models list consistently", () => {
    const def = resolveFreebuffModel("deepseek/deepseek-v4-flash");
    const entitled = new Set(["openai/gpt-6-luna"]);
    const single = formatOpenAIModelObject(def, entitled);
    expect(single).toMatchObject({
      id: "deepseek/deepseek-v4-flash",
      object: "model",
      agent_id: "base2-free-deepseek-flash",
      upstream_entitled: true,
    });

    const list = buildOpenAIModelsResponse(entitled);
    expect(list.object).toBe("list");
    expect(list.data).toHaveLength(FREEBUFF_MODELS.length);
  });

  it("builds agent validation payload with all root, child, and pruner agents", () => {
    const payload = buildAgentValidationPayload();
    const byId = new Map(
      payload.agentDefinitions.map((d) => [String(d.id), d])
    );

    expect(byId.has("context-pruner")).toBe(true);
    const flashDef = byId.get("base2-free-deepseek-flash");
    expect(flashDef).toBeDefined();
    expect(flashDef!.spawnableAgents).toEqual(
      expect.arrayContaining([
        "context-pruner",
        "file-picker",
        "file-lister",
        "file-picker-max",
        "thinker-with-files-gemini",
      ])
    );
  });
});
