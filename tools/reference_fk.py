"""Writes reference poses and collisions, computed from the untouched source models by
MuJoCo (positions) and FCL (exact mesh collisions).

    pip install mujoco trimesh python-fcl pycollada scipy
    python3 tools/reference_fk.py [robot ...]

The tests compare the converted GLB + JSON with these files, so the checks do not rely on
any code of this project. An xacro source must be expanded first (tools/expand_xacro.py).
"""
import json
import os
import pathlib
import re
import subprocess
import sys

import fcl
import mujoco
import numpy as np
import trimesh

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCES = pathlib.Path(os.environ.get("ROBOT_SOURCES", ROOT / ".cache"))
CONFIG = json.loads(
    subprocess.check_output(
        ["node", "-e", "import('./tools/robots.config.mjs').then(m=>console.log(JSON.stringify(m.robots)))"],
        cwd=ROOT,
    )
)


def rounded(a):
    return [round(float(v), 9) for v in np.asarray(a).ravel()]


def load_mjcf(robot):
    model = mujoco.MjModel.from_xml_path(str(SOURCES / robot["file"]))
    parts = {}
    for g in range(model.ngeom):
        if model.geom_type[g] != mujoco.mjtGeom.mjGEOM_MESH or model.geom_contype[g] != 0:
            continue
        m = model.geom_dataid[g]
        s, n = model.mesh_vertadr[m], model.mesh_vertnum[m]
        f, k = model.mesh_faceadr[m], model.mesh_facenum[m]
        turn = np.zeros(9)
        mujoco.mju_quat2Mat(turn, model.geom_quat[g])
        points = model.mesh_vert[s : s + n] @ turn.reshape(3, 3).T + model.geom_pos[g]
        parts.setdefault(model.body(model.geom_bodyid[g]).name, []).append((points, model.mesh_face[f : f + k]))
    return model, parts, None


def load_urdf(robot):
    """MuJoCo reads the frames. The meshes are read by trimesh, because MuJoCo has no DAE reader."""
    import xml.etree.ElementTree as ET

    path = SOURCES / "expanded" / f"{robot['id']}.urdf"
    tree = ET.parse(path).getroot()
    parts = {}
    for link in tree.findall("link"):
        for visual in link.findall("visual"):
            at = visual.find("origin")
            at = at.attrib if at is not None else {}
            pose = trimesh.transformations.euler_matrix(*map(float, at.get("rpy", "0 0 0").split()), axes="sxyz")
            pose[:3, 3] = [float(v) for v in at.get("xyz", "0 0 0").split()]
            shape = visual.find("geometry")[0]
            if shape.tag == "mesh":
                mesh = trimesh.load(shape.get("filename"), force="mesh", process=False)
            else:
                mesh = trimesh.creation.cylinder(float(shape.get("radius")), float(shape.get("length")), sections=64)
            mesh.apply_transform(pose)
            parts.setdefault(link.get("name"), []).append((np.array(mesh.vertices), np.array(mesh.faces)))
        for shape in link.findall("visual") + link.findall("collision") + link.findall("inertial"):
            link.remove(shape)
        body = ET.SubElement(link, "inertial")  # MuJoCo refuses to move a link without mass
        ET.SubElement(body, "mass", value="1")
        ET.SubElement(body, "inertia", ixx="1", iyy="1", izz="1", ixy="0", ixz="0", iyz="0")
    options = ET.SubElement(tree, "mujoco")
    ET.SubElement(options, "compiler", fusestatic="false")
    model = mujoco.MjModel.from_xml_string(ET.tostring(tree, encoding="unicode"))
    return model, parts, robot.get("tool")


