import type { CompareJob, SideMessage } from '../cell/compare.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import { compareWalker } from './compare.ts'

const say = (m: SideMessage) => self.postMessage(m)
self.onmessage = (e: MessageEvent<CompareJob & { robot: HumanoidId }>) => say({ kind: 'side', side: compareWalker(e.data, (share) => say({ kind: 'progress', share })) })
