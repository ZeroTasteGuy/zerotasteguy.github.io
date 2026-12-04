"""Decompose low-poly gate frame meshes into oriented boxes (bars)."""
import json, struct, math, numpy as np

def load_glb_prims(path):
    import DracoPy
    b = open(path, 'rb').read()
    l = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+l]); binchunk = b[20+l+8:]
    out = []
    for m in j['meshes']:
        for p in m['primitives']:
            d = p['extensions']['KHR_draco_mesh_compression']; bv = j['bufferViews'][d['bufferView']]
            o = bv.get('byteOffset', 0); mesh = DracoPy.decode(binchunk[o:o+bv['byteLength']])
            mat = j['materials'][p['material']]['name'] if 'material' in p else ''
            out.append((m['name'], mat, np.array(mesh.points, float).reshape(-1, 3),
                        np.array(mesh.faces).reshape(-1, 3)))
    return out

def _plane_groups(P, n, normals, tol=0.02):
    """group triangles whose normal is +-one of `normals` by (normal, offset)."""
    groups = {}
    for t, nv in enumerate(n):
        for k, a in enumerate(normals):
            dp = float(np.dot(nv, a))
            if abs(dp) > 0.999:
                s = 1 if dp > 0 else -1
                off = round(float(np.dot(P[t].mean(0), a)) / tol) * tol
                groups.setdefault((k, s, off), []).append(t)
    return groups

def _quads(P, tris, normal):
    """pair triangles sharing an edge into convex coplanar quads; leftovers stay triangles."""
    used = set(); out = []
    key = lambda v: tuple(np.round(v, 4))
    edges = {}
    for t in tris:
        for i in range(3):
            e = frozenset((key(P[t][i]), key(P[t][(i+1) % 3])))
            edges.setdefault(e, []).append(t)
    # prefer pairing across the longest edge (diagonal of a quad)
    cand = []
    for e, ts in edges.items():
        if len(ts) == 2:
            a, b = list(e); cand.append((-np.linalg.norm(np.array(a)-np.array(b)), ts[0], ts[1], e))
    cand.sort()
    for _, t1, t2, e in cand:
        if t1 in used or t2 in used: continue
        pts = {key(v): v for v in list(P[t1]) + list(P[t2])}
        if len(pts) != 4: continue
        # diagonal must be the shared edge -> other two vertices on opposite sides
        a, b = [np.array(x) for x in e]
        others = [v for k2, v in pts.items() if k2 not in e]
        d = b - a
        s1 = np.dot(np.cross(d, others[0]-a), normal); s2 = np.dot(np.cross(d, others[1]-a), normal)
        if s1 * s2 >= 0: continue
        used.update((t1, t2)); out.append(np.array([a, others[0], b, others[1]]))
    for t in tris:
        if t not in used: out.append(P[t])
    return out

def _hull2(pts):
    pts = sorted(set(map(tuple, np.round(pts, 6))))
    if len(pts) < 3: return np.array(pts)
    def cross(o, a, b): return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])
    lo, hi = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0: hi.pop()
        hi.append(p)
    return np.array(lo[:-1] + hi[:-1])

def _area2(h):
    if len(h) < 3: return 0.0
    x, y = h[:, 0], h[:, 1]
    return 0.5*abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))

def _obb2(h):
    """min-area rectangle of a 2D convex hull -> (area, angle, (umin,umax,vmin,vmax))"""
    best = None
    for i in range(len(h)):
        e = h[(i+1) % len(h)] - h[i]; L = np.hypot(*e)
        if L < 1e-9: continue
        u = e / L; v = np.array([-u[1], u[0]])
        du = h @ u; dv = h @ v
        a = (du.max()-du.min())*(dv.max()-dv.min())
        # Exact ties (a right triangle: leg- and hypotenuse-aligned boxes have the same area)
        # must not be decided by float noise, which differs between numpy/BLAS builds
        # (native vs. Pyodide): a later edge has to be clearly smaller to win.
        if best is None or a < best[0] - 1e-9*max(1.0, best[0]):
            best = (a, u, v, (du.min(), du.max(), dv.min(), dv.max()))
    return best

