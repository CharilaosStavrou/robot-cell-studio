# Phase 5C: breakdowns, OEE, cost and payback

Branch `phase-5c-oee-cost`. It begins at the end of `phase-5b-humanoid-or-arm`, which is `main` and phase 5B, because 5C needs the ninth example. 5B is in `main` now, and `main` is merged into this branch. No pull request, no merge before the OK. The notes of phase 5B follow below.

## Status

| Step | State |
| --- | --- |
| 1. Breakdowns, calculation and tests | done |
| 2. OEE | done |
| 3. Both in "Production", "What if?" and the comparison, in 3D and on the timeline. **Then stop for the OK** | done, OK on 1 January 2027 |
| 4. Cost and payback | done |
| 5. Saving, links, PDF, README, both test runs. **Then stop and report** | done, waits for the OK to merge |

Not in this phase: URScript (5D).

## Plan

**Breakdowns.** `faults` in the line: for the robot, the CNC, the conveyor and the MiR250 the hours of work between two breakdowns and the minutes of a repair, a seed, and which shift is played. Without that word nothing changes: no key in files, and the run goes through the same sums as before, to the last digit. A unit has a clock that goes only while it works. When it reaches a drawn time the unit stands still, and then goes on where it was.

**Chance.** A generator of our own in `src/cell/faults.ts`, with whole numbers of 32 bits only. Each unit in each shift has numbers of its own, so a change at the CNC does not change what happens to the robot. Drawn times are rounded to 1 ms.

**200 shifts** run in a worker that gets only the seconds of each movement, not the movements. The page shows the average and the range without the 20 lowest and the 20 highest.

**OEE.** `src/cell/losses.ts` sorts every second of the robot into good boxes or one loss, so that the bar adds up to the planned time.

**No planning for it.** Breakdowns, scrap and cost change no movement. So the movements are found again by what they depend on, and an example keeps its stored plans when such a number changes.

## Step 1, breakdowns

- **What counts as work.** Robot: its movements and walks with a box, and the first walk. The ways to the battery station do not count, because they are time of the battery. CNC: the cut and both movements of the door. Conveyor: all the time, because it runs on under boxes that stand still. Two conveyors have the same setting and numbers of their own. MiR250: driving, in the cell and outside. Waiting, standing at the station and charging do not count.
- **Nothing is lost:** a movement goes on where it stopped, with the box in the hands. Everything after the repair comes that much later. A humanoid is switched off meanwhile, so its battery stays as it is.
- **A conveyor that stands** keeps its boxes where they are, and no new one gets onto it. A box in front of the sensor can still be taken, and a free place on the way out can still be used.
- **Without breakdowns** the run is the same to the last digit: 3,000 random lines and the stored plans of four examples, with the pictures of every 37 s, gave the same numbers with the code of 5B (13,704 comparisons).
- **The generator:** 240,000 shifts had no breakdown in 56.20 % of the cases, and the sum by hand says 56.18 %. The first numbers are written down in a test, and a logarithm with another last digit changes nothing.
- The bottleneck is still found without breakdowns, because chance would blur what 10 % brings.

## Step 2, OEE

- **Every second of the robot** is good boxes or one loss: breakdowns, pallet changes and battery stops (availability), waiting, and start and end of the shift (performance), scrap (quality). Start and end is the first walk, the box that is not down at the end, and that the last pallet is not full.
- **Waiting for something that is broken** counts as a breakdown for as long as the repair lasts, and as waiting after that.
- **The ideal time** is the average of the movements for all places: 81.53 / 8 = 10.19 s for the UR10e and 384.5 / 8 = 48.06 s for Apollo.

**Check values**, ninth example, 8 h:

| | UR10e | Apollo |
| --- | --- | --- |
| Without breakdowns | 1,629 x 10.19 s = 16,601 s of 28,800: **57.6 %** | 515 x 48.06 s = 24,752 s: **85.9 %** |
| Availability x performance | 57.7 % x 99.9 % | 86.0 % x 99.9 % |
| Eight boxes with a breakdown every 8 h and 30 min of repair | 81.53 x 17/16 + 60 = 146.6 s | 384.5 x 17/16 + about 62.5 s for pallet and battery = 471.0 s |
| By hand | 28,788 / 146.6 x 8 = 1,571 boxes | 28,788 / 471.0 x 8 = 489 boxes |
| 20,000 shifts | 1,575 boxes, **55.7 %** | 490 boxes, **81.8 %** |
| 200 shifts with seed 1 | 1,570 boxes, 55.5 % | 489 boxes, 81.6 % |
| No breakdown at all, by hand: e to the minus of work over 8 h | 56.2 % | 42.3 % |
| The same in 20,000 shifts, in 200 with seed 1 | 55.4 %, 51 % | 41.6 %, 39 % |

The runs come out a little above the sum by hand, because a repair that goes on after the end of the shift costs less than all of its time. 200 shifts are off by chance: give or take 8 boxes for the UR10e, and 3.5 points for the share without a breakdown.

## Step 3, in the app

