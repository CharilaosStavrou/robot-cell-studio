# Robot Cell Studio

Try real robot arms in 3D, in the browser. Drag the tool and the arm follows.

![The studio with the UR5e](docs/phase-1.png)

**Status: phase 1 of 4.** This version has the scene, the robot gallery and the arm controls. The cell editor, task teaching and cycle-time estimates are not built yet.

Not affiliated with the robot manufacturers. This is not a safety assessment.

## What works now

- Three robots with real geometry: Universal Robots UR5e, KUKA LBR iiwa 14, FANUC CRX-5iA. One click swaps them.
- Drag the tool with a mouse or finger, move it along one axis, turn it, or type a position.
- Joint sliders with the limits from the source models.
- Plain messages when a point is out of reach, needs another tool angle, or puts the arm on the floor.
- Graphics quality: low, medium, high, or automatic.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` makes the static site in `dist`. Vercel detects the Vite setup without extra configuration.

## Where the robots come from

The meshes and joint data come from [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie), at a pinned commit. The license texts are in [`public/licenses`](public/licenses) and on the Credits page of the app.

An offline script turns each MJCF model into one compressed GLB and one JSON file with links, joints, axes, limits and the tool frame:

```bash
tools/fetch-sources.sh
npm run robots:convert
```

What the script changes: it removes triangles while staying within 0.15 mm, adds surface finish values, and trims brand lettering flush with the part it sits on (about half a millimetre high on the CRX). Nothing else about the shape changes.

**Check against the source.** `tools/reference_fk.py` loads the untouched models in MuJoCo and writes 24 poses per robot: zero, start pose, all joints at their lower limits, all at their upper limits, and 20 random ones. The tests compare them with the converted files:

| What | Allowed difference |
| --- | --- |
| Position of every link and the tool, 24 poses | 0.001 mm |
| Rotation of every link and the tool, 24 poses | 0.000001 rad |
| Bounding box of every link mesh in the GLB, 6 poses | 1 mm |

## How the arm follows the tool

The app solves the joint angles numerically (damped least squares with every step held inside the joint limits). If that fails from the current pose, it tries 14 other starting poses. It keeps the tool angle when it can, tilts it as little as it can when it must, and reports "out of reach" when no attempt gets the tool there.

## Limits

- Except for points beyond the maximum flange distance, "out of reach" is a numerical result, not a proof.
- The arm is checked against the floor only. It can pass through itself and through the stand.
- The UR5e elbow is limited to ±180° because the source model says so. The datasheet gives ±360°.
- The UR5e source model rounds some link lengths, by up to 1 mm against the datasheet drawing.
- The reach bubble is the largest distance from the shoulder to the flange, computed from the model. Datasheet reach can be measured to another point.
- Payload, reach and weight are copied from the manufacturer documents linked next to them.

## Lighting

`public/hdri/studio_small_03_512.hdr` is [Studio Small 03](https://polyhaven.com/a/studio_small_03) by Greg Zaal, Poly Haven, CC0. It was reduced and white balanced with `tools/resize_hdri.py`.