def _regions(P, tris, normal, rect=0.85):
    """grow convex, near-rectangular patches of adjacent coplanar triangles."""
    a = normal
    t0 = np.array([1, 0, 0.]) if abs(a[0]) < 0.9 else np.array([0, 1, 0.])
    e1 = np.cross(a, t0); e1 /= np.linalg.norm(e1); e2 = np.cross(a, e1)
    to2 = lambda pts: np.stack([pts @ e1, pts @ e2], 1)
    key = lambda v: tuple(np.round(v, 4))
    edges = {}
    for t in tris:
        for i in range(3):
            edges.setdefault(frozenset((key(P[t][i]), key(P[t][(i+1) % 3]))), []).append(t)
    nb = {t: set() for t in tris}
    for ts in edges.values():
        for x in ts:
            nb[x].update(y for y in ts if y != x)
    tarea = {t: 0.5*np.linalg.norm(np.cross(P[t][1]-P[t][0], P[t][2]-P[t][0])) for t in tris}
    left = set(tris); out = []
    for seed in sorted(tris, key=lambda t: -tarea[t]):
        if seed not in left: continue
        reg = [seed]; left.discard(seed); grew = True
        while grew:
            grew = False
            for cand in sorted({y for x in reg for y in nb[x]} & left, key=lambda t: -tarea[t]):
                pts = to2(np.concatenate([P[t] for t in reg + [cand]]))
                h = _hull2(pts); ar = sum(tarea[t] for t in reg + [cand])
                ob = _obb2(h)
                if ob and _area2(h) <= ar*1.03 and ar/ob[0] >= rect:
                    reg.append(cand); left.discard(cand); grew = True
        pts = to2(np.concatenate([P[t] for t in reg])); h = _hull2(pts)
        ob = _obb2(h); ar = sum(tarea[t] for t in reg)
        if not ob: continue
        _, u2, v2, (u0, u1, v0, v1) = ob
        fill = ar/ob[0]
        if fill < 0.6 and ar < 0.06: continue          # tiny corner fillers
        u = u2[0]*e1 + u2[1]*e2; v = v2[0]*e1 + v2[1]*e2
        off = float(np.dot(P[reg[0]][0], a))
        cu, cv = (u0+u1)/2, (v0+v1)/2
        centre = u*cu + v*cv + a*off
        hull3 = [e1*hp[0] + e2*hp[1] + a*off for hp in h]
        out.append((centre, u, v, u1-u0, v1-v0, fill, np.array(hull3)))
    return out

def _inside(c, boxes, margin=0.03):
    for bc, (u, n, v), (L, T, W) in boxes:
        d = c - bc
        if abs(d@u) <= L/2+margin and abs(d@n) <= T/2+margin and abs(d@v) <= W/2+margin:
            return True
    return False

def gate_boxes(V, F, normals, max_thick=0.6):
    """Return list of (centre, (x_axis, y_axis, z_axis), size) boxes, model-local.
    `normals`: panel normals, primary ones first (checkpoint fly-through axes)."""
    P = V[F]; n = np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]); ln = np.linalg.norm(n, axis=1)
    n = n / np.maximum(ln, 1e-12)[:, None]; n[ln < 1e-9] = 0
    normals = [np.array(x, float)/np.linalg.norm(x) for x in normals]
    groups = _plane_groups(P, n, normals)
    boxes = []
    for k, a in enumerate(normals):
        fronts = sorted([(o, t) for (k2, s, o), t in groups.items() if k2 == k and s > 0], key=lambda x: -len(x[1]))
        for off, tris in fronts:
            backs = [o2 for (k2, s2, o2) in groups if k2 == k and s2 < 0 and 0.02 < off - o2 < max_thick]
            if not backs: continue
            thick = off - max(backs)
            for c, u, v, L, W, fill, hull in _regions(P, tris, a):
                if min(L, W) < 0.02: continue
                cc = c - a*thick/2
                if _inside(cc, boxes): continue
                hu_ = (hull - c) @ u; hv_ = (hull - c) @ v
                from shapely.geometry import Polygon as _Poly, Point as _Pt
                _hp = _Poly(np.stack([hu_, hv_], 1))
                overhang = max(_hp.distance(_Pt(x_, y_)) for x_ in (-L/2, L/2) for y_ in (-W/2, W/2))
                if fill >= 0.93 or overhang < 0.12 or (min(L, W) <= 0.35 and overhang <= min(L, W) + 0.02):
                    boxes.append((cc, (u, a, v), (L, thick, W)))
                    continue
                # tapered / slanted patch: slice along its long axis so nothing sticks out
                hu = (hull - c) @ u; hv = (hull - c) @ v
                n = max(2, int(math.ceil(L / 0.2)))
                edges = list(zip(range(len(hull)), list(range(1, len(hull))) + [0]))
                for k in range(n):
                    a0 = -L/2 + L*k/n; a1 = -L/2 + L*(k+1)/n; vs = []
                    for t in (a0, a1, (a0+a1)/2):
                        for i, j in edges:
                            u0, u1 = hu[i], hu[j]
                            if (u0-t)*(u1-t) <= 0 and u0 != u1:
                                vs.append(hv[i] + (hv[j]-hv[i])*(t-u0)/(u1-u0))
                    vs += [hv[i] for i in range(len(hull)) if a0 <= hu[i] <= a1]
                    if len(vs) < 2: continue
                    vlo, vhi = min(vs), max(vs)
                    if vhi - vlo < 0.02: continue
                    sc = c + u*(a0+a1)/2 + v*(vlo+vhi)/2 - a*thick/2
                    if _inside(sc, boxes): continue
                    boxes.append((sc, (u, a, v), (a1-a0+0.02, thick, vhi-vlo)))
    return boxes

