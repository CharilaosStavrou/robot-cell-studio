/** One planning job from start to end, reported step by step. Runs in the worker, and directly in tests. */
import { findFixes } from './fixes.ts'
import type { Fix } from './fixes.ts'
import { planJob } from './planner.ts'
import type { PlanInput, PlanResult } from './planner.ts'

export type PlanMessage =
  | { kind: 'progress'; done: number }
  | { kind: 'result'; result: PlanResult }
  /** Comes after a failure, because looking for a way out takes longer than finding the problem. */
  | { kind: 'fixes'; fixes: Fix[] }

export function runPlan(input: PlanInput, send: (message: PlanMessage) => void) {
  const result = planJob(input, (done) => send({ kind: 'progress', done }))
  send({ kind: 'result', result })
  if (!result.ok) send({ kind: 'fixes', fixes: findFixes(input, result) })
}
