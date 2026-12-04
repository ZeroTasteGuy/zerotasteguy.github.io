import {useEffect, useRef, useState, type ReactNode} from 'react';
import Link from '@docusaurus/Link';
import Heading from '@theme/Heading';
import useBaseUrl from '@docusaurus/useBaseUrl';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {translate} from '@docusaurus/Translate';
import {
  API, Catalog, Converter as Py, DEFAULT_OPTS, PRESET_2031, SCENES, SCENE_GROUND, VISUALISER,
  download, fetchApi, fetchModels, fetchText, glbName, modelUrl, parseTrackData, parseTrackId, sceneId, securedUrl, store,
  type ApiTrack, type Built, type Converted, type GlbStatus, type Opts, type TrackData,
} from './engine';
import Preview from './Preview';
import styles from './styles.module.css';

type Session = {id: number | null; api: ApiTrack | null; td: TrackData | null; tdText: string | null; version: number | null; needed: string[]};
const EMPTY: Session = {id: null, api: null, td: null, tdText: null, version: null, needed: []};
type Status = {text: string; busy: boolean};

export default function Converter(): ReactNode {
  const workerUrl = useBaseUrl('/ereadrone2trk/worker.js');
  const catalogUrl = useBaseUrl('/ereadrone2trk/ereadrone_catalog.json');

  const [input, setInput] = useState('');
  const [session, setSessionState] = useState<Session>(EMPTY);
  const [glbStatus, setGlbStatus] = useState<Record<string, GlbStatus>>({});
  const [opts, setOptsState] = useState<Opts>(DEFAULT_OPTS);
  const [converted, setConverted] = useState<Converted | null>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const [status, setStatus] = useState<Status>({text: '', busy: false});
  const [error, setError] = useState<ReactNode>(null);
  const [convertMs, setConvertMs] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  // Mirrors of the state for the async flow below (which outlives a render).
  const sessionRef = useRef(session);
  const optsRef = useRef(opts);
  const glbs = useRef(new Map<string, ArrayBuffer>());
  const catalog = useRef<Catalog | null>(null);
  const py = useRef<Py | null>(null);
  const phase = useRef<'idle' | 'loading' | 'converting'>('idle');
  const convertedFloor = useRef<boolean | null>(null);
  const building = useRef(false);
  const buildAgain = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const setSession = (s: Session) => {
    sessionRef.current = s;
    setSessionState(s);
  };
  const setOpts = (o: Opts) => {
    optsRef.current = o;
    setOptsState(o);
  };
  const busy = (text: string) => setStatus({text, busy: true});
  const idle = (text = '') => setStatus({text, busy: false});

  const getPy = () => {
    if (!py.current) {
      py.current = new Py(workerUrl);
      py.current.onProgress = t => {
        if (t && phase.current === 'converting') busy(progressText(t));
      };
    }
    return py.current;
  };
  const getCatalog = async () => {
    if (!catalog.current) catalog.current = new Catalog(await fetchText(catalogUrl));
    return catalog.current;
  };

  // ------------------------------------------------------------ loading
  async function loadTrack(raw: string) {
    setError(null);
    const id = parseTrackId(raw);
    if (id == null) {
      setError(translate({id: 'e2t.err.badId', message: 'Enter a track ID such as 2031, or a link that contains one.'}));
      return;
    }
    if (phase.current !== 'idle') return;
    phase.current = 'loading';
    setInput(String(id));
    window.history.replaceState(null, '', `#${id}`);
    getPy().init().catch(() => {}); // start loading Python while we fetch
    try {
      busy(translate({id: 'e2t.status.track', message: 'Fetching track {id}…'}, {id}));
      await getCatalog();
      let api: ApiTrack;
      try {
        api = await fetchApi(id);
      } catch (e) {
        const m = (e as Error).message;
        if (m === 'notfound') throw new Error(translate({id: 'e2t.err.notFound', message: 'Track {id} does not exist or is not public.'}, {id}));
        if (m === 'nodata') throw new Error(translate({id: 'e2t.err.noData', message: 'Track {id} has no track data.'}, {id}));
        throw new Error(translate({id: 'e2t.err.api', message: 'Could not reach the EreaDrone API ({detail}). You can load the files by hand, see “Load the files by hand” under Models.'}, {detail: m}));
      }
      const versions = (api.trackdatas ?? []).map(d => d.version);
      const version = api.currenttrackdata?.version ?? (versions.length ? Math.max(...versions) : null);
      setSession({...EMPTY, id, api, version});
      await loadVersion(version, true);
    } catch (e) {
      setError((e as Error).message);
      idle();
    } finally {
      if (phase.current === 'loading') phase.current = 'idle';
    }
  }

  async function loadVersion(version: number | null, andConvert: boolean) {
    const s = sessionRef.current;
    const url = securedUrl(s.api, version);
    if (!url) throw new Error(translate({id: 'e2t.err.noLink', message: 'The API response has no track data link.'}));
    busy(translate({id: 'e2t.status.data', message: 'Fetching track data…'}));
    let text: string;
    try {
      text = await fetchText(url);
    } catch (e) {
      throw new Error(translate({id: 'e2t.err.data', message: 'Could not fetch the track data ({detail}). Its signed link expires after about 30 minutes: press Load again, or save the file by hand and drop it here.'}, {detail: (e as Error).message}));
    }
    setSession({...sessionRef.current, version});
    await setTrackData(text);
    if (andConvert) {
      await fetchMissing();
      phase.current = 'idle';
      await convert();
    }
  }

  async function setTrackData(text: string) {
    let td: TrackData;
    try {
      td = parseTrackData(text);
    } catch {
      throw new Error(translate({id: 'e2t.err.notTrack', message: 'This JSON is not EreaDrone track data (no Elements and Checkpoints).'}));
    }
    const cat = await getCatalog();
    const id = sessionRef.current.id ?? (td.Id != null ? Number(td.Id) : null);
    const needed = cat.needed(td);
    setSession({...sessionRef.current, id, td, tdText: text, needed});
    setGlbStatus(prev => {
      const next: Record<string, GlbStatus> = {};
      for (const n of needed) next[n] = glbs.current.has(n) ? (prev[n] === 'uploaded' ? 'uploaded' : 'ok') : 'loading';
      for (const n of glbs.current.keys()) if (!next[n]) next[n] = prev[n] ?? 'uploaded';
      return next;
    });
    // settings: the last ones used for this track, else defaults (+ the tested preset for 2031)
    const title = td.Title || 'EreaDrone track';
    const saved = id != null ? store.get<Partial<Opts>>(`track:${id}`) : null;
    let o: Opts = saved ? {...DEFAULT_OPTS, ...saved} : {...DEFAULT_OPTS, title, ...(id === 2031 ? PRESET_2031 : {})};
    if (!o.title) o = {...o, title};
    // like the CLI's "next free vN": never default to a version that was already downloaded
    const last = store.get<number>(`ver:${o.title}`);
    if (last && Number(o.version) <= last) o = {...o, version: String(last + 1)};
    setOpts(o);
    if (id != null) setInput(String(id));
  }

  async function fetchMissing() {
    const names = sessionRef.current.needed.filter(n => !glbs.current.has(n));
    if (!names.length) return;
    let n = 0;
    busy(translate({id: 'e2t.status.models', message: 'Fetching models… {done}/{total}'}, {done: 0, total: names.length}));
    await fetchModels(names, (name, st, data) => {
      if (data) glbs.current.set(name, data);
      setGlbStatus(prev => ({...prev, [name]: st}));
      busy(translate({id: 'e2t.status.models', message: 'Fetching models… {done}/{total}'}, {done: ++n, total: names.length}));
    });
  }

  // ------------------------------------------------------------ converting
  async function convert() {
    const s = sessionRef.current;
    if (!s.tdText || phase.current === 'converting') return;
    phase.current = 'converting';
    setError(null);
    const floor = optsRef.current.floor;
    try {
      busy(translate({id: 'e2t.status.python', message: 'Starting Python…'}));
      const t0 = performance.now();
      const res = await getPy().convert(s.tdText, (await getCatalog()).text, glbs.current, floor);
      setConvertMs(performance.now() - t0);
      convertedFloor.current = floor;
      setConverted(res);
    } catch (e) {
      setError(translate({id: 'e2t.err.convert', message: 'The conversion failed: {detail}'}, {detail: (e as Error).message}));
      idle();
      return;
    } finally {
      phase.current = 'idle';
    }
    await build();
  }

  async function build() {
    if (convertedFloor.current === null || phase.current === 'converting') return;
    if (building.current) {
      buildAgain.current = true;
      return;
    }
    building.current = true;
    try {
      const b = await getPy().build(optsRef.current);
      setBuilt(b);
      idle('ready');
    } catch (e) {
      setError(translate({id: 'e2t.err.build', message: 'Placing the track failed: {detail}'}, {detail: (e as Error).message}));
      idle();
    } finally {
      building.current = false;
      if (buildAgain.current) {
        buildAgain.current = false;
        build();
      }
    }
  }

  // settings changed: save them; re-place (cheap) or re-convert (floor decal on/off)
  useEffect(() => {
    if (session.id != null && session.td) store.set(`track:${session.id}`, opts);
    if (convertedFloor.current === null) return;
    if (opts.floor !== convertedFloor.current) {
      convert();
      return;
    }
    const t = setTimeout(build, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts]);

  // #2031 in the address loads that track
  useEffect(() => {
    const id = parseTrackId(decodeURIComponent(window.location.hash.slice(1)));
    if (id != null) loadTrack(String(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ files
  async function handleFiles(files: File[]) {
    if (!files.length || phase.current !== 'idle') return;
    setError(null);
    phase.current = 'loading';
    try {
      await getCatalog();
      const jsons = files.filter(f => !/\.glb$/i.test(f.name));
      for (const f of files.filter(f => /\.glb$/i.test(f.name))) {
        const n = glbName(f.name);
        glbs.current.set(n, await f.arrayBuffer());
        setGlbStatus(prev => ({...prev, [n]: 'uploaded'}));
      }
      for (const f of jsons) {
        const text = await f.text();
        let j: any;
        try {
          j = JSON.parse(text);
        } catch {
          throw new Error(translate({id: 'e2t.err.json', message: '{file} is not valid JSON.'}, {file: f.name}));
        }
        if (Array.isArray(j.Elements)) {
          const id = j.Id != null ? Number(j.Id) : null;
          const s = sessionRef.current;
          setSession(id === s.id ? s : {...EMPTY, id});
          await setTrackData(text);
        } else if (j.currenttrackdata || j.trackdatas) {
          const api = j as ApiTrack;
          setSession({...EMPTY, id: Number(api.id), api, version: api.currenttrackdata?.version ?? null});
          await loadVersion(sessionRef.current.version, false);
        } else {
          throw new Error(translate({id: 'e2t.err.unknownJson', message: '{file}: unknown JSON. Expected the API response or the track data.'}, {file: f.name}));
        }
      }
      if (sessionRef.current.td) {
        await fetchMissing();
        phase.current = 'idle';
        await convert();
      } else idle();
    } catch (e) {
      setError((e as Error).message);
      idle();
    } finally {
      if (phase.current === 'loading') phase.current = 'idle';
    }
  }

  // ------------------------------------------------------------ helpers for the UI
  const patch = (p: Partial<Opts>) => setOpts({...optsRef.current, ...p});
  const changeScene = (scene: string) => {
    const before = SCENE_GROUND[sceneId(opts)] ?? 0;
    const next = {...opts, scene};
    const after = SCENE_GROUND[sceneId(next)] ?? 0;
    setOpts(Number(opts.oy) === before ? {...next, oy: String(after)} : next);
  };
  const onDownload = () => {
    if (!built) return;
    download(built.trk, built.filename);
    const v = Number(opts.version);
    if (v) store.set(`ver:${opts.title}`, Math.max(v, store.get<number>(`ver:${opts.title}`) ?? 0));
  };

  const {api, td, id} = session;
  const noCopy = api?.allowcopy === false || td?.AllowCopy === false;
  const versions = (api?.trackdatas ?? []).map(d => d.version).sort((a, b) => b - a);
  const scene = sceneId(opts);
  const groundY = Number(opts.oy) || 0;
  const ready = !!built && status.text === 'ready';
  const fitKey = `${id}|${session.version}`;

  return (
    <main className={`container margin-vert--xl ${styles.page}`}>
      <Heading as="h1" className="section-title">
        EreaDrone → VelociDrone
      </Heading>
      <p className={`site-muted ${styles.intro}`}>
        {translate({
          id: 'e2t.intro',
          message:
            'Turn an EreaDrone track into a VelociDrone .trk: checkpoints in race order, gate frames rebuilt from building blocks, venue platforms, floor markings and the start grid. It all runs in your browser.',
        })}{' '}
        <Link to="/docs/ereadrone2trk/">{translate({id: 'e2t.introDocs', message: 'How it works'})}</Link>
      </p>

      <div className={styles.layout}>
        {/* ---------------------------------------------------- 1 track */}
        <section className={`glass ${styles.card} ${styles.areaTrack}`} aria-labelledby="e2t-track">
          <StepTitle n={1} id="e2t-track">{translate({id: 'e2t.track.title', message: 'Track'})}</StepTitle>
          <form
            className={styles.loadRow}
            onSubmit={e => {
              e.preventDefault();
              loadTrack(input);
            }}>
            <label className={styles.grow}>
              <span className={styles.label}>{translate({id: 'e2t.track.id', message: 'EreaDrone track ID or link'})}</span>
              <input
                className={styles.input}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="2031"
                value={input}
                onChange={e => setInput(e.target.value)}
              />
            </label>
            <button type="submit" className="button button--primary" disabled={status.busy}>
              {translate({id: 'e2t.track.load', message: 'Load'})}
            </button>
          </form>
          {!td && (
            <p className={styles.tryRow}>
              <span className={styles.muted}>{translate({id: 'e2t.track.try', message: 'Try:'})}</span>
              <button type="button" className={styles.pill} onClick={() => loadTrack('2031')} disabled={status.busy}>
                2031 · FAI World Championship 2026
              </button>
            </p>
          )}

          {td && (
            <div className={styles.trackInfo}>
              <strong>{api?.title || td.Title || 'EreaDrone track'}</strong>
              <span className={styles.muted}>
                {[
                  id != null ? `#${id}` : null,
                  api?.author?.username ? translate({id: 'e2t.track.by', message: 'by {name}'}, {name: api.author.username}) : null,
                  api?.environment?.name,
                  api?.tracklength ? `${Math.round(api.tracklength)} m` : null,
                  translate({id: 'e2t.track.cps', message: '{n} checkpoints'}, {n: td.Checkpoints.length}),
                  translate({id: 'e2t.track.elements', message: '{n} elements'}, {n: td.Elements.length}),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          )}
          {versions.length > 1 && (
            <label className={styles.field}>
              <span className={styles.label}>{translate({id: 'e2t.track.version', message: 'Track data version'})}</span>
              <select
                className={styles.input}
                value={session.version ?? ''}
                disabled={status.busy}
                onChange={async e => {
                  if (phase.current !== 'idle') return;
                  setError(null);
                  phase.current = 'loading';
                  try {
                    await loadVersion(Number(e.target.value), true);
                  } catch (err) {
                    setError((err as Error).message);
                    idle();
                  } finally {
                    if (phase.current === 'loading') phase.current = 'idle';
                  }
                }}>
                {versions.map(v => (
                  <option key={v} value={v}>
                    v{v}
                    {v === api?.currenttrackdata?.version ? ` (${translate({id: 'e2t.track.current', message: 'current'})})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className={`${styles.note} ${noCopy ? styles.noteWarn : ''}`}>
            {noCopy
              ? translate({
                  id: 'e2t.track.noCopy',
                  message: 'The author marked this track as not copyable. Use the converted file only for your own training, and don’t upload or share it.',
                })
              : translate({
                  id: 'e2t.track.training',
                  message: 'Converted tracks are for your own training only. Don’t publish or share the .trk files: the track belongs to its author.',
                })}
          </p>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
        </section>

        {/* ---------------------------------------------------- preview */}
        <section className={`glass ${styles.card} ${styles.areaPreview}`} aria-labelledby="e2t-preview">
          <div className={styles.previewHead}>
            <Heading as="h2" id="e2t-preview" className={styles.cardTitle}>
              {translate({id: 'e2t.preview.title', message: 'Preview'})}
            </Heading>
            {converted && built && (
              <dl className={styles.stats}>
                <div>
                  <dt>{translate({id: 'e2t.stats.cps', message: 'checkpoints'})}</dt>
                  <dd>{converted.checkpoints}</dd>
                </div>
                <div>
                  <dt>{translate({id: 'e2t.stats.objects', message: 'objects'})}</dt>
                  <dd>{converted.objects}</dd>
                </div>
                <div>
                  <dt>{translate({id: 'e2t.stats.size', message: 'file'})}</dt>
                  <dd>{Math.round(built.trk.length / 1024)} KB</dd>
                </div>
              </dl>
            )}
          </div>
          <div className={styles.previewWrap}>
            <Preview track={built?.track ?? null} groundY={groundY} stadium={scene === 8} fitKey={fitKey} />
            {!built && (
              <div className={styles.viewEmpty}>
                {status.busy ? (
                  <span className={styles.bigStatus}>
                    <span className={styles.spinner} aria-hidden="true" />
                    {status.text}
                  </span>
                ) : (
                  <span>{translate({id: 'e2t.preview.empty', message: 'Load a track to see the converted version here.'})}</span>
                )}
              </div>
            )}
          </div>
          <div className={styles.statusRow} aria-live="polite">
            {status.busy ? (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                {status.text}
              </>
            ) : ready ? (
              translate({id: 'e2t.status.ready', message: 'Ready. Converted in {s} s.'}, {s: (convertMs / 1000).toFixed(1)})
            ) : null}
          </div>
        </section>

        {/* ---------------------------------------------------- 2 placement */}
        <section className={`glass ${styles.card} ${styles.areaPlace}`} aria-labelledby="e2t-place">
          <StepTitle n={2} id="e2t-place">{translate({id: 'e2t.place.title', message: 'Placement'})}</StepTitle>
          <div className={styles.row}>
            <label className={styles.grow}>
              <span className={styles.label}>{translate({id: 'e2t.place.scene', message: 'VelociDrone scene'})}</span>
              <select className={styles.input} value={opts.scene} onChange={e => changeScene(e.target.value)}>
                {SCENES.map(s => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name} ({s.id})
                  </option>
                ))}
                <option value="custom">{translate({id: 'e2t.place.otherScene', message: 'Other scene ID…'})}</option>
              </select>
            </label>
            {opts.scene === 'custom' && (
              <label className={styles.narrow}>
                <span className={styles.label}>{translate({id: 'e2t.place.sceneId', message: 'Scene ID'})}</span>
                <input className={styles.input} type="number" min={0} step={1} value={opts.sceneCustom} onChange={e => patch({sceneCustom: e.target.value})} />
              </label>
            )}
          </div>
          <div className={styles.row}>
            <label className={styles.grow}>
              <span className={styles.label}>{translate({id: 'e2t.place.scale', message: 'Scale'})}</span>
              <input className={styles.input} type="number" step={0.01} min={0.1} value={opts.scale} onChange={e => patch({scale: e.target.value})} />
            </label>
            <label className={styles.grow}>
              <span className={styles.label}>{translate({id: 'e2t.place.yaw', message: 'Yaw (°)'})}</span>
              <input className={styles.input} type="number" step={1} value={opts.yaw} onChange={e => patch({yaw: e.target.value})} />
            </label>
          </div>
          <input
            className={styles.range}
            type="range"
            min={-180}
            max={180}
            step={1}
            value={Number(opts.yaw) || 0}
            onChange={e => patch({yaw: e.target.value})}
            aria-label={translate({id: 'e2t.place.yawSlider', message: 'Yaw slider'})}
          />
          <fieldset className={styles.fieldset}>
            <legend className={styles.label}>{translate({id: 'e2t.place.offset', message: 'Offset after recentring (m)'})}</legend>
            <div className={styles.xyz}>
              {(['ox', 'oy', 'oz'] as const).map((k, i) => (
                <label key={k} className={styles.axis}>
                  <span aria-hidden="true">{'xyz'[i]}</span>
                  <input className={styles.input} type="number" step={0.01} value={opts[k]} onChange={e => patch({[k]: e.target.value})} aria-label={`Offset ${'xyz'[i]}`} />
                </label>
              ))}
            </div>
          </fieldset>
          <p className={styles.hint}>
            {scene === 8
              ? translate({id: 'e2t.place.stadiumHint', message: 'Football Stadium: the pitch is at y = −0.88, and its usable width is about ±40 m in z (dashed lines in the preview).'})
              : translate({id: 'e2t.place.groundHint', message: 'Set y to the ground height of scene {scene}.'}, {scene})}
          </p>
          <label className={styles.check}>
            <input type="checkbox" checked={opts.recentre} onChange={e => patch({recentre: e.target.checked})} />
            {translate({id: 'e2t.place.recentre', message: 'Recentre the track on its bounding box'})}
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={opts.floor} onChange={e => patch({floor: e.target.checked})} />
            {translate({id: 'e2t.place.floor', message: 'Floor markings (red lanes, white lines)'})}
          </label>
          {id === 2031 && (
            <p className={styles.preset}>
              {translate({id: 'e2t.place.preset', message: 'Tested in Football Stadium: scale 1.18, yaw 81°, offset −3.66 / −0.88 / 10.03.'})}{' '}
              <button type="button" className={styles.pill} onClick={() => patch(PRESET_2031)}>
                {translate({id: 'e2t.place.apply', message: 'Apply'})}
              </button>
            </p>
          )}
        </section>

        {/* ---------------------------------------------------- 3 name & download */}
        <section className={`glass ${styles.card} ${styles.areaName}`} aria-labelledby="e2t-name">
          <StepTitle n={3} id="e2t-name">{translate({id: 'e2t.name.title', message: 'Name and download'})}</StepTitle>
          <label className={styles.field}>
            <span className={styles.label}>{translate({id: 'e2t.name.trackTitle', message: 'Title'})}</span>
            <input className={styles.input} type="text" value={opts.title} onChange={e => patch({title: e.target.value})} placeholder={td?.Title ?? ''} />
          </label>
          <div className={styles.row}>
            <label className={styles.narrow}>
              <span className={styles.label}>{translate({id: 'e2t.name.version', message: 'Version'})}</span>
              <input className={styles.input} type="number" min={1} step={1} value={opts.version} onChange={e => patch({version: e.target.value})} />
            </label>
            <label className={styles.grow}>
              <span className={styles.label}>{translate({id: 'e2t.name.suffix', message: 'Suffix (optional)'})}</span>
              <input className={styles.input} type="text" value={opts.suffix} onChange={e => patch({suffix: e.target.value})} placeholder="MAXDAX" />
            </label>
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={opts.scaleTag} onChange={e => patch({scaleTag: e.target.checked})} />
            {translate({id: 'e2t.name.scaleTag', message: 'Add the scale to the name (e.g. “x1.18”)'})}
          </label>
          <dl className={styles.output}>
            <dt>{translate({id: 'e2t.name.inGame', message: 'Name in VelociDrone'})}</dt>
            <dd>{built?.name ?? '–'}</dd>
            <dt>{translate({id: 'e2t.name.file', message: 'File'})}</dt>
            <dd className={styles.mono}>{built?.filename ?? '–'}</dd>
          </dl>
          <div className={styles.actions}>
            <button type="button" className="button button--primary button--lg" disabled={!built || status.busy} onClick={onDownload}>
              {translate({id: 'e2t.name.download', message: 'Download .trk'})}
            </button>
            <button type="button" className="button button--secondary button--outline" disabled={!converted || status.busy} onClick={() => convert()}>
              {translate({id: 'e2t.name.again', message: 'Convert again'})}
            </button>
          </div>
          {converted && <Report report={converted.report} />}
        </section>

        {/* ---------------------------------------------------- models / files */}
        <section className={`glass ${styles.card} ${styles.areaModels}`} aria-labelledby="e2t-models">
          <Heading as="h2" id="e2t-models" className={styles.cardTitle}>
            {translate({id: 'e2t.models.title', message: 'Models and files'})}
          </Heading>
          <p className={styles.muted}>
            {translate({
              id: 'e2t.models.intro',
              message: 'The gate and venue models (GLB) come from the EreaDrone track visualiser. If a download fails, drop the files here.',
            })}
          </p>
          <ModelList needed={session.needed} status={glbStatus} />
          <div
            className={`${styles.drop} ${dragOver ? styles.dropOver : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => fileInput.current?.click()}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInput.current?.click();
              }
            }}
            onDragOver={e => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
              e.preventDefault();
              setDragOver(false);
              handleFiles([...e.dataTransfer.files]);
            }}>
            {translate({id: 'e2t.models.drop', message: 'Drop the track JSON and *_0.glb files here, or click to choose them'})}
          </div>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".json,.glb,application/json,model/gltf-binary"
            hidden
            onChange={e => {
              handleFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <details className={styles.details}>
            <summary>{translate({id: 'e2t.manual.title', message: 'Load the files by hand'})}</summary>
            <ol className={styles.steps}>
              <li>
                {translate({id: 'e2t.manual.api', message: 'Open the track’s API address in a new tab, save it with Ctrl+S and drop it here:'})}{' '}
                <a href={`${API}${id ?? 2031}.json`} target="_blank" rel="noopener noreferrer" className={styles.mono}>
                  {`${API}${id ?? '<id>'}.json`}
                </a>
              </li>
              <li>
                {translate({
                  id: 'e2t.manual.data',
                  message: 'If the track data still can’t be fetched, open the currenttrackdata.securedurl from that file (valid for about 30 minutes), save it and drop it here too.',
                })}{' '}
                {securedUrl(api, session.version) && (
                  <a href={securedUrl(api, session.version)!} target="_blank" rel="noopener noreferrer">
                    {translate({id: 'e2t.manual.dataLink', message: 'Open the track data link'})}
                  </a>
                )}
              </li>
              <li>{translate({id: 'e2t.manual.models', message: 'Each model name in the list above is a download link for its GLB. Drop them all here at once.'})}</li>
              <li>
                {translate({
                  id: 'e2t.manual.devtools',
                  message: 'Or use the browser’s developer tools: open the track in the EreaDrone track visualiser, press F12, open the Network tab and reload. Filter for .glb and trackdata, right-click each request and choose “Open in new tab” to save it.',
                })}{' '}
                <a href={`${VISUALISER}${id ?? 2031}`} target="_blank" rel="noopener noreferrer">
                  {translate({id: 'e2t.manual.visualiser', message: 'Open the visualiser'})}
                </a>
              </li>
            </ol>
          </details>
        </section>
      </div>
      <BuildLine />
    </main>
  );
}

function progressText(t: string): string {
  if (t.startsWith('Loading numpy')) return translate({id: 'e2t.status.packages', message: 'Loading numpy, scipy and shapely (about 35 MB the first time, cached after that)…'});
  if (t.startsWith('Loading Python')) return translate({id: 'e2t.status.pyodide', message: 'Loading Python (Pyodide)…'});
  if (t.startsWith('Loading Draco')) return translate({id: 'e2t.status.draco', message: 'Loading the Draco decoder…'});
  if (t.startsWith('Loading converter')) return translate({id: 'e2t.status.converter', message: 'Loading the converter…'});
  return t;
}

function StepTitle({n, id, children}: {n: number; id: string; children: ReactNode}): ReactNode {
  return (
    <Heading as="h2" id={id} className={styles.cardTitle}>
      <span className={styles.stepNo} aria-hidden="true">
        {n}
      </span>
      {children}
    </Heading>
  );
}

function ModelList({needed, status}: {needed: string[]; status: Record<string, GlbStatus>}): ReactNode {
  if (!needed.length) return null;
  const label: Record<GlbStatus, [string, string]> = {
    loading: [styles.tagWait, '…'],
    ok: [styles.tagOk, translate({id: 'e2t.models.ok', message: 'loaded'})],
    uploaded: [styles.tagOk, translate({id: 'e2t.models.uploaded', message: 'from file'})],
    missing: [styles.tagWait, translate({id: 'e2t.models.missing', message: 'no model · simple frame'})],
    error: [styles.tagErr, translate({id: 'e2t.models.error', message: 'failed · drop the file'})],
  };
  return (
    <ul className={styles.models}>
      {needed.map(n => {
        const [cls, text] = label[status[n] ?? 'loading'];
        return (
          <li key={n}>
            <a href={modelUrl(n)} download>
              {n.replace(/^WDRC26_/, '')}
            </a>
            <span className={`${styles.tag} ${cls}`}>{text}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Report({report}: {report: unknown[][]}): ReactNode {
  const num = (v: unknown) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v));
  const cps = report.filter(r => typeof r[0] === 'number');
  const other = report.filter(r => typeof r[0] !== 'number');
  return (
    <details className={styles.details}>
      <summary>{translate({id: 'e2t.report.title', message: 'Conversion report'})}</summary>
      <div className={styles.reportScroll}>
        <table className={styles.report}>
          <thead>
            <tr>
              <th>CP</th>
              <th>{translate({id: 'e2t.report.element', message: 'Element'})}</th>
              <th>{translate({id: 'e2t.report.dir', message: 'Dir'})}</th>
              <th>{translate({id: 'e2t.report.type', message: 'Type'})}</th>
              <th>{translate({id: 'e2t.report.centre', message: 'Centre (m)'})}</th>
              <th>{translate({id: 'e2t.report.size', message: 'W × H (m)'})}</th>
            </tr>
          </thead>
          <tbody>
            {cps.map(r => (
              <tr key={String(r[0])}>
                <td>{(r[0] as number) + 1}</td>
                <td>
                  {String(r[1])}/{String(r[2])}
                </td>
                <td>{r[3] === 'b' ? '←' : '→'}</td>
                <td>{String(r[4]).replace(/^WDRC26_/, '')}</td>
                <td>{(r[5] as number[]).map(num).join(', ')}</td>
                <td>
                  {num(r[6])} × {num(r[7])}
                </td>
              </tr>
            ))}
            {other.map((r, i) => (
              <tr key={`o${i}`}>
                <td colSpan={6} className={styles.muted}>
                  {r.map(num).join(' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// "Version 4 Dec 2026, 14:52 (abc1234)": when this page was built, in Berlin time.
function BuildLine(): ReactNode {
  const {siteConfig, i18n} = useDocusaurusContext();
  const {buildTime, buildCommit} = siteConfig.customFields as {buildTime: string; buildCommit: string};
  const when = new Date(buildTime).toLocaleString(i18n.currentLocale === 'de' ? 'de-DE' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <p className={styles.buildLine}>
      {translate({id: 'e2t.version', message: 'Version {when}'}, {when})}
      {buildCommit ? ` (${buildCommit})` : ''}
    </p>
  );
}
