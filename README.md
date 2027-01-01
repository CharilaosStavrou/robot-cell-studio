# Robot Cell Studio

![A MiR250 brings raw parts, a UR10e loads and unloads a CNC machine, and the panel shows parts per hour and the bottleneck](docs/production.gif)

### [Open the live app: robot-cell-studio.vercel.app](https://robot-cell-studio.vercel.app)

Runs in the browser, on a laptop or a phone. No login and no installation. Your cell stays in your browser.

## What problem it solves

Before a company buys a robot, someone has to answer simple questions. Which arm can lift this part and reach both places? Does it fit between the table and the machine? How many parts per hour come out, and what holds the line up? The usual tools for this are made for specialists.

Robot Cell Studio gives a first answer in minutes, to someone who has never touched a robot. You drag real robot models into a cell, click a part and then its destination, and watch the arm do it. Every movement is planned with the real joint limits and checked for collisions before it plays. When something does not work, the app says why and offers a fix.

It is a tool for learning and for a first plan. It is not a safety assessment, all times are estimates, people are not simulated, and breakdowns only when you set them. Not affiliated with the robot manufacturers.

## What you can do

- Six arms with real geometry, swapped with one click, each with the Robotiq 2F-85 gripper, a generic vacuum gripper or none:

  | Arm | Payload | Reach | Weight |
  | --- | --- | --- | --- |
  | Universal Robots UR5e | 5 kg | 850 mm | 20.7 kg |
  | Universal Robots UR10e | 12.5 kg | 1300 mm | 33.3 kg |
  | KUKA LBR iiwa 14 | 14 kg | 820 mm | 29.9 kg |
  | FANUC CRX-5iA | 5 kg | 994 mm | 25 kg |
  | Franka Emika Panda | 3 kg | 855 mm | about 18 kg |
  | ABB IRB 1200-5/0.9 | 5 kg | 901 mm | 54 kg |

  The app links the manufacturer document next to each set of values.