# ------------------------------------------------------------ smooth decks
def deck_segments(V, F, res=0.15, seg=0.5, overlap=0.12, min_thick=0.15, max_thick=0.5, spur=2.0):
    """Ribbon-like up-facing surfaces -> boxes along their skeleton, pitched and
    banked to the surface. Returns (centre, (x, y, z axes), size) in model space."""
    from skimage.morphology import skeletonize
    from scipy import ndimage
    P = V[F]; n = np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]); ln = np.linalg.norm(n, axis=1)
    n = n / np.maximum(ln, 1e-12)[:, None]
    up = n[:, 1] > 0.5; dn = n[:, 1] < -0.5
    x0, z0 = V[:, 0].min()-1, V[:, 2].min()-1
    W = int((V[:, 0].max()-x0+1)/res)+1; H = int((V[:, 2].max()-z0+1)/res)+1
    top = np.full((H, W), np.nan); bot = np.full((H, W), np.nan); nx = np.zeros((H, W, 3))
    def rast(mask, out, nrm=None, take=max):
        for tri, nv in zip(P[mask], n[mask]):
            a, b, c = tri
            i0, i1 = int((tri[:, 0].min()-x0)/res), int((tri[:, 0].max()-x0)/res)+1
            k0, k1 = int((tri[:, 2].min()-z0)/res), int((tri[:, 2].max()-z0)/res)+1
            ii, kk = np.meshgrid(np.arange(i0, i1+1), np.arange(k0, k1+1))
            px = x0 + (ii+0.5)*res; pz = z0 + (kk+0.5)*res
            d = (b[2]-c[2])*(a[0]-c[0]) + (c[0]-b[0])*(a[2]-c[2])
            if abs(d) < 1e-12: continue
            l1 = ((b[2]-c[2])*(px-c[0]) + (c[0]-b[0])*(pz-c[2]))/d
            l2 = ((c[2]-a[2])*(px-c[0]) + (a[0]-c[0])*(pz-c[2]))/d
            l3 = 1-l1-l2; ins = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
            h = l1*a[1]+l2*b[1]+l3*c[1]
            for k, i, hv in zip(kk[ins], ii[ins], h[ins]):
                cur = out[k, i]
                if np.isnan(cur) or take(cur, hv) == hv:
                    out[k, i] = hv
                    if nrm is not None: nrm[k, i] = nv
    rast(up, top, nx, max); rast(dn, bot, None, min)
    mask = ~np.isnan(top)
    mask = ndimage.binary_closing(mask, iterations=2) & ndimage.binary_fill_holes(mask)
    top_f = np.where(np.isnan(top), np.nan, top)
    # fill tiny gaps in height/normal maps with nearest valid
    idx = ndimage.distance_transform_edt(np.isnan(top), return_distances=False, return_indices=True)
    top_f = top[idx[0], idx[1]]; nx_f = nx[idx[0], idx[1]]
    bidx = ndimage.distance_transform_edt(np.isnan(bot), return_distances=False, return_indices=True)
    bot_f = bot[bidx[0], bidx[1]]
    dist = ndimage.distance_transform_edt(mask)*res
    sk = skeletonize(mask)
    # skeleton graph
    pix = set(zip(*np.nonzero(sk)))
    def nbrs(p):
        return [(p[0]+a, p[1]+b) for a in (-1, 0, 1) for b in (-1, 0, 1) if (a or b) and (p[0]+a, p[1]+b) in pix]
    deg = {p: len(nbrs(p)) for p in pix}
    nodes = {p for p in pix if deg[p] != 2}
    paths = []; seen = set()
    for s in sorted(nodes):          # sorted: set order depends on the platform's hash width
        for q in nbrs(s):
            if (s, q) in seen: continue
            path = [s, q]; seen.add((s, q))
            while path[-1] not in nodes:
                nxt = [r for r in nbrs(path[-1]) if r != path[-2] and r not in path[-3:]]
                if not nxt: break
                path.append(nxt[0])
            seen.add((path[-1], path[-2]))
            paths.append(path)
    # closed loops without nodes are not expected for ribbons
    out = []
    to_xz = lambda p: np.array([x0+(p[1]+0.5)*res, z0+(p[0]+0.5)*res])
    for path in paths:
        pts = np.array([to_xz(p) for p in path])
        L = np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1))
        ends = [deg[path[0]] == 1, deg[path[-1]] == 1]
        wmax = max(dist[p] for p in path)*2
        if L < 1.0 and not all(ends):
            continue                                   # junction clutter
        if (ends[0] or ends[1]) and not all(ends) and L < max(spur, wmax*1.2):
            continue                                   # skeleton spur
        # stop short of junctions (filled separately) - by the local half width
        cl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        a0 = 0 if ends[0] else dist[path[0]]*1.1
        a1 = cl[-1] if ends[1] else cl[-1] - dist[path[-1]]*1.1
        if a1 - a0 < 0.6: continue
        keep = (cl >= a0) & (cl <= a1)
        pts = pts[keep]
        if len(pts) < 2: continue
        # free ends: run the ribbon out to the real end (half width past the skeleton tip)
        if ends[0]:
            d = pts[0]-pts[min(3, len(pts)-1)]; d /= np.linalg.norm(d)+1e-9
            pts = np.vstack([pts[0] + d*dist[path[0]]*0.75, pts])
        if ends[1]:
            d = pts[-1]-pts[max(-4, -len(pts))]; d /= np.linalg.norm(d)+1e-9
            pts = np.vstack([pts, pts[-1] + d*dist[path[-1]]*0.75])
        cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        nseg = max(1, int(round(cum[-1]/seg)))
        ts = np.linspace(0, cum[-1], nseg+1)
        samp = np.stack([np.interp(ts, cum, pts[:, 0]), np.interp(ts, cum, pts[:, 1])], 1)
        # smooth the centreline itself (skeletons are pixel-jagged)
        def smooth(a, k=5):
            if len(a) < 3: return a
            k = min(k, len(a) if len(a) % 2 else len(a)-1)
            pad = k//2; ap = np.concatenate([np.repeat(a[:1], pad, 0), a, np.repeat(a[-1:], pad, 0)])
            ker = np.ones(k)/k
            return np.stack([np.convolve(ap[:, j], ker, 'valid') for j in range(a.shape[1])], 1)
        samp = np.vstack([samp[:1], smooth(samp)[1:-1], samp[-1:]]) if len(samp) > 3 else samp
        def cell(xz):
            i = int(np.clip((xz[0]-x0)/res, 0, W-1)); k = int(np.clip((xz[1]-z0)/res, 0, H-1))
            return k, i
        hs = np.array([top_f[cell(p)] for p in samp])
        ws = np.array([2*max(dist[cell(p)], res) for p in samp])
        ns = np.array([nx_f[cell(p)] if np.linalg.norm(nx_f[cell(p)]) > 0 else np.array([0, 1., 0]) for p in samp])
        th = np.array([(top_f[cell(p)]-bot_f[cell(p)]) if np.isfinite(bot_f[cell(p)]) else 0.3 for p in samp])
        hs = smooth(hs[:, None], 5)[:, 0]; ws = smooth(ws[:, None], 7)[:, 0]
        ns = smooth(ns, 9); ns /= np.linalg.norm(ns, axis=1)[:, None]; th = smooth(th[:, None], 7)[:, 0]
        for j in range(len(samp)-1):
            a, b = samp[j], samp[j+1]
            xa = np.array([b[0]-a[0], hs[j+1]-hs[j], b[1]-a[1]]); length = np.linalg.norm(xa)
            if length < 1e-3: continue
            xa /= length
            nm = (ns[j]+ns[j+1])/2
            ya = nm - xa*np.dot(nm, xa); ya /= np.linalg.norm(ya)
            za = np.cross(xa, ya)
            width = (ws[j]+ws[j+1])/2
            thick = float(np.clip((th[j]+th[j+1])/2, min_thick, max_thick))
            # outer-edge gap on curves: extend by half-width * turn angle
            turn = 0.0
            if 0 < j < len(samp)-2:
                d0 = samp[j]-samp[j-1]; d1 = samp[j+2]-samp[j+1]
                turn = abs(math.atan2(d0[0]*d1[1]-d0[1]*d1[0], d0@d1))
            ext = overlap + width/2*math.tan(min(turn, 0.6))
            topc = np.array([(a[0]+b[0])/2, (hs[j]+hs[j+1])/2, (a[1]+b[1])/2])
            out.append((topc - ya*thick/2, (xa, ya, za), (length+ext, thick, width+0.1)))
    # ---- fill what the strips miss (junctions, tips, bulges) with scanline strips
    cov = np.zeros_like(mask)
    gz, gx = np.mgrid[0:H, 0:W]; cx = x0+(gx+0.5)*res; cz = z0+(gz+0.5)*res
    for c, (xa, ya, za), (L, T, Wd) in out:
        h = np.hypot(xa[0], xa[2]); u = np.array([xa[0], xa[2]])/max(h, 1e-9)
        du = (cx-c[0])*u[0] + (cz-c[2])*u[1]; dv = -(cx-c[0])*u[1] + (cz-c[2])*u[0]
        cov |= (np.abs(du) <= L*h/2) & (np.abs(dv) <= Wd/2)
    miss = mask & ~cov
    miss = ndimage.binary_opening(miss, iterations=1)
    lab, nlab = ndimage.label(miss)
    strip = 0.35
    for r in range(1, nlab+1):
        kk, ii = np.nonzero(lab == r)
        if len(kk)*res*res < 0.25: continue
        xs = x0+(ii+0.5)*res; zs = z0+(kk+0.5)*res; hs_ = top_f[kk, ii]
        pts = np.stack([xs, zs], 1); m0 = pts.mean(0)
        w_, e_ = np.linalg.eigh(np.cov((pts-m0).T)) if len(pts) > 2 else (None, np.eye(2))
        u2 = e_[:, 1]; v2 = np.array([-u2[1], u2[0]])
        du = (pts-m0)@u2; dv = (pts-m0)@v2
        # strips run along v (short axis -> fewer steps on the long outline)
        for s0 in np.arange(du.min(), du.max()+1e-6, strip):
            sel = (du >= s0-1e-9) & (du < s0+strip)
            if sel.sum() < 2: continue
            # neighbourhood for a stable local plane
            near = (du >= s0-strip) & (du < s0+2*strip)
            A = np.stack([xs[near], zs[near], np.ones(near.sum())], 1)
            (gx_, gz_, c0), *_ = np.linalg.lstsq(A, hs_[near], rcond=None)
            nm = np.array([-gx_, 1, -gz_]); nm /= np.linalg.norm(nm)
            v_lo, v_hi = dv[sel].min()-res/2, dv[sel].max()+res/2
            ctr = m0 + u2*(s0+strip/2) + v2*(v_lo+v_hi)/2
            hc = gx_*ctr[0] + gz_*ctr[1] + c0
            xa = np.array([v2[0], gx_*v2[0]+gz_*v2[1], v2[1]]); xa /= np.linalg.norm(xa)
            ya = nm - xa*np.dot(nm, xa); ya /= np.linalg.norm(ya); za = np.cross(xa, ya)
            L = (v_hi-v_lo)/max(np.hypot(xa[0], xa[2]), 1e-6)
            tk = top_f[kk[sel], ii[sel]] - bot_f[kk[sel], ii[sel]]
            tk = tk[np.isfinite(tk)]
            th_s = float(np.clip(np.median(tk), min_thick, max_thick)) if len(tk) else 0.3
            out.append((np.array([ctr[0], hc, ctr[1]]) - ya*th_s/2, (xa, ya, za), (L, th_s, strip+0.08)))
    return out

