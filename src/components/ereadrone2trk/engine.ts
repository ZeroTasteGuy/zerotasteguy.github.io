// EreaDrone -> VelociDrone converter: everything that is not UI.
// The conversion itself is the Python CLI (static/ereadrone2trk/py/), run by Pyodide
// in static/ereadrone2trk/worker.js. This file talks to that worker and fetches the
// track and its models from EreaDrone (all three hosts allow CORS).

export const API = 'https://api.ereadrone.com/tracks/';
export const MODELS = 'https://track-visualiser.ereadrone.com/models/';
export const VISUALISER = 'https://track-visualiser.ereadrone.com/?track=';

// VelociDrone scene ground heights (m) where they are not 0, measured in the VD editor.
export const SCENE_GROUND: Record<number, number> = {8: -0.88};
export const SCENES = [
  {id: 8, name: 'Football Stadium'},
  {id: 16, name: 'Empty Scene Day'},
];

export type GlbStatus = 'loading' | 'ok' | 'uploaded' | 'missing' | 'error';

export type Opts = {
  scene: string; // '8', '16' or 'custom'
  sceneCustom: string;
  scale: string;
  yaw: string;
  ox: string;
  oy: string;
  oz: string;
  recentre: boolean;
  floor: boolean;
  title: string;
  version: string;
  suffix: string;
  scaleTag: boolean;
};

export const DEFAULT_OPTS: Opts = {
  scene: '8',
  sceneCustom: '16',
  scale: '1',
  yaw: '0',
  ox: '0',
  oy: '-0.88',
  oz: '0',
  recentre: true,
  floor: true,
  title: '',
  version: '1',
  suffix: '',
  scaleTag: true,
};

// Tested settings for the 2026 FAI World Drone Racing Championship in Football Stadium.
export const PRESET_2031: Partial<Opts> = {scene: '8', scale: '1.18', yaw: '81', ox: '-3.66', oy: '-0.88', oz: '10.03', recentre: true};

export const sceneId = (o: Opts) => (o.scene === 'custom' ? Number(o.sceneCustom) || 0 : Number(o.scene));

// ---------------------------------------------------------------- data types
export type VdTrans = {pos: number[]; rot: number[]; scale: number[]};
export type VdObject = {prefab: number; trans: VdTrans; gate?: number; start?: boolean; finish?: boolean};
export type VdTrack = {gates: VdObject[]; barriers: VdObject[]};
export type Converted = {checkpoints: number; objects: number; report: unknown[][]};
export type Built = {trk: string; name: string; filename: string; track: VdTrack};

export type ApiTrack = {
  id: number;
  title?: string;
  allowcopy?: boolean;
  tracklength?: number;
  author?: {username?: string};
  environment?: {name?: string};
  trackdatas?: {version: number; securedurl: string}[];
  currenttrackdata?: {version: number; securedurl: string};
};
export type TrackData = {Id?: number; Title?: string; AllowCopy?: boolean; Elements: {ModelID: number}[]; Checkpoints: unknown[]};
type CatalogModel = {modelID: number; name: string; checkpoints: unknown[]};

// ---------------------------------------------------------------- worker
type Pending = {res: (v: any) => void; rej: (e: Error) => void};

export class Converter {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, Pending>();
  onProgress: (text: string) => void = () => {};

  constructor(url: string) {
    this.worker = new Worker(url);
    this.worker.onmessage = e => {
      const d = e.data;
      if ('progress' in d) return this.onProgress(d.progress);
      const p = this.pending.get(d.id);
      this.pending.delete(d.id);
      if (p) d.ok ? p.res(d.result) : p.rej(new Error(d.error));
    };
    this.worker.onerror = e => {
      const err = new Error(`The converter could not start (${e.message || 'worker error'}). Check your connection and reload the page.`);
      for (const p of this.pending.values()) p.rej(err);
      this.pending.clear();
    };
  }

