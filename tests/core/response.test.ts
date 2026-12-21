import { describe, it, expect } from "vitest";
import { zodToJsonSchema } from "zod-to-json-schema";
import {
  AskFramesResponseSchema,
  AskImageResponseSchema,
  AskNativeVideoResponseSchema,
  CheckImageResponseSchema,
  CheckResponseSchema,
  CheckVideoResponseSchema,
  LocateResponseSchema,
  parseAskResponse,
  parseCheckResponse,
  parseCompareResponse,
  parseLocateResponse,
  stripControlCharacters,
} from "../../src/core/response.js";
import { VisualAIResponseParseError } from "../../src/errors.js";

describe("parseCheckResponse", () => {
  it("parses valid check result", () => {
    const json = JSON.stringify({
      pass: true,
      reasoning: "All checks passed",
      issues: [],
      statements: [{ statement: "Button visible", pass: true, reasoning: "Found it" }],
    });

    const result = parseCheckResponse(json);
    expect(result.pass).toBe(true);
    expect(result.reasoning).toBe("1 of 1 checks passed. All checks passed");
    expect(result.statements).toHaveLength(1);
    expect(result.issues).toHaveLength(0);
  });

  it("parses check result with confidence field", () => {
    const json = JSON.stringify({
      pass: true,
      reasoning: "All checks passed",
      issues: [],
      statements: [
        {
          statement: "Button visible",
          pass: true,
          reasoning: "Found it",
          confidence: "high",
        },
      ],
    });

    const result = parseCheckResponse(json);
    expect(result.statements[0]!.confidence).toBe("high");
  });

  it("parses check result without confidence field", () => {
    const json = JSON.stringify({
      pass: true,
      reasoning: "All checks passed",
      issues: [],
      statements: [{ statement: "Button visible", pass: true, reasoning: "Found it" }],
    });

    const result = parseCheckResponse(json);
    expect(result.statements[0]!.confidence).toBeUndefined();
  });

  it("parses check result with issues", () => {
    const json = JSON.stringify({
      pass: false,
      reasoning: "1 check failed",
      issues: [
        {
          priority: "major",
          category: "missing-element",
          description: "Button not found",
          suggestion: "Add button",
        },
      ],
      statements: [{ statement: "Button visible", pass: false, reasoning: "Not found" }],
    });

    const result = parseCheckResponse(json);
    expect(result.pass).toBe(false);
    expect(result.reasoning).toBe("0 of 1 checks passed. 1 check failed");
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]!.priority).toBe("major");
  });

  it("throws on invalid JSON", () => {
    expect(() => parseCheckResponse("not json")).toThrow(VisualAIResponseParseError);
  });

  it("throws on missing required fields", () => {
    expect(() => parseCheckResponse(JSON.stringify({ pass: true }))).toThrow(
      VisualAIResponseParseError,
    );
  });

  it("includes raw response in error", () => {
    try {
      parseCheckResponse("bad json");
    } catch (err) {
      expect(err).toBeInstanceOf(VisualAIResponseParseError);
      expect((err as VisualAIResponseParseError).rawResponse).toBe("bad json");
    }
  });

  it("strips unknown fields", () => {
    const json = JSON.stringify({
      pass: true,
      reasoning: "ok",
      issues: [],
      statements: [],
      extraField: "should be ignored",
    });

    const result = parseCheckResponse(json);
    expect(result).not.toHaveProperty("extraField");
  });

  describe("result consistency enforcement", () => {
    it("overrides pass to false when any statement fails", () => {
      const raw = JSON.stringify({
        pass: true,
        reasoning: "All checks passed",
        issues: [],
        statements: [
          { statement: "Header visible", pass: true, reasoning: "Visible", confidence: "high" },
          { statement: "Button visible", pass: false, reasoning: "Not found", confidence: "high" },
        ],
      });
      const result = parseCheckResponse(raw);
      expect(result.pass).toBe(false);
      expect(result.reasoning).toMatch(/^1 of 2 checks passed/);
    });

    it("overrides pass to true when all statements pass", () => {
      const raw = JSON.stringify({
        pass: false,
        reasoning: "1 of 2 checks failed",
        issues: [],
        statements: [
          { statement: "Header visible", pass: true, reasoning: "Visible", confidence: "high" },
          { statement: "Button visible", pass: true, reasoning: "Visible", confidence: "high" },
        ],
      });
      const result = parseCheckResponse(raw);
      expect(result.pass).toBe(true);
      expect(result.reasoning).toMatch(/^2 of 2 checks passed/);
    });

    it("adds count prefix even when model pass is consistent", () => {
      const raw = JSON.stringify({
        pass: true,
        reasoning: "Everything looks good",
        issues: [],
        statements: [
          { statement: "Header visible", pass: true, reasoning: "Visible", confidence: "high" },
        ],
      });
      const result = parseCheckResponse(raw);
      expect(result.pass).toBe(true);
      expect(result.reasoning).toMatch(/^1 of 1 checks passed/);
      expect(result.reasoning).toContain("Everything looks good");
    });

    it("preserves model reasoning after count prefix", () => {
      const raw = JSON.stringify({
        pass: false,
        reasoning: "The submit button is hidden behind a modal overlay",
        issues: [
          {
            priority: "major",
            category: "missing-element",
            description: "Button hidden",
            suggestion: "Fix z-index",
          },
        ],
        statements: [
          { statement: "Header visible", pass: true, reasoning: "Visible", confidence: "high" },
          {
            statement: "Button visible",
            pass: false,
            reasoning: "Hidden by modal",
            confidence: "high",
          },
          { statement: "Footer visible", pass: true, reasoning: "Visible", confidence: "high" },
        ],
      });
      const result = parseCheckResponse(raw);
      expect(result.pass).toBe(false);
      expect(result.reasoning).toBe(
        "2 of 3 checks passed. The submit button is hidden behind a modal overlay",
      );
    });

    it("preserves model pass when statements array is empty", () => {
      const raw = JSON.stringify({
        pass: false,
        reasoning: "Could not evaluate",
        issues: [],
        statements: [],
      });
      const result = parseCheckResponse(raw);
      expect(result.pass).toBe(false);
      expect(result.reasoning).toBe("Could not evaluate");
    });

    it("handles all statements failing", () => {
      const raw = JSON.stringify({
        pass: false,
        reasoning: "Nothing passed",
        issues: [],
        statements: [
          { statement: "A", pass: false, reasoning: "Failed", confidence: "high" },
          { statement: "B", pass: false, reasoning: "Failed", confidence: "high" },
        ],
      });
      const result = parseCheckResponse(raw);
      expect(result.pass).toBe(false);
      expect(result.reasoning).toMatch(/^0 of 2 checks passed/);
    });
  });
});

