/**
 * Reduce a statement to what survives a model echoing it back: old run records
 * show models re-quote, drop the typographic minus and strip accents, but never
 * reword. Bank statements must stay distinct under this, which the ground-truth
 * loader enforces.
 */
export function normaliseStatement(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type StatementMatch =
  | {
      kind: "text" | "index";
      /** `indices[i]` is the position in the returned list answering the i-th statement sent. */
      indices: number[];
    }
  | { kind: "invalid"; reason: string };

/**
 * Pair the statements a call returned with the ones it sent. The library does
 * no such matching, so a dropped or reordered statement would otherwise be
 * graded against the wrong claim.
 *
 * All-or-nothing: either every statement is found by its text, or the whole
 * call falls back to position. Mixing the two could pair one answer twice.
 */
export function matchAnswers(
  sent: readonly string[],
  returned: readonly { statement: string }[],
): StatementMatch {
  if (returned.length !== sent.length) {
    return {
      kind: "invalid",
      reason: `sent ${sent.length} statement(s), got ${returned.length} back`,
    };
  }

  const positions = new Map<string, number[]>();
  returned.forEach((answer, index) => {
    const key = normaliseStatement(answer.statement);
    const list = positions.get(key) ?? [];
    list.push(index);
    positions.set(key, list);
  });

  const byText: number[] = [];
  for (const statement of sent) {
    const found = positions.get(normaliseStatement(statement));
    if (found?.length !== 1 || found[0] === undefined) break;
    byText.push(found[0]);
  }
  if (byText.length === sent.length && new Set(byText).size === sent.length) {
    return { kind: "text", indices: byText };
  }
  return { kind: "index", indices: sent.map((_, index) => index) };
}
