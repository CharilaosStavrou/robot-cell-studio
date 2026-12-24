/** Plans and runs a production line in the background. */
import { runLine } from './runLine.ts'
import type { LineJob } from './runLine.ts'

self.onmessage = (e: MessageEvent<LineJob>) => runLine(e.data, (m) => self.postMessage(m))
