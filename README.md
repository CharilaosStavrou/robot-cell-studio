# Robot Cell Studio

Design a robot cell in the browser, with real robot models. Pick an arm, place tables, conveyors and machines around it, see what it can reach and carry, teach it a pick-and-place task without code, let a mobile robot drive the parts away, and run the cell for a whole shift to find out what holds it up.

![A MiR250 brings raw parts, a UR10e loads and unloads a CNC machine, and the panel shows parts per hour and the bottleneck](docs/production.gif)

**Status: phase 4 of 4 has begun.** This version has the scene, six robot arms, a gripper, the cell editor, the payload check, teaching and playing a task with the arm, a MiR250 that drives along a drawn path, and production with a CNC machine and conveyors. Comparing robots and the guided tour come next.

Not affiliated with the robot manufacturers. This is not a safety assessment. All times are estimates. Breakdowns and people are not simulated.

## What works now

- Six arms with real geometry, swapped with one click, each with or without the Robotiq 2F-85 gripper:

  | Arm | Payload | Reach | Weight |
  | --- | --- | --- | --- |
  | Universal Robots UR5e | 5 kg | 850 mm | 20.7 kg |
  | Universal Robots UR10e | 12.5 kg | 1300 mm | 33.3 kg |
  | KUKA LBR iiwa 14 | 14 kg | 820 mm | 29.9 kg |
  | FANUC CRX-5iA | 5 kg | 994 mm | 25 kg |
  | Franka Emika Panda | 3 kg | 855 mm | about 18 kg |
  | ABB IRB 1200-5/0.9 | 5 kg | 901 mm | 54 kg |

  The app links the manufacturer document next to each set of values.
- Drag the tool with a mouse or finger and the arm follows. Joint sliders show the limits.
- Drag tables, conveyors, boxes, pallets, fences, a generic CNC machine and a MiR250 into the cell. Move, turn, resize, snap, duplicate and delete them, with undo and redo.
- Every box has a weight, with three ready-made parts. A bar shows the load of gripper and part against the rated payload, and a part that cannot be picked says why.
- "Which robot fits?" checks every arm for one part and one destination, ranks them with reasons, and swaps the arm in with one click.
- "Teach a task": click a part, then its destination. The app plans the whole movement, checks it for collisions and plays it on a timeline with an estimated cycle time. A grid fills a pallet with many parts.
- When a task is impossible, the app says why and offers a fix that it has already planned to the end: another arm, a table that moves closer, a free spot, another order.
- Draw a path for the MiR250 by clicking on the floor, in 3D or 2D. Its points can be moved, added and deleted. At a point it can load, unload or wait, and each arm task can be linked to such a station.
- One timeline plays both robots together, with a row for each and the seconds each one waits. When the path is blocked, the app names what is in the way and offers a free route if it finds one.
- "Production": parts arrive on a conveyor or on the MiR250, the arm moves them, a CNC machine with an automatic door works on them, and they leave on a conveyor, a pallet or the MiR250. The app runs a whole shift in a moment and shows parts per hour, cycle time, how long each one works, waits and is blocked, and the bottleneck in one sentence.
- "What if?": change the machine time, the conveyor interval or the arm speed, and see before and after side by side.
- A start screen with six examples: a full line with a MiR250, machine tending, a conveyor that feeds a pallet, a UR10e that loads a MiR250, a UR10e that fills a pallet, and a part that is too heavy for the UR5e.
- One button flies between 3D and a 2D plan with dimensions and reach circles.
- Clear warnings when objects overlap, and when the arm passes through itself, its stand, the floor or an object.
- The cell is kept in the browser. Save several by name, or export and import them as JSON.
- Graphics quality low, medium, high or automatic, an optional frame rate counter, and a performance test of 15 seconds with a result to copy, all in the settings.

