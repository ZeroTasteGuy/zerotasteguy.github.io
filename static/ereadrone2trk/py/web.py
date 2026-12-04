"""Browser front end for ereadrone2trk.py (runs inside Pyodide in worker.js).

ereadrone2trk.py and gatebars.py are the unchanged CLI sources. The few native
modules they import that Pyodide lacks are replaced by small stand-ins:

  DracoPy           -> decoded in JS (Google's Draco wasm decoder, same library)
  cryptography      -> AES-128-ECB done in JS (aes-js)
  skimage.morphology.skeletonize -> skel.py (numpy port, same lookup table)
  PIL               -> dummy (the floor texture is not used by the layer-based decal)
"""
import copy, json, os, re, sys, types
import numpy as np
from pyodide.ffi import to_js
import js

# ------------------------------------------------------------------ DracoPy
class _DracoMesh:
    def __init__(self, r):
        self.points = np.frombuffer(r.points.to_bytes(), np.float32).reshape(-1, 3).copy()
        self.faces = np.frombuffer(r.faces.to_bytes(), np.uint32).reshape(-1, 3).copy()
        self.tex_coord = (np.frombuffer(r.uv.to_bytes(), np.float32).reshape(-1, 2).copy()
                          if r.uv is not None else None)

_draco = types.ModuleType('DracoPy')
_draco.decode = lambda buf: _DracoMesh(js.dracoDecode(to_js(bytes(buf))))
sys.modules['DracoPy'] = _draco

# ------------------------------------------------------------- cryptography
class _Ctx:
    def __init__(self, key, encrypt):
        self.key, self.encrypt, self.buf = key, encrypt, b''
    def update(self, data):
        self.buf += bytes(data)
        n = len(self.buf) - len(self.buf) % 16
        head, self.buf = self.buf[:n], self.buf[n:]
        return js.aesEcb(to_js(self.key), to_js(head), self.encrypt).to_bytes() if head else b''
    def finalize(self):
        if self.buf: raise ValueError('data not a multiple of the block size')
        return b''

class _Cipher:
    def __init__(self, alg, mode): self.key = alg.key
    def encryptor(self): return _Ctx(self.key, True)
    def decryptor(self): return _Ctx(self.key, False)

class _AES:
    def __init__(self, key): self.key = bytes(key)

_mods = {n: types.ModuleType(n) for n in (
    'cryptography', 'cryptography.hazmat', 'cryptography.hazmat.primitives',
    'cryptography.hazmat.primitives.ciphers')}
_c = _mods['cryptography.hazmat.primitives.ciphers']
_c.Cipher = _Cipher
_c.algorithms = types.SimpleNamespace(AES=_AES)
_c.modes = types.SimpleNamespace(ECB=lambda: None)
sys.modules.update(_mods)

# ------------------------------------------------------------------ skimage
import skel
_sk = types.ModuleType('skimage'); _skm = types.ModuleType('skimage.morphology')
_skm.skeletonize = skel.skeletonize; _sk.morphology = _skm
sys.modules['skimage'] = _sk; sys.modules['skimage.morphology'] = _skm

# ---------------------------------------------------------------------- PIL
class _Img:
    def convert(self, mode): return self
_pil = types.ModuleType('PIL'); _pil.Image = types.SimpleNamespace(open=lambda f: _Img())
sys.modules['PIL'] = _pil

import ereadrone2trk as E   # noqa: E402  (after the stand-ins)

GLB_DIR = '/glb'
os.makedirs(GLB_DIR, exist_ok=True)
_state = {}


def put_glb(name, data):
    """Store a GLB as <GLB_DIR>/<name>_0.glb (what ereadrone2trk.find_glb looks for)."""
    with open(f'{GLB_DIR}/{name}_0.glb', 'wb') as f:
        f.write(bytes(data.to_py() if hasattr(data, 'to_py') else data))
    E._GATE_CACHE.clear()


def clear_glbs():
    for f in os.listdir(GLB_DIR):
        os.remove(f'{GLB_DIR}/{f}')
    E._GATE_CACHE.clear()


def _jsonable(o):
    try: return float(o)
    except Exception: return str(o)


def convert(td_json, catalog_json, floor=True):
    """Heavy part (decks, floor decal, gate decomposition). Placement-independent, cached."""
    td = json.loads(td_json); cat = json.loads(catalog_json)
    E.NO_FLOOR = not floor
    E.PAD_INFO.clear(); E._GATE_CACHE.clear()          # module state from an earlier run
    track, report = E.convert(td, cat, 0, '', GLB_DIR)  # scene/name are unused by convert()
    _state['track'] = track
    return json.dumps({'checkpoints': len(track['gates']), 'objects': len(track['barriers']),
                       'report': [list(r) for r in report]}, default=_jsonable)


def make_name(title, version=None, suffix='', scale=1.0, scale_tag=True):
    """Same rule as the CLI: '<title> v<N>[ x<scale>]', plus an optional free suffix."""
    bad = r'[<>:"/\\|?*\x00-\x1f]'                     # as in ereadrone2trk.main()
    safe_title = re.sub(bad, '_', title).strip(' .')
    sc_tag = '' if (scale == 1.0 or not scale_tag) else f" x{scale:g}"
    ver = f" v{int(version)}" if version not in (None, '') else ''
    suf = f" {suffix.strip()}" if suffix and suffix.strip() else ''
    name = f"{title}{ver}{suf}{sc_tag}"
    fname = safe_title + ver + re.sub(bad, '_', suf) + sc_tag + '.trk'
    return name, fname


def build(opts_json):
    """Place the cached conversion and encode it. Cheap: run on every slider change."""
    o = json.loads(opts_json)
    scene = int(o['scene']); scale = float(o.get('scale', 1.0)); yaw = float(o.get('yaw', 0.0))
    off = o.get('offset')
    offset = tuple(float(v) for v in off) if off is not None else (0.0, E.SCENE_GROUND.get(scene, 0.0), 0.0)
    track = E.place(copy.deepcopy(_state['track']), offset, yaw, bool(o.get('recentre', True)), scale)
    name, fname = make_name(o['title'], o.get('version'), o.get('suffix', ''), scale, o.get('scale_tag', True))
    trk = E.encode_trk(scene, name, track)
    back = E.decode_trk(trk).split('\n')                # same round-trip check as the CLI
    assert back[0] == str(scene) and back[1] == name and json.loads(back[2]) == track
    return json.dumps({'trk': trk, 'name': name, 'filename': fname, 'track': track})