describe("control characters in model output", () => {
  const withEscapedControls = JSON.stringify({
    pass: true,
    reasoning: "ok",
    issues: [],
    statements: [
      {
        // How Muse Spark via OpenRouter returns "−20%" and "Poké".
        statement: 'The element "A badge reading \u000220%" on the "Pok\u0000e9" card',
        pass: true,
        reasoning: "seen\u0007",
      },
    ],
  });

  it("strips escaped control characters from every string field", () => {
    const result = parseCheckResponse(withEscapedControls);
    expect(result.statements[0]?.statement).toBe(
      'The element "A badge reading 20%" on the "Poke9" card',
    );
    expect(result.statements[0]?.reasoning).toBe("seen");
  });

  it("recovers a response with raw control characters inside a string", () => {
    // Kimi via OpenRouter: a literal U+0001 inside a string is invalid JSON.
    const raw = '{"pass":true,"reasoning":"a\u0001b","issues":[],"statements":[]}'.replace(
      "\\u0001",
      "\u0001",
    );
    expect(raw).toContain("\u0001");
    const result = parseCheckResponse(raw);
    // The retry turns the raw byte into a space, so the text stays readable.
    expect(result.reasoning).toBe("a b");
  });

  it("keeps tabs and newlines, which arrive through legitimate escapes", () => {
    const raw = JSON.stringify({
      pass: true,
      reasoning: "line one\nline two\tindented",
      issues: [],
      statements: [],
    });
    expect(parseCheckResponse(raw).reasoning).toBe("line one\nline two\tindented");
  });

  it("sanitises nested issue fields too", () => {
    const raw = JSON.stringify({
      pass: false,
      reasoning: "r",
      issues: [
        {
          priority: "minor",
          category: "content",
          description: "bad\u001ftext",
          suggestion: "fix\u007fit",
        },
      ],
      statements: [{ statement: "s", pass: false, reasoning: "r" }],
    });
    const result = parseCheckResponse(raw);
    expect(result.issues[0]?.description).toBe("badtext");
    expect(result.issues[0]?.suggestion).toBe("fixit");
  });

  it("still throws on a response that is malformed beyond control characters", () => {
    expect(() => parseCheckResponse('{"pass": true, "reasoning": ')).toThrow(
      VisualAIResponseParseError,
    );
  });
});

