import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Color, ShaderMaterial } from 'three'
import type { Mesh } from 'three'
import { armModel } from '../robots/models.ts'
import { useCell } from '../state/cell.ts'
import { STAND_HEIGHT, useStudio } from '../state/store.ts'
import { reducedMotion } from './motion.ts'
import { GUIDE_LAYER, colors } from './theme.ts'

/** A thin bubble at the largest distance the flange can have from the shoulder. */
export function Reach() {
  const model = useStudio((s) => armModel(s.robotId, s.gripper, s.hand))
  const place = useCell((s) => s.place)
  const mesh = useRef<Mesh>(null)
  const material = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: new Color(colors.accent) }, strength: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vNormal2; varying vec3 vView; varying float vHeight;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vec4 view = viewMatrix * world;
            vNormal2 = normalize(normalMatrix * normal);
            vView = normalize(-view.xyz);
            vHeight = world.y;
            gl_Position = projectionMatrix * view;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 tint; uniform float strength;
          varying vec3 vNormal2; varying vec3 vView; varying float vHeight;
          void main() {
            if (vHeight < 0.002) discard;
            float rim = pow(1.0 - abs(dot(normalize(vNormal2), normalize(vView))), 4.0);
            // A bright line where the bubble meets the floor.
            float contact = 1.0 - smoothstep(0.0, 0.012, vHeight);
            gl_FragColor = vec4(tint, strength * (0.025 + 0.42 * rim + 0.6 * contact));
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )

  useFrame(({ invalidate }, dt) => {
    const { showReach, status } = useStudio.getState()
    const bad = status === 'out-of-reach'
    const goal = bad ? 1 : showReach ? 0.8 : 0
    const u = material.uniforms
    if (goal > 0) (u.tint.value as Color).set(bad ? colors.bad : colors.accent)
    const next = reducedMotion() ? goal : u.strength.value + (goal - u.strength.value) * Math.min(1, dt * 9)
    u.strength.value = Math.abs(goal - next) < 0.01 ? goal : next
    if (u.strength.value !== goal) invalidate()
    if (mesh.current) mesh.current.visible = u.strength.value > 0
  })

  return (
    <mesh
      ref={mesh}
      layers={GUIDE_LAYER}
      position={[place.x, STAND_HEIGHT + model.reach.center[2], -place.y]}
      scale={model.reach.radius}
      material={material}
      renderOrder={5}
    >
      <sphereGeometry args={[1, 96, 64]} />
    </mesh>
  )
}
