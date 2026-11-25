import { seriesId } from "../../shared/util.js";
import { truthFor, type LoadedBank } from "./ground-truth.js";
import { matchAnswers } from "./match.js";
import { callsFor, type LibraryLabel } from "./plan.js";
import { callState } from "./records.js";
import type { CallSummary, GradedAnswer, RunRecord } from "./types.js";

export interface GradeResult {
  /** One entry per statement a usable call answered. */
  answers: GradedAnswer[];
  /** One entry per call on disk, whatever became of it. */
  calls: CallSummary[];
}

/**
 * Grade run records against the bank as it stands now. Truth is looked up at
 * grading time, never stored with a record, so editing a flip, role or skip
 * regrades every existing run with no model call.
 *
 * A call is graded only if it is still the call the plan would make: same
 * statements, same image bytes. Failed and unmatched calls shrink the
 * denominators rather than counting as wrong answers.
 */
export function gradeRecords(
  records: readonly RunRecord[],
  loaded: LoadedBank,
  library: LibraryLabel,
): GradeResult {
  const { bank, imageSha256 } = loaded;
  const byId = new Map(bank.statements.map((s) => [s.id, s]));
  const answers: GradedAnswer[] = [];
  const calls: CallSummary[] = [];

  for (const record of records) {
    const series = seriesId(record.model, record.reasoningEffort, record.imageFidelity);
    const currentSha = imageSha256.get(record.filename);
    const imageMatches = currentSha !== undefined && currentSha === record.imageSha256;
    const planned =
      currentSha === undefined ? [] : callsFor(bank, record.track, record.filename, record.rep);

    for (const call of record.calls) {
      const plan = planned.find((p) => p.unit === call.unit);
      const state = callState(call, plan, imageMatches, library);
      const summary: CallSummary = {
        series,
        model: record.model,
        provider: record.provider,
        reasoningEffort: record.reasoningEffort,
        imageFidelity: record.imageFidelity,
        filename: record.filename,
        track: record.track,
        rep: record.rep,
        unit: call.unit,
        outcome: "ok",
        outdated: state === "outdated",
        usage: call.usage,
      };
      calls.push(summary);

      if (state === "stale") {
        summary.outcome = "stale";
        continue;
      }
      if (call.status === "error" || !call.answers) {
        summary.outcome = "error";
        continue;
      }
      const match = matchAnswers(call.statements, call.answers);
      if (match.kind === "invalid" || call.statementIds.length !== call.statements.length) {
        summary.outcome = "invalid";
        continue;
      }

      call.statementIds.forEach((statementId, position) => {
        const statement = byId.get(statementId);
        const returnedAt = match.indices[position];
        const answer = returnedAt === undefined ? undefined : call.answers?.[returnedAt];
        if (!statement || !answer) return;
        const truth = truthFor(statement, record.filename);
        answers.push({
          series,
          filename: record.filename,
          track: record.track,
          rep: record.rep,
          statementId,
          answer: answer.pass,
          expected: truth.expected,
          graded: truth.graded,
          role: truth.role,
          correct: answer.pass === truth.expected,
          confidence: answer.confidence,
          reasoning: answer.reasoning,
        });
      });
    }
  }
  return { answers, calls };
}