- **"Production".** "Breakdowns and scrap" has a switch for each unit that the line has, the hours of work, the minutes of a repair, the series of random numbers and the scrap. With a breakdown set, the boxes, the cycle time, the OEE and "What if?" are averages of 200 shifts. The panel says so, with the range of 8 of 10 shifts and the share without any breakdown.
- **One shift plays.** The panel says which, steps through all 200, jumps to the next one with a breakdown, and lists its breakdowns. The bars of "working, waiting, broken down" belong to that shift and have its number in their names.
- **"What if?"** has the work between breakdowns and the repair time of the robot. It works with or without breakdowns in the cell.
- **In the picture** a broken unit has a red sign with a spanner and the minutes that are left, and a red ring on the floor. The belt of a broken conveyor and the tool of a broken CNC stand still, and their lamps are red. On the timeline the repairs are red, on the whole bar and in the row of the unit. A conveyor gets a row of its own only in a shift in which it breaks down.
- **The comparison** has the same breakdowns for both robots. They begin with what the cell says and do not change the cell. Verdict, time for one box and table show averages. The pictures and the curve show one shift, and say which. Under the table is the OEE of both, with the sentence that it compares a robot with its own best.
- **Files and links** read breakdowns and scrap as strictly as every other number: a wrong number is put right, an unknown unit is left out. The rest of saving, PDF and README is step 5.
- **Time for 200 shifts:** 0.35 s for one robot in Node. In the built app both robots of the comparison are there about 1 s after the switch. Without the file of the worker the page does it itself, and the numbers are the same.
- **Tests:** 40 files, 693 passed, 8 skipped, none failed, run alone. The run under heavy load belongs to step 5. Without breakdowns the runs and pictures are still the same as with the code of 5B: 13,704 comparisons, 0 differ. The stored plans did not change.
- **Pictures:** `docs/review/5c`.
- **The first page** loads 4,473.1 kB. It is 4,487.3 kB in `main` and 4,477.3 kB at the end of 5B. For that, the run of a line, the sides of the comparison and the red sign are loaded only when they are needed.

## Step 4, cost and payback

- **Where:** in "Humanoid or arm?", under the OEE, closed at first. The sentence at the top is made from results only. Without numbers it says that the app knows no prices.
- **Files:** `costFields.ts` has the fields, their ranges, the example numbers and the strict reading. `cost.ts` has the sums, `costWords.ts` the sentences and the table, `costChart.ts` the chart. The screen and the PDF use the same ones.
- **Fields of each robot:** price, tool, installation, years of use, maintenance, average power, and batteries for a humanoid. An arm runs on a cable and is not asked for batteries. **For all:** boxes needed, shifts per day, days per year, price per kWh, and boxes and cost per hour by hand.
- **Good boxes count.** With scrap, a robot has to put down more.
- **Numbers as they are typed:** 45000, 45,000 and 45.000 are the same. In a field for small numbers 0.125 and 0,125 stay small. What is no number, or is out of range, is not taken, and the field says why.
- **Several robots:** the 200 shifts of one robot are gone through in another order for each of them, and added up. Against four robots that were really run with a seed each, 2,000 shifts, the share is less than 10 points off.

**Check cases**, all prices invented. Common: 2 shifts of 8 h, 230 days, 0.20 per kWh, by hand 250 boxes per hour at 30 per hour, 8 years, batteries 0. UR10e: 1,570 boxes, 45,000 + 5,000 + 30,000, maintenance 4,000, 0.4 kW. Apollo: 489 boxes, 100,000 + 0 + 20,000, maintenance 10,000, 0.5 kW.

| | UR10e | Apollo | By hand |
| --- | --- | --- | --- |
| Energy of one robot per year | 0.4 x 3,680 h x 0.20 = 294.40 | 0.5 x 3,680 h x 0.20 = 368 | |
| One robot per year | 80,000 / 8 + 4,294.40 = 14,294.40 | 120,000 / 8 + 10,368 = 25,368 | |
| **1,500 boxes:** robots | 1,500 / 1,570, so 1 | 1,500 / 489 = 3.07, so 4 | 2,760 h |
| Per year, per box | 14,294.40, **0.0207** | 101,472, **0.1471** | 82,800, **0.1200** |
| Payback | 80,000 / 78,505.60 = **1.02 years** | 480,000 / 41,328 = **11.6 years**, not in its 8 | |
| Break-even price | | against the arm (14,294.40 / 4 - 10,368) x 8 - 20,000 is below zero: **none**. By hand (82,800 / 4 - 10,368) x 8 - 20,000 = **62,656** | |
| **450 boxes:** robots | 1 | 1 | 828 h |
| Per year, per box | 14,294.40, **0.0691** | 25,368, **0.1226** | 24,840, **0.1200** |
| Payback | 80,000 / 20,545.60 = **3.89 years** | 120,000 / 14,472 = **8.29 years**, not in its 8 | |
| Break-even price | | against the arm (14,294.40 - 10,368) x 8 - 20,000 = **11,411.20**. By hand (24,840 - 10,368) x 8 - 20,000 = **95,776** | |

One UR10e reaches 1,500 boxes in 84.4 % of 20,000 shifts. In the 200 shifts with seed 1 it is 165, or 82.5 %. Seeds 1 to 12 give 79.5 to 88 %.

## Step 5, the rest

