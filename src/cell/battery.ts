/**
 * The battery of the MiR250. Its data sheet gives how long it lasts while it drives, with full
 * payload and with none, how long it lasts standing, and how fast it charges at best. The app
 * needs no more than these four numbers: what is used is the time, divided by how long it lasts.
 */
import { mirSpecs } from '../robots/catalog.ts'

const HOUR = 3600
/** Share of the battery used per second of driving. Between no load and full payload it is assumed to rise evenly. */
export function driveRate(load: number): number {
  const [empty, full] = [1 / mirSpecs.runEmpty.value, 1 / mirSpecs.runFull.value]
  return (empty + (full - empty) * Math.min(1, Math.max(0, load / mirSpecs.payload.value))) / HOUR
}
export const STAND_RATE = 1 / mirSpecs.standby.value / HOUR
/** "1:16" means: one minute at the charger is worth 16 minutes of driving with full payload. */
export const CHARGE_RATE = (mirSpecs.charging.value / mirSpecs.runFull.value) / HOUR

export interface BatterySetup {
  /** Shares of a full battery: at the start of the run, below which it goes to charge, and when it stops charging. */
  start: number
  low: number
  full: number
}
/** Nothing official says when to charge, so these are only a sensible start. */
export const usualBattery: BatterySetup = { start: 1, low: 0.2, full: 0.9 }

/** What a taught trip takes out of the battery, as a share of it. */
export const tripUse = (driving: number, standing: number, load: number) => driving * driveRate(load) + standing * STAND_RATE
