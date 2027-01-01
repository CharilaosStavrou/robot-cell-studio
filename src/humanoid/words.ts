/** What the parts of a humanoid are called in a message. */
import { itemName } from '../cell/items.ts'
import type { Item } from '../cell/items.ts'
import { ROBOT } from '../cell/check.ts'
import { nameIn } from '../cell/words.ts'
import { humanoids } from '../robots/humanoids.ts'
import type { HumanoidId } from '../robots/humanoids.ts'
import type { Hit } from './check.ts'
import { ARM, handLinks } from './check.ts'

export function bodyPart(id: HumanoidId, link: number): string {
  const { links, groups, torso } = humanoids[id]
  const { hands } = handLinks(id)
  const side = (list: number[][]) => {
    for (let i = link; i >= 0; i = links[i].parent) {
      const { joint } = links[i]
      const at = joint === null ? -1 : list.findIndex((l) => l.includes(joint))
      if (at >= 0) return at ? 'right' : 'left'
    }
    return null
  }
  const [arm, leg] = [side(groups.arms), side(groups.legs)]
  if (hands.has(link)) return `the ${arm} hand`
  if (arm) return `the ${arm} arm`
  if (leg) return `the ${leg} leg`
  if (side([groups.neck])) return 'the head'
  return link === torso ? 'the chest' : 'the body'
}

/** One phrase for what touches what, like "the left hand would touch Table 1". */
export function hitPhrase(id: HumanoidId, hit: Hit, box: Item, items: readonly Item[]): string {
  const name = itemName(box)
  const thing = (at: string) => (at === ROBOT ? 'the stand of the arm' : at === ARM ? 'the arm, which stands still' : nameIn(items, at))
  switch (hit.what) {
    case 'thing': return `${bodyPart(id, hit.link)} would touch ${thing(hit.id)}`
    case 'box-thing': return `${name} would touch ${thing(hit.id)}`
    case 'box-body': return `${name} would touch ${bodyPart(id, hit.link)}`
    case 'floor': return `${bodyPart(id, hit.link)} would touch the floor`
    case 'box-floor': return `${name} would touch the floor`
    default: return `${bodyPart(id, hit.links[0])} would touch ${bodyPart(id, hit.links[1])}`
  }
}
