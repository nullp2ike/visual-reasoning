import { describe, expect, it } from "vitest";
import { matchAnswers, normaliseStatement } from "../../../bench/assertion/src/match.js";

const answers = (...texts: string[]): { statement: string }[] =>
  texts.map((statement) => ({ statement }));

describe("normaliseStatement", () => {
  it("ignores quoting, case, spacing and typographic characters", () => {
    expect(normaliseStatement('The badge reads "−20%".')).toBe(
      normaliseStatement("the badge reads '-20%'"),
    );
    expect(normaliseStatement("Green Bowl Poké")).toBe(normaliseStatement("Green Bowl Pok"));
  });

  it("keeps the digits that tell near-identical statements apart", () => {
    expect(normaliseStatement('A badge reads "−0%".')).not.toBe(
      normaliseStatement('A badge reads "−100%".'),
    );
  });
});

describe("matchAnswers", () => {
  const sent = ["A bell icon is shown.", 'A badge reads "−20%".', "No spinner is shown."];

  it("matches by text when the model echoes every statement", () => {
    const match = matchAnswers(sent, answers(...sent));
    expect(match).toEqual({ kind: "text", indices: [0, 1, 2] });
  });

  it("follows a reordered response by text", () => {
    const match = matchAnswers(sent, answers(sent[2]!, sent[0]!, sent[1]!));
    expect(match).toEqual({ kind: "text", indices: [1, 2, 0] });
  });

  it("matches through re-quoting and a dropped minus sign", () => {
    const match = matchAnswers(
      sent,
      answers("A bell icon is shown", "A badge reads '20%'.", "No spinner is shown."),
    );
    expect(match).toEqual({ kind: "text", indices: [0, 1, 2] });
  });

  it("falls back to position for the whole call when one statement was reworded", () => {
    const match = matchAnswers(sent, answers(sent[1]!, "The bell is visible.", sent[2]!));
    expect(match).toEqual({ kind: "index", indices: [0, 1, 2] });
  });

  it("falls back to position when a statement comes back twice", () => {
    const match = matchAnswers(sent, answers(sent[0]!, sent[0]!, sent[2]!));
    expect(match.kind).toBe("index");
  });

  it("rejects a response with the wrong number of statements", () => {
    const match = matchAnswers(sent, answers(sent[0]!, sent[1]!));
    expect(match).toEqual({ kind: "invalid", reason: "sent 3 statement(s), got 2 back" });
  });
});
