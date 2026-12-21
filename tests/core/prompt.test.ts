import { describe, it, expect } from "vitest";
import {
  buildAskPrompt,
  buildCheckPrompt,
  buildComparePrompt,
  buildAiDiffCodeExecutionPrompt,
  buildLocatePrompt,
} from "../../src/core/prompt.js";

describe("buildCheckPrompt", () => {
  it("includes single statement", () => {
    const prompt = buildCheckPrompt("The login button is visible");
    expect(prompt).toContain("The login button is visible");
    expect(prompt).toContain("JSON");
    expect(prompt).toContain('"pass"');
    expect(prompt).toContain('"statements"');
  });

  it("includes multiple statements numbered", () => {
    const prompt = buildCheckPrompt(["Button visible", "Header exists"]);
    expect(prompt).toContain('1. "Button visible"');
    expect(prompt).toContain('2. "Header exists"');
  });

  it("includes issue schema instructions", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain('"priority"');
    expect(prompt).toContain('"category"');
    expect(prompt).toContain('"description"');
    expect(prompt).toContain('"suggestion"');
  });

  it("includes example for consistent output", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain("Example");
  });

  it("includes confidence field in output schema", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain('"confidence"');
    expect(prompt).toContain("high");
    expect(prompt).toContain("medium");
    expect(prompt).toContain("low");
  });

  it("defines a statement's verdict as whether it is true as written", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain(
      `A statement's "pass" says whether the statement, as written, is true of what is shown`,
    );
    expect(prompt).toContain(
      '"pass": boolean,      // true if the statement, as written, is true of what is shown; false if it is not',
    );
    expect(prompt).not.toContain("// whether this statement is true");
  });

  it("separates the verdict from whether the described state is good or bad", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain("not whether the state it describes is good or bad");
    expect(prompt).toContain(
      '"An error message is displayed" passes when an error message is displayed and fails when none is',
    );
  });

  it("forbids turning a statement into a negative check", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain(
      "Do not turn a statement into a negative check or guess at what its author intended",
    );
  });

  it("does not ask for a strict reading that fails whatever cannot be confirmed", () => {
    // "passes only if, read literally ... otherwise it fails" removed the false
    // passes but made models fail true statements about partly clipped content.
    const prompt = buildCheckPrompt("test");
    expect(prompt).not.toContain("read literally");
    expect(prompt).not.toContain("otherwise it fails");
  });

  it("keeps the verdict rule under a custom role and instructions", () => {
    const prompt = buildCheckPrompt("test", { role: "Custom", instructions: ["Be lenient"] });
    expect(prompt).toContain(
      `A statement's "pass" says whether the statement, as written, is true`,
    );
  });

  it("states the verdict rule before the overall pass is derived", () => {
    const prompt = buildCheckPrompt("test");
    const rule = prompt.indexOf(`A statement's "pass" says whether the statement, as written`);
    const overall = prompt.indexOf('set "pass" to true ONLY if every statement passed');
    expect(rule).toBeGreaterThan(-1);
    expect(overall).toBeGreaterThan(rule);
  });

  it("uses default role when none provided", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).toContain("visual QA assistant");
  });

  it("uses custom role when provided", () => {
    const prompt = buildCheckPrompt("test", {
      role: "You are a layout expert.",
    });
    expect(prompt).toContain("layout expert");
    expect(prompt).not.toContain("visual QA assistant");
  });

  it("includes instructions when provided", () => {
    const prompt = buildCheckPrompt("test", {
      instructions: ["Treat dark mode as valid.", "Ignore minor spacing."],
    });
    expect(prompt).toContain("Additional instructions:");
    expect(prompt).toContain("- Treat dark mode as valid.");
    expect(prompt).toContain("- Ignore minor spacing.");
  });

  it("omits instructions section when none provided", () => {
    const prompt = buildCheckPrompt("test");
    expect(prompt).not.toContain("Additional instructions:");
  });

  it("omits instructions section when empty array provided", () => {
    const prompt = buildCheckPrompt("test", { instructions: [] });
    expect(prompt).not.toContain("Additional instructions:");
  });
});

describe("buildAskPrompt", () => {
  it("includes user prompt", () => {
    const prompt = buildAskPrompt("Analyze this page");
    expect(prompt).toContain("Analyze this page");
  });

  it("requests JSON with summary and issues", () => {
    const prompt = buildAskPrompt("test");
    expect(prompt).toContain('"summary"');
    expect(prompt).toContain('"issues"');
    expect(prompt).toContain("JSON");
  });

  it("includes priority guidance", () => {
    const prompt = buildAskPrompt("test");
    expect(prompt).toContain("critical");
    expect(prompt).toContain("major");
    expect(prompt).toContain("minor");
  });
});

