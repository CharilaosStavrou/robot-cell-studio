/** The screen of the comparison, drawn as text with the plans of the ninth example. The 3D pictures are left out. */
import { readFileSync } from 'node:fs'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { sideCell, sideInput } from '../src/cell/sides.ts'
import type { Side } from '../src/cell/compare.ts'
import type { Doer } from '../src/cell/sides.ts'
import { examples } from '../src/cell/examples.ts'
import type { Cell } from '../src/cell/file.ts'
import { keyOf } from '../src/cell/stored.ts'
import type { Stored } from '../src/cell/stored.ts'
import { keyFor, useCompare } from '../src/state/compare.ts'

vi.mock('../src/scene/ComparePair.tsx', () => ({ ComparePair: () => null, lengthOf: () => 28800 }))
const { default: Compare } = await import('../src/ui/Compare.tsx')

const { cell } = examples.find((e) => e.id === 'humanoid-or-arm')!
const stored = JSON.parse(readFileSync(new URL('../src/cell/plans/humanoid-or-arm.json', import.meta.url), 'utf8')) as Stored
const side = (who: Doer): Side => ({ ...stored.sides!.find((s) => s.key === keyOf(sideInput(cell, who, true)!))!.side, cell: sideCell(cell, who, true) })
const [arm, apollo] = [side('ur10e'), side('apollo')]
const show = (more: Partial<ReturnType<typeof useCompare.getState>> = {}, sides: [Side, Side] = [arm, apollo], own: Cell = cell) => {
  useCompare.setState({ cell: own, job: 'line', pair: [sides[0].robot, sides[1].robot], sides: Object.fromEntries(sides.map((s) => [keyFor(s.robot, true), s])), every: null, time: 0, ...more })
  return renderToStaticMarkup(createElement(Compare)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
}

let spy: ReturnType<typeof vi.spyOn>
beforeAll(() => {
  vi.stubGlobal('window', { innerWidth: 1440 })
  // In a browser a value that is a new one at every look draws the screen again without an end.
  spy = vi.spyOn(React, 'useSyncExternalStore').mockImplementation(((_: unknown, look: () => unknown) => {
    const value = look()
    if (!Object.is(value, look())) throw new Error('This value is another one at every look')
    return value
  }) as typeof React.useSyncExternalStore)
})
afterAll(() => {
  spy.mockRestore()
  vi.unstubAllGlobals()
})

describe('the comparison on screen', () => {
  it('says the result first, and what stands in each cell', () => {
    const text = show()
    expect(text).toContain('Humanoid or arm?')
    expect(text).toContain('In 8 h the UR10e puts down 1,629 boxes and Apollo 515, which is 203.6 and 64.4 per hour, mainly because Apollo walks there and back for each box.')
    expect(text).toContain('Only the robot that does the job stands in its cell: the UR10e without Apollo and the battery station, Apollo without the stand of the UR10e.')
    for (const words of ['Walking 22.4 s', 'Turning 15.5 s', 'Lifting and putting down 10.2 s', 'Pallet change 7.3 s', 'Battery 0.5 s', 'Moving 9.6 s', 'Gripping and letting go 0.6 s']) expect(text).toContain(words)
    for (const words of ['Cost.', 'Safety.', 'Grip.', 'Balance while walking.', '45 degrees per second', 'not from measured speeds', 'No stand']) expect(text).toContain(words)
    expect(text).not.toContain('limits this side')
  })
  it('says at the side that waits when the conveyor is the limit, and what was changed for the comparison', () => {
    const few = { ...cell, line: { ...cell.line!, belt: { ...cell.line!.belt, interval: 20 } } }
    const slower = (s: Side): Side => ({ ...s, kit: { ...s.kit!, layout: { ...s.kit!.layout, line: { ...s.kit!.layout.line, belt: { speed: 0.2, interval: 20 } } } } })
    const sides: [Side, Side] = [slower(arm), slower(apollo)]
    const text = show({}, sides, few)
    expect(text.match(/limits this side/g)).toHaveLength(1)
    expect(text).toMatch(/A new box comes every 20\ss, so the UR10e waits 3\.5 s for each one\. It could do more\. Compare with enough boxes for both/)
    const more = show({ every: 12 }, sides, few)
    expect(more).not.toContain('limits this side')
    expect(more).toMatch(/Compared with a new box every 12\ss, and not every 20\ss as in your cell/)
  })
  it('says why one side cannot, and shows the other one', () => {
    const text = show({}, [arm, { ...apollo, kit: null, why: 'Too high.', cycle: null, perHour: null, area: null }])
    expect(text).toContain('Only the UR10e can do this job here: 1,629 boxes in 8 h, 203.6 per hour. Apollo cannot.')
  })
  it('waits without an answer while one side is being planned', () => {
    const text = show({ sides: { [keyFor('ur10e', true)]: arm, apollo: { share: 0.4 } } })
    expect(text).not.toContain('In 8 h')
    expect(text).toContain('203.6')
  })
  it('speaks of parts when they are of metal', () => {
    const steel = { ...cell, line: { ...cell.line!, part: { ...cell.line!.part, make: 'metal' as const } } }
    expect(show({}, [arm, apollo], steel)).toContain('The time for one part')
  })
})
