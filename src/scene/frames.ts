/** Three frames: robot base (Z up), cell (Z up, on the floor) and world (three.js, Y up). */
import { Vector3 } from 'three'
import { STAND_HEIGHT } from '../cell/check.ts'
import type { Place } from '../cell/check.ts'
import { toCell, toItem } from '../cell/items.ts'
import type { Vec3 } from '../kinematics/math.ts'

export const cellToWorld = ([x, y, z]: Vec3) => new Vector3(x, z, -y)
export const baseToCell = (p: Vec3, place: Place): Vec3 => [...toCell(place, p[0], p[1]), p[2] + STAND_HEIGHT]
export const baseToWorld = (p: Vec3, place: Place) => cellToWorld(baseToCell(p, place))
export const worldToBase = (v: Vector3, place: Place): Vec3 => [...toItem(place, v.x, -v.z), v.y - STAND_HEIGHT]
export const dirToWorld = (d: Vec3, { turn }: Place) => cellToWorld([...toCell({ x: 0, y: 0, turn }, d[0], d[1]), d[2]])
