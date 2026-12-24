"""Expands the xacro sources to plain URDF, next to the downloaded sources.

    pip install xacro && python3 tools/expand_xacro.py
"""
import json
import os
import pathlib
import subprocess

import xacro
from xacro import substitution_args

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCES = pathlib.Path(os.environ.get("ROBOT_SOURCES", ROOT / ".cache"))
CONFIG = json.loads(
    subprocess.check_output(
        ["node", "-e", "import('./tools/robots.config.mjs').then(m=>console.log(JSON.stringify(m.robots)))"], cwd=ROOT
    )
)
PACKAGES = {p.name: p for repo in ("abb", "mir_robot") for p in (SOURCES / repo).iterdir() if p.is_dir()}
substitution_args._eval_find = lambda name: str(PACKAGES[name])  # there is no ROS here to ask

(SOURCES / "expanded").mkdir(exist_ok=True)
for robot in CONFIG:
    if not robot["file"].endswith(".xacro"):
        continue
    text = xacro.process_file(str(SOURCES / robot["file"]), mappings=robot.get("args", {})).toprettyxml()
    for name, path in PACKAGES.items():
        text = text.replace(f"package://{name}/", f"{path}/")
    (SOURCES / "expanded" / f"{robot['id']}.urdf").write_text(text)
    print(robot["id"], "expanded")
