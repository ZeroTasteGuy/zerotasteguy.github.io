import {useEffect, useRef, useState, type ReactNode} from 'react';
import {useColorMode} from '@docusaurus/theme-common';
import {translate} from '@docusaurus/Translate';
import type {VdTrack, VdTrans} from './engine';
import styles from './styles.module.css';

// 3D preview of the converted track. three.js is loaded only in the browser, and the
// scene is rendered only when something changes (no animation loop).

type Three = typeof import('three');
type View = {
  T: Three;
  renderer: import('three').WebGLRenderer;
  scene: import('three').Scene;
  camera: import('three').PerspectiveCamera;
  controls: import('three/examples/jsm/controls/OrbitControls.js').OrbitControls;
  group: import('three').Group;
  render: () => void;
  dispose: () => void;
};

// VelociDrone building blocks 2218-2230
const BLOCK_COLOR: Record<number, number> = {
  2218: 0x26262b, 2219: 0xf2f2f2, 2220: 0xd8363b, 2221: 0xff8c1a, 2222: 0xffd600, 2223: 0x2e9e44, 2224: 0x00bcd4,
  2225: 0x1e4fd8, 2226: 0x8e44d8, 2227: 0xff4fa3, 2228: 0xff5577, 2229: 0x5fb8ff, 2230: 0x1b6b2c,
};
const MOBILE = '(max-width: 600px)';
export const LEGEND = {checkpoint: '#22c3a6', start: '#ffc93c', grid: '#ff7a1a', line: '#4d8dff'};

export default function Preview({
  track,
  groundY,
  stadium,
  fitKey,
}: {
  track: VdTrack | null;
  groundY: number;
  stadium: boolean;
  fitKey: string;
}): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const fitted = useRef('');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // the legend is always open on wide screens; on phones it starts collapsed
  const [legendOpen, setLegendOpen] = useState(true);
  useEffect(() => {
    if (window.matchMedia(MOBILE).matches) setLegendOpen(false);
  }, []);
  const {colorMode} = useColorMode();

  // set up three.js once
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const T = await import('three');
        const {OrbitControls} = await import('three/examples/jsm/controls/OrbitControls.js');
        if (!alive || !canvas.current) return;
        const el = canvas.current;
        const renderer = new T.WebGLRenderer({canvas: el, antialias: true, alpha: true});
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        const scene = new T.Scene();
        const camera = new T.PerspectiveCamera(45, 1, 0.1, 5000);
        camera.position.set(60, 60, 60);
        const controls = new OrbitControls(camera, el);
        controls.screenSpacePanning = true;
        scene.add(new T.HemisphereLight(0xffffff, 0x445566, 1.7));
        const sun = new T.DirectionalLight(0xffffff, 1.3);
        sun.position.set(40, 80, 30);
        scene.add(sun);
        const group = new T.Group();
        scene.add(group);
        let frame = 0;
        const render = () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            renderer.render(scene, camera);
          });
        };
        controls.addEventListener('change', render);
        const resize = () => {
          const w = el.clientWidth, h = el.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          render();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(el);
        resize();
        view.current = {
          T, renderer, scene, camera, controls, group, render,
          dispose: () => {
            ro.disconnect();
            controls.dispose();
            disposeGroup(group);
            renderer.dispose();
          },
        };
        setReady(true);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
      view.current?.dispose();
      view.current = null;
    };
  }, []);

  // (re)build the scene
  useEffect(() => {
    const v = view.current;
    if (!v || !track) return;
    draw(v, track, groundY, stadium, colorMode === 'dark');
    if (fitted.current !== fitKey) {
      fit(v);
      fitted.current = fitKey;
    }
    v.render();
  }, [ready, track, groundY, stadium, colorMode, fitKey]);

  return (
    <div className={styles.viewBox}>
      <canvas
        ref={canvas}
        className={styles.canvas}
        role="img"
        aria-label={translate({id: 'e2t.preview.aria', message: '3D preview of the converted track. Drag to orbit, scroll to zoom.'})}
      />
      {failed && (
        <div className={styles.viewEmpty}>{translate({id: 'e2t.preview.failed', message: 'The 3D preview needs WebGL, which this browser does not offer. The download works anyway.'})}</div>
      )}
      {track && (
        <details className={styles.legend} open={legendOpen} onToggle={e => setLegendOpen(e.currentTarget.open)}>
          <summary className={styles.legendToggle}>{translate({id: 'e2t.legend.toggle', message: 'Legend'})}</summary>
          <ul className={styles.legendList}>
            <li style={{['--c' as string]: LEGEND.checkpoint}}>{translate({id: 'e2t.legend.cp', message: 'Checkpoint'})}</li>
            <li style={{['--c' as string]: LEGEND.start}}>{translate({id: 'e2t.legend.start', message: 'Start / finish'})}</li>
            <li style={{['--c' as string]: LEGEND.grid}}>{translate({id: 'e2t.legend.grid', message: 'Start grid'})}</li>
            <li style={{['--c' as string]: LEGEND.line}}>{translate({id: 'e2t.legend.line', message: 'Race line'})}</li>
            {stadium && <li className={styles.legendDash}>{translate({id: 'e2t.legend.width', message: 'Pitch ±40 m'})}</li>}
          </ul>
        </details>
      )}
      {track && (
        <p className={styles.viewHint}>{translate({id: 'e2t.preview.hint', message: 'Drag to orbit · right-drag to pan · scroll to zoom'})}</p>
      )}
    </div>
  );
}

