import { cellViews, tally, type CellView } from "./scores.js";
import type { Category, Scores, Track } from "./types.js";

/** Tracks whose cells the audit views read: the single track repeats a subset of them. */
const AUDITED_TRACKS: readonly Track[] = ["batched", "verdict"];

function audited(scores: Scores): CellView[] {
  return cellViews(scores).filter((v) => AUDITED_TRACKS.includes(v.track));
}

export interface DefectCell {
  correct: number;
  total: number;
  wrong: { rep: number; why: string }[];
}

/** One statement a seeded defect flips, with how each series answered it. */
export interface DefectRow {
  filename: string;
  statementId: string;
  statement: string;
  category: Category;
  /** The correct answer on this image. */
  expected: boolean;
  cells: Record<string, DefectCell>;
}

/**
 * The defect grid: per defect image, the statements its defect flips and how
 * often each series caught the flip. This is where the headline comes from.
 */
export function buildDefectGrid(scores: Scores): DefectRow[] {
  const rows = new Map<string, DefectRow>();
  const statements = new Map(scores.bank.statements.map((s) => [s.id, s]));
  for (const view of audited(scores)) {
    const statement = statements.get(view.statementId);
    if (!statement || !view.graded || view.role !== "primary") continue;
    const key = `${view.filename}\u0000${view.statementId}`;
    const row = rows.get(key) ?? {
      filename: view.filename,
      statementId: view.statementId,
      statement: statement.statement,
      category: statement.category,
      expected: view.expected,
      cells: {},
    };
    const { correct, total } = tally(view);
    row.cells[view.series] = { correct, total, wrong: view.wrong };
    rows.set(key, row);
  }
  const fileOrder = new Map(scores.bank.images.map((f, i) => [f, i]));
  const statementOrder = new Map(scores.bank.statements.map((s, i) => [s.id, i]));
  return [...rows.values()].sort(
    (a, b) =>
      (fileOrder.get(a.filename) ?? 0) - (fileOrder.get(b.filename) ?? 0) ||
      (statementOrder.get(a.statementId) ?? 0) - (statementOrder.get(b.statementId) ?? 0),
  );
}

export interface PivotCell {
  /** Images where at least one rep answered wrongly. */
  wrongFiles: number;
  /** Images the statement was graded on with no defect touching it. */
  files: number;
  failing: { filename: string; correct: number; total: number }[];
}

export interface PivotRow {
  statementId: string;
  statement: string;
  category: Category;
  cells: Record<string, PivotCell>;
  /** Largest `wrongFiles` across series: the sort key. */
  worst: number;
}

/**
 * The per-statement pivot, over images whose defect leaves the statement
 * alone. Its purpose is auditing the bank: a statement several models get
 * wrong on many unaffected images is badly worded, not a hard defect.
 */
export function buildPivot(scores: Scores): PivotRow[] {
  const rows = new Map<string, PivotRow>();
  for (const statement of scores.bank.statements) {
    rows.set(statement.id, {
      statementId: statement.id,
      statement: statement.statement,
      category: statement.category,
      cells: {},
      worst: 0,
    });
  }
  for (const view of audited(scores)) {
    const row = rows.get(view.statementId);
    if (!row || !view.graded || view.role !== null) continue;
    const { correct, total } = tally(view);
    if (total === 0) continue;
    const cell = (row.cells[view.series] ??= { wrongFiles: 0, files: 0, failing: [] });
    cell.files++;
    if (correct < total) {
      cell.wrongFiles++;
      cell.failing.push({ filename: view.filename, correct, total });
    }
  }
  const order = new Map(scores.bank.statements.map((s, i) => [s.id, i]));
  return [...rows.values()]
    .map((row) => ({
      ...row,
      worst: Math.max(0, ...Object.values(row.cells).map((c) => c.wrongFiles)),
    }))
    .sort(
      (a, b) =>
        b.worst - a.worst || (order.get(a.statementId) ?? 0) - (order.get(b.statementId) ?? 0),
    );
}

/** A statement the bank declines to grade on an image, with how models answered anyway. */
export interface SkipRow {
  statementId: string;
  statement: string;
  filename: string;
  reason: string;
  cells: Record<string, { passes: number; total: number }>;
}

/**
 * Every skipped cell, listed so skipping stays visible: an ungraded cell is a
 * place the benchmark chose not to look.
 */
export function buildSkips(scores: Scores): SkipRow[] {
  const views = audited(scores).filter((v) => !v.graded);
  return scores.bank.statements.flatMap((statement) =>
    statement.skip.map((skip) => {
      const cells: SkipRow["cells"] = {};
      for (const view of views) {
        if (view.statementId !== statement.id || view.filename !== skip.file) continue;
        const { passes, total } = tally(view);
        cells[view.series] = { passes, total };
      }
      return {
        statementId: statement.id,
        statement: statement.statement,
        filename: skip.file,
        reason: skip.reason,
        cells,
      };
    }),
  );
}
