/** The production run in plain words. */
import { itemName } from './items.ts'
import type { Item } from './items.ts'
import { DOOR_SECONDS } from './line.ts'
import type { Line } from './line.ts'
import type { LineFrame } from './lineFrame.ts'
import type { Culprit, State } from './production.ts'
import type { Result, WhatKey } from './runLine.ts'
import { secs } from './secs.ts'
import { stageWords } from './walker.ts'

export { secs }
const more = (v: number) => (v >= 10 ? String(Math.round(v)) : v.toFixed(1))
export const pct = (share: number) => `${Math.round(share * 100)}%`
/** Whole percentages that add up to 100. */
export function percents(shares: Record<State, number>): Record<State, number> {
  const keys: State[] = ['working', 'waiting', 'blocked', 'away', 'battery', 'down']
  const out = Object.fromEntries(keys.map((k) => [k, Math.floor(shares[k] * 100)])) as Record<State, number>
  const rest = Math.round(keys.reduce((sum, k) => sum + shares[k], 0) * 100) - keys.reduce((sum, k) => sum + out[k], 0)
  const late = [...keys].sort((a, b) => ((shares[b] * 100) % 1) - ((shares[a] * 100) % 1))
  for (let i = 0; i < rest; i++) out[late[i % keys.length]]++
  return out
}
export const stateWords: Record<State, string> = { working: 'Working', waiting: 'Waiting', blocked: 'Blocked', away: 'Outside', battery: 'Battery', down: 'Broken down' }
export const whatWords: Record<WhatKey, { label: string; unit: string }> = {
  machining: { label: 'Machine time', unit: ' s' },
  interval: { label: 'Conveyor interval', unit: ' s' },
  pace: { label: 'Arm speed', unit: '%' },
  walk: { label: 'Walking speed', unit: ' m/s' },
  swap: { label: 'Time for a swap', unit: ' s' },
  count: { label: 'Batteries', unit: '' },
  way: { label: 'At the station', unit: '' },
  between: { label: 'Work between breakdowns', unit: ' h' },
  repair: { label: 'Repair time', unit: ' min' },
}

const names = (arm: string): Record<Culprit, string> => ({
  machine: 'the machine', belt: 'the conveyor that brings parts', arm: `the arm (${arm})`, mobile: 'the MiR250', change: 'the change of the pallet', battery: 'the battery',
})
const upper = (s: string) => s[0].toUpperCase() + s.slice(1)

/** One sentence that names the bottleneck, with the numbers behind it, and one on what it is worth. */
export function neckText(result: Result, arm: string): [string, string] {
  const { line, outcome, neck, arm: armSeconds, trip, duty } = result
  if (duty) return walkerNeck(result, arm)
  const name = names(arm)
  const cycle = outcome.cycle ? secs(outcome.cycle) : null
  const each = cycle ? `, and a finished part leaves every ${cycle}` : ''
  const why: Record<Culprit, () => string> = {
    machine: () => `it needs ${secs(line.machining + 2 * DOOR_SECONDS)} for each part with its door, the arm ${secs(armSeconds)}${each}`,
    belt: () => `it brings a part every ${secs(line.belt.interval)}, and the arm is busy for only ${secs(armSeconds)} of that${line.machine ? `, the machine for ${secs(line.machining + 2 * DOOR_SECONDS)}` : ''}`,
    arm: () => `it moves for ${secs(armSeconds)} per part and works ${pct(outcome.arm.working)} of the time${each}`,
    mobile: () => `one trip out and back takes ${secs(trip ?? 0)} and carries ${line.trip.count} ${line.trip.count === 1 ? 'part' : 'parts'}${each}`,
    battery: () => `every stop at the station costs time${each}`,
    change: () => `it stops the arm for ${secs(line.change)} after every ${line.stack.columns * line.stack.rows * line.stack.layers} parts`,
  }
  const second = neck.others[0]
  const gain = `If only this were 10% quicker, you would get ${more(neck.gain)} more parts per hour${second ? `. The same for ${name[second.who]} would bring ${second.gain < 0.05 ? 'nothing' : more(second.gain)}` : ''}.`
  return [`${upper(name[neck.who])} is the bottleneck: ${why[neck.who]()}.`, gain]
}

/** The same for a humanoid. Its battery is part of the sentence, because it holds up nobody but itself. */
function walkerNeck({ line, neck, arm: each, duty }: Result, name: string): [string, string] {
  const hours = (s: number) => `${Number((s / 3600).toFixed(1))}\u00a0h`
  const total = line.hours * 3600
  const lost = duty!.lost / total
  if (duty!.stopped !== null) return [`The battery is the bottleneck: without a battery station ${name} stops after ${hours(duty!.stopped)}, and ${pct(lost)} of the shift is lost.`, 'Add a battery station, and it goes on after each stop.']
  const cost = duty!.lost < 1 ? 'needs no battery stop in this time' : `loses ${lost < 0.095 ? (lost * 100).toFixed(1) : Math.round(lost * 100)}% of the shift to its battery`
  const boxes = line.stack.columns * line.stack.rows * line.stack.layers
  const said: Partial<Record<Culprit, string>> = {
    arm: `${upper(name)} is the bottleneck: it needs ${secs(each)} for a box, there and back, and ${cost}.`,
    belt: `The supply of boxes is the bottleneck: a new one comes every ${secs(line.belt.interval)}, and ${name} needs only ${secs(each)} for each. It ${cost}.`,
    change: `The change of the pallet is the bottleneck: it stops ${name} for ${secs(line.change)} after every ${boxes} boxes. It ${cost}.`,
    battery: `The battery is the bottleneck: ${name} ${cost}.`,
  }
  const all = [neck, ...neck.others]
  const by = (who: Culprit) => all.find((o) => o.who === who)?.gain ?? 0
  const gain = (v: number) => (v < 0.05 ? 'nothing' : `${more(v)} more boxes per hour`)
  return [said[neck.who] ?? said.arm!, `If only its walking and lifting were 10% quicker, that would bring ${gain(by('arm'))}. The same for its battery stops: ${gain(by('battery'))}.`]
}