function disposeGroup(g: import('three').Group) {
  g.traverse(o => {
    const m = o as import('three').Mesh;
    m.geometry?.dispose();
    const mat = m.material as import('three').Material | import('three').Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach(x => x.dispose());
    else mat?.dispose();
  });
  g.clear();
}

function draw(v: View, track: VdTrack, groundY: number, stadium: boolean, dark: boolean) {
  const {T, group} = v;
  disposeGroup(group);
  // Unity is left-handed, three.js right-handed: mirror z. Geometry below is defined in
  // three.js-local space, so a VD transform M becomes S·M·S.
  const S = new T.Matrix4().makeScale(1, 1, -1);
  const unity = (t: VdTrans) => {
    const [w, x, y, z] = t.rot.map(c => c / 1000);
    const m = new T.Matrix4().compose(
      new T.Vector3(t.pos[0] / 100, t.pos[1] / 100, t.pos[2] / 100),
      new T.Quaternion(x, y, z, w).normalize(),
      new T.Vector3(t.scale[0] / 100, t.scale[1] / 100, t.scale[2] / 100),
    );
    return S.clone().multiply(m).multiply(S);
  };

  const blocks = track.barriers.filter(b => b.prefab >= 2218 && b.prefab <= 2230);
  const others = track.barriers.filter(b => b.prefab < 2218 || b.prefab > 2230);

  // building blocks: unit cube with the pivot at the bottom centre
  const blockMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new T.MeshLambertMaterial(), Math.max(1, blocks.length));
  const col = new T.Color();
  blocks.forEach((b, i) => {
    blockMesh.setMatrixAt(i, unity(b.trans));
    blockMesh.setColorAt(i, col.setHex(BLOCK_COLOR[b.prefab] ?? 0x999999));
  });
  blockMesh.count = blocks.length;
  group.add(blockMesh);

  // invisible checkpoints (prefab 88): thin in x, y in [-1, 1], z in [0, 2] in VD = [-2, 0] here
  const gates = track.gates.slice().sort((a, b) => (a.gate ?? 0) - (b.gate ?? 0));
  const cpGeo = new T.BoxGeometry(0.04, 2, 2).translate(0, 0, -1);
  const fill = new T.InstancedMesh(cpGeo, new T.MeshBasicMaterial({transparent: true, opacity: 0.25, depthWrite: false, side: T.DoubleSide}), Math.max(1, gates.length));
  const edge = new T.InstancedMesh(cpGeo, new T.MeshBasicMaterial({wireframe: true, transparent: true, opacity: 0.75}), Math.max(1, gates.length));
  const cpC = new T.Color(LEGEND.checkpoint), startC = new T.Color(LEGEND.start);
  const centres: import('three').Vector3[] = [];
  gates.forEach((g, i) => {
    const m = unity(g.trans);
    fill.setMatrixAt(i, m);
    edge.setMatrixAt(i, m);
    fill.setColorAt(i, g.start ? startC : cpC);
    edge.setColorAt(i, g.start ? startC : cpC);
    centres.push(new T.Vector3(0, 0, -1).applyMatrix4(m));
  });
  fill.count = edge.count = gates.length;
  group.add(fill, edge);
  if (centres.length > 1) {
    group.add(new T.Line(new T.BufferGeometry().setFromPoints([...centres, centres[0]]), new T.LineBasicMaterial({color: LEGEND.line})));
  }

  // start grid (90): local +X = launch direction; WDC flags (740); anything else as a marker
  for (const b of others) {
    const m = unity(b.trans);
    const p = new T.Vector3().setFromMatrixPosition(m);
    if (b.prefab === 90) {
      const dir = new T.Vector3(1, 0, 0).transformDirection(m);
      group.add(new T.ArrowHelper(dir, p.clone().add(new T.Vector3(0, 0.3, 0)), 6, LEGEND.grid, 2, 1.2));
      const pad = new T.Mesh(new T.BoxGeometry(2.5, 0.1, 1.5), new T.MeshLambertMaterial({color: LEGEND.grid}));
      pad.position.copy(p);
      pad.quaternion.setFromRotationMatrix(m);
      group.add(pad);
    } else if (b.prefab === 740) {
      const s = b.trans.scale[1] / 100;
      const pole = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 4 * s).translate(0, 2 * s, 0), new T.MeshLambertMaterial({color: 0xdddddd}));
      pole.position.copy(p);
      group.add(pole);
    } else {
      const mk = new T.Mesh(new T.BoxGeometry(0.5, 0.5, 0.5), new T.MeshLambertMaterial({color: 0x999999}));
      mk.position.copy(p);
      group.add(mk);
    }
  }

  // ground grid at the scene's ground height; Football Stadium: usable width ±40 m in z
  const grid = new T.GridHelper(240, 48, dark ? 0x4a4a52 : 0xb4b4bc, dark ? 0x2a2a30 : 0xdcdce2);
  grid.position.y = groundY - 0.01;
  group.add(grid);
  if (stadium) {
    const mat = new T.LineDashedMaterial({color: dark ? 0xef5b5b : 0xb8262b, dashSize: 2, gapSize: 1.5});
    for (const z of [-40, 40]) {
      const l = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-120, groundY, z), new T.Vector3(120, groundY, z)]), mat);
      l.computeLineDistances();
      group.add(l);
    }
  }
  // fit to the blocks and the full checkpoint planes (some are 15 m wide)
  const box = new T.Box3().setFromObject(blockMesh);
  const corner = new T.Vector3();
  gates.forEach((_, i) => {
    const m = new T.Matrix4();
    fill.getMatrixAt(i, m);
    for (const y of [-1, 1]) for (const z of [0, -2]) box.expandByPoint(corner.set(0, y, z).applyMatrix4(m));
  });
  group.userData.fitBox = box;
}

function fit(v: View) {
  const {T, camera, controls, group} = v;
  const box = group.userData.fitBox as import('three').Box3 | undefined;
  if (!box || box.isEmpty()) return;
  const c = box.getCenter(new T.Vector3());
  const r = box.getSize(new T.Vector3()).length() / 2;
  controls.target.copy(c);
  const dist = (r * 2.1) / Math.min(1, camera.aspect);
  camera.position.copy(c).add(new T.Vector3(0.55, 0.8, 0.9).normalize().multiplyScalar(dist));
  camera.near = Math.max(0.1, r / 200);
  camera.far = r * 20;
  camera.updateProjectionMatrix();
  controls.update();
}