describe("buildComparePrompt", () => {
  it("includes user prompt when provided", () => {
    const prompt = buildComparePrompt({ userPrompt: "Describe differences" });
    expect(prompt).toContain("Describe differences");
  });

  it("uses default evaluation when no prompt provided", () => {
    const prompt = buildComparePrompt();
    expect(prompt).toContain("Identify all visual differences");
  });

  it("mentions before and after", () => {
    const prompt = buildComparePrompt({ userPrompt: "test" });
    expect(prompt).toContain("BEFORE");
    expect(prompt).toContain("AFTER");
  });

  it("requests CompareResult format with changes array", () => {
    const prompt = buildComparePrompt({ userPrompt: "test" });
    expect(prompt).toContain('"pass"');
    expect(prompt).toContain('"changes"');
    expect(prompt).toContain('"description"');
    expect(prompt).toContain('"severity"');
  });

  it("does not request issues or statements arrays", () => {
    const prompt = buildComparePrompt({ userPrompt: "test" });
    expect(prompt).not.toContain('"issues"');
    expect(prompt).not.toContain('"statements"');
  });

  it("includes regression testing instructions", () => {
    const prompt = buildComparePrompt();
    expect(prompt).toContain("baseline");
    expect(prompt).toContain("Additional instructions:");
  });

  it("appends user-provided instructions to defaults", () => {
    const prompt = buildComparePrompt({
      instructions: ["Ignore favicon differences"],
    });
    expect(prompt).toContain("Ignore favicon differences");
    expect(prompt).toContain("baseline");
  });
});

