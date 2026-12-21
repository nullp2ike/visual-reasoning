import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { visualAI } from "../../src/core/client.js";
import { VisualAIConfigError, VisualAIResponseParseError } from "../../src/errors.js";

const mockAnthropicCreate = vi.fn();
const mockOpenAICreate = vi.fn();
const mockGoogleGenerate = vi.fn();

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

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    constructor(_opts: Record<string, unknown>) {}
    models = { generateContent: mockGoogleGenerate };
  },
}));

interface RawMatch {
  label: string;
  x: number;
  y: number;
}

function locateResponse(matches: RawMatch[], reasoning = "Found it."): string {
  return JSON.stringify({ reasoning, matches });
}

function anthropicReplies(text: string): void {
  mockAnthropicCreate.mockResolvedValueOnce({
    content: [{ type: "text", text }],
    usage: { input_tokens: 1200, output_tokens: 40 },
  });
}

/** A phone-shaped screenshot, taller than the 1568 px cap so it is resized to 706x1568. */
async function phoneScreenshot(): Promise<Buffer> {
  return sharp({ create: { width: 1080, height: 2400, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
}

function sentPrompt(): string {
  return JSON.stringify(mockAnthropicCreate.mock.calls[0]?.[0]);
}

describe("locate()", () => {
  const ai = visualAI({ model: "claude-haiku-4-5", apiKey: "test" });

  beforeEach(() => {
    mockAnthropicCreate.mockReset();
    mockOpenAICreate.mockReset();
    mockGoogleGenerate.mockReset();
  });

  it("returns click points in pixels of the image that was passed in", async () => {
    anthropicReplies(locateResponse([{ label: "Order now button", x: 500, y: 500 }]));

    const result = await ai.locate(await phoneScreenshot(), 'The "Order now" button');

    expect(result.matches).toEqual([
      { label: "Order now button", point: { x: 540, y: 1200 }, normalized: { x: 0.5, y: 0.5 } },
    ]);
    expect(result.imageSize).toEqual({ width: 1080, height: 2400 });
    expect(result.reasoning).toBe("Found it.");
    expect(result.usage?.inputTokens).toBe(1200);
    expect(result.usage?.outputTokens).toBe(40);
    expect(result.usage?.durationSeconds).toBeTypeOf("number");
  });

  it("returns every candidate in the model's order", async () => {
    anthropicReplies(
      locateResponse([
        { label: "See all (Fastest near you)", x: 908, y: 381 },
        { label: "See all (Popular right now)", x: 908, y: 571 },
      ]),
    );

    const result = await ai.locate(await phoneScreenshot(), 'The "See all" link');

    expect(result.matches.map((m) => m.label)).toEqual([
      "See all (Fastest near you)",
      "See all (Popular right now)",
    ]);
    expect(result.matches[1]?.point).toEqual({ x: 981, y: 1370 });
  });

  it("returns an empty list, not an error, when nothing matches", async () => {
    anthropicReplies(locateResponse([], "There is no shopping cart icon on this screen."));

    const result = await ai.locate(await phoneScreenshot(), "The shopping cart icon");

    expect(result.matches).toEqual([]);
    expect(result.reasoning).toContain("no shopping cart");
  });

  it("sends the description, the 0-1000 convention and the default cap", async () => {
    anthropicReplies(locateResponse([]));

    await ai.locate(await phoneScreenshot(), "The notification bell icon");

    const prompt = sentPrompt();
    expect(prompt).toContain("The notification bell icon");
    expect(prompt).toContain("0 to 1000");
    expect(prompt).toContain("up to 5");
  });

  it("asks for pixels of the resized image and maps the answer back", async () => {
    anthropicReplies(locateResponse([{ label: "Tab", x: 353, y: 784 }]));

    const result = await ai.locate(await phoneScreenshot(), "The Home tab", {
      coordinates: "pixels",
    });

    expect(sentPrompt()).toContain("706 pixels wide and 1568 pixels tall");
    expect(result.matches[0]?.point).toEqual({ x: 540, y: 1200 });
  });

  it("caps the candidates at maxMatches and says so in the prompt", async () => {
    anthropicReplies(
      locateResponse([
        { label: "a", x: 100, y: 100 },
        { label: "b", x: 200, y: 200 },
        { label: "c", x: 300, y: 300 },
      ]),
    );

    const result = await ai.locate(await phoneScreenshot(), "A filter chip", { maxMatches: 2 });

    expect(sentPrompt()).toContain("up to 2");
    expect(result.matches.map((m) => m.label)).toEqual(["a", "b"]);
  });

  it("passes instructions to the prompt", async () => {
    anthropicReplies(locateResponse([]));

    await ai.locate(await phoneScreenshot(), "The search field", {
      instructions: ["Ignore the bottom navigation bar"],
    });

    expect(sentPrompt()).toContain("Ignore the bottom navigation bar");
  });

  it("rejects an empty description before any provider call", async () => {
    await expect(ai.locate(await phoneScreenshot(), "   ")).rejects.toThrow(VisualAIConfigError);
    expect(mockAnthropicCreate).not.toHaveBeenCalled();
  });

  it("rejects a maxMatches that is not a positive whole number", async () => {
    const image = await phoneScreenshot();
    for (const maxMatches of [0, -1, 1.5, Number.NaN]) {
      await expect(ai.locate(image, "The search field", { maxMatches })).rejects.toThrow(
        /maxMatches must be a positive integer/,
      );
    }
    expect(mockAnthropicCreate).not.toHaveBeenCalled();
  });

  it("rejects an unknown coordinates value before any provider call", async () => {
    await expect(
      ai.locate(await phoneScreenshot(), "The search field", { coordinates: "percent" as never }),
    ).rejects.toThrow(VisualAIConfigError);
    expect(mockAnthropicCreate).not.toHaveBeenCalled();
  });

  it("throws a parse error when a point falls outside the image", async () => {
    anthropicReplies(locateResponse([{ label: "a", x: 1403, y: 500 }]));

    await expect(ai.locate(await phoneScreenshot(), "The search field")).rejects.toThrow(
      VisualAIResponseParseError,
    );
  });

  it("throws a parse error when the response has no matches array", async () => {
    anthropicReplies(JSON.stringify({ reasoning: "hm" }));

    await expect(ai.locate(await phoneScreenshot(), "The search field")).rejects.toThrow(
      VisualAIResponseParseError,
    );
  });

  it("requests a strict schema with reasoning before matches", async () => {
    mockOpenAICreate.mockResolvedValueOnce({
      output_text: locateResponse([]),
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    const openai = visualAI({ model: "gpt-5-mini", apiKey: "test" });

    await openai.locate(await phoneScreenshot(), "The search field");

    const params = mockOpenAICreate.mock.calls[0]?.[0] as {
      text: {
        format: {
          schema: {
            properties: {
              matches: { items: { properties: Record<string, unknown>; required: string[] } };
            };
            required: string[];
          };
        };
      };
    };
    const { schema } = params.text.format;
    expect(Object.keys(schema.properties)).toEqual(["reasoning", "matches"]);
    expect(schema.required).toEqual(["reasoning", "matches"]);
    expect(Object.keys(schema.properties.matches.items.properties)).toEqual(["label", "x", "y"]);
    expect(schema.properties.matches.items.required).toEqual(["label", "x", "y"]);
  });
});
