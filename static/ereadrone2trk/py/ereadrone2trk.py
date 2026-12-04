#!/usr/bin/env python3
"""EreaDrone track -> VelociDrone .trk converter.

Usage:
  python3 ereadrone2trk.py <trackdata.json> <catalog.json> <out.trk> [--scene 16] [--name "..."]

trackdata.json : the file behind `currenttrackdata.securedurl` of
                 https://api.ereadrone.com/tracks/<id>.json
catalog.json   : EreaDrone model catalogue (modelID -> checkpoint offsets),
                 extracted from the track-visualiser JS bundle.

Both games are Unity (left-handed, Y up), so positions/rotations copy over
1:1. VelociDrone stores positions in cm, rotations as (w,x,y,z)*1000 and
scale as factor*100.

What gets built:
  * every EreaDrone checkpoint, in race order -> VD invisible checkpoint
    (prefab 88), sized to the gate opening
  * visible gate frames -> VD coloured building blocks around each opening
  * blade flags -> VD WDC flag (prefab 740, 4 m like the original)
  * spawn -> VD start grid (prefab 90)
Venue/stadium geometry and logos are skipped (no equivalent in VD).
"""
import argparse, base64, json, math, sys
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

# ---------------------------------------------------------------- quaternions
def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return (aw*bx + ax*bw + ay*bz - az*by,
            aw*by - ax*bz + ay*bw + az*bx,
            aw*bz + ax*by - ay*bx + az*bw,
            aw*bw - ax*bx - ay*by - az*bz)

def qrot(q, v):
    x, y, z, w = q
    p = (v[0], v[1], v[2], 0.0)
    r = qmul(qmul(q, p), (-x, -y, -z, w))
    return r[:3]

def qaxis(axis, deg):
    s = math.sin(math.radians(deg) / 2)
    return (axis[0]*s, axis[1]*s, axis[2]*s, math.cos(math.radians(deg) / 2))

def qnorm(q):
    n = math.sqrt(sum(c*c for c in q)); return tuple(c/n for c in q)

def add(a, b): return tuple(x+y for x, y in zip(a, b))
def mul(a, b): return tuple(x*y for x, y in zip(a, b))
def P(d): return (d['x'], d['y'], d['z'])
def Q(d): return (d['x'], d['y'], d['z'], d['w'])

# ------------------------------------------------------------------ VD output
def vd_trans(pos, q, scale):
    q = qnorm(q)
    if q[3] < 0: q = tuple(-c for c in q)
    return {"pos": [round(p*100) for p in pos],
            "rot": [round(q[3]*1000), round(q[0]*1000), round(q[1]*1000), round(q[2]*1000)],
            "scale": [max(1, round(s*100)) for s in scale]}

# VD invisible checkpoint (prefab 88), in VelociDrone/Unity space:
#   thin along local X (pass direction: -X), height y in [-1, 1], width z in [0, 2] m at scale 1.
#   (fpv-track-viewer lists z as [-2, 0] because it works in three.js space with Z negated.)
ROT_88 = qaxis((0, 1, 0), 90)    # local -X -> fly direction, local +Z -> gate's +X (width)

def vd_checkpoint(centre, q_world, width, height):
    """Invisible VD checkpoint (prefab 88) centred on `centre`, passed along q_world's +Z."""
    q = qmul(q_world, ROT_88)
    sz = width / 2.0                        # base is 2 m wide -> factor
    pos = add(centre, qrot(q, (0, 0, -sz)))  # base spans local z 0..2*sz: recentre
    return vd_trans(pos, q, (1.0, height / 2.0, sz))

BLOCK = {'red': 2220, 'orange': 2221, 'yellow': 2222, 'green': 2223, 'cyan': 2224,
         'blue': 2225, 'purple': 2226, 'pink': 2227, 'white': 2219, 'black': 2218}

def frame_blocks(centre, q, w, h, bar, depth, colour):
    """Four centred unit-cube blocks forming a square frame around an opening."""
    out = []
    for off, size in [((0,  h/2 + bar/2, 0), (w + 2*bar, bar, depth)),
                      ((0, -h/2 - bar/2, 0), (w + 2*bar, bar, depth)),
                      (( w/2 + bar/2, 0, 0), (bar, h, depth)),
                      ((-w/2 - bar/2, 0, 0), (bar, h, depth))]:
        out.append({"prefab": BLOCK[colour],
                    "trans": vd_trans(add(centre, qrot(q, off)), q, size)})
    return out

