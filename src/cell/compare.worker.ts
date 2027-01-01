import { compareSide } from './compare.ts'
import type { CompareJob, SideMessage } from './compare.ts'

self.onmessage = (e: MessageEvent<CompareJob>) => self.postMessage({ kind: 'side', side: compareSide(e.data) } satisfies SideMessage)
