#!/usr/bin/env bash
# Downloads the robot sources at pinned commits into .cache/ (not committed).
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .cache

fetch() { # url, folder, commit, paths...
  local url=$1 dir=.cache/$2 commit=$3
  shift 3
  [ -d "$dir" ] || git clone --filter=blob:none --no-checkout "$url" "$dir"
  git -C "$dir" sparse-checkout set "$@"
  git -C "$dir" checkout -q "$commit"
}
fetch https://github.com/google-deepmind/mujoco_menagerie mujoco_menagerie 0b8773ab17a2472e819ac366cd9f73d4df352435 \
  universal_robots_ur5e universal_robots_ur10e kuka_iiwa_14 fanuc_crx5ia franka_emika_panda robotiq_2f85 apptronik_apollo unitree_g1
fetch https://github.com/ros-industrial/abb abb 45f4769d826cf3ac62a65495f2db67b78b0c81df abb_irb1200_support abb_resources
fetch https://github.com/DFKI-NI/mir_robot mir_robot 0f32785392019e19dc8919e573f63ab3c85b5c0c mir_description

# The ABB and MiR sources are xacro files. This turns them into plain URDF.
python3 tools/expand_xacro.py