describe("stripControlCharacters", () => {
  it("leaves non-string values untouched", () => {
    expect(stripControlCharacters(42)).toBe(42);
    expect(stripControlCharacters(null)).toBeNull();
    expect(stripControlCharacters(true)).toBe(true);
  });

  it("walks arrays and objects", () => {
    expect(stripControlCharacters({ a: ["x\u0000y", { b: "z\u0001" }], n: 1 })).toEqual({
      a: ["xy", { b: "z" }],
      n: 1,
    });
  });
});

describe("parseAskResponse", () => {
  it("parses valid query result", () => {
    const json = JSON.stringify({
      summary: "Found 1 issue",
      issues: [
        {
          priority: "critical",
          category: "accessibility",
          description: "Low contrast",
          suggestion: "Fix contrast",
        },
      ],
    });

    const result = parseAskResponse(json);
    expect(result.summary).toBe("Found 1 issue");
    expect(result.issues).toHaveLength(1);
  });

  it("parses query result with empty issues", () => {
    const json = JSON.stringify({
      summary: "No issues found",
      issues: [],
    });

    const result = parseAskResponse(json);
    expect(result.summary).toBe("No issues found");
    expect(result.issues).toHaveLength(0);
  });

  it("normalizes a null frameReferences to undefined", () => {
    // OpenAI's strict structured-output mode requires every schema field to be
    // present, so image (non-video) responses come back with `frameReferences: null`
    // rather than omitting the key.
    const json = JSON.stringify({
      summary: "No issues found",
      issues: [],
      frameReferences: null,
    });

    const result = parseAskResponse(json);
    expect(result.frameReferences).toBeUndefined();
  });

  it("normalizes a null timestampReferences to undefined and keeps a real one", () => {
    const nulled = parseAskResponse(
      JSON.stringify({ summary: "ok", issues: [], timestampReferences: null }),
    );
    expect(nulled.timestampReferences).toBeUndefined();

    const present = parseAskResponse(
      JSON.stringify({ summary: "ok", issues: [], timestampReferences: [3.25, 12] }),
    );
    expect(present.timestampReferences).toEqual([3.25, 12]);
  });

  it("throws on invalid JSON", () => {
    expect(() => parseAskResponse("{invalid")).toThrow(VisualAIResponseParseError);
  });

  it("throws on missing summary", () => {
    expect(() => parseAskResponse(JSON.stringify({ issues: [] }))).toThrow(
      VisualAIResponseParseError,
    );
  });
});

describe("ask() response schemas per media kind", () => {
  // A strict schema must never require a field its prompt does not mention:
  // gpt-6.1-sol and gpt-6-astra looped in whitespace until max_output_tokens
  // when the image schema required the video-only frameReferences.
  it("image schema has neither reference field", () => {
    expect(Object.keys(AskImageResponseSchema.shape).sort()).toEqual(["issues", "summary"]);
  });

  it("sampled-frames schema has frameReferences only", () => {
    expect(Object.keys(AskFramesResponseSchema.shape).sort()).toEqual([
      "frameReferences",
      "issues",
      "summary",
    ]);
  });

  it("native video schema has timestampReferences only", () => {
    expect(Object.keys(AskNativeVideoResponseSchema.shape).sort()).toEqual([
      "issues",
      "summary",
      "timestampReferences",
    ]);
  });
});