def exact_collisions(model, data, parts, names, poses):
    """Do any two links that are not neighbours touch, and if not, how far apart are they?"""
    shapes = {}
    for name, meshes in parts.items():
        bvh = []
        for points, faces in meshes:
            m = fcl.BVHModel()
            m.beginModel(len(points), len(faces))
            m.addSubModel(np.ascontiguousarray(points, dtype=float), np.ascontiguousarray(faces, dtype=np.int64))
            m.endModel()
            bvh.append(fcl.CollisionObject(m))
        shapes[name] = bvh
    used = [n for n in names if n in shapes]
    pairs = [
        (a, b)
        for i, a in enumerate(used)
        for b in used[i + 1 :]
        if model.body_parentid[model.body(b).id] != model.body(a).id
    ]
    out = []
    for q in poses:
        data.qpos[:] = q
        mujoco.mj_forward(model, data)
        for name in used:
            b = model.body(name).id
            at = fcl.Transform(data.xquat[b].copy(), data.xpos[b].copy())
            for o in shapes[name]:
                o.setTransform(at)
        hit = None
        for a, b in pairs:
            if any(
                fcl.collide(x, y, fcl.CollisionRequest(), fcl.CollisionResult()) for x in shapes[a] for y in shapes[b]
            ):
                hit = [a, b]
                break
        near = 0.0
        if hit is None:
            near = min(
                fcl.distance(x, y, fcl.DistanceRequest(), fcl.DistanceResult())
                for a, b in pairs
                for x in shapes[a]
                for y in shapes[b]
            )
        out.append({"q": [round(float(v), 5) for v in q], "hit": hit, "distance": round(float(near), 4)})
    return out


def write(robot):
    model, parts, tool_body = (load_urdf if robot["file"].endswith(".xacro") else load_mjcf)(robot)
    data = mujoco.MjData(model)
    kind = robot.get("kind", "arm")
    lo, hi = model.jnt_range[:, 0].copy(), model.jnt_range[:, 1].copy()
    limited = model.jnt_limited.astype(bool)
    lo[~limited], hi[~limited] = -np.pi, np.pi
    rng = np.random.default_rng(7)
    if kind == "gripper":
        factor = [next(f for k, f in robot["follow"].items() if k in model.joint(j).name) for j in range(model.njnt)]
        poses = [np.array(factor) * v for v in np.linspace(0, 0.8, 9)]
    else:
        ready = np.radians(robot["ready"]) if "ready" in robot else np.zeros(model.nq)
        poses = [np.zeros(model.nq), ready, lo.copy(), hi.copy()] + [rng.uniform(lo, hi) for _ in range(20)]

    def frame(kind_, i):
        pos, mat = (data.site_xpos[i], data.site_xmat[i]) if kind_ == "site" else (data.xpos[i], data.xmat[i])
        quat = np.zeros(4)
        mujoco.mju_mat2Quat(quat, mat)
        return {"pos": rounded(pos), "quat_wxyz": rounded(quat)}

    out = []
    for i, q in enumerate(poses):
        data.qpos[:] = q
        mujoco.mj_forward(model, data)
        entry = {"q": rounded(q), "links": {model.body(b).name: frame("body", b) for b in range(1, model.nbody)}}
        if tool_body:
            entry["tool"] = frame("body", model.body(tool_body).id)
        elif "tool" in robot:
            entry["tool"] = frame("site", model.site(robot["tool"]).id)
        if kind == "gripper":  # how far the linkage is from closing, in metres
            entry["open_loop"] = round(float(np.abs(data.efc_pos[: data.ne]).max()), 6)
        if i < 6 or kind == "gripper":  # bounding box of each link in the world
            entry["boxes"] = {}
            for name, meshes in parts.items():
                b = model.body(name).id
                v = np.vstack([p for p, _ in meshes]) @ data.xmat[b].reshape(3, 3).T + data.xpos[b]
                entry["boxes"][name] = [rounded(v.min(0)), rounded(v.max(0))]
        out.append(entry)
    fixture = {
        "mujoco": mujoco.__version__,
        "joints": [
            {
                "name": model.joint(j).name,
                "axis": rounded(model.jnt_axis[j]),
                "range": rounded(model.jnt_range[j]) if limited[j] else None,
            }
            for j in range(model.njnt)
        ],
        "poses": out,
    }
    if kind == "arm":
        names = [model.body(b).name for b in range(1, model.nbody)]
        fixture["collisions"] = exact_collisions(
            model, data, parts, names, [rng.uniform(lo, hi) for _ in range(300)]
        )
        hits = sum(c["hit"] is not None for c in fixture["collisions"])
        print(robot["id"], "exact self collisions:", hits, "of 300")
    path = ROOT / "tests/fixtures" / f"{robot['id']}.json"
    path.write_text(json.dumps(fixture, separators=(",", ":")) + "\n")
    print(robot["id"], len(out), "poses, MuJoCo", mujoco.__version__)


for robot in CONFIG:
    if len(sys.argv) == 1 or robot["id"] in sys.argv[1:]:
        write(robot)