/** Minutes in words, and seconds below one and a half. */
export const minutes = (seconds: number) => (seconds < 90 ? secs(seconds) : `${Math.round(seconds / 60)}\u00a0min`)
/** What is broken down, by its name. */
export const nameOfUnit = ({ who }: Pick<LineFrame['repairs'][number], 'who'>, robot: string, item?: Item) =>
  who === 'arm' ? robot : who === 'machine' ? 'CNC machine' : who === 'mobile' ? 'MiR250' : item ? itemName(item) : 'Conveyor'
/** One sentence for everything that is being repaired, but for the one that does the line. */
const repairText = (f: LineFrame) =>
  f.repairs.filter((r) => r.who !== 'arm').map((r) => `${nameOfUnit(r, '', f.items.find((i) => i.id === r.id))} is being repaired, ${minutes(r.left)} left.`).join(' ')
const own = (f: LineFrame) => f.repairs.find((r) => r.who === 'arm')

export const clock = (seconds: number) => {
  const s = Math.floor(seconds + 1e-6)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

function walkerNow(f: LineFrame, line: Line, name: string): [string, string] {
  const { why } = f.now.arm
  const stage = f.walker!.stage && why === 'act' ? stageWords[f.walker!.stage] : null
  const broken = own(f)
  if (broken) return [`${name} is being repaired`, `It goes on in ${minutes(broken.left)}${f.carried ? ', with the box that it has in its hands' : ''}. Who repairs it is not simulated. ${repairText(f)}`]
  const does: Partial<Record<typeof why, string>> = {
    come: 'walks to the boxes', part: 'waits for a box', place: 'waits for a free place on the belt', pallet: 'waits for an empty pallet',
    toStation: 'walks to the battery station', spare: 'waits for a charged battery', swap: 'changes its battery', charging: 'charges its battery', fromStation: 'walks back to the boxes',
    empty: 'has stopped, because its battery is low',
  }
  const text = [
    stage?.text,
    why === 'swap' && 'Who or what changes the battery is not simulated.',
    `Battery: ${Math.round((f.battery ?? 0) * 100)}%.`,
    repairText(f),
    f.change !== null && `An empty ${line.to.split('-')[0]} comes in ${secs(f.change)}.`,
    f.queue > 1 && `${f.queue} boxes wait on the conveyor.`,
  ].filter(Boolean)
  return [stage ? `${name}: ${stage.label}` : `${name} ${does[why] ?? 'waits'}`, text.join(' ')]
}

/** What happens right now: the arm first, then what is worth knowing about the others. */
export function nowText(f: LineFrame, line: Line, arm: string): [string, string] {
  const { now } = f
  if (f.walker) return walkerNow(f, line, arm)
  const broken = own(f)
  if (broken) return [`${arm} is being repaired`, `It goes on in ${minutes(broken.left)}${f.held ? ', with the part that it holds' : ''}. Who repairs it is not simulated. ${repairText(f)}`]
  const busy = f.held ? (f.items.find((i) => i.id === f.held!.id)?.stage === 'finished' ? 'carries a finished part' : line.machine ? 'carries a raw part' : 'carries a part') : 'moves'
  const why: Record<string, string> = {
    act: busy, part: 'waits for a part', door: 'waits for the door', machine: 'waits for the machine', place: 'waits for a free place on the belt',
    pallet: 'waits for an empty pallet', mobile: 'waits for the MiR250', crossing: 'waits until the MiR250 has passed', end: 'has finished',
  }
  const box: Record<string, string> = {
    run: `The machine is cutting: ${Math.round((f.cutting ?? 0) * 100)}% done.`, closing: 'The door closes.', opening: 'The door opens.',
    unload: 'The machine holds a finished part.', part: 'The machine is empty.',
  }
  const text = [
    repairText(f),
    now.machine && (box[now.machine.why] ?? ''),
    f.change !== null && `An empty pallet comes in ${secs(f.change)}. Who brings it is not simulated.`,
    now.mobile?.why === 'charging' && `The MiR250 charges outside the cell: ${Math.round((f.battery ?? 0) * 100)}%.`,
    now.mobile?.why === 'outside' && `The MiR250 is outside the cell${f.back === null ? '' : `, back in ${secs(f.back)}`}. What happens there is not simulated.`,
    now.mobile?.why === 'drive' && 'The MiR250 is driving.',
    f.queue > 1 && `${f.queue} parts wait on the conveyor.`,
  ].filter(Boolean)
  return [`${arm} ${why[now.arm.why] ?? 'waits'}`, text.join(' ')]
}
