/** Seconds in words, exact to a tenth below ten. */
export const secs = (s: number) => (s >= 10 ? `${Math.round(s)}\u00a0s` : `${Number(s.toFixed(1))}\u00a0s`)
