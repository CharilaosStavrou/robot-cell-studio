"""Writes reference poses computed by MuJoCo itself, from the untouched source models.

    pip install mujoco && python3 tools/reference_fk.py

The tests compare the converted GLB + JSON with these files, so the check does not
rely on any code of this project.
"""
import json
import os
import pathlib
import subprocess

import mujoco
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCES = pathlib.Path(os.environ.get("ROBOT_SOURCES", ROOT / ".cache/mujoco_menagerie"))
CONFIG = json.loads(
    subprocess.check_output(
        ["node", "-e", "import('./tools/robots.config.mjs').then(m=>console.log(JSON.stringify(m.robots)))"],
        cwd=ROOT,
    )
)


def rounded(a):
    return [round(float(v), 9) for v in np.asarray(a).ravel()]


for robot in CONFIG:
    model = mujoco.MjModel.from_xml_path(str(SOURCES / robot["file"]))
    data = mujoco.MjData(model)
    lo, hi = model.jnt_range[:, 0], model.jnt_range[:, 1]
    rng = np.random.default_rng(7)
    poses = [np.zeros(model.nq), np.radians(robot["ready"]), lo.copy(), hi.copy()]
    poses += [rng.uniform(lo, hi) for _ in range(20)]
    site = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE, robot["tool"])
    out = []
    for i, q in enumerate(poses):
        data.qpos[:] = q
        mujoco.mj_forward(model, data)
        site_quat = np.zeros(4)
        mujoco.mju_mat2Quat(site_quat, data.site_xmat[site])
        entry = {
            "q": rounded(q),
            "links": {
                model.body(b).name: {"pos": rounded(data.xpos[b]), "quat_wxyz": rounded(data.xquat[b])}
                for b in range(1, model.nbody)
            },
            "tool": {"pos": rounded(data.site_xpos[site]), "quat_wxyz": rounded(site_quat)},
        }
        if i < 6:  # bounding box of the visual geometry of each link, in the world
            boxes = {}
            for g in range(model.ngeom):
                if model.geom_type[g] != mujoco.mjtGeom.mjGEOM_MESH or model.geom_contype[g] != 0:
                    continue
                m = model.geom_dataid[g]
                s, n = model.mesh_vertadr[m], model.mesh_vertnum[m]
                v = model.mesh_vert[s : s + n] @ data.geom_xmat[g].reshape(3, 3).T + data.geom_xpos[g]
                name = model.body(model.geom_bodyid[g]).name
                box = boxes.setdefault(name, [v.min(0), v.max(0)])
                box[0], box[1] = np.minimum(box[0], v.min(0)), np.maximum(box[1], v.max(0))
            entry["boxes"] = {k: [rounded(a), rounded(b)] for k, (a, b) in boxes.items()}
        out.append(entry)
    fixture = {
        "mujoco": mujoco.__version__,
        "joints": [
            {"name": model.joint(j).name, "axis": rounded(model.jnt_axis[j]), "range": rounded(model.jnt_range[j])}
            for j in range(model.njnt)
        ],
        "poses": out,
    }
    path = ROOT / "tests/fixtures" / f"{robot['id']}.json"
    path.write_text(json.dumps(fixture) + "\n")
    print(robot["id"], len(out), "poses, MuJoCo", mujoco.__version__)