def leg_blocks(centre, q, w, h, bar, colour, ground_y):
    """Legs from the bottom frame corners down to the ground for raised openings."""
    out = []
    for sx in (-1, 1):
        top = add(centre, qrot(q, (sx*(w/2 + bar/2), -h/2 - bar/2, 0)))
        length = top[1] - ground_y
        if length < 0.3: continue
        mid = (top[0], ground_y + length/2, top[2])
        out.append({"prefab": BLOCK[colour], "trans": vd_trans(mid, (0, 0, 0, 1), (bar, length, bar))})
    return out


# ------------------------------------------------------------ venue geometry
def load_glb_meshes(path):
    """Decode all (Draco-compressed) meshes of a GLB -> {name: (V, F)} in GLB space."""
    import struct, numpy as np, DracoPy
    b = open(path, 'rb').read()
    l = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+l]); binchunk = b[20+l+8:]
    out = {}
    for m in j['meshes']:
        for p in m['primitives']:
            d = p['extensions']['KHR_draco_mesh_compression']; bv = j['bufferViews'][d['bufferView']]
            o = bv.get('byteOffset', 0); mesh = DracoPy.decode(binchunk[o:o+bv['byteLength']])
            out[m['name']] = (np.array(mesh.points).reshape(-1, 3), np.array(mesh.faces).reshape(-1, 3))
    return out

def quat_from_axes(x, y, z):
    m00, m01, m02 = x[0], y[0], z[0]
    m10, m11, m12 = x[1], y[1], z[1]
    m20, m21, m22 = x[2], y[2], z[2]
    t = m00 + m11 + m22
    if t > 0:
        s = math.sqrt(t + 1) * 2
        return ((m21-m12)/s, (m02-m20)/s, (m10-m01)/s, s/4)
    if m00 > m11 and m00 > m22:
        s = math.sqrt(1 + m00 - m11 - m22) * 2
        return (s/4, (m01+m10)/s, (m02+m20)/s, (m21-m12)/s)
    if m11 > m22:
        s = math.sqrt(1 + m11 - m00 - m22) * 2
        return ((m01+m10)/s, s/4, (m12+m21)/s, (m02-m20)/s)
    s = math.sqrt(1 + m22 - m00 - m11) * 2
    return ((m02+m20)/s, (m12+m21)/s, s/4, (m10-m01)/s)