- Two humanoids, one per cell, that walk to a box, lift it with both hands, carry it and put it down:

  | Humanoid | Lifts | Weight | Height | Battery |
  | --- | --- | --- | --- | --- |
  | [Apptronik Apollo](https://apptronik.com/news-collection/apptronik-unveils-apollo), the first one of August 2023 | 25 kg (55 lb) | 72.6 kg (160 lb) | 173 cm (5 ft 8 in) | 4 h, can be swapped |
  | [Unitree G1 EDU](https://www.unitree.com/g1) | about 3 kg per arm. The app takes 3 kg for both hands together | about 35 kg | 132 cm | about 2 h |
- Drag the tool with a mouse or finger and the arm follows. Joint sliders show the limits.
- Drag tables, conveyors, boxes, pallets, fences, a generic CNC machine, a MiR250, a humanoid and its battery station into the cell. Move, turn, resize, snap, duplicate and delete them, with undo and redo.
- Every box has a weight, with three ready-made parts. A bar shows the load of gripper and part against the rated payload, and a part that cannot be picked says why.
- "Which robot fits?" checks every arm for one part and one destination, ranks them with reasons, and swaps the arm in with one click.
- "Teach a task": click a part, then its destination. The app plans the whole movement, checks it for collisions and plays it on a timeline with an estimated cycle time. A grid fills a pallet with many parts.
- Choose who does a part, the arm or the humanoid. Both work in one cell at the same time, and one waits when they would come too close.
- When a task is impossible, the app says why and offers a fix that it has already planned to the end: another arm, a table that moves closer, a free spot, another order.
- Draw a path for the MiR250 by clicking on the floor, in 3D or 2D. Its points can be moved, added and deleted. At a point it can load, unload or wait, and each arm task can be linked to such a station.
- One timeline plays all robots together, with a row for each and the seconds each one waits. When the path is blocked, the app names what is in the way and offers a free route if it finds one.
- "Production": parts arrive on a conveyor or on the MiR250, the arm moves them, a CNC machine with an automatic door works on them, and they leave on a conveyor, a pallet or the MiR250. The app runs a whole shift in a moment and shows parts per hour, cycle time, how long each one works, waits and is blocked, and the bottleneck in one sentence.
- A humanoid can do the line instead of the arm: from a conveyor or a table onto a pallet, a conveyor or a table. It walks to a battery station when its battery is low. The app shows the battery over the shift and the time that it costs.
- "What if?": change the machine time, the conveyor interval or the arm speed, and for a humanoid the walking speed, the swap time, the number of batteries, or charging instead of swapping. See before and after side by side.
- Breakdowns, off by default: set how long a robot, a machine, a conveyor or the MiR250 works until it breaks down and how long a repair takes. The app runs 200 shifts and shows the average, the range that 8 of 10 of them fall into, and any one of them in 3D and on the timeline.
- OEE of the robot, with a bar from the planned time down to good boxes, the minutes of each loss, and the biggest loss in one sentence.
- "Compare robots": the same task with two arms, side by side and in step, with cycle time, parts per hour, payload margin and reach margin.
- "Humanoid or arm?": the same boxes, from the same place to the same places, with an arm on one side and Apollo or the G1 on the other. One sentence gives the boxes of a whole shift and the main reason, and one bar for each side shows what the time for a box is made of.
- Cost and payback in "Humanoid or arm?": type in your own prices and see how many robots each side needs, the cost per year and per box, the payback against work by hand, what the humanoid may cost to be as cheap as the arm, and from how many boxes each way is cheaper. The app knows no prices.
- A guided tour of 30 seconds and nine examples that open at once, because their movements are planned in advance.
- Share a cell as a link that holds the whole cell, as a JSON file, or as a PDF with picture, layout, results and assumptions, and a second page about the cost when you filled it in.
- A light and a dark studio, ready-made views, and a slow orbit without controls for a screen recording.
- One button flies between 3D and a 2D plan with dimensions, reach circles, the way of the humanoid and its footsteps for one box.
- Clear warnings when objects overlap, and when the arm passes through itself, its stand, the floor or an object.
- The cell is kept in the browser. Save several by name, or export and import them as JSON.
- Graphics quality low, medium, high or automatic, an optional frame rate counter, and a performance test of 15 seconds with a result to copy, all in the settings. It plays the full line, or the example with the humanoid when your cell has one.

![The same task with a UR5e and an IRB 1200, side by side and in step](docs/compare-robots.gif)

![Humanoid or arm: a UR10e and Apollo put the same cartons onto a pallet, with the boxes of an 8-hour shift and the time for one box](docs/humanoid-or-arm.jpg)

Everything on the page works with the keyboard. "Credits and method" in the settings lists the keys: N goes from object to object, the arrow keys move it, Space plays, 1 to 4 change the view and O starts the orbit.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` makes the static site in `dist`. Vercel detects the Vite setup without extra configuration.

After a change to an example or to the planner, run `npm run examples:plan`. It plans the examples again and stores the movements in `src/cell/plans`. A test plans them all from scratch and fails when a stored plan no longer matches.

## How it works, in short

1. **Models.** A script converts the source models once, offline, into small files with shapes, joints, limits and simplified collision shapes.
2. **Movement.** The app solves the joint angles for a tool position numerically and stays inside the joint limits.
3. **Planning.** For each part it tries several ways to hold it and several routes, checks all of them for collisions, and times the best one with the joint speeds from the datasheet.
4. **Production.** It puts the planned movements in order for a whole shift: who waits for whom, and what holds up the line.

It is a static page: React, TypeScript, three.js with react-three-fiber, Zustand. Planning runs in web workers, so the page stays responsive.

## Where the robots come from

The UR5e, UR10e, iiwa 14, CRX-5iA, Panda, 2F-85, Apollo and G1 come from [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie), the IRB 1200 from [ros-industrial/abb](https://github.com/ros-industrial/abb) and the MiR250 from [DFKI-NI/mir_robot](https://github.com/DFKI-NI/mir_robot), each at a pinned commit. The license texts are in [`public/licenses`](public/licenses) and on the Credits page of the app.

An offline script turns each MJCF or URDF model into one compressed GLB and one JSON file with links, joints, axes, limits, the tool frame and simplified shapes:

```bash
tools/fetch-sources.sh
npm run robots:convert
```

What the script changes: it removes triangles while staying within 0.15 mm, adds surface finish values, and removes brand lettering: raised letters are removed (half a millimetre high on the CRX, up to 8 mm on the IRB 1200), engraved ones on the UR joint caps are filled (at most 0.5 mm deep), flush ones take the colour of the part around them. Nothing else about the shape changes.

The humanoids have 1.5 million triangles and more, most of them inside. For them the script leaves out what cannot be seen from outside and stays within 1.4 mm (Apollo) and 0.2 mm (G1). The files are 947 kB and 560 kB and are loaded only when a cell has that humanoid.

## How it was checked against MuJoCo

`tools/reference_fk.py` loads the untouched models in MuJoCo and writes 24 poses per robot: zero, start pose, all joints at their lower limits, all at their upper limits, and 20 random ones. The tests compare them with the converted files:

| What | Allowed difference |
| --- | --- |
| Position of every link and the tool, 24 poses | 0.001 mm |
| Rotation of every link and the tool, 24 poses | 0.000001 rad |
| Bounding box of every link mesh in the GLB, 6 poses | 1 mm (9 mm on the IRB 1200 forearm, where the logo was) |

For the humanoids the same test covers every link, both palms and soles, and the centre of mass. The largest difference is below 0.001 mm.

The planner is checked a second time by separate tests that play its results in small steps and look at joint limits, speeds, collisions and the final position of every part. The production figures are compared with sums that can be done by hand.

## How the arm follows the tool

The app solves the joint angles numerically (damped least squares with every step held inside the joint limits). It starts from the present pose and keeps that posture as long as the tool can stay on the path, tilting it a little if needed. Only when the present posture is at a dead end does it try 14 other starting poses.

The arm never jumps into another posture. It stops, says so, and waits until you let go. Then it takes the closest posture with a free way and moves there with all joints together, in a straight line in joint space, at no more than half the maximum joint speed in the datasheet. If no direct way is free, it tries to go through its start pose. If that is not free either, it stays where it is and names what is in the way. The way is checked in steps in which no point of the arm travels more than 20 mm, and the end pose must be free of collisions.

`tests/drag.test.ts` drags every arm along six paths of 1.1 m, out and back, in 9 mm steps, and prints the largest joint change between two steps. While the posture is kept, that is 20° at most. `tests/swing.test.ts` repeats the drags through the state of the app and checks joint speeds and collisions in every frame of a posture change.

## How the payload check works

`checkPart` in `src/cell/load.ts` is the only place that decides whether an arm can pick a part. The bar, the marks in the scene, the ranking and task teaching use it.

- Load = weight of the 2F-85 (0.925 kg) + weight of the part. Up to 80 % of the rated payload is green, up to 100 % amber, above that red.
- The gripper has limits of its own: 5 kg, and 85 mm between the fingers.
- The vacuum gripper is a generic shape, drawn for this app, with the numbers of the [OnRobot VG10](https://onrobot.com/storage/datasheets/vg10/datasheet_vg10_v2.6_en.pdf): 1.62 kg, 10 kg rated load, 390 × 390 × 105 mm, 0.35 s to grip and 0.20 s to let go. It takes a part from above, on a flat top of at least 80 × 80 mm. That last limit comes from our shape. The rated load counts however many cups lie on the part. **Whether suction holds the real carton is not calculated.**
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

**Docking.** A station can have a VL-marker, a small plate that the scanners recognise. The specification page gives ±3 mm and ±0.5° when docked to one, and ±60 mm along, ±85 mm across and ±4° when the robot only drives to a position. The app compares this with the room between the open fingers, and says when the arm could miss the part without a marker. The size of the plate, its distance and the docking speed of 0.15 m/s are assumptions.

**Battery.** The same page gives up to 13 h of driving with full payload, 17.5 h with none, 22 h standing, and a charging ratio of up to 1:16. The app uses these four numbers: time divided by how long the battery lasts. In between, the load is assumed to count evenly. During production the MiR250 goes to charge below a level that you set. The 20 % and 90 % at the start are assumptions.

The manufacturer asks for a corridor of 1450 mm in the default setup, which is 435 mm on each side of the robot. Only with the smallest footprint setting and muted protective fields are 850 mm enough. The app says so when a spot is tighter than 1450 mm, but does not stop you.

`tests/mobile.test.ts` plays plans in small time steps and checks the speeds, the collisions and that nobody touches the parts while the robot drives, separately from the planner.

## How a humanoid carries a box

![Apollo carries a carton to a pallet while a UR10e works behind a fence](public/examples/humanoid.webp)

`src/humanoid/task.ts` plans one box, and `src/humanoid/crew.ts` puts the work of humanoid, arm and MiR250 together.

1. **First what is quick to say:** the weight against the official limit, the size against what the hands can hold, and the heights: first where the box is, then where it goes.
2. **Where to stand.** Every side of the box and of its destination with room to stand is tried, with a free way over the floor in between. The box may be turned by half a turn at the end. The way is a lane as wide as the shoulders, with a circle for the robot and its box wherever it turns.
3. **How to lift.** It bends hips, waist and knees, presses the palms on two sides, lifts, and carries the box in front of the body. The fingers of the G1 close on the box. Those of Apollo do not move, because the joints in its source model are fixed. To get over a high table the G1 lifts the box to its shoulders. As soon as the box is clear of the table, it comes down to the chest, and it goes up again only in front of a high destination. On the way to a pallet the fingers point down, and the wrist reaches its limit (±93°). So the box is carried about 8 cm lower there than between two tables.
4. **Footsteps.** Each foot has one fixed place while it is on the floor. The angles of legs and arms are solved from where feet and palms have to be.
5. **The check.** The whole plan is looked at in steps of 10 ms: joint limits, jumps in position or speed, collisions of body and box with everything in the cell and with itself (10 mm of room, the hands may touch the box and come close to its table), and the common centre of mass of robot and box above the area of the feet while it stands and lifts. What fails is not played, and the app says what it was.
6. **Working together.** Arm and humanoid are then looked at moment by moment, with what they hold, and stay 30 mm apart. The later one in the list waits. The arm can go home and the humanoid can step aside.

**Balance while walking, motors and control are not simulated. Grip force and friction are not calculated.** So a plan here shows that there is room, that the arms and legs reach, and that it does not tip over while it lifts. It does not show that a real humanoid would manage it.

| Value | Where it comes from |
| --- | --- |
| Weight that it lifts | The pages of [Apptronik](https://apptronik.com/news-collection/apptronik-unveils-apollo) and [Unitree](https://www.unitree.com/g1). Unitree gives about 3 kg for the arm and says that it varies greatly with the posture |
| 3 kg for a box in both hands of the G1 | Our limit, from the value of the arm and not doubled. Unitree tested the [Dex3-1 hand](https://support.unitree.com/home/en/dex3-1_hand/about_dex3-1) with 500 g on a 5 cm cylinder |
| Walking speed 0.7 m/s, can be set lower | Assumption. Neither page gives a speed, so the app does not offer a faster one |
| Turning on the spot: 45 degrees per second, the same for both and for every walking speed | Assumption. No maker gives a value. A step has a shortest time, so a turn of a few degrees is slower |
| Weight of the body for the balance | The model of Apollo weighs 80.9 kg, the maker says 72.6 kg. Both are checked and the worse result counts. The same for the G1 |
| Joint speed: at most 7 rad/s | Assumption. The models give none |
| Time to bend, grip, lift and let go | Assumption |
| Lowest place it takes a box from: 100 mm above the floor | Our limit, found by trying with this planner. From the floor only some sizes work, and only right at an edge |
| Sizes the hands can hold: Apollo 120 to 700 mm wide and high, G1 60 to 700 mm wide and 50 to 600 mm high | Found by trying boxes from table to table with this planner |

`tests/humanoid-play.test.ts` and `tests/humanoid-crew.test.ts` play plans in small steps and measure them again, separately from the planner:

| Measured | Apollo 8 kg | Apollo 25 kg | G1 3 kg |
| --- | --- | --- | --- |
| Most that a foot on the floor slides | 0.25 mm | 0.23 mm | 0.32 mm |
| Centre of mass inside the area of the feet, at least | 66 mm | 34 mm | 67 mm |
| Joint speed at most | 4.4 rad/s | 4.4 rad/s | 6.5 rad/s |
| Collisions found | none in 4509 poses | none in 4392 | none in 3561 |
| Box from its place at the end | under 0.01 mm | under 0.01 mm | under 0.01 mm |

Planning takes a few seconds for each box. It runs in a worker of its own and can be stopped. Boxes of the same size start with what worked before.

The search ends after a number of looks at the body, never after a number of seconds. So the same cell gets the same plan, the same reason and the same fixes on every computer and phone, and only the wait differs. Where two ways are equally good, the choice does not hang on the last digit of a sine, in which browsers differ. `tests/humanoid-same.test.ts` and `tests/humanoid-digits.test.ts` check this.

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

### With a humanoid

It waits at one spot in front of the boxes, takes one, puts it on its place and comes back. Each place on the pallet is one walk, planned once (`src/humanoid/line.ts`) with the same checks as a taught task, and the run puts these walks in order. Boxes stand 200 mm apart across its palms, so that its hands can let go. It does not work with the CNC machine or the MiR250, and says why.

When the battery is down to the level that you set, it finishes the box in its hands and walks to the station. There it gets a spare battery, or it stands and charges. Without a station it stops, and the app offers a free place for one, with a planned way there and back.

| Value | Where it comes from |
| --- | --- |
| A battery lasts 4 h (Apollo) and about 2 h (G1) | The makers. They give one number each, without test conditions. Assumption: it goes down evenly while the robot is on, whatever it does |
| The G1 needs at least 1.8 h to charge | 9 Ah at 5 A, from the page of Unitree |
| Swap 2 min, charging 2 h from empty to full, 3 batteries, each spare one with a charger of its own, to the station at 20 % | Assumptions. No maker gives them. All can be changed |
| 250 mm between boxes on the belt | Our choice: it needs room for its hands and leans the box towards its chest |

Who or what changes the battery is not simulated.

### Breakdowns

Nobody publishes how often a robot in a cell like yours breaks down, so there are none until you set them. Both times are averages. Single ones are drawn by chance (exponential), from a generator of our own with a seed in the cell (`src/cell/faults.ts`). So the same cell gives the same shifts on every computer.

- **Only work counts.** A robot that waits does not wear. A conveyor works all the time, the CNC machine while it cuts or moves its door, the MiR250 while it drives.
- **Nothing is lost.** What was going on stops, with the box in the hands, and goes on after the repair.
- **One shift says little.** In the ninth example, with a breakdown every 8 h of work, more than half of the shifts of the UR10e have none at all. So 200 shifts are run, in the background, in about a second.

### OEE

OEE is availability × performance × quality: the share of the planned time in which a robot makes good boxes at its own best pace. Repairs, pallet changes and battery stops are losses of availability. Waiting, and the start and the end of the shift, are losses of performance. Scrap is a loss of quality, in percent that you set. Every second goes into good boxes or into one loss, so the bar adds up (`src/cell/losses.ts`).

**Why Apollo has the higher OEE and still moves a third of the boxes.** In the ninth example, without breakdowns, Apollo has an OEE of 85.9 % and the UR10e 57.6 %. In the same shift Apollo puts down 515 boxes and the UR10e 1,629.

OEE asks how close a robot comes to its own best. It does not ask how good that best is. The best of the UR10e is 10 s for a box. The best of Apollo is 48 s, because it walks there and back.

Now the pallet: it takes 8 boxes, and changing it takes 60 s. The UR10e fills it in 82 s and then waits 60 s, again and again. That costs it 203 minutes of the shift. Apollo needs 385 s for the same 8 boxes, so the same 60 s come less often and cost it 62 minutes. A slow robot that is nearly always busy has a high OEE. So use OEE to see where one robot loses time, and the number of boxes to compare two robots.

## How two arms are compared

Both arms get the same cell and the same task, and each is planned from the start with its own joints, limits and speeds. If the usual starting pose of an arm is in the way of something, a free one is tried. Payload margin is the rated payload minus gripper and heaviest part. For the reach margin, the tool moves straight away from the base at every place of the task until the joints no longer allow it, and the smallest value counts. Prices are not compared.

## Humanoid or arm?

"Compare robots" can have Apollo or the G1 on one side or on both, for a production line. The rules are the same for both sides.

- **Only the robot that does the job stands in its cell.** The stand of the arm is not in the way of the humanoid, and the humanoid and its station are not in the way of the arm. What is missing in your cell is put there for the comparison, and the app says so.
- **Everything else is the same**, also the places of the boxes: with room for hands between them. An arm alone puts them closer together, so its number under "Production" can be another one.
- **The time for one box** is the whole shift divided by the boxes put down. Each second belongs to one use: walking, turning, lifting and putting down, waiting, battery and pallet change, and for an arm moving, gripping, waiting and pallet change.
- **The sentence at the top** is made from these numbers only (`src/cell/verdict.ts`). The reason it names is the part of the time that makes most of the difference.
- **The conveyor.** When one side waits for boxes, the app says so at that side and offers to compare with enough boxes for both.
- **The floor** is divided into squares of 50 mm. A square counts when body or box was above it at some moment, with the stand of the arm and the ways to the battery station.

A difference between Apollo and the G1 comes from our assumptions and from their size, not from measured speeds: both walk at 0.7 m/s and turn at 45 degrees per second here. **Safety, grip and balance while walking are not in the result, and cost only when you fill it in.**

`tests/humanoid-or-arm.test.ts` counts the boxes of both sides again by hand, compares the places, and goes through both sides in small steps.

### Cost and payback

A first calculation, and not an offer. **The app knows no prices.** Every field is empty until you type something in, and an empty field is not zero: the app names what is missing. "Fill in example numbers" puts in invented ones, the same for every arm and for every humanoid. As long as one of them is used, "Example, not real prices" stands next to every result, also in the PDF and for whoever opens your link.

- **Robots needed** = boxes needed per shift / average boxes per shift, with breakdowns, rounded up. Each robot works in its own copy of the cell, so robots do not get in each other's way in this calculation. What they could make beyond the boxes needed is worth nothing.
- **An average hides bad shifts.** So the app also says in how many of the 200 shifts the boxes are reached. Several robots go through the same 200 shifts, each in an order of its own.
- **Cost per year** = (price + tool + installation) / years of use + maintenance + energy + batteries, times the number of robots. **Energy** = average power × hours of the planned shifts × price per kWh.
- **Work by hand** = boxes needed / boxes per hour × cost per hour. Only the hours that are needed count, not whole people.
- **Payback** = what is paid once / (cost by hand – cost of running the robots). No interest and no taxes. When it takes longer than the years of use, or never comes, the app says so.
- **Break-even price:** what the humanoid may cost so that a box costs the same as with the arm, or as by hand. Sometimes there is no such price, because it would cost more even if the robot itself were free.
- **The chart** shows the cost per box against the boxes that are needed. A line jumps up where one more robot is needed, so a way can be cheaper at 480 boxes and not at 500.

`tests/cost.test.ts` holds two cases that are worked out by hand, with prices that are invented.

## Links from strangers

A shared link holds the cell in the part of the address that browsers do not send to a server. The app treats it like an unknown file: the size is limited before and while it is unpacked, every value is checked, and it never replaces your open cell without asking. `tests/share.test.ts` tries damaged, oversized and wrong links.

## How collisions are found

Every link is replaced by a few convex shapes with at most a few dozen corners, and every object by boxes. The app checks which of them overlap in the pose you see (GJK distance). Two links that are more than two apart count as touching from 5 mm.

Compared with the exact source meshes in 300 random poses per arm (python-fcl), the simplified shapes found 92 of 94 real self-collisions on the UR5e and UR10e and all 47 on the other four arms. They also gave 8 early warnings, with at most 15 mm of air left.

For the humanoids, the simplified shapes found 56 of 57 real self-collisions of Apollo and 175 of 177 of the G1.

## Limits

- This is not a safety assessment. The simplified shapes can miss a light touch. The ways of a task and of a posture change are checked. When you drag the tool, only the pose you see is.
- The payload check compares rated payload only. Centre of gravity, speed and acceleration also matter, so check the payload diagram of the manufacturer.
- "Which robot fits?" checks the two end poses, not the way between them. "Teach a task" checks the way as well.
- "No way found" means that none of the routes above works. It does not prove that there is none.
- The cycle time leaves out delays in the controller, cameras, and the effect of the load on speed.
- Production leaves out breaks, tool changes, quality checks and people, and breakdowns until you set them. Every part takes exactly the same time. A real line makes fewer parts.
- How often something breaks down and how long a repair takes are your assumptions. A unit breaks down by chance and does not get older here. Who repairs it is not simulated, and the repair of one unit does not stop another one, except that it has to wait.
- Scrap is only a share of the boxes. It does not come back, and nobody sorts it out.
- The cost is simple arithmetic with your numbers: no interest, no taxes, no resale, no cost of space, training or downtime elsewhere. Work by hand counts hours and not whole people. Several robots stand in copies of the cell and share nothing.
- Breakdowns that you change in the comparison belong to the comparison. A link, a file and the PDF take those of the cell, and one button keeps them there.
- Production has one arm or one humanoid, at most one machine and one MiR250. Whoever does it holds one part at a time.
- The MiR250 follows the drawn path exactly. The real robot finds its own way, slows down near people and objects, and stops with an error of some centimetres, or some millimetres at a marker. Its scanners, people, traffic, tipping and sliding parts are not simulated.
- One humanoid per cell for now. Balance while walking, motors and control are not simulated. Grip force and friction are not calculated, so a box that slips or gives way is not noticed.
- A humanoid carries one box at a time, with a palm on each of two sides. It does not take boxes from less than 100 mm above the floor, and it reaches at most about 40 cm over an edge, less with a big box. It turns on the spot at corners. A person would walk in a curve, so its ways take longer than they have to.
- It can load the MiR250 only while that has no path. In production it does not work with the MiR250 or the CNC machine.
- "No free way" and "no way to hold it" mean that none of the ways it tried works. That does not prove that there is none.
- The battery of a humanoid goes down evenly here. A heavy box, stairs, cold or age are not in it. Who changes it is not simulated.
- In a comparison with a humanoid, an arm takes its boxes from a conveyor only, and both are compared in production only, not for a taught task.
- Whether a vacuum gripper holds the real carton is not calculated.
- The battery of the MiR250 is worked out from the best values of the manufacturer ("up to"). Age, cold, slopes and many starts make it last shorter.
- The comparison puts the other arm on the same stand, in the same place. An arm that fails there could still manage in a cell made for it.
- Reach margin is measured straight away from the base at the farthest place of the task, in steps of 10 mm.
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
- Tables, conveyor, pallet, fence, CNC machine, vacuum gripper and battery station are generic shapes, not products.

## Licences

| Part | Source | Licence |
| --- | --- | --- |
| [Universal Robots UR5e](https://github.com/google-deepmind/mujoco_menagerie/tree/main/universal_robots_ur5e) | MuJoCo Menagerie, ROS-Industrial | [BSD 3-Clause](public/licenses/ur5e.txt) |
| [Universal Robots UR10e](https://github.com/google-deepmind/mujoco_menagerie/tree/main/universal_robots_ur10e) | MuJoCo Menagerie, ROS-Industrial | [BSD 3-Clause](public/licenses/ur10e.txt) |
| [KUKA LBR iiwa 14](https://github.com/google-deepmind/mujoco_menagerie/tree/main/kuka_iiwa_14) | MuJoCo Menagerie, Drake, iiwa stack | [BSD 3-Clause and BSD 2-Clause](public/licenses/iiwa14.txt) |
| [FANUC CRX-5iA](https://github.com/google-deepmind/mujoco_menagerie/tree/main/fanuc_crx5ia) | MuJoCo Menagerie, FANUC | [Apache 2.0](public/licenses/crx5ia.txt) |
| [Franka Emika Panda](https://github.com/google-deepmind/mujoco_menagerie/tree/main/franka_emika_panda) | MuJoCo Menagerie, Franka Emika | [Apache 2.0](public/licenses/panda.txt) |
| [ABB IRB 1200-5/0.9](https://github.com/ros-industrial/abb/tree/noetic-devel/abb_irb1200_support) | ROS-Industrial | [Apache 2.0](public/licenses/irb1200.txt) |
| [Robotiq 2F-85](https://github.com/google-deepmind/mujoco_menagerie/tree/main/robotiq_2f85) | MuJoCo Menagerie, ROS-Industrial | [BSD 2-Clause](public/licenses/gripper2f85.txt) |
| [MiR250](https://github.com/DFKI-NI/mir_robot/tree/noetic/mir_description) | DFKI | [BSD 3-Clause](public/licenses/mir250.txt) |
| [Apptronik Apollo](https://github.com/google-deepmind/mujoco_menagerie/tree/main/apptronik_apollo) | MuJoCo Menagerie | [Apache 2.0](public/licenses/apollo.txt) |
| [Unitree G1](https://github.com/google-deepmind/mujoco_menagerie/tree/main/unitree_g1) | MuJoCo Menagerie, Unitree | [BSD 3-Clause](public/licenses/g1.txt) |
| Lighting: [Studio Small 03](https://polyhaven.com/a/studio_small_03) by Greg Zaal | Poly Haven | CC0 |
| Typeface: Instrument Sans | Fontsource | [SIL OFL 1.1](public/licenses/instrument-sans.txt) |

The full texts are in [`public/licenses`](public/licenses) and on the Credits page of the app. The light image was reduced and white balanced with `tools/resize_hdri.py`. Robot names and trademarks belong to their owners.