  call<T = void>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
    return new Promise((res, rej) => {
      const id = ++this.seq;
      this.pending.set(id, {res, rej});
      this.worker.postMessage({id, cmd, ...args});
    });
  }

  init() {
    return this.call('init');
  }
  async convert(td: string, catalog: string, glbs: Map<string, ArrayBuffer>, floor: boolean): Promise<Converted> {
    await this.init();
    await this.call('clearGlbs');
    for (const [name, buf] of glbs) await this.call('glb', {name, data: buf.slice(0)});
    return this.call<Converted>('convert', {td, catalog, floor});
  }
  build(opts: Opts): Promise<Built> {
    const scale = Number(opts.scale) || 1;
    return this.call<Built>('build', {
      opts: {
        scene: sceneId(opts),
        scale,
        yaw: Number(opts.yaw) || 0,
        offset: [Number(opts.ox) || 0, Number(opts.oy) || 0, Number(opts.oz) || 0],
        recentre: opts.recentre,
        title: opts.title.trim() || 'EreaDrone track',
        version: opts.version.trim() === '' ? null : Math.max(0, Math.round(Number(opts.version) || 0)),
        suffix: opts.suffix,
        scale_tag: opts.scaleTag,
      },
    });
  }
}

// ---------------------------------------------------------------- catalog
export class Catalog {
  readonly text: string;
  private models: Map<number, CatalogModel>;
  constructor(text: string) {
    this.text = text;
    this.models = new Map((JSON.parse(text) as CatalogModel[]).map(m => [Number(m.modelID), m]));
  }
  // The models whose GLB the converter would use (mirrors ereadrone2trk.convert()).
  needed(td: TrackData): string[] {
    const names = new Set<string>();
    for (const e of td.Elements) {
      const mid = Number(e.ModelID);
      const m = this.models.get(mid);
      if (!m || mid === 0 || mid === 13) continue;
      if (mid < 10000) names.add(m.name);
      else if (!(m.checkpoints || []).length && !/logo/i.test(m.name)) names.add(m.name);
    }
    return [...names].sort();
  }
}

// ---------------------------------------------------------------- fetching
export function parseTrackId(s: string): number | null {
  s = s.trim();
  const m = s.match(/[?&]track=(\d+)/) || s.match(/tracks\/(\d+)/) || s.match(/^#?(\d+)$/);
  return m ? Number(m[1]) : null;
}

export async function fetchApi(id: number): Promise<ApiTrack> {
  let r: Response;
  try {
    r = await fetch(`${API}${id}.json`, {cache: 'no-store'});
  } catch (e) {
    throw new Error(`network: ${(e as Error).message}`);
  }
  if (r.status === 404) throw new Error('notfound');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const api = (await r.json()) as ApiTrack;
  if (!api.currenttrackdata && !api.trackdatas?.length) throw new Error('nodata');
  return api;
}

export function securedUrl(api: ApiTrack | null, version: number | null): string | null {
  if (!api) return null;
  const d = api.trackdatas?.find(x => x.version === version) ?? api.currenttrackdata;
  return d?.securedurl ?? null;
}

export async function fetchText(url: string): Promise<string> {
  const r = await fetch(url, {cache: 'no-store'});
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export function parseTrackData(text: string): TrackData {
  const td = JSON.parse(text);
  if (!Array.isArray(td.Elements) || !Array.isArray(td.Checkpoints)) throw new Error('not-trackdata');
  return td;
}

export const modelUrl = (name: string) => `${MODELS}${encodeURIComponent(name)}_0.glb`;

/** Fetch several GLBs, four at a time. 404/403 = the model has no GLB (the converter falls back). */
export async function fetchModels(
  names: string[],
  done: (name: string, status: GlbStatus, data?: ArrayBuffer) => void,
): Promise<void> {
  const queue = names.slice();
  const one = async (n: string) => {
    try {
      const r = await fetch(modelUrl(n));
      if (r.status === 404 || r.status === 403) done(n, 'missing');
      else if (!r.ok) done(n, 'error');
      else done(n, 'ok', await r.arrayBuffer());
    } catch {
      done(n, 'error');
    }
  };
  await Promise.all(Array.from({length: 4}, async () => {
    while (queue.length) await one(queue.shift()!);
  }));
}

/** "WDRC26_SquareGate_0 (1).glb" -> "WDRC26_SquareGate" */
export const glbName = (file: string) => file.replace(/\s*\(\d+\)(?=\.glb$)/i, '').replace(/(_0)?\.glb$/i, '');

// ---------------------------------------------------------------- storage
export const store = {
  get<T>(k: string): T | null {
    try {
      return JSON.parse(localStorage.getItem('e2t:' + k) ?? 'null');
    } catch {
      return null;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem('e2t:' + k, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};

export function download(text: string, filename: string) {
  const blob = new Blob([text], {type: 'application/octet-stream'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
