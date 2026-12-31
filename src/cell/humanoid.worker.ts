/**
 * Plans tasks with a humanoid in the background. Apart from the worker for the arm, so that
 * nobody who uses no humanoid has to load its model and its planner.
 */
import { planAll } from '../humanoid/crew.ts'
import { crewFixes } from '../humanoid/fixes.ts'
import type { PlanInput } from './planner.ts'
import { runPlan } from './runPlan.ts'

self.onmessage = (e: MessageEvent<PlanInput>) => runPlan(e.data, (m) => self.postMessage(m), planAll, crewFixes)
