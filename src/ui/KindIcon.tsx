import type { Kind } from '../cell/items.ts'

/** Small line drawings for the palette, all from the same angle. */
const paths: Record<Kind, string> = {
  table: 'M4 14 20 8l16 6-16 6zM4 14v12M36 14v12M20 20v13M4 14l16 6 16-6',
  conveyor: 'M3 20 25 9l12 5-22 11zM3 20v4l12 5V25M37 14v4L15 29M7 26v6M19 28v5M33 21v6M11 17l10 4M18 13.500l10 4',
  box: 'M8 14 20 9l12 5v13l-12 6-12-6zM8 14l12 6 12-6M20 20v13M14 11.500l12 5.500v5',
  pallet: 'M3 20 20 12l17 8-17 8zM3 20v4l17 8v-4M37 20v4l-17 8M8.500 17.500l17 8M14.500 14.700l17 8M9 23v3.500M31 23v3.500',
  fence: 'M6 12v21M34 8v21M6 14l28-4M6 31l28-4M11 13.300v17M16 12.600v17M21 11.900v17M26 11.100v17M30.500 10.500v17',
  cnc: 'M6 12 22 6l13 5v19l-15 6-14-6zM6 12l14 5 15-6M20 17v19M8.500 16l8 3v8l-8-3zM24 19.500l7-2.800v4l-7 2.800z',
  mir: 'M4 20 24 12l12 6-19 9zM4 20v6l13 7v-6M36 18v6l-19 9M8 25.500l5 2.700M27 22.500l4-1.900',
}
export const KindIcon = ({ kind }: { kind: Kind }) => (
  <svg viewBox="0 0 40 40" className="kind-icon" aria-hidden>
    <path d={paths[kind]} />
  </svg>
)