def deck_blocks(V, F, cell=0.6, colour='white', min_thick=0.15, max_thick=0.6):
    """Rasterise up-facing surfaces of a mesh into tilted box strips (local space).
    Returns list of (centre, quat, size)."""
    import numpy as np
    P = V[F]; n = np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]

    def raster(mask):
        cells = {}
        for tri, nv in zip(P[mask], n[mask]):
            a, b, c = tri; x0, z0 = tri[:, [0, 2]].min(0); x1, z1 = tri[:, [0, 2]].max(0)
            for i in range(int(math.floor(x0/cell)), int(math.ceil(x1/cell))+1):
                for k in range(int(math.floor(z0/cell)), int(math.ceil(z1/cell))+1):
                    px, pz = (i+0.5)*cell, (k+0.5)*cell
                    d = (b[2]-c[2])*(a[0]-c[0]) + (c[0]-b[0])*(a[2]-c[2])
                    if abs(d) < 1e-12: continue
                    l1 = ((b[2]-c[2])*(px-c[0]) + (c[0]-b[0])*(pz-c[2])) / d
                    l2 = ((c[2]-a[2])*(px-c[0]) + (a[0]-c[0])*(pz-c[2])) / d
                    l3 = 1 - l1 - l2
                    if min(l1, l2, l3) < -1e-6: continue
                    h = l1*a[1] + l2*b[1] + l3*c[1]
                    if (i, k) not in cells or h > cells[(i, k)][0]:
                        cells[(i, k)] = (h, nv)
        return cells
    top = raster(n[:, 1] > 0.5)
    bot = raster(n[:, 1] < -0.5)
    rows = {}
    for (i, k), (h, nv) in top.items():
        rows.setdefault(k, []).append((i, h, nv))
    out = []
    for k, cells in rows.items():
        cells.sort()
        run = [cells[0]]
        def flush(run):
            xs = np.array([(c[0]+0.5)*cell for c in run]); hs = np.array([c[1] for c in run])
            nrm = np.mean([c[2] for c in run], axis=0); nrm /= np.linalg.norm(nrm)
            slope = np.polyfit(xs, hs, 1)[0] if len(run) > 1 else -nrm[0]/nrm[1]
            th = [run_h - bot[(c[0], k)][0] for c in run if (c[0], k) in bot for run_h in [c[1]]]
            thick = min(max_thick, max(min_thick, float(np.median(th)) if th else 0.3))
            xa = np.array([1.0, slope, 0.0]); xa /= np.linalg.norm(xa)
            ya = nrm - xa*np.dot(nrm, xa); ya /= np.linalg.norm(ya)
            za = np.cross(xa, ya)
            q = quat_from_axes(xa, ya, za)
            length = (len(run)*cell) * math.sqrt(1 + slope*slope)
            top_c = np.array([xs.mean(), hs.mean(), (k+0.5)*cell])
            centre = top_c - ya*thick/2
            out.append((tuple(centre), q, (length, thick, cell)))
        for c in cells[1:]:
            p = run[-1]
            if c[0] == p[0]+1 and abs(c[1]-p[1]) < 0.35*cell+0.05 and np.dot(c[2], run[0][2]) > 0.995:
                run.append(c)
            else:
                flush(run); run = [c]
        flush(run)
    return out

def post_blocks(V, F, max_width=0.5):
    """Thin connected components (support posts) -> vertical boxes (local space)."""
    import numpy as np
    key = np.round(V, 3); uniq, inv = np.unique(key, axis=0, return_inverse=True)
    F2 = inv.ravel()[F]; parent = list(range(len(uniq)))
    def find(a):
        while parent[a] != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for a, b, c in F2:
        for u, v in ((a, b), (b, c)):
            ru, rv = find(u), find(v)
            if ru != rv: parent[ru] = rv
    groups = {}
    for i in range(len(uniq)): groups.setdefault(find(i), []).append(i)
    out = []
    for idx in groups.values():
        pts = uniq[idx]; mn, mx = pts.min(0), pts.max(0); size = mx - mn
        if size[0] < max_width and size[2] < max_width and size[1] > 0.2:
            out.append((tuple((mn+mx)/2), (0, 0, 0, 1), (max(size[0], 0.12), size[1], max(size[2], 0.12))))
    return out

def box_blocks(V):
    mn, mx = V.min(0), V.max(0)
    return [(tuple((mn+mx)/2), (0, 0, 0, 1), tuple(max(s, 0.05) for s in (mx-mn)))]

VENUE_PARTS = {   # mesh name -> (builder, block colour)
    'Ramps': ('ramps', 'white'),
    'TakeoffPad': ('box', 'orange'),
    'LandingPad': ('box', 'green'),
}

PAD_INFO = {}
def venue_to_blocks(glb_path, pos, q, ground_y=None, floor=True, floor_res=0.3):
    meshes = load_glb_meshes(glb_path)
    out = []
    import numpy as np
    for name, (V, F) in meshes.items():
        if name.endswith('TakeoffPad'):
            W = np.array([add(pos, qrot(q, tuple(v))) for v in V])
            PAD_INFO['centre'] = (W.min(0) + W.max(0)) / 2; PAD_INFO['top'] = float(W[:, 1].max())
    if floor:
        import gatebars
        fl = gatebars.load_floor(glb_path)
        if fl is not None:
            Vf, Ff = fl[0], fl[1]
            dy = (ground_y - pos[1]) if ground_y is not None else 0.0   # plates lie on the VD grass
            for cls, c, (ang, sx, sy, sz) in gatebars.floor_blocks_smooth(Vf, Ff, floor_res):
                c = (c[0], c[1] + dy + 0.005, c[2])
                lq = qaxis((0, 1, 0), -math.degrees(ang))      # strip direction in model XZ
                out.append({"prefab": BLOCK['red' if cls == 'red' else 'white'],
                            "trans": vd_trans(add(pos, qrot(q, c)), qmul(q, lq), (sx, sy, sz))})
    for name, (V, F) in meshes.items():
        part = next((v for k, v in VENUE_PARTS.items() if name.endswith(k)), None)
        if not part: continue
        kind, colour = part
        if kind == 'ramps':
            import gatebars
            items = [(tuple(c), quat_from_axes(*ax), sz) for c, ax, sz in gatebars.deck_segments(V, F)] + post_blocks(V, F)
        else:
            import gatebars
            items = [(tuple(c), quat_from_axes(*ax), sz) for c, ax, sz in gatebars.prism_blocks(V, F)]
        for c, lq, size in items:
            out.append({"prefab": BLOCK[colour],
                        "trans": vd_trans(add(pos, qrot(q, c)), qmul(q, lq), size)})
    return out