describe("buildCheckPrompt output order", () => {
  // The overall verdict used to come first. A model that had already written
  // `"pass": true` then passed a false statement to keep the result consistent.
  const contexts = [
    ["an image", undefined],
    ["sampled frames", { kind: "video" as const, frameTimestamps: [0.5], durationSeconds: 1 }],
    ["native video", { kind: "native-video" as const, durationSeconds: 15 }],
  ] as const;

  /** Top-level keys of the JSON example the prompt shows, in the order it shows them. */
  function exampleKeys(prompt: string): string[] {
    const start = prompt.indexOf("{", prompt.indexOf("Example for a"));
    const end = prompt.indexOf("\n}\n", start) + 2;
    return Object.keys(JSON.parse(prompt.slice(start, end)) as Record<string, unknown>);
  }

  it.each(contexts)("asks for the statements before the overall verdict for %s", (_l, media) => {
    const prompt = buildCheckPrompt("A toast appears", media ? { media } : undefined);
    const positions = [
      '\n  "statements": [',
      '\n  "issues": [...]',
      '\n  "reasoning": string',
      '\n  "pass": boolean',
    ].map((key) => prompt.indexOf(key));
    expect(positions.every((position) => position > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(prompt).toContain("with the keys in this order");
  });

  it.each(contexts)("shows an example in the same order for %s", (_l, media) => {
    const prompt = buildCheckPrompt("A toast appears", media ? { media } : undefined);
    expect(exampleKeys(prompt)).toEqual(["statements", "issues", "reasoning", "pass"]);
  });

  it.each(contexts)("derives the overall verdict as the last step for %s", (_l, media) => {
    const prompt = buildCheckPrompt("A toast appears", media ? { media } : undefined);
    const issues = prompt.indexOf('Include "issues" only for statements that failed');
    const summary = prompt.indexOf('Write "reasoning" as a brief overall summary');
    const overall = prompt.indexOf('Last, set "pass" to true ONLY if every statement passed');
    expect(issues).toBeGreaterThan(-1);
    expect(summary).toBeGreaterThan(issues);
    expect(overall).toBeGreaterThan(summary);
  });
});

describe("buildCheckPrompt with video media context", () => {
  const videoContext = {
    kind: "video" as const,
    frameTimestamps: [0.5, 1.5, 2.5],
    durationSeconds: 3.0,
  };

  it("uses the video role when media is a video", () => {
    const prompt = buildCheckPrompt("A toast appears", { media: videoContext });
    expect(prompt).toContain("sequence of video frames");
    expect(prompt).toContain("chronological timeline");
  });

  it("includes the timeline section listing every frame timestamp", () => {
    const prompt = buildCheckPrompt("A toast appears", { media: videoContext });
    expect(prompt).toContain("Video timeline");
    expect(prompt).toContain("Total duration: 3.00s");
    expect(prompt).toContain("3 frames sampled");
    expect(prompt).toContain("0: 0.50s");
    expect(prompt).toContain("1: 1.50s");
    expect(prompt).toContain("2: 2.50s");
  });

  it("documents the timestampSeconds output field", () => {
    const prompt = buildCheckPrompt("A toast appears", { media: videoContext });
    expect(prompt).toContain('"timestampSeconds"');
    expect(prompt).toContain("seconds from the start");
  });

  it("says nothing about dropped frames when none were dropped", () => {
    const withZero = buildCheckPrompt("A toast appears", {
      media: { ...videoContext, droppedUnchanged: 0 },
    });
    const withoutField = buildCheckPrompt("A toast appears", { media: videoContext });
    expect(withZero).toBe(withoutField);
    expect(withZero).not.toContain("dropped");
    expect(withZero).not.toContain("until the clip ended");
  });

  it("explains dropped unchanged frames and the static tail", () => {
    const prompt = buildCheckPrompt("A toast appears", {
      media: { ...videoContext, droppedUnchanged: 2 },
    });
    expect(prompt).toContain(
      "5 frames sampled (in chronological order); 2 were dropped because they did not visibly change from the preceding kept frame, so 3 images are attached",
    );
    expect(prompt).toContain("Frame index → timestamp:\n  0: 0.50s\n  1: 1.50s\n  2: 2.50s");
    expect(prompt).toContain(
      "Frames sampled between two consecutive listed timestamps looked the same as the earlier listed frame, and frames sampled after the last listed timestamp looked the same as the last attached image until the clip ended at 3.00s.",
    );
  });

  it("falls back to the image role and schema when media kind is image", () => {
    const prompt = buildCheckPrompt("Something is visible", { media: { kind: "image" } });
    expect(prompt).not.toContain("Video timeline");
    expect(prompt).toContain("Evaluate the provided image");
  });
});

describe("buildCheckPrompt with native video media context", () => {
  const nativeContext = { kind: "native-video" as const, durationSeconds: 15 };

  it("uses the recording role and section instead of a frame timeline", () => {
    const prompt = buildCheckPrompt("A toast appears", { media: nativeContext });
    expect(prompt).toContain("Evaluate the provided video recording");
    expect(prompt).toContain("Video recording:\n- Total duration: 15.00s");
    expect(prompt).toContain("The attached file is the complete video recording");
    expect(prompt).not.toContain("Video timeline");
    expect(prompt).not.toContain("frames sampled");
  });

  it("phrases the video schema in moments rather than frames", () => {
    const prompt = buildCheckPrompt("A toast appears", { media: nativeContext });
    expect(prompt).toContain("true at ANY moment of the video");
    expect(prompt).toContain("the timestamp of the moment that most clearly demonstrates it");
    expect(prompt).toContain('"timestampSeconds"');
    expect(prompt).not.toContain("ANY frame of the timeline");
    expect(prompt).not.toContain("at the 3.5s frame");
  });

  it.each([
    ["sampled frames", { kind: "video" as const, frameTimestamps: [0.5], durationSeconds: 1 }],
    ["native video", nativeContext],
  ])("defines a statement's verdict as whether it is true as written for %s", (_label, media) => {
    const prompt = buildCheckPrompt("A toast appears", { media });
    expect(prompt).toContain(
      `A statement's "pass" says whether the statement, as written, is true of what is shown`,
    );
    expect(prompt).toContain(
      "Do not turn a statement into a negative check or guess at what its author intended",
    );
    expect(prompt).toContain(
      '"pass": boolean,      // true if the statement, as written, is true at any point in the timeline; false if it is not',
    );
    expect(prompt).not.toContain("// whether this statement is true");
    // The any-point rule still follows, and the steps stay numbered in order.
    expect(prompt).toMatch(/\n3\. A statement passes if it is true at ANY (frame|moment)/);
    expect(prompt).toContain('7. Last, set "pass" to true ONLY if every statement passed');
  });

  it("keeps the frame wording for the sampled-frames context", () => {
    const prompt = buildCheckPrompt("A toast appears", {
      media: { kind: "video", frameTimestamps: [0.5], durationSeconds: 1 },
    });
    expect(prompt).toContain("true at ANY frame of the timeline");
    expect(prompt).toContain("at the 3.5s frame");
  });

  it("honours a custom role over the native default", () => {
    const prompt = buildCheckPrompt("A toast appears", { media: nativeContext, role: "Custom" });
    expect(prompt.startsWith("Custom")).toBe(true);
  });
});

describe("buildAskPrompt with video media context", () => {
  const videoContext = {
    kind: "video" as const,
    frameTimestamps: [0.5, 1.5],
    durationSeconds: 2.0,
  };

  it("uses the video role and adds a frameReferences output field", () => {
    const prompt = buildAskPrompt("What happened?", { media: videoContext });
    expect(prompt).toContain("sequence of video frames");
    expect(prompt).toContain('"frameReferences"');
    expect(prompt).toContain("Video timeline");
    expect(prompt).not.toContain("dropped");
  });

  it("explains dropped unchanged frames", () => {
    const prompt = buildAskPrompt("What happened?", {
      media: { ...videoContext, droppedUnchanged: 1 },
    });
    expect(prompt).toContain(
      "3 frames sampled (in chronological order); 1 was dropped because it did not visibly change from the preceding kept frame, so 2 images are attached",
    );
    expect(prompt).toContain("until the clip ended at 2.00s");
  });

  it("falls back to the image schema when no video context is supplied", () => {
    const prompt = buildAskPrompt("What's broken?");
    expect(prompt).not.toContain("Video timeline");
    expect(prompt).not.toContain("frameReferences");
  });

  it("asks for timestampReferences instead of frameReferences for native video", () => {
    const prompt = buildAskPrompt("What happened?", {
      media: { kind: "native-video", durationSeconds: 4 },
    });
    expect(prompt).toContain("Analyze the provided video recording");
    expect(prompt).toContain("Video recording:\n- Total duration: 4.00s");
    expect(prompt).toContain('"timestampReferences"');
    expect(prompt).not.toContain("frameReferences");
    expect(prompt).not.toContain("Video timeline");
  });
});

describe("buildAiDiffCodeExecutionPrompt", () => {
  it("instructs model to write Python code with matplotlib", () => {
    const prompt = buildAiDiffCodeExecutionPrompt();
    expect(prompt).toContain("Python");
    expect(prompt).toContain("matplotlib");
  });

  it("includes annotation requirements", () => {
    const prompt = buildAiDiffCodeExecutionPrompt();
    expect(prompt).toContain("red");
    expect(prompt).toContain("differences");
  });
});

describe("buildLocatePrompt", () => {
  const imageSize = { width: 706, height: 1568 };

  it("quotes the description and asks for a ranked list of click points", () => {
    const prompt = buildLocatePrompt('The "Order now" button', {
      coordinates: "normalized",
      imageSize,
      maxMatches: 5,
    });
    expect(prompt).toContain('Element to locate: The "Order now" button');
    expect(prompt).toContain('"matches"');
    expect(prompt).toContain('"label"');
    expect(prompt).toContain("most to least likely");
    expect(prompt).toContain("top to bottom, then left to right");
    expect(prompt).toContain("up to 5");
    expect(prompt).toContain("JSON");
  });

  it("tells the model to return nothing rather than guess", () => {
    const prompt = buildLocatePrompt("The cart icon", {
      coordinates: "normalized",
      imageSize,
      maxMatches: 5,
    });
    expect(prompt).toContain('empty "matches" array');
    expect(prompt).toContain("Do not guess");
  });

  it("describes the 0-1000 convention without mentioning pixels", () => {
    const prompt = buildLocatePrompt("The bell", {
      coordinates: "normalized",
      imageSize,
      maxMatches: 5,
    });
    expect(prompt).toContain("0 to 1000");
    expect(prompt).not.toContain("706");
    expect(prompt).not.toContain("pixel");
  });

  it("states the image size for the pixel convention", () => {
    const prompt = buildLocatePrompt("The bell", {
      coordinates: "pixels",
      imageSize,
      maxMatches: 5,
    });
    expect(prompt).toContain("706 pixels wide and 1568 pixels tall");
    expect(prompt).not.toContain("0 to 1000");
  });

  it("uses the requested cap and reads naturally for a single match", () => {
    const prompt = buildLocatePrompt("The bell", {
      coordinates: "normalized",
      imageSize,
      maxMatches: 1,
    });
    expect(prompt).toContain("up to 1 match");
    expect(prompt).not.toContain("up to 1 matches");
  });

  it("places additional instructions before the element", () => {
    const prompt = buildLocatePrompt("The bell", {
      coordinates: "normalized",
      imageSize,
      maxMatches: 5,
      instructions: ["Ignore the status bar"],
    });
    expect(prompt).toContain("- Ignore the status bar");
    expect(prompt.indexOf("Ignore the status bar")).toBeLessThan(
      prompt.indexOf("Element to locate"),
    );
  });
});