- **Saving, JSON, link:** `cost` in the cell, only when something is typed in. A number that is none or out of range is left out, and never becomes a zero. An unknown robot, field or mark is left out. Without a currency that the app knows, the whole cost is left out. The marks of the example numbers travel with the link. The link of the ninth example has 713 letters, and 973 with the cost.
- **Breakdowns of the comparison** are not in the cell. When they differ, the cost says so and one button keeps them in the cell, because a link and the PDF take those of the cell.
- **PDF:** with breakdowns the first page has averages of 200 shifts and the OEE, and no longer one shift. With a cost there is a second page: what was typed in, the results, the break-even price, the chart and the rules. When the two robots were not compared yet, the first page says that the cost is missing and what to do.
- **The comparison remembers** what it has planned in this visit. Opening it again, or making the PDF, plans nothing twice.
- **Undo:** each number is one step, and "Fill in example numbers" is one step.
- **Breakdowns can turn the result.** With the numbers of the first check case and no breakdowns, Apollo makes 515 boxes, 3 of them are enough for 1,500, and a box costs 0.1103. With breakdowns it is 489 boxes, 4 robots and 0.1471. By hand it is 0.1200.
- **First page:** 4,476.5 kB. `main` with phase 5B has 4,477.3 kB, measured with the same script.
- **Tests, in the final form:** 42 files, 749 passed, 8 skipped, none failed. Once alone (273 s) and once with eight processes that burn the processor on four cores (777 s). What the tests print is the same both times, except for measured milliseconds.
- **Nothing old changed:** the stored plans are the same files as in `main`. Without breakdowns the runs are the same as with the code of 5B, 13,704 comparisons. Links written by the code of 4B and 5A are read as before.
- **Seen in the built app:** all fields filled in with the keyboard only, the link opened in a fresh browser on a phone screen, the PDF saved, undo after the comparison is closed. The sign of a repair was seen over every unit: the UR10e, Apollo, the G1, the CNC machine, the conveyor and the MiR250.
- **Pictures 5 to 8** in `docs/review/5c`: the cost filled in, the chart for 450 boxes, "even if the robot itself were free", and a phone.

# Phase 5B: battery, production with a humanoid, "Humanoid or arm?"

Branch `phase-5b-humanoid-or-arm`, merged into `main`. This file says what is done and what comes next. The notes of phase 5A follow below.

## Status

| Step | State |
| --- | --- |
| 1. Battery of the humanoids, calculation and tests | done |
| 2. Vacuum gripper for the arms | done |
| 3. A humanoid in "Production", battery station, five pictures, preview. **Then stop for the OK** | done, OK on 1 January 2027 |
| 4. "Humanoid or arm?" | done |
| 5. Ninth example, everywhere else in the app, README, both test runs. **Then stop and report** | done, OK for the merge on 1 January 2027 |

Not in this phase: cost, payback, breakdowns and OEE (5C), URScript (5D).

## Plan

**Battery.** One number per robot from the maker: 4 h and 2 h. So the battery goes down evenly with time while the robot is on, whatever it does. `src/cell/power.ts` keeps the batteries: in the robot, at the charger, ready. The run in `production.ts` asks it between two boxes, so a box in the hands is always finished first. Swap time and charging time are assumptions that the user can change.

**Vacuum gripper.** A second hand for the six arms, next to the 2F-85: `hand: 'vacuum'` in the cell. Without that word it is the 2F-85, so old cells, links, files and stored plans stay as they are. The shape is ours. The planner is the same one, with its collision shape, its weight and its tool point, and it chooses between equal ways without looking at the last digit of a sine.

**Production with a humanoid.** `by: 'humanoid'` in the line, as in a taught move. A new file `src/humanoid/line.ts` plans one walk for each place on the pallet: from a waiting spot in front of the boxes, to the box, to its place, and back. So every walk begins and ends at the same spot, and each place is planned once. The walks to the battery station and back begin there too. The run, the belt and the pallet are the ones that the arm has. All of it is planned in a worker of its own.

**Battery station.** A new thing for the cell, drawn by us. One per cell. When there is none, the app looks for a free place with a way to it and offers that.

**First page.** 2658 kB on `main`, and not more after this. What only production or a humanoid needs is loaded when it is opened.

## Step 1, battery

- `src/cell/power.ts` keeps the batteries, `simulate` in `production.ts` asks it between two boxes. Nothing of it is used by an arm.
- **By hand:** 8 h, full at the start, swap at 20 %, 30 s for a box, 130 s for a stop. Apollo goes at 11,530 s and 23,180 s: 2 swaps, 951 boxes. The G1 goes at 5,770, 11,660, 17,550 and 23,440 s: 4 swaps, 942 boxes. `tests/power.test.ts` has the sums.
- **Charging time** means from empty to full, and it goes evenly: a battery that still has 20 % needs 80 % of it. That fits the 1.8 h for the G1, which are for all of its 9 Ah.
- For the G1 the charging time is never less than 1.8 h, whatever is set.
- A spare battery goes to its charger when the swap is done. Each spare one has a charger of its own.
- While it waits at the station for a spare one, the robot is on and its battery goes down.
- It goes when the battery reaches the level while it waits for a box, or else after the box that it has begun.
- Our start values: swap at 20 %, 2 min for a swap, 2 h for charging, 3 batteries with the one in the robot. The same for both robots.
- The bottleneck is found by making each one 10 % quicker. With that rule the robot itself always comes before its battery, because a quicker robot moves more boxes with every charge. So the sentence has to say how much time the battery costs too.

## Step 2, vacuum gripper

