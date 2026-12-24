import { EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

export default function Effects({ ambientOcclusion }: { ambientOcclusion: 'half' | 'full' }) {
  return (
    <EffectComposer multisampling={4}>
      <N8AO
        aoRadius={0.22}
        distanceFalloff={0.35}
        intensity={2.2}
        color="#1b2026"
        halfRes={ambientOcclusion === 'half'}
        quality={ambientOcclusion === 'half' ? 'medium' : 'high'}
      />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    </EffectComposer>
  )
}
