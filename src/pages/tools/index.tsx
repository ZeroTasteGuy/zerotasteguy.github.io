import type {ReactNode} from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import Heading from '@theme/Heading';
import Translate, {translate} from '@docusaurus/Translate';
import useBaseUrl from '@docusaurus/useBaseUrl';
import styles from './tools.module.css';

// Add new tools here. They also need an entry in the "Tools" dropdown
// in docusaurus.config.ts. The German text goes in i18n/de/code.json.
// Preview: a 960x600 screenshot as WebP in static/img/tools/.
function useTools() {
  return [
    {
      name: 'Video Lap Tracking Lab',
      to: 'pathname:///vltl/',
      docs: '/docs/vltl/',
      preview: '/img/tools/vltl.webp',
      text: translate({
        id: 'tools.vltl.text',
        message:
          'Time laps from video frame by frame, find your best 3 consecutive laps, and put live lap timers on your footage in DaVinci Resolve.',
      }),
    },
    {
      name: 'IMD Channel Calculator',
      to: '/tools/imd/',
      docs: '/docs/imd/',
      preview: '/img/tools/imd.webp',
      text: translate({
        id: 'tools.imd.text',
        message:
          'See where the interference (IMD) of your 5.8 GHz channels lands, and find the cleanest channels for 2 to 8 pilots. Raceband, HDZero, Walksnail and DJI.',
      }),
    },
    {
      name: 'EreaDrone → VelociDrone',
      to: '/tools/ereadrone2trk/',
      docs: '/docs/ereadrone2trk/',
      preview: '/img/tools/ereadrone2trk.webp',
      text: translate({
        id: 'tools.e2t.text',
        message:
          'Turn an EreaDrone track into a VelociDrone .trk with checkpoints, gate frames, venue platforms and floor markings, and train it in VelociDrone.',
      }),
    },
  ];
}

type Tool = ReturnType<typeof useTools>[number];

function ToolCard({t}: {t: Tool}): ReactNode {
  const preview = useBaseUrl(t.preview);
  return (
    <article className={`site-card ${styles.card}`}>
      {/* The preview opens the tool too (mouse and touch); keyboard users get the Open button below. */}
      <Link className={styles.preview} to={t.to} target="_self" tabIndex={-1}>
        <img
          src={preview}
          alt={translate({id: 'tools.previewAlt', message: 'Open {name} (screenshot)'}, {name: t.name})}
          width={960}
          height={600}
          loading="lazy"
          decoding="async"
        />
      </Link>
      <div className={styles.body}>
        <Heading as="h2" className={styles.name}>
          {t.name}
        </Heading>
        <p className="margin-bottom--md">{t.text}</p>
        <div className={styles.actions}>
          <Link className="button button--primary" to={t.to} target="_self">
            <Translate id="tools.open">Open</Translate>
          </Link>
          <Link className="button button--secondary button--outline" to={t.docs}>
            <Translate id="tools.docs">Docs</Translate>
          </Link>
        </div>
      </div>
    </article>
  );
}

export default function Tools(): ReactNode {
  const tools = useTools();
  return (
    <Layout
      title={translate({id: 'tools.title', message: 'Tools'})}
      description={translate({id: 'tools.description', message: 'Free browser tools for FPV drone pilots: frame-accurate lap timing from video, an IMD channel calculator for 5.8 GHz and an EreaDrone to VelociDrone track converter.'})}>
      <main className="container margin-vert--xl">
        <Heading as="h1" className="section-title">
          <Translate id="tools.title">Tools</Translate>
        </Heading>
        <p className="site-muted">
          <Translate id="tools.intro">Free tools that run in your browser, made for FPV drone pilots.</Translate>
        </p>
        <div className={styles.grid}>
          {tools.map(t => (
            <ToolCard key={t.name} t={t} />
          ))}
        </div>
      </main>
    </Layout>
  );
}
