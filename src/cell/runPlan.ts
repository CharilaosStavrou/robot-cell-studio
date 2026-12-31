/** One planning job from start to end, reported step by step. Runs in the worker, and directly in tests. */
import { findFixes } from './fixes.ts'
import type { Fix } from './fixes.ts'
import type { Failure, PlanInput, PlanResult } from './planner.ts'
import { planTask } from './shift.ts'

export type PlanMessage =
  | { kind: 'progress'; done: number }
  | { kind: 'result'; result: PlanResult }
  /** Comes after a failure, because looking for a way out takes longer than finding the problem. */
  | { kind: 'fixes'; fixes: Fix[] }

export function runPlan(input: PlanInput, send: (message: PlanMessage) => void, plan = planTask, fixes: (input: PlanInput, failure: Failure) => Fix[] = findFixes) {
  const result = plan(input, (done) => send({ kind: 'progress', done }))
  send({ kind: 'result', result })
  if (!result.ok) send({ kind: 'fixes', fixes: fixes(input, result) })
}