def prism_blocks(V, F, strip=0.3):
    """Flat-topped prism (pads): exact outline from its top face -> one oriented box if it is
    rectangular, else strips. Returns (centre, (x, y, z axes), size) in model space."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    P = V[F]; n = np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]); n /= np.linalg.norm(n, axis=1)[:, None]+1e-12
    top = P[n[:, 1] > 0.9]
    poly = unary_union([Polygon(t[:, [0, 2]]).buffer(1e-4) for t in top]).buffer(-1e-4)
    y0, y1 = V[:, 1].min(), V[:, 1].max(); H = max(y1-y0, 0.02); yc = (y0+y1)/2
    rect = poly.minimum_rotated_rectangle
    xs, zs = rect.exterior.coords.xy
    e = np.array([xs[1]-xs[0], zs[1]-zs[0]]); u2 = e/np.linalg.norm(e); v2 = np.array([-u2[1], u2[0]])
    ux = np.array([u2[0], 0, u2[1]]); vz = np.array([v2[0], 0, v2[1]]); ya = np.array([0, 1., 0])
    if poly.area/rect.area >= 0.97:
        c = np.array(rect.centroid.coords[0]); L = np.linalg.norm(e)
        W = np.linalg.norm([xs[2]-xs[1], zs[2]-zs[1]])
        return [(np.array([c[0], yc, c[1]]), (ux, ya, np.cross(ux, ya)), (L, H, W))]
    pts = np.array(poly.exterior.coords); m0 = pts.mean(0)
    du = (pts-m0)@u2; out = []
    from shapely.geometry import box as sbox
    from shapely import affinity
    for a0 in np.arange(du.min(), du.max(), strip):
        a1 = min(a0+strip, du.max())
        # clip polygon to the strip (in rotated frame)
        rp = affinity.rotate(affinity.translate(poly, -m0[0], -m0[1]), -np.degrees(np.arctan2(u2[1], u2[0])), origin=(0, 0))
        piece = rp.intersection(sbox(a0, -1e3, a1, 1e3))
        if piece.is_empty: continue
        bx0, by0, bx1, by1 = piece.bounds
        cu, cv = (bx0+bx1)/2, (by0+by1)/2
        c = m0 + u2*cu + v2*cv
        out.append((np.array([c[0], yc, c[1]]), (ux, ya, np.cross(ux, ya)), (bx1-bx0+0.01, H, by1-by0)))
    return out

# ------------------------------------------------------------ floor decal
def load_floor(glb_path, mesh_suffix='Floor'):
    """Floor mesh (positions, faces, uvs) + its albedo texture (PIL image)."""
    import io, DracoPy
    from PIL import Image
    b = open(glb_path, 'rb').read()
    l = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+l]); binc = b[20+l+8:]
    for m in j['meshes']:
        if not m['name'].endswith(mesh_suffix): continue
        p = m['primitives'][0]; d = p['extensions']['KHR_draco_mesh_compression']; bv = j['bufferViews'][d['bufferView']]
        o = bv.get('byteOffset', 0); mesh = DracoPy.decode(binc[o:o+bv['byteLength']])
        mat = j['materials'][p['material']]; tex = j['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]
        img = j['images'][tex['source']]; ib = j['bufferViews'][img['bufferView']]; io_ = ib.get('byteOffset', 0)
        im = Image.open(io.BytesIO(binc[io_:io_+ib['byteLength']])).convert('RGB')
        return (np.array(mesh.points, float).reshape(-1, 3), np.array(mesh.faces).reshape(-1, 3),
                np.array(mesh.tex_coord, float).reshape(-1, 2), im)
    return None

def classify_rgb(c):
    r, g, b = c[..., 0].astype(int), c[..., 1].astype(int), c[..., 2].astype(int)
    red = (r > 120) & (g < 110) & (b < 110) & (r - g > 50)
    white = (r > 150) & (g > 150) & (b > 150)
    return red, white

def floor_decal(V, F, UV, img, res=0.3, uv_wrap=True):
    """Rasterise the textured floor in model XZ: returns {'red': mask, 'white': mask}, origin, res, height."""
    from matplotlib.tri import Triangulation
    P = V[F]; n = np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]); ln = np.linalg.norm(n, axis=1)
    keep = (ln > 1e-10) & (n[:, 1]/np.maximum(ln, 1e-12) > 0.9)
    F = F[keep]
    used = np.unique(F); remap = -np.ones(len(V), int); remap[used] = np.arange(len(used))
    V = V[used]; UV = UV[used]; F = remap[F]
    x0, z0 = V[:, 0].min(), V[:, 2].min(); x1, z1 = V[:, 0].max(), V[:, 2].max()
    nx = int((x1-x0)/res)+1; nz = int((z1-z0)/res)+1
    uvmap = np.full((nz, nx, 2), np.nan)
    for f in F:
        a, b, c = V[f][:, [0, 2]]; ua, ub, uc = UV[f]
        i0 = max(0, int((min(a[0], b[0], c[0])-x0)/res)); i1 = min(nx-1, int((max(a[0], b[0], c[0])-x0)/res)+1)
        k0 = max(0, int((min(a[1], b[1], c[1])-z0)/res)); k1 = min(nz-1, int((max(a[1], b[1], c[1])-z0)/res)+1)
        if i1 < i0 or k1 < k0: continue
        ii, kk = np.meshgrid(np.arange(i0, i1+1), np.arange(k0, k1+1))
        px = x0+(ii+0.5)*res; pz = z0+(kk+0.5)*res
        den = (b[1]-c[1])*(a[0]-c[0]) + (c[0]-b[0])*(a[1]-c[1])
        if abs(den) < 1e-12: continue
        l1 = ((b[1]-c[1])*(px-c[0]) + (c[0]-b[0])*(pz-c[1]))/den
        l2 = ((c[1]-a[1])*(px-c[0]) + (a[0]-c[0])*(pz-c[1]))/den
        l3 = 1-l1-l2; ins = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
        if not ins.any(): continue
        uv = ua*l1[ins][:, None] + ub*l2[ins][:, None] + uc*l3[ins][:, None]
        uvmap[kk[ins], ii[ins]] = uv
    ok = ~np.isnan(uvmap[..., 0])
    uv = uvmap[ok]
    X = np.zeros((nz, nx))
    im = np.array(img); H, W = im.shape[:2]
    px = np.clip((uv[:, 0]*W).astype(int), 0, W-1); py = np.clip((uv[:, 1]*H).astype(int), 0, H-1)
    col = im[py, px]
    red, white = classify_rgb(col)
    masks = {}
    for name, sel in (('red', red), ('white', white)):
        mk = np.zeros(X.shape, bool); mk[ok] = sel; masks[name] = mk
    top = V[:, 1].max()
    return masks, (x0, z0), res, top

def mask_rectangles(mask):
    """Greedy maximal rectangles covering a boolean grid. Returns [(row0, col0, rows, cols)]."""
    m = mask.copy(); H, W = m.shape; out = []
    for r in range(H):
        c = 0
        while c < W:
            if not m[r, c]: c += 1; continue
            c1 = c
            while c1 < W and m[r, c1]: c1 += 1
            r1 = r+1
            while r1 < H and m[r1, c:c1].all(): r1 += 1
            m[r:r1, c:c1] = False
            out.append((r, c, r1-r, c1-c)); c = c1
    return out

def floor_layers(V, F, res=0.3):
    """Layered floor slab -> masks by top height: green ~0.02, red ~0.05, white ~0.10 (model units).
    Returns masks dict, origin (x0, z0), res."""
    P = V[F]; n = np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]); ln = np.linalg.norm(n, axis=1)
    up = (ln > 1e-10) & (n[:, 1]/np.maximum(ln, 1e-12) > 0.9)
    x0, z0 = V[:, 0].min(), V[:, 2].min()
    nx = int((V[:, 0].max()-x0)/res)+1; nz = int((V[:, 2].max()-z0)/res)+1
    H = np.full((nz, nx), -1.0)
    for f in F[up]:
        a, b, c = V[f][:, [0, 2]]; h = V[f][:, 1].mean()
        i0 = max(0, int((min(a[0], b[0], c[0])-x0)/res)); i1 = min(nx-1, int((max(a[0], b[0], c[0])-x0)/res)+1)
        k0 = max(0, int((min(a[1], b[1], c[1])-z0)/res)); k1 = min(nz-1, int((max(a[1], b[1], c[1])-z0)/res)+1)
        ii, kk = np.meshgrid(np.arange(i0, i1+1), np.arange(k0, k1+1))
        px = x0+(ii+0.5)*res; pz = z0+(kk+0.5)*res
        den = (b[1]-c[1])*(a[0]-c[0]) + (c[0]-b[0])*(a[1]-c[1])
        if abs(den) < 1e-12: continue
        l1 = ((b[1]-c[1])*(px-c[0]) + (c[0]-b[0])*(pz-c[1]))/den
        l2 = ((c[1]-a[1])*(px-c[0]) + (a[0]-c[0])*(pz-c[1]))/den
        l3 = 1-l1-l2; ins = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
        H[kk[ins], ii[ins]] = np.maximum(H[kk[ins], ii[ins]], h)
    return {'red': (H > 0.035) & (H < 0.075), 'white': H >= 0.075}, (x0, z0), res

def floor_blocks(V, F, res=0.3, thick={'red': 0.03, 'white': 0.04}):
    """-> [(class, centre(model), size)] axis-aligned flat plates on y=0 (model floor base)."""
    masks, (x0, z0), r = floor_layers(V, F, res)
    out = []
    for cls, mk in masks.items():
        for (k, i, nk, ni) in mask_rectangles(mk):
            cx = x0 + (i + ni/2)*r; cz = z0 + (k + nk/2)*r; t = thick[cls]
            out.append((cls, np.array([cx, t/2, cz]), (ni*r, t, nk*r)))
    return out

def line_strips(mask, x0, z0, res, seg=0.6, wmin=0.25, wmax=1.2, spur=1.0):
    """Thin painted lines (boolean grid) -> smooth flat strips along their skeleton.
    Returns [(cx, cz, angle_rad, length, width)] in model XZ."""
    from skimage.morphology import skeletonize
    from scipy import ndimage
    dist = ndimage.distance_transform_edt(mask)*res
    sk = skeletonize(mask)
    pix = set(zip(*np.nonzero(sk)))
    nb = lambda p: [(p[0]+a, p[1]+b) for a in (-1, 0, 1) for b in (-1, 0, 1) if (a or b) and (p[0]+a, p[1]+b) in pix]
    deg = {p: len(nb(p)) for p in pix}
    nodes = {p for p in pix if deg[p] != 2}
    seen = set(); paths = []
    def walk(s, q):
        path = [s, q]; seen.add((s, q))
        while path[-1] not in nodes:
            nxt = [r for r in nb(path[-1]) if r != path[-2] and r not in path[-3:]]
            if not nxt: break
            path.append(nxt[0])
            if path[-1] == path[0]: break
        seen.add((path[-1], path[-2])); return path
    for s in sorted(nodes):              # sorted: set order depends on the platform's hash width
        for q in nb(s):
            if (s, q) not in seen: paths.append(walk(s, q))
    # closed loops without nodes
    rest = pix - {p for pa in paths for p in pa}
    while rest:
        s = min(rest); n_ = nb(s)
        if not n_: rest.discard(s); continue
        nodes.add(s); pa = walk(s, n_[0]); paths.append(pa); rest -= set(pa); nodes.discard(s)
    out = []
    for path in paths:
        pts = np.array([[x0+(p[1]+0.5)*res, z0+(p[0]+0.5)*res] for p in path])
        if len(pts) < 2: continue
        cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
        if cum[-1] < spur and (deg[path[0]] == 1 or deg[path[-1]] == 1): continue
        n = max(1, int(round(cum[-1]/seg)))
        ts = np.linspace(0, cum[-1], n+1)
        smp = np.stack([np.interp(ts, cum, pts[:, 0]), np.interp(ts, cum, pts[:, 1])], 1)
        if len(smp) > 4:
            k = 3; pad = np.concatenate([smp[:1].repeat(k//2, 0), smp, smp[-1:].repeat(k//2, 0)])
            sm = np.stack([np.convolve(pad[:, j], np.ones(k)/k, 'valid') for j in (0, 1)], 1)
            smp[1:-1] = sm[1:-1]
        for a, b in zip(smp[:-1], smp[1:]):
            d = b-a; L = np.linalg.norm(d)
            if L < 1e-3: continue
            mid = (a+b)/2
            i = int(np.clip((mid[0]-x0)/res, 0, mask.shape[1]-1)); k_ = int(np.clip((mid[1]-z0)/res, 0, mask.shape[0]-1))
            w = float(np.clip(2*dist[k_, i] + res*0.5, wmin, wmax))
            out.append((mid[0], mid[1], math.atan2(d[1], d[0]), L + w*0.6, w))
    return out

def floor_blocks_smooth(V, F, res=0.3, line_res=0.12):
    """Red lanes as rectangles (extended under the white lines), white lines as smooth strips."""
    from scipy import ndimage
    masks, (x0, z0), r = floor_layers(V, F, res)
    red = masks['red'] | (masks['white'] & ndimage.binary_dilation(masks['red'], iterations=1))
    out = []
    for (k, i, nk, ni) in mask_rectangles(red):
        out.append(('red', np.array([x0+(i+ni/2)*r, 0.015, z0+(k+nk/2)*r]), (0.0, ni*r, 0.03, nk*r)))
    mw, (x1, z1), r2 = floor_layers(V, F, line_res)
    for cx, cz, ang, L, w in line_strips(mw['white'], x1, z1, r2):
        out.append(('white', np.array([cx, 0.035, cz]), (ang, L, 0.07, w)))
    return out
