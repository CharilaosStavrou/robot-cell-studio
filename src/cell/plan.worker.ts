/** Plans in the background, so that the page stays quick while it happens. */
import type { PlanInput } from './planner.ts'
import { runPlan } from './runPlan.ts'

self.onmessage = (e: MessageEvent<PlanInput>) => runPlan(e.data, (m) => self.postMessage(m))
