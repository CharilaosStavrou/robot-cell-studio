export type QualityLevel = 'low' | 'medium' | 'high'
export type QualityChoice = 'auto' | QualityLevel

export interface QualitySettings {
  maxDpr: number
  shadowMap: number
  /** Floor reflection resolution, 0 turns it off. */
  reflection: number
  ambientOcclusion: false | 'half' | 'full'
}

export const qualitySettings: Record<QualityLevel, QualitySettings> = {
  low: { maxDpr: 1.25, shadowMap: 1024, reflection: 0, ambientOcclusion: false },
  medium: { maxDpr: 1.5, shadowMap: 2048, reflection: 512, ambientOcclusion: 'half' },
  high: { maxDpr: 2, shadowMap: 4096, reflection: 1024, ambientOcclusion: 'full' },
}

const order: QualityLevel[] = ['low', 'medium', 'high']
export const lower = (level: QualityLevel): QualityLevel => order[Math.max(0, order.indexOf(level) - 1)]

/** A frame may take this long before Auto gets lighter: 50 frames per second on a computer, 32 on a phone. */
export const budget = (touch: boolean) => (touch ? 31 : 20)
/** Below the lowest level, Auto still makes the picture itself smaller, step by step. */
export const smaller = (sharpness: number) => (sharpness > 0.8 ? 0.8 : 0.65)

/** First guess, before a single frame has been measured. */
export function guessQuality(device: { renderer: string; cores: number; touch: boolean }): QualityLevel {
  if (/swiftshader|llvmpipe|software|basic render/i.test(device.renderer)) return 'low'
  if (device.touch) return device.cores >= 8 ? 'medium' : 'low'
  if (/intel|uhd|iris/i.test(device.renderer) || device.cores <= 4) return 'medium'
  return 'high'
}

/**
 * Watches frame times while something moves and asks for a lower level when the
 * average stays above the budget. Idle gaps must not be pushed: the scene only draws
 * on demand, so a pause is not a slow frame.
 */
export class FrameWatch {
  private times: number[] = []
  private readonly budgetMs: number
  private readonly window: number

  constructor(budgetMs = 24, window = 40) {
    this.budgetMs = budgetMs
    this.window = window
  }

  /** Returns true when the level should drop. */
  push(ms: number): boolean {
    this.times.push(ms)
    if (this.times.length < this.window) return false
    // The slowest tenth is ignored: loading hiccups are not a slow graphics card.
    const sorted = [...this.times].sort((a, b) => a - b).slice(0, Math.floor(this.window * 0.9))
    this.times = []
    return sorted.reduce((a, b) => a + b, 0) / sorted.length > this.budgetMs
  }

  reset() {
    this.times = []
  }
}