# --------------------------------------------------------- GLB-based gates
MATERIAL_BLOCK = [('navy', 'blue'), ('blue', 'lightblue'), ('green', 'green'), ('magenta', 'pink'),
                  ('black', 'black'), ('red', 'red'), ('orange', 'orange'), ('yellow', 'yellow'),
                  ('white', 'white'), ('purple', 'purple'), ('cyan', 'cyan')]
BLOCK.update({'lightblue': 2229, 'redpink': 2228, 'darkgreen': 2230})

def block_for_material(name, default='white'):
    n = name.lower()
    return BLOCK[next((b for k, b in MATERIAL_BLOCK if k in n), default)]

_GATE_CACHE = {}
def glb_gate_parts(glb_path, model):
    """model-local boxes [(prefab, centre, quat, size)] decomposed from the gate's GLB."""
    if glb_path in _GATE_CACHE: return _GATE_CACHE[glb_path]
    import numpy as np, gatebars
    normals = []
    for c in model['checkpoints']:
        z = np.array(qrot(Q(c['quaternion']), (0, 0, 1)))
        if not any(abs(np.dot(z, n)) > 0.99 for n in normals): normals.append(z)
    for e in ((0, 0, 1), (1, 0, 0), (0, 1, 0)):
        if not any(abs(np.dot(e, n)) > 0.99 for n in normals): normals.append(np.array(e, float))
    parts = []
    for _, mat, V, F in gatebars.load_glb_prims(glb_path):
        # UnityGLTF exports mirror X: undo it (and keep face winding outward)
        V = V * np.array([-1.0, 1.0, 1.0]); F = F[:, [0, 2, 1]]
        boxes = gatebars.gate_boxes(V, F, normals)
        for c, (x, y, _z), size in boxes:
            z = np.cross(x, y)
            parts.append((block_for_material(mat), tuple(c), quat_from_axes(x, y, z), size))
        # outer corners where three bars meet are not part of any face patch: add corner cubes
        bar = min(min(s) for _, _, s in boxes) if boxes else 0.2
        ctr = V.mean(0); done = []
        for v in np.unique(np.round(V, 3), axis=0):
            if gatebars._inside(v, boxes, 0.03): continue
            cc = v - np.sign(v - ctr) * bar / 2
            if any(np.linalg.norm(cc - d) < 0.05 for d in done): continue
            done.append(cc); boxes.append((cc, (np.eye(3)[0], np.eye(3)[1], np.eye(3)[2]), (bar, bar, bar)))
            if np.linalg.norm(cc - v) < bar:     # only true corners (not bevels/curves)
                parts.append((block_for_material(mat), tuple(cc), (0, 0, 0, 1), (bar, bar, bar)))
    _GATE_CACHE[glb_path] = parts
    return parts

def find_glb(glb_dir, name):
    import os
    if not glb_dir: return None
    return next((p for p in (f"{glb_dir}/{name}_0.glb", f"{glb_dir}/{name}.glb") if os.path.exists(p)), None)

# VD scenery ground height (m) where it is not y=0 (measured in the VD editor)
SCENE_GROUND = {8: -0.88}
NO_FLOOR = False   # set by --no-floor     # Football Stadium pitch

