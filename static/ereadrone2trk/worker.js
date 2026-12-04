// Runs the Python converter (Pyodide) off the main thread.
// Messages in:  {id, cmd: 'init'|'glb'|'clearGlbs'|'convert'|'build', ...}
// Messages out: {id, ok, result|error} and {progress: '...'} while loading.
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
const DRACO = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/';
const AESJS = 'https://cdn.jsdelivr.net/npm/aes-js@3.1.2/index.js';
const PY_FILES = ['skel.py', 'ereadrone2trk.py', 'gatebars.py', 'web.py'];

importScripts(PYODIDE + 'pyodide.js', DRACO + 'draco_wasm_wrapper.js', AESJS);

let py = null, web = null, draco = null;
const progress = (t) => postMessage({ progress: t });

// ---- Draco: same output layout as DracoPy.decode (points float32, faces uint32, tex_coord)
self.dracoDecode = (u8) => {
  const data = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  const dec = new draco.Decoder(), mesh = new draco.Mesh();
  try {
    const st = dec.DecodeArrayToMesh(data, data.byteLength, mesh);
    if (!st.ok() || mesh.ptr === 0) throw new Error('Draco: ' + st.error_msg());
    const np = mesh.num_points(), nf = mesh.num_faces();
    const attr = (type, n) => {
      const id = dec.GetAttributeId(mesh, type);
      if (id < 0) return null;
      const a = dec.GetAttribute(mesh, id), bytes = np * n * 4;
      const ptr = draco._malloc(bytes);
      dec.GetAttributeDataArrayForAllPoints(mesh, a, draco.DT_FLOAT32, bytes, ptr);
      const out = new Float32Array(draco.HEAPF32.buffer, ptr, np * n).slice();
      draco._free(ptr);
      return out;
    };
    const fbytes = nf * 3 * 4, fptr = draco._malloc(fbytes);
    dec.GetTrianglesUInt32Array(mesh, fbytes, fptr);
    const faces = new Uint32Array(draco.HEAPU32.buffer, fptr, nf * 3).slice();
    draco._free(fptr);
    return { points: attr(draco.POSITION, 3), faces, uv: attr(draco.TEX_COORD, 2) };
  } finally { draco.destroy(mesh); draco.destroy(dec); }
};

// ---- AES-128-ECB, no padding (padding is done in Python)
self.aesEcb = (key, data, encrypt) => {
  const ecb = new aesjs.ModeOfOperation.ecb(Array.from(key));
  return encrypt ? ecb.encrypt(data) : ecb.decrypt(data);
};

let initPromise = null;
function init() {
  return initPromise || (initPromise = doInit().catch((e) => { initPromise = null; throw e; }));
}

async function doInit() {
  progress('Loading Draco decoder…');
  const wasm = await (await fetch(DRACO + 'draco_decoder.wasm')).arrayBuffer();
  draco = await DracoDecoderModule({ wasmBinary: wasm });
  progress('Loading Python (Pyodide)…');
  py = await loadPyodide({ indexURL: PYODIDE });
  progress('Loading numpy, scipy, shapely (≈ 35 MB the first time, cached afterwards)…');
  await py.loadPackage(['numpy', 'scipy', 'shapely'], { messageCallback: () => {} });
  progress('Loading converter…');
  py.FS.mkdirTree('/conv');
  for (const f of PY_FILES) {
    const r = await fetch('py/' + f, { cache: 'no-cache' });
    if (!r.ok) throw new Error('py/' + f + ': HTTP ' + r.status);
    py.FS.writeFile('/conv/' + f, await r.text());
  }
  py.runPython("import sys; sys.path.insert(0, '/conv')");
  web = py.pyimport('web');
  progress('');
}

const handlers = {
  init,
  async glb({ name, data }) { await init(); web.put_glb(name, new Uint8Array(data)); },
  async clearGlbs() { await init(); web.clear_glbs(); },
  async convert({ td, catalog, floor }) { await init(); return JSON.parse(web.convert(td, catalog, floor)); },
  async build({ opts }) { await init(); return JSON.parse(web.build(JSON.stringify(opts))); },
};

onmessage = async (ev) => {
  const { id, cmd } = ev.data;
  try {
    const result = await handlers[cmd](ev.data);
    postMessage({ id, ok: true, result });
  } catch (e) {
    postMessage({ id, ok: false, error: String(e && e.message || e) });
  }
};
