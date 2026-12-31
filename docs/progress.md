# Phase 5A: two humanoid robots

Branch `phase-5a-humanoids`. This file says what is done and what comes next, so that work can go on from here at any time.

## Status

| Step | State |
| --- | --- |
| 1. Convert Apollo and G1, check against MuJoCo | done |
| 2. Slice with a fixed layout, pictures, GIF, preview. **Then stop for the OK** | in progress |
| 3. General planner in a worker, "Teach a task", arm and humanoid in one cell | waits for the OK |
| 4. Gallery, spec cards, thumbnails, 2D plan, timeline, undo, saving, JSON, link, PDF | waits for the OK |
| 5. Example "Humanoid carries cartons", README, credits, phone, keyboard. **Then stop** | waits for the OK |

## Plan

**Models.** `tools/robots.config.mjs` gets the kind `humanoid`. The converter writes, besides links, joints and shapes: mass and centre of mass of every link, a palm frame for each hand, a sole frame with its outline for each foot, and which joints form the legs, arms, waist, neck and fingers. The base floats, so a pose is a place of the pelvis plus the joint angles. `tools/reference_fk.py` checks links, palms, soles and the common centre of mass in 24 poses.

**Loading.** Model data, planner and drawing of the humanoids live in files of their own (`src/humanoid`, `src/robots/humanoids.ts`) that are fetched only when a humanoid is used. The first page load stays as it is.

**Movement.** A plan is short: footsteps, a few body postures and the path of the box, each with a time. `poseAt(plan, seconds)` works out the whole body from it at any moment.

1. Footsteps follow a route. A foot on the floor has one fixed pose, and leg IK puts it exactly there.
2. The body goes from foot to foot along a smooth curve, with its weight over the foot that carries.
3. Arms swing against the legs when empty. With a box, both palms are tied to it by arm IK.
4. All transitions are smooth in position, speed and acceleration.

**Checks**, made on the movement that will play, as strictly as for the arms: joint limits and speeds, collisions with objects, fence, stand, arm, MiR250, floor and itself, the carried box included. While it stands and lifts, the common centre of mass of robot and box has to stay above the area of the feet.

**Not simulated:** balance while walking, motors and control.

**Room for later.** 5B needs the duration of each walk and lift and the battery values: both are in the plan and in the catalog. 5C and 5D touch nothing here.

## Decisions and findings

- The pinned Menagerie commit stays `0b8773ab17a2472e819ac366cd9f73d4df352435`. MuJoCo 4.2.0, as in the old fixtures.
- Masses in the models: Apollo 80.9 kg, G1 34.4 kg. The centre of mass uses these. Apptronik gives 160 lb (72.6 kg) for the robot, so the spec card and the model differ, and the app says so.
- File sizes: Apollo 0.95 MB (222,000 of 1.55 million triangles), G1 0.55 MB (157,000 of 624,000). Two things made this possible without visible loss. Triangles that nobody can see from outside a link are left out, and the browser works out the surface directions while loading, which saves two thirds of a file. Side by side with a 4.3 MB version, Apollo looks the same.
- Checked against MuJoCo in 24 poses: links, palms and soles within 0.001 mm and 0.000001 rad, the common centre of mass within 0.001 mm, the boxes around the meshes within 0.91 mm (Apollo) and 0.09 mm (G1). The arms have the same tolerances.
- Self collisions against the exact meshes, 300 poses: 56 of 57 found for Apollo, 175 of 177 for the G1, early warnings at most 2 mm away. Links one or two joints apart sit inside the same shoulder, hip or wrist and are not checked against each other. In Apollo's source model the parts inside the hip pass through each other in many poses within the joint limits.
- "UNITREE" on the chest and the back of the G1 is a mesh of its own and is left out. Apollo's source has no lettering.
- The G1 cannot press its palm flat against a box, because the thumb sits in the middle of it. It holds a box with the thumb and two fingers of each hand. The palm frame lies on that plane.
- The environment does not let me open apptronik.com, unitree.com and support.unitree.com. The values so far come from a web search limited to these sites, which quotes the pages. They still have to be read on the pages themselves.
