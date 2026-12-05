import { describe, expect, it, vi } from "vitest";
import {
  BUFFY_SYSTEM_PROMPT,
  BUFFY_SYSTEM_PROMPT_OPENING,
  collectUnaryCompletionFromSse,
  createOpenAISseTransformStream,
  normalizeOpenAIMessages,
  sanitizeStreamChunk,
} from "../src/converters/openai";

function streamFromStrings(parts: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(encoder.encode(part));
      }
      controller.close();
    },
  });
}

describe("OpenAI message normalization & SSE conversion", () => {
  it("injects Buffy prompt once at index 0 and maps developer role", () => {
    const out = normalizeOpenAIMessages([
      { role: "developer", content: "Be concise." },
      { role: "system", content: "Second system note." },
      { role: "user", content: "Hello" },
    ]);

    expect(out).toHaveLength(3);
    expect(out[0].role).toBe("system");
    expect(String(out[0].content)).toContain(BUFFY_SYSTEM_PROMPT_OPENING);
    expect(String(out[0].content)).toContain("Be concise.");
    // Second system message must NOT have Buffy prompt prepended again
    expect(out[1].content).toBe("Second system note.");
    expect(out[2].cache_control).toEqual({ type: "ephemeral" });
  });

  it("prepends leading Buffy system message when first message is user", () => {
    const out = normalizeOpenAIMessages([
      { role: "user", content: "Hi" },
      { role: "system", content: "Late instruction" },
    ]);

    expect(out).toHaveLength(3);
    expect(out[0].role).toBe("system");
    expect(out[0].content).toBe(BUFFY_SYSTEM_PROMPT);
    expect(out[2].content).toBe("Late instruction");
  });

  it("normalizes delta.reasoning to delta.reasoning_content and passes error chunks", () => {
    const reasoningChunk = sanitizeStreamChunk(
      {
        id: "msg-1",
        choices: [
          {
            index: 0,
            delta: { reasoning: "thinking step", content: null },
            finish_reason: null,
          },
        ],
      },
      "deepseek/deepseek-v4-flash"
    );

    expect(reasoningChunk).not.toBeNull();
    const delta = (
      reasoningChunk!.choices as Array<{ delta: Record<string, unknown> }>
    )[0].delta;
    expect(delta.reasoning_content).toBe("thinking step");
    expect(delta.reasoning).toBeUndefined();
    expect(delta.content).toBeUndefined();

    const errorChunk = sanitizeStreamChunk(
      {
        choices: [],
        error: { message: "Upstream overloaded", code: "overloaded" },
      },
      "deepseek/deepseek-v4-flash"
    );
    expect(errorChunk).toEqual({
      error: { message: "Upstream overloaded", code: "overloaded" },
    });
  });

  it("streams SSE chunks cleanly and calls onFinalize once", async () => {
    const upstream = streamFromStrings([
      'data: {"id":"msg_1","choices":[{"index":0,"delta":{"content":"Hel"}}]}\n\n',
      'data: {"id":"msg_1","choices":[{"index":0,"delta":{"content":"lo"},"finish_reason":"stop"}]}\n\n',
      "data: [DONE]\n\n",
    ]);

    const onFinalize = vi.fn();
    const transformed = createOpenAISseTransformStream(
      upstream,
      "deepseek/deepseek-v4-flash",
      onFinalize
    );

    const text = await new Response(transformed).text();
    expect(text).toContain('"content":"Hel"');
    expect(text).toContain('"content":"lo"');
    expect(text).toContain("data: [DONE]");
    expect(onFinalize).toHaveBeenCalledTimes(1);
    expect(onFinalize).toHaveBeenCalledWith("msg_1");
  });

  it("cancels upstream reader and calls onFinalize once on early stream cancel", async () => {
    const cancelSpy = vi.fn();
    const encoder = new TextEncoder();
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"id":"msg_early","choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\n'
          )
        );
      },
      cancel: cancelSpy,
    });

    const onFinalize = vi.fn();
    const transformed = createOpenAISseTransformStream(
      upstream,
      "deepseek/deepseek-v4-flash",
      onFinalize
    );

    const reader = transformed.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);

    await reader.cancel("client aborted");
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(onFinalize).toHaveBeenCalledTimes(1);
    expect(onFinalize).toHaveBeenCalledWith("msg_early");
  });

  it("accumulates tool_calls with content: null in unary mode and closes reader on [DONE]", async () => {
    const cancelSpy = vi.fn();
    const encoder = new TextEncoder();
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            [
              'data: {"id":"msg_tc","choices":[{"index":0,"delta":{"reasoning":"checking","tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_file","arguments":"{\\"path\\":"}}]}}]}',
              'data: {"id":"msg_tc","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"a.ts\\"}"}}]},"finish_reason":"tool_calls"}]}',
              "data: [DONE]",
              "",
            ].join("\n")
          )
        );
      },
      cancel: cancelSpy,
    });

    const result = await collectUnaryCompletionFromSse(
      upstream,
      "deepseek/deepseek-v4-flash"
    );

    expect(result.messageId).toBe("msg_tc");
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    const choice = (
      result.response.choices as Array<{
        message: Record<string, unknown>;
        finish_reason: string;
      }>
    )[0];
    expect(choice.finish_reason).toBe("tool_calls");
    expect(choice.message.content).toBeNull();
    expect(choice.message.reasoning_content).toBe("checking");
    expect(choice.message.tool_calls).toEqual([
      {
        id: "call_1",
        type: "function",
        function: {
          name: "read_file",
          arguments: '{"path":"a.ts"}',
        },
      },
    ]);
  });

  it("handles raw non-SSE JSON completions and error JSON responses", async () => {
    const okJsonStream = streamFromStrings([
      JSON.stringify({
        id: "chatcmpl_raw",
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Raw reply" },
            finish_reason: "stop",
          },
        ],
      }),
    ]);

    const okResult = await collectUnaryCompletionFromSse(
      okJsonStream,
      "deepseek/deepseek-v4-flash"
    );
    expect(okResult.messageId).toBe("chatcmpl_raw");
    expect(
      (
        okResult.response.choices as Array<{
          message: { content: string };
        }>
      )[0].message.content
    ).toBe("Raw reply");

    const errorJsonStream = streamFromStrings([
      JSON.stringify({ error: { message: "Provider crashed" } }),
    ]);

    await expect(
      collectUnaryCompletionFromSse(errorJsonStream, "deepseek/deepseek-v4-flash")
    ).rejects.toThrow(/Provider crashed/);
  });
});
