import { compareSide } from './compare.ts'
import type { CompareJob } from './compare.ts'

self.onmessage = (e: MessageEvent<CompareJob>) => self.postMessage(compareSide(e.data))
