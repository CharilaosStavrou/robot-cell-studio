#!/usr/bin/env bash
# Downloads the robot sources at pinned commits into .cache/ (not committed).
set -euo pipefail
cd "$(dirname "$0")/.."
MENAGERIE_COMMIT=0b8773ab17a2472e819ac366cd9f73d4df352435
mkdir -p .cache
if [ ! -d .cache/mujoco_menagerie ]; then
  git clone --filter=blob:none --no-checkout https://github.com/google-deepmind/mujoco_menagerie .cache/mujoco_menagerie
fi
cd .cache/mujoco_menagerie
git sparse-checkout set universal_robots_ur5e kuka_iiwa_14 fanuc_crx5ia
git checkout "$MENAGERIE_COMMIT"
