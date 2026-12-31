/** Plans and runs a line that a humanoid does. Apart from the worker for the arm, so that nobody else has to load its model. */
import { planWalkerLine } from '../humanoid/line.ts'
import { runLine } from './runLine.ts'
import type { LineJob } from './runLine.ts'

self.onmessage = (e: MessageEvent<LineJob>) => runLine(e.data, (m) => self.postMessage(m), planWalkerLine)