- `hand: 'vacuum'` next to `gripper: true`. Without it nothing changes: no key in files, links, stored plans or fingerprints. Any other value is refused with a message.
- Shape: a frame of profiles with 16 cups and a block for the valves, drawn in `src/scene/vacuum.ts` and loaded only when an arm carries it. For collisions it is a hub and one flat piece of 390 x 390 mm around frame and cups, which ends 3 mm above the part.
- It takes a part at the middle of its top. The top has to be 80 x 80 mm at least, so that the four cups in the middle lie on it. That limit comes from our shape. The rated 10 kg count however many cups lie on the part.
- The gripper is square, so four ways to turn it are equally good. The planner is `steady` with it, as with a humanoid. `tests/vacuum-digits.test.ts` plans with other last digits, and fails when that is switched off.
- `tests/vacuum.test.ts` plays plans of all six arms again in steps of 10 ms, with a gripper that it builds from the data sheet itself: no collision.
- When a part is too wide for the 2F-85 and the arm can do the whole task with the vacuum gripper, the app offers it.
- Read in the [data sheet v2.6](https://onrobot.com/storage/datasheets/vg10/datasheet_vg10_v2.6_en.pdf) and on the product page: 1.62 kg, 0.35 s to grip, 0.20 s to let go, 105 x 390 x 390 mm unfolded, 10 kg rated and 15 kg at most. All as in the brief. The sheet counts the cups for hard, closed surfaces only and says to test others. So the app says that suction on a real carton is not calculated.
- Read again too: the G1 with 9000 mAh, 54 V and 5 A, about 2 h (Unitree), and Apollo with batteries that are swapped after 4 h (Apptronik, press release of 2023).

## Step 3, a humanoid in "Production"

- **Who does it** is a choice at the top of the panel: the arm, Apollo or the G1. `by: 'humanoid'` in the line, with `power` for its batteries once they are changed. Cells without these words are as before.
- **One walk for each place** (`src/humanoid/line.ts`): it waits at one spot in front of the boxes, takes a box, puts it on its place and comes back to that spot without standing still in between. `CarryInput` in `task.ts` has three new optional fields for that: `back`, `facing` and `arm`. Without them the planner does what it did, and the stored plan of the example is the same byte for byte.
- **Conveyor:** it stands at the end of the belt and takes the box there. The longer side of the box lies between its palms, because with its hands closer together its arms meet its legs when it bends down to a pallet. Boxes on the belt stay 250 mm apart instead of 40 mm, because it needs room for its hands.
- **Table as a source:** one place at an edge. A new box stands there when it is due and the place is free.
- **Two rows at most** are suggested for a pallet, because it reaches about 40 cm over an edge. One row alone stands at the edge.
- **The arm in the cell** stands still and counts as an obstacle.
- **Refusals** with a reason: CNC machine, MiR250, too heavy, wrong size, pile too high (said before anything is planned), no way to the station.
- **Battery station:** a new thing, one per cell. Without one the humanoid stops when its battery is low. The app then offers a place that it has checked, with a planned way there and back.
- **Worker of its own** (`walk.worker.ts`, 441 kB). Limits count looks, as in 5A. "Stop planning" and "Plan it now".
- **What if?** Walking speed is planned again. Swap time, number of batteries and swap or charge only change the run, so the answer comes at once.
- **Compare robots** compares arms only, until step 4. The PDF names the humanoid and its battery.

**One shift by hand**, the same cell for both: conveyor to pallet, 2 x 2 x 2 cartons of 3 kg, 60 s to change the pallet, 0.7 m/s, swap at 20 % in 120 s.

| | Apollo | G1 |
| --- | --- | --- |
| Eight walks, there and back | 50.93, 34.73, 53.93, 34.13, 51.53, 34.73, 54.53, 34.13 s | 44.35, 30.35, 43.95, 30.75, 44.35, 30.35, 43.95, 30.75 s |
| Sum, and the average | 348.64 s, 43.58 s | 298.8 s, 37.35 s |
| Battery: goes at | 11,540 s and 23,211 s | 5,797, 11,707, 17,631 and 23,541 s |
| One stop: there, swap, back | 12.5 + 120 + 8.3 = 140.8 s | 10.95 + 120 + 7.75 = 138.7 s |
| Lost to the battery | 2 x 140.8 = 282 s | 4 x 138.7 = 555 s |
| Changes of the pallet | 69 x 60 = 4,140 s | 78 x 60 = 4,680 s |
| Working, with the first walk | 24,374 s | 23,561 s |
| Boxes in 8 h, per hour | 559, 69.9 | 630, 78.8 |

**Planning time** in node on this computer (4 cores), one job at a time. Each place is planned once, however many boxes the shift has.

| Pallet | Apollo | G1 |
| --- | --- | --- |
| 8 places (2 x 2 x 2) | 19.6 s | 28.6 s |
| 16 places (2 x 2 x 4), the highest pile of the G1 with this carton | 53.7 s | 54.2 s |
| 20 places (2 x 2 x 5), the highest pile of Apollo with this carton | 62.0 s | refused after 2 s, with the height |

**The empty 3D picture.** Found and repeated: a new sharpness or size empties the canvas, and the browser shows that until the next frame. With a slow renderer that is long enough to see. `src/scene/redraw.ts` draws again in the same moment. Read back at the end of the task that changes the sharpness: 0 % of the picture was filled before, 100 % now. The mirror picture in the floor was one frame late in production when nothing played. That is gone too.

**First page:** 17.8 kB lighter than `main`, measured with the same script (4469.5 against 4487.3 kB, everything counted that the page loads without a click). The panel for teaching and the timeline of production are loaded when they are opened.

**Tests:** 34 files, 615 passed, 7 skipped (the same 7 as on `main`). Once alone (235 s) and once with eight processes that burn the processor on four cores (662 s). The numbers that the tests print are the same both times, except for the milliseconds that some of them measure.

**Seen in the built app**, which has the same files as the preview: the cell of the table above opened from a link for each robot, 559 and 630 boxes, no errors in the console.

**Old links and files:** the examples were written as links by the source of `main` and read by this branch. Cells and fingerprints are the same.

## Step 4, "Humanoid or arm?"

Three findings of the review are built in.

**1. Only the robot that does the job stands in its cell.** `alone` in `LineInput` plans a humanoid without the stand and the arm, and the side of an arm gets the cell without humanoid and station (`sideCell` in `src/cell/compare.ts`). When the cell has no humanoid or no station, the comparison puts them where they are needed and says so. The cell of the user stays as it is.

**Both use the same places.** An arm puts boxes 20 mm apart, a humanoid leaves 200 mm for its hands. So the two stacks were not the same. Next to a humanoid the arm now uses the places of the humanoid, and its place on the belt (`hands` in the line, never saved). That changes the arm in the test cell from 190.0 to 203.6 per hour, because it has more room at place 4. It stays like this, decided with the OK for the merge.

**2. Turning speed.** 45 degrees per second for both robots and for every walking speed (`TURN_SPEED`). Apollo had 40 and the G1 had 52. All steps of a turn are alike and take as long as the speed says: for half a turn Apollo takes 7 steps of 0.57 s and the G1 takes 10 of 0.4 s. A step takes at least 0.48 and 0.32 s, so a turn of a few degrees is slower. Both can do it: joint limits, joint speeds, collisions and standing feet are checked as before. The example with the humanoid is planned again. The other seven examples stay as they are, and their six files are the same byte for byte (the heavy part has none).

**3. The conveyor.** A side that waits for boxes for more than 1 % of the shift says so, with the seconds per box. One button compares both with enough boxes: the longest interval in whole seconds at which nobody waits. The cell keeps its own interval.

**Test cell of the review**, per hour. Conveyor at (-1.3, 0.9), pallet at (0.9, -0.2) turned by 90 degrees, 2 x 2 x 2 cartons of 3 kg, a box every 8 s, 60 s to change the pallet, 8 h.

| | Before, as in the review | Now |
| --- | --- | --- |
| UR10e | 190.0 | 203.6 on the places of the humanoid, 190.0 on its own closer ones |
| Apollo | 59.5 | 64.4 |
| G1 | 68.4 | 68.1 |
| With the stand in the cell | both humanoids fail at place 4 | the same |

**Where the time goes**, in seconds per box over the whole shift:

| | UR10e | Apollo | G1 |
| --- | --- | --- | --- |
| Walking, or moving | 9.64 | 22.41 | 19.53 |
| Turning | | 15.53 | 15.07 |
| Lifting and putting down, or gripping | 0.55 | 10.16 | 10.15 |
| Waiting for the first box | 0.01 | 0.01 | 0.01 |
| Pallet change | 7.48 | 7.27 | 7.05 |
| Battery | | 0.54 | 1.04 |
| Sum | 17.68 | 55.92 | 52.84 |
| Boxes: 28,800 s over that | 1,629 | 515 | 545 |

- **The sentence at the top** comes from `src/cell/verdict.ts`: who puts down more, and the part of the time per box that makes most of the difference. The same rules for both sides, and below 1 % it says "about the same".
- **Floor:** a grid of 50 mm, and one function for both (`src/cell/cover.ts`). UR10e 2.5 m2, Apollo 10.5 m2, G1 8.6 m2, with the ways to the station.
- **Facts about the cell:** one row says what is fixed on the floor: the stand of the arm, or no stand but a battery station.
- **Tests:** `tests/humanoid-or-arm.test.ts` counts the boxes of both again by hand, compares the places, goes through both sides in steps of 40 and 50 ms, and holds the turning against the angles of the feet. `tests/verdict.test.ts` has the sentences.
- When the battery gets low while the pallet is being changed, the humanoid goes at that moment. So the two times overlap, and a sum by hand has to count them once.
- Found on the way: when another arm could not wait in its usual pose, the comparison named that as the reason, although a free pose had been found. Now it names what really stops it.

## Step 5, the ninth example and the rest

- **"Humanoid or arm?"** is the test cell of the review, UR10e with the vacuum gripper against Apollo. Its file holds the production of the cell and both sides of the comparison (`sides` in `src/cell/stored.ts`). It opens without planning: no planning worker starts.
- A box every 8 s is more than either side takes away, so the conveyor does not decide. A test holds that.
- **Start page:** the first example takes a row and the last two share one, so nine fill every row.
- **Saving, JSON, link:** the same fingerprint after each of them. What only the comparison knows (`hands`, `alone`) never gets into a file, and a link that has it loses it. **Undo:** one step for the example. Before, a cell whose values were written in another order left two.
- **PDF, "Credits and method", README:** the turning speed stands next to the walking speed, as an assumption. The README has the production with a humanoid, the vacuum gripper, the comparison and the new limits.
- **Keyboard:** open the example, change a robot, stop the planning and close, all without a mouse. **Phone:** both cells on top of each other, nothing wider than the screen.
- **First page:** 4477.3 kB, `main` has 4487.3 kB. The styles of the comparison are loaded with it now.

**Planning a comparison** from nothing, in the built app on this computer with 4 cores and no graphics card: UR10e against Apollo 29 s, against the G1 39 s. The arm takes about 2 s of that. With "Stop planning" and a bar. More boxes for both sides, another interval or other batteries take no time.

**Tests, in the final form:** 37 files, 652 passed, 8 skipped. Once alone (219 s) and once with eight processes that burn the processor on four cores (653 s). The numbers that the tests print are the same both times, except for measured milliseconds. The eighth one skipped is a check of `tests/fit.test.ts` that only counts for an example with a question in "Which robot fits?".

**Shift of the three robots by hand**, in seconds. Each comes to the boxes shown above.

| | UR10e | Apollo | G1 |
| --- | --- | --- | --- |
| Shift | 28,800 | 28,800 | 28,800 |
| Until the first box is there | 12.2 | 12.2 | 12.2 |
| Changes of the pallet | 203 x 60 = 12,180 | 64 x 60 = 3,840, of which 96.3 pass while it is at the station: 3,743.7 | 68 x 60 = 4,080, of which 240 pass at the station: 3,840 |
| Battery | 0 | 2 x (9.91 + 120 + 9.91) = 279.6 | 4 x (10.53 + 120 + 10.53) = 564.2 |
| Left for boxes | 16,607.8 | 24,764.5 | 24,383.6 |
| Eight boxes | 81.53 | 384.5 | 358.1 |
| Full pallets, and boxes of the next one | 203 and 5 | 64 and 3 | 68 and 1 |

**Found in the built app:** a value that was a new one at every look stopped the whole comparison from being drawn. No test saw it, because none drew the screen. `tests/compare-screen.test.ts` draws it now and fails for such a value.

## Ideas for later

**Walking in a curve.** Not built, only worked out. Taken from the planned steps of the test cell. Each box has 8 turns of about 85 degrees, 15 s in all. A curve of 0.9 m radius at 45 degrees per second needs a straight piece ahead before and after the corner. Where there is one, curves save 5.7 s per box for Apollo (64 to 72 per hour) and 6.8 s for the G1 (68 to 78). The turn of about 170 degrees after stepping back from the belt, and the ones right at the pallet, stay. It would change the footsteps, the lane that is kept free for the box, both stored plans with a humanoid and most of the tests, and it adds one more assumption that no maker gives.

# Phase 5A: two humanoid robots

Branch `phase-5a-humanoids`, merged into `main`. This file says what is done and what comes next, so that work can go on from here at any time.

## Status

| Step | State |
| --- | --- |
| 1. Convert Apollo and G1, check against MuJoCo | done |
| 2. Slice with a fixed layout, pictures, GIF, preview. **Then stop for the OK** | done, OK on 31 December 2026 |
| 2b. Neutral wrists, taller walk, balance with both weights, G1 lifts a carton | done |
| 3. General planner in a worker, "Teach a task", arm and humanoid in one cell | done |
| 4. Gallery, spec cards, thumbnails, 2D plan, timeline, undo, saving, JSON, link, PDF | done |
| 5. Example "Humanoid carries cartons", README, credits, phone, keyboard. **Then stop and report** | done |
| 6. Four corrections, both test runs, merge into `main` | OK for the merge on 31 December 2026 |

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

## Step 2: what is there

Open `/?humanoids`. Apollo walks 3 m, turns, lifts a carton of 8 kg from a table, carries it 2.2 m and puts it on a pallet, in 34.9 s. The G1 stands beside it. "Centre of mass" shows the area of the feet and the point above it.

| File | What it does |
| --- | --- |
| `src/humanoid/limb.ts` | Leg and arm IK. The answer depends only on the target, so a moment of a plan always gives the same pose |
| `src/humanoid/gait.ts` | Footsteps along a way, the path of a foot, the curve of the body over the feet |
| `src/humanoid/plan.ts` | The short plan and `poseAt(plan, seconds)` |
| `src/humanoid/stance.ts`, `task.ts` | Ways to stand, hold and carry, putting them in a row, and the check of the whole plan |
| `src/humanoid/check.ts`, `touch.ts` | Collisions, balance, joint limits of one moment |
| `src/humanoid/slice.ts`, `slice.json` | The fixed layout and its plan (10 kB). `npm run humanoid:plan` writes it again |
| `src/ui/HumanoidSlice.tsx`, `src/humanoid.css` | The page. It goes away in step 3 |

Measured by `tests/humanoid-play.test.ts`, which plays the plan in steps of 5 ms apart from the planner:

| What | Result | Limit |
| --- | --- | --- |
| A foot on the floor slides | 0.38 mm | 1 mm |
| A foot sinks into the floor | 0.00 mm | 0.2 mm |
| Joint closest to its limit | 0.027 rad away | 0 |
| Fastest joint | 5.5 rad/s | 7 rad/s, our assumption |
| Centre of mass of robot and box, distance to the edge of the feet area while it stands and lifts | 54 mm inside | 10 mm |
| Collisions in 4434 poses | none | none |
| Palms slip on the box | 0.00 mm | 0.01 mm |
| Box from its goal | 0.00 mm | 0.5 mm |
| Walking speed over two steps | 0.63 m/s | 0.7 m/s |

First page load without a humanoid: 1.5 kB more than `main`, of 2657 kB.

## Learned on the way, for step 3

- Apollo's wrist turns sideways by only 40 degrees. With level boxes and fingers that point ahead, most lifts end at that limit. What works: fingers 35 to 60 degrees down, palms high on the box, the box leaning up to 20 degrees towards the chest while it is carried.
- A pallet on the floor is close to the lowest place Apollo reaches with both palms. It bends its knees and leans far forward for it.
- The box follows the chest while the body bends, and goes straight up or down in the last 7 cm.
- Planning this job takes about 4 s on one core. Most of it is the final check in steps of 10 ms. It has to run in the worker.
- The way on the floor is given by hand here. Step 3 needs the free-way search, a payload and width check before the search, and reasons in words.
- The G1 stands and walks in the tests, but has not lifted anything yet.

## Open questions

- Unitree's page for the Dex3-1 hand of the G1 gives a load of 500 g in a test with a 5 cm cylinder. The limit of 3 kg for a box between both hands comes from the arm. To be said in the app.
- Official values still have to be read on the pages of the makers (see above).

## After the OK: what changed in the brief

- Official values, read by Charilaos on the pages of the makers. Apollo ([Apptronik, 23 August 2023](https://apptronik.com/news-collection/apptronik-unveils-apollo)): 5 ft 8 in, 160 lb, lifts 55 lb, 4 h per battery, swappable. G1 EDU ([Unitree](https://www.unitree.com/g1)): 1320 x 450 x 200 mm standing, about 35 kg with battery, arm load about 3 kg (varies greatly with the posture of the arm), about 2 h, 9000 mAh, quick release. No walking speed for either: 0.7 m/s stays a labelled assumption.
- Balance is checked with the weight of the model and with the official weight (all link masses scaled), and the worse result counts. Tested up to 25 kg.
- The app and the README say: grip force and friction are not calculated, and 3 kg for a box is our limit from the arm value, because Unitree tested the Dex3-1 hand with 500 g on a 5 cm cylinder.
- One job: progress, cancel, reuse for several boxes. Report planning time for 1 and 6 boxes.
- `/?humanoids` goes away when "Teach a task" works.
- No pull request, no merge into `main`.

## Step 2b, small fixes

- **Wrists.** Solved so that the palm faces the thigh and the fingers point down. The wrist works against the swing of the arm, so it stays like that while walking (at most 11 degrees off). The thumb of Apollo still points ahead, because the fingers of the model are fixed.
- **Taller walk.** Pelvis of Apollo 4 cm higher (1.075 m), G1 2.5 cm (0.755 m). To reach that without straight knees the pelvis comes down 5 cm when the feet are far apart, as with a person. Knees bend at least 31 and 26 degrees. One centimetre more and a knee gets straight and jumps.
- **Balance with two weights.** Model (80.9 kg) and official (72.6 kg), the worse one counts. With 25 kg the pelvis goes back when it lifts, and the stance is the middle between with and without the box.
- **The box follows the arms** between two good poses while it is lifted, not the other way around. That keeps joints away from their limits and works with 25 kg too. Elbows stay down.

| Played in 5 ms steps, apart from the planner | Apollo 8 kg | Apollo 25 kg | G1 3 kg |
| --- | --- | --- | --- |
| Foot slide | 0.38 mm | 0.38 mm | 0.43 mm |
| Into the floor | 0 | 0 | 0 |
| Room to the nearest joint limit | 2.6 deg | 1.4 deg | outer finger joints straight, as in the pose of the maker |
| Fastest joint | 4.3 rad/s | 5.1 rad/s | 6.4 rad/s |
| Poses checked for collisions, found | 4471, none | 4492, none | 3609, none |
| Centre of mass inside the feet | 60 mm | 25 mm | 68 mm |
| Box off its place | 0.00 mm | 0.00 mm | 0.00 mm |

The G1 takes boxes up to 3 kg from tables of 40 to 75 cm and puts them on tables and pallets (10 of 12 jobs tried). Not yet: a table of 90 cm, and a carton of 40 x 30 x 25 cm. The general planner of step 3 has to do them or say why not.

## Step 3, general planner

- **A humanoid is an item of the cell** (`apollo-1` or `g1-1`), one per cell, like the MiR250. Undo, saving, JSON and links work with it as with everything else. A move says who does it with `by: 'humanoid'`. Without that it is the arm, so old cells and stored plans are the same as before.
- **One job** (`src/humanoid/task.ts`): weight and size first, then every side of the box and of its destination with room to stand and a free way (`way.ts`), then ways to hold and to stand, then the whole plan in steps of 10 ms. The box may be turned by half a turn at the destination.
- **Several jobs** (`src/humanoid/crew.ts`): in the order of the list. Arm and humanoid work at the same time unless one needs what the other has not finished. They are looked at together moment by moment, 3 cm apart at least, with what they hold and every box where it is then. The later one waits. The arm can go home, and the humanoid can go back to where it began, when they are in each other's way.
- **MiR250 that drives:** it keeps its plan, and the humanoid works around it. The humanoid can load it only while it has no path. The app says so.
- **Lookout** (`lookout.ts`): remembers distances, so that a pair is measured again only when both together can have moved that far. Compared with the plain check at 11,544 moments: no difference.
- **Refusals** with a reason: too heavy, wrong size, too high, too low, too far from the edge, no room to stand, no way, taken, covered, in each other's way. Fixes are planned to the end: other humanoid, let the arm do it, height of the table, spot closer to the edge, move what is in the way, a pallet under a box on the floor, another order.
- **Own worker** (`humanoid.worker.ts`, 438 kB). The model data and the planner are not part of the first page or of the worker for the arm.
- **Planning time** in node on one core: 1 box 3 to 4 s, 6 boxes onto one pallet 13 s. The first box of a kind costs most, the next ones start with what worked. Progress bar and "Stop planning".
- `/?humanoids` is gone.

Known limits: a box has to be at most about 40 cm from an edge, less when it is big, and at least 100 mm above the floor.

## Step 4, everywhere else in the app

- **Gallery:** two cards with a picture, the official figures with their links, and what they do not say. The 3D model is loaded only when the humanoid is in the cell.
- **Panel of the humanoid:** the same card, the walking speed as a labelled assumption (0.3 to 0.7 m/s), "Teach it a task", and a button for the other humanoid.
- **2D plan:** footprint, shoulders, head and which way it looks; the line it walks, and the footsteps of one box. While it plays, the feet that are down now stand out.
- **Timeline:** a row for the humanoid under the arm and the MiR250, with its waiting time.
- **Undo, saving, JSON, link:** work as for every other item. Walking speed, humanoids and "done by" are checked as strictly as the rest: out of range is refused with a message, a second humanoid and moves that nobody can do are left out and counted.
- **PDF:** the humanoid, its heaviest box against its own limit, footsteps in the layout, waiting times, and its assumptions.
- **Compare robots** compares arms only. What the humanoid does counts as done.
- Three numbers in `tests/cell.test.ts` changed, because the test adds one of every kind of item and there is one more now.

## Step 5, example, README and checks

- **Example "Humanoid carries cartons":** Apollo takes four cartons of 8 kg from a table to a pallet, 153.2 s, while a UR10e moves three steel parts behind a fence. Stored plan 78 kB (12 kB sent). The stored plans of the other examples are byte for byte the same as before. One of the tests plays the very file that visitors get.
- **Planning time** in the browser, on this computer without a graphics card: 1 box 2.3 s, 6 boxes onto one pallet 10.6 s.
- **First page:** 2658.1 kB against 2657.2 kB on `main`. Nothing of a humanoid is loaded before it is asked for. The picture of the new example comes when its card is in view. Credits, the performance window and the production panel are loaded when they are opened, which makes up for the new code.
- **Performance test of 15 s** (`Settings`, `Test performance`), low quality, on this computer, which draws without a graphics card:

  | Picture | Full line (heaviest before) | Humanoid carries cartons |
  | --- | --- | --- |
  | 1280 x 720 | 3.4 FPS on average, 2.3 lowest | 2.7 on average, 2.3 lowest |
  | 640 x 42, so that only the shapes count | 43.8 FPS, 38.3 lowest | 12.3 FPS, 10.1 lowest |

  The new example has more to draw: 295,000 triangles, 222,000 of them Apollo. What that means on a real graphics card has to be measured there. The test in the settings plays the humanoid example when the open cell has a humanoid.
- **Keyboard:** a whole task from an empty cell to playing, without a mouse. **Phone:** refusal, task, adding, panel, gallery and timeline at 390 x 844, nothing outside the screen.

Not checked: real phones, Safari and Firefox, and a computer with a graphics card.

## Step 6, corrections before the merge

**1. The same answer on every computer.** The planner and the search for fixes stopped by the clock, so a fast computer looked further than a slow one. Now they count work (`src/humanoid/work.ts`): 30,000 looks at the body for one box, 30,000 for all fixes together. The hardest of 48 random cells that can be planned takes 22,000. With the clock 35 of the 48 were planned, now 37, and none was lost.
- Two more things made answers differ, and both are gone where a humanoid is in the cell. Between two equally good ways the last digit of a sine chose, in which browsers differ, for the arm too: a wrist turned to the other side made one task 0.7 s longer. And what was planned before could cost nothing from the limit.
- Cells without a humanoid keep the arm planner exactly as it was. The stored plans of the other examples are the same byte for byte.
- `tests/humanoid-same.test.ts` fails when anything that a planning worker loads reads a clock or a random number, plans with clocks taken away, asks again after other tasks, and cuts the search short. `tests/humanoid-digits.test.ts` plans with other last digits. The time limits of the tests are long now, and two tests of speed count the work of the processor instead of the time.

**2. The right reason, sooner.** Weight and size first, then the height of the box, then the height of its destination, then everything else. A box on the floor is refused in about 1 s (it was 15 s, followed by 30 s without a fix), and gets a fix: on a table that is there, or on a pallet. The limit of 100 mm is ours and labelled in the app and in the README: from the floor the planner does find a way for some sizes, but only right at an edge. An end is only blamed when it works from no side.

**3. The G1 carries at its chest.** Above the table the box is at the shoulders. It comes down as soon as it is clear of the table (after about 1 s) and goes up again only in front of a high destination. Elbows down: a carry that lifts them counts as worse. With the fingers down, as for a pallet, `wrist_pitch` reaches its limit of 93 degrees, so there the underside is at 0.69 m and between tables at 0.77 m.

**4. 2D plan.** Footsteps only for the box that is being carried, or that is selected in the plan or opened in the list. For the others the thin line. The PDF shows footsteps only when there is one box.