| Key | What it does |
| --- | --- |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo, redo |
| Ctrl+D | Duplicate |
| Delete | Delete the object or the point of the path |
| R, Shift+R | Turn by 15° |
| Arrow keys, with Shift | Move by 50 mm, by 1 mm |
| Esc | Clear the selection |

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` makes the static site in `dist`. Vercel detects the Vite setup without extra configuration.

## Where the robots come from

The UR5e, UR10e, iiwa 14, CRX-5iA, Panda and 2F-85 come from [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie), the IRB 1200 from [ros-industrial/abb](https://github.com/ros-industrial/abb) and the MiR250 from [DFKI-NI/mir_robot](https://github.com/DFKI-NI/mir_robot), each at a pinned commit. The license texts are in [`public/licenses`](public/licenses) and on the Credits page of the app.

An offline script turns each MJCF or URDF model into one compressed GLB and one JSON file with links, joints, axes, limits, the tool frame and simplified shapes:

```bash
tools/fetch-sources.sh
npm run robots:convert
```

What the script changes: it removes triangles while staying within 0.15 mm, adds surface finish values, and removes brand lettering: raised letters are removed (half a millimetre high on the CRX, up to 8 mm on the IRB 1200), engraved ones on the UR joint caps are filled (at most 0.5 mm deep), flush ones take the colour of the part around them. Nothing else about the shape changes.

**Check against the source.** `tools/reference_fk.py` loads the untouched models in MuJoCo and writes 24 poses per robot: zero, start pose, all joints at their lower limits, all at their upper limits, and 20 random ones. The tests compare them with the converted files:

| What | Allowed difference |
| --- | --- |
| Position of every link and the tool, 24 poses | 0.001 mm |
| Rotation of every link and the tool, 24 poses | 0.000001 rad |
| Bounding box of every link mesh in the GLB, 6 poses | 1 mm (9 mm on the IRB 1200 forearm, where the logo was) |

## How the arm follows the tool

The app solves the joint angles numerically (damped least squares with every step held inside the joint limits). It starts from the present pose and keeps that posture as long as the tool can stay on the path, tilting it a little if needed. Only when the present posture is at a dead end does it try 14 other starting poses.

The arm never jumps into another posture. It stops, says so, and waits until you let go. Then it takes the closest posture with a free way and moves there with all joints together, in a straight line in joint space, at no more than half the maximum joint speed in the datasheet. If no direct way is free, it tries to go through its start pose. If that is not free either, it stays where it is and names what is in the way. The way is checked in steps in which no point of the arm travels more than 20 mm, and the end pose must be free of collisions.

`tests/drag.test.ts` drags every arm along six paths of 1.1 m, out and back, in 9 mm steps, and prints the largest joint change between two steps. While the posture is kept, that is 20° at most. `tests/swing.test.ts` repeats the drags through the state of the app and checks joint speeds and collisions in every frame of a posture change.

## How the payload check works

`checkPart` in `src/cell/load.ts` is the only place that decides whether an arm can pick a part. The bar, the marks in the scene, the ranking and task teaching use it.

- Load = weight of the 2F-85 (0.925 kg) + weight of the part. Up to 80 % of the rated payload is green, up to 100 % amber, above that red.
- The gripper has limits of its own: 5 kg, and 85 mm between the fingers.
- For "Which robot fits?", every arm stands where yours does and grips the part from above, across a side that fits between the fingers. The solver starts from 40 poses per grip and prefers one without a collision.
- Order: arms that fit with load to spare, arms above 80 %, arms that touch something, arms that fail. Within a group the smaller payload comes first, then the shorter reach. Among arms that fail, the nearest miss comes first.

The metal part is a block of 120 × 80 × 60 mm in solid steel, which gives 4.5 kg. The weights of the carton and the crate are examples.

## How a task is planned

![Which robot fits: a 4.5 kg steel part, a conveyor and a table, with every arm ranked](docs/which-robot-fits.png)

![A UR10e takes three metal parts from a table to a pallet, shown at four times the speed](docs/teach-and-play.gif)

A task is a list of parts with a destination each. For every part the planner (`src/cell/planner.ts`) builds approach, grip, lift, move, place, release and retreat, and at the end the way back to the start.

1. **Shared checks first.** Payload, gripper and reach use the same functions as the payload bar and "Which robot fits?".
2. **Ways to hold the part.** Every way of gripping from above is tried with several postures of the arm. Postures close to the start pose come first.
3. **Routes.** The direct way comes first. If it is blocked, the planner tries lifting 200, 350 and 500 mm, a straight line, over the top, around the robot on both sides, and through the start pose.
4. **Collisions.** The whole way is checked in steps in which no point of the arm travels more than 20 mm, 5 mm close to a part. The carried part is checked too. While travelling, everything keeps 10 mm away from everything else. A plan that touches something is never played.
5. **When nothing works,** the planner leaves out one object at a time. The one that makes the difference is named as what blocks the way.

Each movement is one smooth curve through its joint poses, with no jump in position, speed or acceleration. Planning runs in a worker, so the page stays responsive. Any change of the cell marks the plan as outdated and starts a new one.

**The cycle time is an estimate.** It rests on these values:

| Value | Where it comes from |
| --- | --- |
| Joint speed: at most 50 % of the highest | Official datasheets and product pages. For the iiwa 14 it is KUKA's [product page](https://my.kuka.com/s/product/lbr-iiwa-14-r820/01t58000002hnktAAA?language=en_US), "Speed with rated payload" |
| Time to get up to that speed: 0.5 s | Assumption. The datasheets give no joint acceleration |
| Tool speed: 1 m/s, and 0.25 m/s straight up or down at a part | Assumption |
| Finger speed: 100 mm/s | Assumption. The 2F-85 manual allows 20 to 150 mm/s |
| Time for the grip to build up or let go: 0.3 s | Assumption |

`tests/planner.test.ts` plays plans for all six arms in small time steps and checks limits, speeds, acceleration, collisions and the final position a second time, separately from the planner.

## How the mobile robot drives

![A MiR250 drives to a UR10e, waits while the arm loads three metal parts, and takes them to a second table](docs/mobile-robot.gif)

`src/cell/drive.ts` plans the way of the MiR250 and `src/cell/shift.ts` the time table of both robots.

- **Movement.** The MiR250 has two driven wheels, so it always faces the way it drives. It takes a corner in a curve when there is room. It stops and turns on the spot at stations, at sharp corners, and where a curve would touch something.
- **Working together.** The arm puts parts on the robot, or takes them off, only while the robot stands at the station that the task is linked to. The robot leaves when the arm is clear of it. Other work of the arm goes on while the robot drives, if the two keep apart at every moment. Otherwise one of them waits.
- **Load.** Everything on top counts against the official 250 kg, also a part that stands on another part. A part must not reach over the edge of the 800 × 580 mm top.
- **Collisions.** The whole way is checked with everything on top, against objects, the fence, the stand and the arm, with 20 mm of room. The app names what blocks the way.
- **Free route.** The app searches a grid of 200 mm for a way around, straightens it, and plans the whole task with it before it offers it.

| Value | Where it comes from |
| --- | --- |
| Top speed 2.0 m/s, payload 250 kg, top 800 × 580 mm | [Mobile Industrial Robots](https://mobile-industrial-robots.com/products/robots/mir250/specifications) |
| Speeding up and slowing down: 0.3 m/s² | Assumption. The page gives no value, and copies of data sheets at dealers do not agree |
| Turning: at most 1 rad/s | Assumption. The open [ROS driver](https://github.com/DFKI-NI/mir_robot/blob/noetic/mir_navigation/config/dwb_local_planner_params.yaml) of this robot family uses the same value |
| Sideways acceleration in a curve: at most 0.5 m/s² | Assumption |

The manufacturer asks for a corridor of 1450 mm in the default setup, which is 435 mm on each side of the robot. Only with the smallest footprint setting and muted protective fields are 850 mm enough. The app says so when a spot is tighter than 1450 mm, but does not stop you.

`tests/mobile.test.ts` plays plans in small time steps and checks the speeds, the collisions and that nobody touches the parts while the robot drives, separately from the planner.

## How production is worked out

1. **Movements.** Every movement the line needs is planned once by the same planner as a taught task, with the same collision checks (`src/cell/acts.ts`). Movements repeat, so a pallet of 24 places needs 24 of them for the whole shift.
2. **The run.** `src/cell/production.ts` puts these durations in order: who has to wait for what, part by part, until the time is over. Eight hours take a few milliseconds, because nothing is drawn.
3. **Playback.** `src/cell/lineFrame.ts` works out how the cell looks at any second of the run. What you see is the run behind the numbers.

- **Machine.** The arm enters only when the door is fully open, and the door moves only when the arm is back in its waiting pose. A part is raw until the machining time is over.
- **Conveyor.** A sensor stops each part where the arm picks it. The next ones close up behind it. When the belt is full, new parts have to wait outside, and the app says for how much of the time.
- **Pallet.** When it is full, the arm waits until an empty one is there. **MiR250:** it drives in, stands while the arm works, and leaves with the finished parts while the machine works on the last one. What happens to the pallet and to the MiR250 outside the cell is only a time that you set.
- **Working** means moving, cutting or moving the door. **Waiting** means there is nothing to do yet. **Blocked** means that a part is ready but has no place to go, or something is in the way.
- **Bottleneck.** Each one is made 10 % quicker in turn. The one that brings the most extra parts per hour is named, with the gain.

| Value | Where it comes from |
| --- | --- |
| Arm speed: 50 % of the joint speed in the datasheet, can be changed | Same as for a taught task |
| Door: 2 s each way | Assumption. The machine is a generic shape |
| Machine time, conveyor speed and interval, time to change a pallet, time of the MiR250 outside | You set them. The values in the examples are made up |
| 40 mm between parts in a queue | Assumption |

`tests/production.test.ts` and `tests/line.test.ts` compare the results with sums that can be done by hand. For machine tending, the cycle time must be loading + door + machining + door + unloading. They also go through the played run in small steps and check collisions, joint speeds, that no part jumps, and that only an arm ever moves a part in or out of the machine.

## How collisions are found

Every link is replaced by a few convex shapes with at most a few dozen corners, and every object by boxes. The app checks which of them overlap in the pose you see (GJK distance). Two links that are more than two apart count as touching from 5 mm.

Compared with the exact source meshes in 300 random poses per arm (python-fcl), the simplified shapes found 92 of 94 real self-collisions on the UR5e and UR10e and all 47 on the other four arms. They also gave 8 early warnings, with at most 15 mm of air left.

## Limits

- This is not a safety assessment. The simplified shapes can miss a light touch. The ways of a task and of a posture change are checked. When you drag the tool, only the pose you see is.
- The payload check compares rated payload only. Centre of gravity, speed and acceleration also matter, so check the payload diagram of the manufacturer.
- "Which robot fits?" checks the two end poses, not the way between them. "Teach a task" checks the way as well.
- "No way found" means that none of the routes above works. It does not prove that there is none.
- The cycle time leaves out delays in the controller, cameras, and the effect of the load on speed.
- Production leaves out breakdowns, breaks, tool changes, quality checks, rejected parts and people. Every part takes exactly the same time. A real line makes fewer parts.
- Production has one arm, at most one machine and one MiR250. The arm holds one part at a time.
- The MiR250 follows the drawn path exactly. The real robot finds its own way, slows down near people and objects, and stops with an error of some centimetres. Its scanners, people, traffic, the battery, tipping and sliding parts are not simulated.
- One MiR250 per cell for now. Loading or unloading at a station without an arm task only takes time: the parts stay on the robot.
- The app looks for a free route with the robot facing the way it drives. "No free route" does not prove that there is none.
- Browsers round numbers slightly differently. When a way just keeps its 10 mm, one browser can take it and another a longer one, so the cycle time can differ a little.
- Parts are gripped from above only, and turned by 0° or 90° against their destination.
- Except for points beyond the maximum distance, "out of reach" is a numerical result, not a proof.
- The elbow of the UR5e and UR10e stops at ±180° here, although the datasheet allows ±360°. The source model and the ROS driver from Universal Robots use ±180°, because beyond that the elbow runs into the shoulder.
- The UR5e source model rounds some link lengths, by up to 1 mm against the datasheet drawing.
- The reach circles are computed from the model. The solid one is the farthest the tool can get. The dashed one is for a tool that points straight down at the height shown. Datasheet reach can be measured to another point.
- The gripper is mounted without the adapter plate some robots need. The weight of such a plate is not counted.
- The MiR250 model is 303 mm high, the datasheet says 300 mm. The app uses the model. The 352 mm in earlier versions was wrong: the source file sets the top of both robots to the height of the MiR100.
- Tables, conveyor, pallet, fence and CNC machine are generic shapes, not products.

## Lighting

`public/hdri/studio_small_03_512.hdr` is [Studio Small 03](https://polyhaven.com/a/studio_small_03) by Greg Zaal, Poly Haven, CC0. It was reduced and white balanced with `tools/resize_hdri.py`.
