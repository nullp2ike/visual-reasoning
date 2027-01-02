import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { visualAI } from "../../src/core/client.js";
import { VisualAIConfigError, VisualAIResponseParseError } from "../../src/errors.js";

const mockAnthropicCreate = vi.fn();
const mockOpenAICreate = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    constructor(_opts: Record<string, unknown>) {}
    messages = { create: mockAnthropicCreate };
  },
}));

vi.mock("openai", () => ({
  default: class MockOpenAI {
    constructor(_opts: Record<string, unknown>) {}
    responses = { create: mockOpenAICreate };
  },
}));

const ISSUE = {
  priority: "major",
  category: "content",
  description: "Delivery fee shows €NaN",
  suggestion: "Format the fee",
};

function reply(issues: unknown[]): string {
  return JSON.stringify({ summary: "One issue.", issues });
}

function anthropicReplies(issues: unknown[]): void {
  mockAnthropicCreate.mockResolvedValueOnce({
    content: [{ type: "text", text: reply(issues) }],
    usage: { input_tokens: 1200, output_tokens: 40 },
  });
}

/** Taller than the 1568 px cap, so it is resized to 706x1568 before sending. */
async function phoneScreenshot(): Promise<Buffer> {
  return sharp({ create: { width: 1080, height: 2400, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
}

function sentRequest(): string {
  return JSON.stringify(mockAnthropicCreate.mock.calls[0]?.[0]);
}

describe("ask() with boxes", () => {
  const ai = visualAI({ model: "claude-haiku-5-5", apiKey: "test" });

  beforeEach(() => {
    mockAnthropicCreate.mockReset();
    mockOpenAICreate.mockReset();
  });

  it("returns each issue's boxes in pixels of the image that was passed in", async () => {
    anthropicReplies([
      { ...ISSUE, boxes: [{ left: 100, top: 250, right: 600, bottom: 500 }] },
      { ...ISSUE, description: "Page feels slow", boxes: [] },
    ]);

    const result = await ai.ask(await phoneScreenshot(), "What is broken?", { boxes: true });

    expect(result.issues).toEqual([
      {
        ...ISSUE,
        boxes: [
          {
            x: 108,
            y: 600,
            width: 540,
            height: 600,
            normalized: { x: 0.1, y: 0.25, width: 0.5, height: 0.25 },
          },
        ],
      },
      { ...ISSUE, description: "Page feels slow", boxes: [] },
    ]);
    expect(result.summary).toBe("One issue.");
    expect(result.usage?.inputTokens).toBe(1200);
  });

  it("asks for boxes, with the user's request and instructions", async () => {
    anthropicReplies([]);

    await ai.ask(await phoneScreenshot(), "What is broken?", {
      boxes: true,
      instructions: ["Ignore the status bar"],
    });

    const request = sentRequest();
    expect(request).toContain("What is broken?");
    expect(request).toContain("Ignore the status bar");
    expect(request).toContain("boxes");
    expect(request).toContain("0 to 1000");
  });

  it("can ask for pixels of the resized image", async () => {
    anthropicReplies([{ ...ISSUE, boxes: [{ left: 0, top: 784, right: 353, bottom: 1568 }] }]);

    const result = await ai.ask(await phoneScreenshot(), "What is broken?", {
      boxes: { coordinates: "pixels" },
    });

    expect(sentRequest()).toContain("706 pixels wide and 1568 pixels tall");
    expect(result.issues[0]?.boxes?.[0]).toMatchObject({ x: 0, y: 1200, width: 540, height: 1200 });
  });

  it.each([undefined, { boxes: false }])(
    "leaves the prompt and result alone without the option: %j",
    async (options) => {
      anthropicReplies([ISSUE]);

      const result = await ai.ask(await phoneScreenshot(), "What is broken?", options);

      expect(sentRequest()).not.toContain("boxes");
      expect(result.issues).toEqual([ISSUE]);
    },
  );

  it("requires boxes from a strict-schema provider only when asked for", async () => {
    const openai = visualAI({ model: "gpt-5-mini", apiKey: "test" });
    const usage = { input_tokens: 1, output_tokens: 1 };
    mockOpenAICreate.mockResolvedValueOnce({ output_text: reply([]), usage });
    mockOpenAICreate.mockResolvedValueOnce({ output_text: reply([]), usage });
    const image = await phoneScreenshot();

    await openai.ask(image, "What is broken?");
    await openai.ask(image, "What is broken?", { boxes: true });

    expect(JSON.stringify(mockOpenAICreate.mock.calls[0]?.[0])).not.toContain("boxes");
    const { text } = mockOpenAICreate.mock.calls[1]?.[0] as { text: unknown };
    expect(JSON.stringify(text)).toContain(
      '"required":["priority","category","description","suggestion","boxes"]',
    );
  });

  it("rejects a box outside the image instead of clamping it", async () => {
    anthropicReplies([{ ...ISSUE, boxes: [{ left: 0, top: 0, right: 1080, bottom: 10 }] }]);

    await expect(
      ai.ask(await phoneScreenshot(), "What is broken?", { boxes: true }),
    ).rejects.toThrow(VisualAIResponseParseError);
  });

  it("rejects video and frame inputs before calling the provider", async () => {
    const frames = { frames: [await phoneScreenshot()] };

    await expect(ai.ask(frames, "What is broken?", { boxes: true })).rejects.toThrow(
      VisualAIConfigError,
    );
    await expect(
      ai.ask("./tests/fixtures/small.mp4", "What is broken?", { boxes: true }),
    ).rejects.toThrow(VisualAIConfigError);
    expect(mockAnthropicCreate).not.toHaveBeenCalled();
  });
});