describe("check() response schemas per media kind", () => {
  // Same rule as ask(): nemotron-3.5-super-vl and minimax-m3.1-flash looped in
  // whitespace when the image check schema required the video-only
  // timestampSeconds on every statement.
  it("image schema statements have no timestampSeconds", () => {
    expect(Object.keys(CheckImageResponseSchema.shape.statements.element.shape).sort()).toEqual([
      "confidence",
      "pass",
      "reasoning",
      "statement",
    ]);
  });

  it("video schema statements keep timestampSeconds", () => {
    expect(Object.keys(CheckResponseSchema.shape.statements.element.shape)).toContain(
      "timestampSeconds",
    );
    expect(Object.keys(CheckVideoResponseSchema.shape.statements.element.shape)).toContain(
      "timestampSeconds",
    );
  });

  // A strict structured-output provider writes keys in the schema's order, so
  // the schema has to name the order the check prompt asks for: the statements
  // first and the overall verdict last. Verdict-first made claude-opus-5-5 pass
  // false statements to stay consistent with a `"pass": true` already written.
  it.each([
    ["image", CheckImageResponseSchema],
    ["video", CheckVideoResponseSchema],
  ])("%s request schema puts the statements first and the verdict last", (_label, schema) => {
    const order = ["statements", "issues", "reasoning", "pass"];
    expect(Object.keys(schema.shape)).toEqual(order);
    const json = zodToJsonSchema(schema, { target: "openAi" }) as {
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(Object.keys(json.properties)).toEqual(order);
    expect([...json.required].sort()).toEqual([...order].sort());
  });

  it("leaves the key order of a parsed result as it was", () => {
    const result = parseCheckResponse(
      JSON.stringify({
        statements: [{ statement: "s", pass: true, reasoning: "r", confidence: "high" }],
        issues: [],
        reasoning: "ok",
        pass: true,
      }),
    );
    expect(Object.keys(result)).toEqual(["pass", "reasoning", "issues", "statements"]);
  });
});

describe("parseCompareResponse", () => {
  it("parses valid compare result", () => {
    const json = JSON.stringify({
      pass: false,
      reasoning: "2 changes detected",
      changes: [
        { description: "Button removed", severity: "critical" },
        { description: "Color changed", severity: "minor" },
      ],
    });

    const result = parseCompareResponse(json);
    expect(result.pass).toBe(false);
    expect(result.changes).toHaveLength(2);
    expect(result.changes[0]!.severity).toBe("critical");
  });

  it("parses compare result with empty changes", () => {
    const json = JSON.stringify({
      pass: true,
      reasoning: "Images are identical",
      changes: [],
    });

    const result = parseCompareResponse(json);
    expect(result.pass).toBe(true);
    expect(result.changes).toHaveLength(0);
  });

  it("throws on invalid JSON", () => {
    expect(() => parseCompareResponse("not json")).toThrow(VisualAIResponseParseError);
  });

  it("throws on missing required fields", () => {
    expect(() => parseCompareResponse(JSON.stringify({ pass: true, reasoning: "ok" }))).toThrow(
      VisualAIResponseParseError,
    );
  });

  it("strips code fences from response", () => {
    const json = JSON.stringify({
      pass: true,
      reasoning: "No changes",
      changes: [],
    });
    const wrapped = "```json\n" + json + "\n```";

    const result = parseCompareResponse(wrapped);
    expect(result.pass).toBe(true);
  });
});

describe("near-valid JSON recovery", () => {
  const checkJson = JSON.stringify(
    {
      pass: false,
      reasoning: "Every statement holds.",
      issues: [],
      statements: [{ statement: "Toast visible", pass: true, reasoning: "Seen at 0.20s" }],
    },
    null,
    2,
  );
  const askJson = JSON.stringify({
    summary: "One issue",
    issues: [{ priority: "minor", category: "content", description: "Typo", suggestion: "Fix" }],
  });
  const compareJson = JSON.stringify({
    pass: true,
    reasoning: "No changes",
    changes: [],
  });
  const correction =
    '\n\nCorrection: since every statement passed, the overall "pass" value should be true. The JSON above mistakenly shows false.';

  describe("trailing prose after a complete object", () => {
    it("parses a check response followed by a correction note", () => {
      const result = parseCheckResponse(checkJson + correction);
      expect(result.pass).toBe(true);
      expect(result.reasoning).toBe("1 of 1 checks passed. Every statement holds.");
      expect(result.statements[0]?.reasoning).toBe("Seen at 0.20s");
    });

    it("parses an ask response followed by prose", () => {
      const result = parseAskResponse(askJson + correction);
      expect(result.summary).toBe("One issue");
      expect(result.issues).toHaveLength(1);
    });

    it("parses a compare response followed by prose", () => {
      const result = parseCompareResponse(compareJson + correction);
      expect(result.pass).toBe(true);
      expect(result.changes).toHaveLength(0);
    });

    it("parses an object preceded by prose", () => {
      const result = parseCompareResponse("Here is the result:\n" + compareJson);
      expect(result.reasoning).toBe("No changes");
    });

    it("is not fooled by braces and quotes inside string values", () => {
      const json = JSON.stringify({
        pass: true,
        reasoning: 'Text reads "} {" and a \\ backslash',
        changes: [],
      });
      const result = parseCompareResponse(json + "\n\nNote: the {braces} above are literal.");
      expect(result.reasoning).toBe('Text reads "} {" and a \\ backslash');
    });

    it("parses trailing prose inside code fences", () => {
      const result = parseCompareResponse("```json\n" + compareJson + correction + "\n```");
      expect(result.pass).toBe(true);
    });
  });

  describe("unescaped double quotes inside string values", () => {
    it("parses the observed check response", () => {
      const raw =
        '{"pass": true, "reasoning": "Toast shown.", "issues": [], "statements": [' +
        '{"statement": "A toast appears", "pass": true, "reasoning": "By 0.20s a green toast ' +
        'reading \'Added "Speckled mug" to your cart\' is visible near the top."}]}';
      const result = parseCheckResponse(raw);
      expect(result.statements[0]?.reasoning).toBe(
        "By 0.20s a green toast reading 'Added \"Speckled mug\" to your cart' is visible near the top.",
      );
    });

    it("parses an ask response with quoted on-screen text", () => {
      const raw =
        '{"summary": "The "Buy now" button is clipped", "issues": [{"priority": "major", ' +
        '"category": "layout", "description": "Label "Buy now" overflows", "suggestion": "Widen it"}]}';
      const result = parseAskResponse(raw);
      expect(result.summary).toBe('The "Buy now" button is clipped');
      expect(result.issues[0]?.description).toBe('Label "Buy now" overflows');
    });

    it("parses a compare response whose quote is followed by a comma mid-sentence", () => {
      const raw =
        '{"pass": false, "reasoning": "The heading changed from "Cart", then moved.", ' +
        '"changes": [{"description": "Heading "Cart" became "Basket"", "severity": "minor"}]}';
      const result = parseCompareResponse(raw);
      expect(result.reasoning).toBe('The heading changed from "Cart", then moved.');
      expect(result.changes[0]?.description).toBe('Heading "Cart" became "Basket"');
    });

    it("handles unescaped quotes and trailing prose together", () => {
      const raw = '{"pass": true, "reasoning": "Says "hi" here", "changes": []}' + correction;
      expect(parseCompareResponse(raw).reasoning).toBe('Says "hi" here');
    });

    it("refuses to guess when a quoted phrase looks like the start of the next key", () => {
      // `"Save", "Cancel"` is indistinguishable from a string ending followed by a
      // new key, so no repair is attempted and the call fails loudly.
      const raw = '{"pass": true, "reasoning": "Buttons "Save", "Cancel" and more", "changes": []}';
      expect(() => parseCompareResponse(raw)).toThrow(VisualAIResponseParseError);
    });
  });

  describe("still rejects genuinely malformed output", () => {
    const malformed = [
      "Sorry, I cannot evaluate this screenshot.",
      '{"pass": true, "reasoning": ',
      '{"pass": true, "reasoning": "unterminated} and then prose',
      '{"pass": true "reasoning": "missing comma", "changes": []}',
    ];

    for (const raw of malformed) {
      it(`throws with rawResponse for ${JSON.stringify(raw.slice(0, 30))}`, () => {
        for (const parse of [parseCheckResponse, parseAskResponse, parseCompareResponse]) {
          try {
            parse(raw);
            expect.unreachable("expected a parse error");
          } catch (error) {
            expect(error).toBeInstanceOf(VisualAIResponseParseError);
            expect((error as VisualAIResponseParseError).rawResponse).toBe(raw);
          }
        }
      });
    }
  });
});

describe("parseLocateResponse", () => {
  it("parses reasoning and raw matches", () => {
    const raw = JSON.stringify({
      reasoning: "Two links match.",
      matches: [
        { label: "See all (Fastest)", x: 908, y: 381 },
        { label: "See all (Popular)", x: 908, y: 571.5 },
      ],
    });
    expect(parseLocateResponse(raw)).toEqual({
      reasoning: "Two links match.",
      matches: [
        { label: "See all (Fastest)", x: 908, y: 381 },
        { label: "See all (Popular)", x: 908, y: 571.5 },
      ],
    });
  });

  it("accepts an empty matches array and a fenced response", () => {
    const raw = '```json\n{"reasoning":"Nothing fits.","matches":[]}\n```';
    expect(parseLocateResponse(raw).matches).toEqual([]);
  });

  it("rejects a response without matches, or with a match missing a coordinate", () => {
    expect(() => parseLocateResponse('{"reasoning":"x"}')).toThrow(VisualAIResponseParseError);
    expect(() => parseLocateResponse('{"reasoning":"x","matches":[{"label":"a","x":1}]}')).toThrow(
      VisualAIResponseParseError,
    );
    expect(() =>
      parseLocateResponse('{"reasoning":"x","matches":[{"label":"a","x":"12","y":3}]}'),
    ).toThrow(VisualAIResponseParseError);
  });

  it("requests reasoning before matches, and the label before its coordinates", () => {
    const schema = zodToJsonSchema(LocateResponseSchema, { target: "openAi" }) as {
      properties: { matches: { items: { properties: Record<string, unknown> } } };
      required: string[];
    };
    expect(Object.keys(schema.properties)).toEqual(["reasoning", "matches"]);
    expect(schema.required).toEqual(["reasoning", "matches"]);
    expect(Object.keys(schema.properties.matches.items.properties)).toEqual(["label", "x", "y"]);
  });
});
