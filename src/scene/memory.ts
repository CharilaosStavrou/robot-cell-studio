/** What the rest of the app may ask of the camera. Both are null while there is no 3D view. */
export const cameraMemory: {
  /** Remembers where the camera is, and returns a function that puts it back there. */
  keep: (() => () => void) | null
  /** A clean picture of the cell without handles and labels, cut to this shape. */
  picture: ((width: number, height: number) => HTMLCanvasElement | null) | null
} = { keep: null, picture: null }
