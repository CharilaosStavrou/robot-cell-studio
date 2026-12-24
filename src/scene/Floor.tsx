import { MeshReflectorMaterial } from '@react-three/drei'
import { useMemo } from 'react'
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import type { QualitySettings } from '../state/quality.ts'

const SIZE = 60
const SLAB = 4 // metres between expansion joints

/** Tileable smooth noise in 0..1. */
function noise(size: number, cells: number, seed: number) {
  let s = seed
  const grid = Array.from({ length: cells * cells }, () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  })
  const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]
  const ease = (t: number) => t * t * (3 - 2 * t)
  return (px: number, py: number) => {
    const x = (px / size) * cells
    const y = (py / size) * cells
    const [ix, iy] = [Math.floor(x), Math.floor(y)]
    const [fx, fy] = [ease(x - ix), ease(y - iy)]
    const a = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx
    const b = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx
    return a * (1 - fy) + b * fy
  }
}

/** Polished concrete, drawn once: soft clouding, fine grain and a sawn joint. */
function concrete() {
  const size = 1024
  const make = () => Object.assign(document.createElement('canvas'), { width: size, height: size })
  const [colorCanvas, roughCanvas] = [make(), make()]
  const color = colorCanvas.getContext('2d')!
  const rough = roughCanvas.getContext('2d')!
  const c = color.createImageData(size, size)
  const r = rough.createImageData(size, size)
  const layers = [noise(size, 5, 3), noise(size, 14, 8), noise(size, 45, 21), noise(size, 300, 5)]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const cloud = layers[0](x, y) * 0.5 + layers[1](x, y) * 0.3 + layers[2](x, y) * 0.2
      const v = 186 + (cloud - 0.5) * 13 + (layers[3](x, y) - 0.5) * 8
      c.data.set([v, v, v, 255], i)
      const g = 172 + (cloud - 0.5) * 60
      r.data.set([g, g, g, 255], i)
    }
  }
  color.putImageData(c, 0, 0)
  rough.putImageData(r, 0, 0)
  color.fillStyle = 'rgba(60, 64, 68, 0.5)'
  color.fillRect(0, 0, size, 1.5)
  color.fillRect(0, 0, 1.5, size)
  const texture = (canvas: HTMLCanvasElement) => {
    const t = new CanvasTexture(canvas)
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(SIZE / SLAB, SIZE / SLAB)
    t.anisotropy = 8
    return t
  }
  const map = texture(colorCanvas)
  map.colorSpace = SRGBColorSpace
  return { map, roughnessMap: texture(roughCanvas) }
}

export function Floor({ reflection, color, polished }: { reflection: QualitySettings['reflection']; color: string; polished: boolean }) {
  const { map, roughnessMap } = useMemo(concrete, [])
  // The clouds in the polish only look right in a bright room. In a dark one they would be spots of light.
  const look = polished ? { map, roughnessMap, roughness: 0.85 } : { map, roughness: 0.92 }
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2, 0, 2]} receiveShadow>
      <planeGeometry args={[SIZE, SIZE]} />
      {reflection ? (
        <MeshReflectorMaterial
          key={`${reflection} ${polished}`}
          {...look}
          resolution={reflection}
          blur={[420, 160]}
          mixBlur={1.4}
          mixStrength={0.4}
          mirror={0.3}
          depthScale={0.9}
          minDepthThreshold={0.2}
          maxDepthThreshold={1.3}
          color={color}
          metalness={0}
        />
      ) : (
        <meshStandardMaterial key={String(polished)} {...look} color={color} />
      )}
    </mesh>
  )
}