# ----------------------------------------------------------------- converter
OPENING_BY_MODEL = {67: 2.4}   # hexagon: 2.44 m flat-to-flat inside
OPENING = 2.6        # WDRC26 gate openings (~2.8 m pitch, 0.2 m bars)
BAR = 0.2
TRIGGER_W, TRIGGER_H = 15.0, 10.0   # EreaDrone TriggerSquare size (m) at scale 1 (verified on blade flags)
CP_MARGIN = 0.0      # extra size on gate checkpoints (m)
GATE_COLOUR = {57: 'red', 58: 'blue', 59: 'red', 60: 'orange', 61: 'yellow',
               62: 'cyan', 63: 'cyan', 65: 'purple', 66: 'white', 67: 'green'}
FLAG_MODELS = {68}
FLAG_PREFAB = 740    # WDC flag, 4 m

def convert(td, catalog, scene_id, name, glb_dir=None):
    models = {m['modelID']: m for m in catalog}
    elems = {e['Id']: e for e in td['Elements']}
    ground = min((e['Transform']['Position']['y'] for e in td['Elements']), default=0.0)
    ys = sorted(e['Transform']['Position']['y'] for e in td['Elements'] if e['Transform']['Position']['y'] < 0.3)
    ground_ed = ys[len(ys)//2] if ys else 0.0          # typical ground-standing element height

    def world(e):
        t = e['Transform']; s = t.get('Scale') or {'x': 1, 'y': 1, 'z': 1}
        return P(t['Position']), qnorm(Q(t['Rotation'])), P(s)

    gates, barriers, report = [], [], []

    # --- checkpoints in race order
    for i, cp in enumerate(td['Checkpoints']):
        e = elems[cp['ElementID']]
        pos, q, sc = world(e)
        m = models.get(e['ModelID'])
        if e['ModelID'] in (0, 13):          # free trigger square/round
            # full trigger plane, centred on the element; TriggerOffsetX/Y is only
            # EreaDrone's racing-line hint inside it, not a shift of the trigger
            w, h = TRIGGER_W*sc[0], TRIGGER_H*sc[1]
            centre = pos
            qc = q
            kind = 'trigger'
        else:
            c = m['checkpoints'][cp['ElementCheckpointID']]
            centre = add(pos, qrot(q, mul(P(c['position']), sc)))
            qc = qmul(q, Q(c['quaternion']))
            w = h = OPENING_BY_MODEL.get(e['ModelID'], OPENING) + CP_MARGIN
            kind = m['name']
        if cp.get('Direction') == 'backward':
            qc = qmul(qc, qaxis((0, 1, 0), 180))
        if i == 0: start_centre, start_q = centre, qc
        gates.append({"prefab": 88, "trans": vd_checkpoint(centre, qc, w, h),
                      "gate": i, "start": i == 0, "finish": i == 0})
        report.append((i, cp['ElementID'], cp['ElementCheckpointID'], cp['Direction'][0], kind,
                       tuple(round(x, 2) for x in centre), round(w, 2), round(h, 2)))

    # --- visible geometry
    for e in td['Elements']:
        pos, q, sc = world(e)
        mid = e['ModelID']
        gpath = find_glb(glb_dir, models[mid]['name']) if mid in models and mid < 10000 and mid not in (0, 13) else None
        if gpath:
            for prefab, c, lq, size in glb_gate_parts(gpath, models[mid]):
                # non-uniform element scale: stretch each box axis by the scale along it
                ssz = tuple(size[k]*math.sqrt(sum((qrot(lq, ax)[i]*sc[i])**2 for i in range(3)))
                            for k, ax in enumerate(((1, 0, 0), (0, 1, 0), (0, 0, 1))))
                barriers.append({"prefab": prefab, "trans": vd_trans(add(pos, qrot(q, mul(c, sc))), qmul(q, lq), ssz)})
        elif mid in GATE_COLOUR:
            for c in models[mid]['checkpoints']:
                centre = add(pos, qrot(q, mul(P(c['position']), sc)))
                qc = qmul(q, Q(c['quaternion']))
                barriers += frame_blocks(centre, qc, OPENING*sc[0], OPENING*sc[1], BAR, 0.15,
                                         GATE_COLOUR[mid])
                # raised openings that are not stacked on another opening get legs
                local_y = c['position']['y']
                stacked = any(abs(o['position']['x'] - c['position']['x']) < 0.2 and
                              abs(o['position']['z'] - c['position']['z']) < 0.2 and
                              o['position']['y'] < local_y - 0.5
                              for o in models[mid]['checkpoints'])
                bottom = centre[1] - OPENING*sc[1]/2 - BAR
                if bottom - ground > 0.3 and not stacked and not glb_dir:
                    barriers += leg_blocks(centre, qc, OPENING, OPENING, BAR, GATE_COLOUR[mid], ground)
        elif mid in FLAG_MODELS and not gpath:
            barriers.append({"prefab": FLAG_PREFAB, "trans": vd_trans(pos, q, sc)})
        elif glb_dir and mid in models and not models[mid]['checkpoints'] and mid >= 10000:
            import os
            nm = models[mid]['name']
            path = next((p for p in (f"{glb_dir}/{nm}_0.glb", f"{glb_dir}/{nm}.glb") if os.path.exists(p)), None)
            if path and 'logo' not in nm.lower():
                vb = venue_to_blocks(path, pos, q, ground_y=ground_ed, floor=not NO_FLOOR)
                barriers += vb
                report.append(('venue', nm, len(vb), 'blocks'))

    # --- VD start grid (prefab 90): local +X = launch direction, +Z = up, long side along Y.
    # Placed like official VD tracks: on open ground behind the start gate, facing it.
    import numpy as np
    c0 = np.array(start_centre); fly = np.array(qrot(start_q, (0, 0, 1))); fly[1] = 0
    fly /= np.linalg.norm(fly)
    solids = [(np.array(b['trans']['pos'])/100, max(b['trans']['scale'][0], b['trans']['scale'][2])/200)
              for b in barriers]
    spot = None
    for dist in np.arange(10.0, 40.0, 1.0):
        p = c0 - fly*dist
        if all(np.hypot(*(p - s_)[[0, 2]]) > r_ + 3.0 for s_, r_ in solids):
            spot = p; break
    if spot is None: spot = c0 - fly*10
    grid_y = ground_ed
    if PAD_INFO:                                  # the venue's takeoff pad is the intended start
        spot = np.array(PAD_INFO['centre']); grid_y = PAD_INFO['top']
        d = (c0 - spot); d[1] = 0; fly = d / np.linalg.norm(d)
    xa = fly; za = np.array([0, 1., 0]); ya = np.cross(za, xa)
    qg = quat_from_axes(xa, ya, za)
    barriers.append({"prefab": 90, "trans": vd_trans((spot[0], grid_y, spot[2]), qg, (1, 1, 1))})
    report.append(('start grid', 'on takeoff pad' if PAD_INFO else 'behind start gate', round(float(np.linalg.norm((spot - c0)[[0, 2]])), 1), 'm'))

    # VD building blocks pivot at the bottom centre: convert centred boxes
    block_ids = set(BLOCK.values())
    for b in barriers:
        if b['prefab'] in block_ids:
            t = b['trans']; w, x, y, z = [c/1000 for c in t['rot']]
            d = qrot((x, y, z, w), (0, t['scale'][1]/200, 0))
            t['pos'] = [round(t['pos'][i] - d[i]*100) for i in range(3)]
    # EreaDrone's floor sits slightly above y=0: drop everything onto VD's y=0
    for o in gates + barriers:
        o['trans']['pos'][1] -= round(ground_ed*100)
    track = {"gates": gates, "barriers": barriers}
    return track, report

def place(track, offset=(0, 0, 0), yaw=0.0, recentre=True, scale=1.0):
    """Move the whole layout: recentre on the bbox centre (XZ), rotate about Y, then offset (m)."""
    objs = track['gates'] + track['barriers']
    if recentre:
        xs = [o['trans']['pos'][0] for o in objs]; zs = [o['trans']['pos'][2] for o in objs]
        cx, cz = (min(xs)+max(xs))/2, (min(zs)+max(zs))/2
    else:
        cx = cz = 0
    qy = qaxis((0, 1, 0), yaw)
    for o in objs:
        t = o['trans']; p = t['pos']
        v = qrot(qy, ((p[0]-cx)/100*scale, p[1]/100*scale, (p[2]-cz)/100*scale))
        t['scale'] = [max(1, round(c*scale)) for c in t['scale']]
        t['pos'] = [round((v[i] + offset[i])*100) for i in range(3)]
        w, x, y, z = [c/1000 for c in t['rot']]
        r = qnorm(qmul(qy, (x, y, z, w)))
        if r[3] < 0: r = tuple(-c for c in r)
        t['rot'] = [round(r[3]*1000), round(r[0]*1000), round(r[1]*1000), round(r[2]*1000)]
    return track

# ---------------------------------------------------------------- .trk codec
def _key(seed='Velocidrone'):
    k8 = seed.replace(' ', '')[:8]
    return (k8 + k8[::-1]).encode()

def encode_trk(scene_id, name, track):
    plain = f"{scene_id}\n{name}\n{json.dumps(track, separators=(',', ':'))}\n0\n0".encode()
    pad = 16 - len(plain) % 16
    plain += bytes([pad]) * pad
    enc = Cipher(algorithms.AES(_key()), modes.ECB()).encryptor()
    return base64.b64encode(enc.update(plain) + enc.finalize()).decode()

def decode_trk(text):
    dec = Cipher(algorithms.AES(_key()), modes.ECB()).decryptor()
    raw = dec.update(base64.b64decode(text)) + dec.finalize()
    return raw[:-raw[-1]].decode()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('trackdata'); ap.add_argument('catalog')
    ap.add_argument('out', nargs='?', help='output .trk or folder (default: EreaDrone track name)')
    ap.add_argument('--scene', type=int, default=8, help='VD scene id (8 = Football Stadium, 16 = Empty Scene Day)')
    ap.add_argument('--glb-dir', help='folder with EreaDrone GLBs (e.g. WDRC2026_0.glb) to rebuild venue platforms')
    ap.add_argument('--offset', default=None, help='x,y,z in metres after recentring (default: scene ground height)')
    ap.add_argument('--yaw', type=float, default=0.0, help='rotate whole track about Y (deg)')
    ap.add_argument('--no-recentre', action='store_true')
    ap.add_argument('--no-floor', action='store_true', help='skip the floor decal (red lanes / white lines)')
    ap.add_argument('--scale', type=float, default=1.0, help='uniform scale of the whole track (gates, platforms, distances)')
    ap.add_argument('--name')
    ap.add_argument('--version', type=int, help='version number for name/file (default: next free vN in the output folder)')
    a = ap.parse_args()
    global NO_FLOOR; NO_FLOOR = a.no_floor
    td = json.load(open(a.trackdata)); cat = json.load(open(a.catalog))
    import os, re
    title = a.name or td.get('Title', 'EreaDrone track')
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', title).strip(' .')
    outdir = a.out if (a.out and os.path.isdir(a.out)) else (os.path.dirname(a.out) if a.out else '.') or '.'
    if a.version is None:
        used = [int(m.group(1)) for f in os.listdir(outdir)
                for m in [re.fullmatch(re.escape(safe) + r' v(\d+)( x[\d.]+)?\.trk', f)] if m]
        a.version = max(used, default=0) + 1
    sc_tag = '' if a.scale == 1.0 else f" x{a.scale:g}"
    name = f"{title} v{a.version}{sc_tag}"
    fname = f"{safe} v{a.version}{sc_tag}.trk"
    track, report = convert(td, cat, a.scene, name, a.glb_dir)
    offset = tuple(float(v) for v in a.offset.split(',')) if a.offset else (0.0, SCENE_GROUND.get(a.scene, 0.0), 0.0)
    track = place(track, offset, a.yaw, not a.no_recentre, a.scale)
    out = encode_trk(a.scene, name, track)
    if not a.out:
        a.out = fname
    elif os.path.isdir(a.out):
        a.out = os.path.join(a.out, fname)
    open(a.out, 'w').write(out)
    # round-trip self check
    back = decode_trk(out).split('\n')
    assert back[0] == str(a.scene) and json.loads(back[2]) == track
    print(f"{a.out}: {len(track['gates'])} checkpoints, {len(track['barriers'])} objects")
    for r in report: print(*r)

if __name__ == '__main__':
    main()
