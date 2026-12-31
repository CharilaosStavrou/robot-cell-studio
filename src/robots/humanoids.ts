/**
 * The humanoid robots. This file and everything that needs it is loaded only when a humanoid is
 * in the cell, so that nobody else pays for it.
 */
import type { HumanoidModel } from '../kinematics/model.ts'
import apolloData from './data/apollo.json'
import g1Data from './data/g1.json'

export type HumanoidId = 'apollo' | 'g1'
export const humanoids = { apollo: apolloData, g1: g1Data } as unknown as Record<HumanoidId, HumanoidModel>
export const humanoidIds = Object.keys(humanoids) as HumanoidId[]
