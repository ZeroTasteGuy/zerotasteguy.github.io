// Our own 404 page: a big "404" over the hexagon field, with a short way back
// to the main parts of the site.
import type {ReactNode} from 'react';
import clsx from 'clsx';
import Link from '@docusaurus/Link';
import Translate from '@docusaurus/Translate';
import Heading from '@theme/Heading';
import type {Props} from '@theme/NotFound/Content';
import styles from './styles.module.css';

const links = [
  {to: '/', label: <Translate id="notFound.home">Home</Translate>},
  {to: '/tools/', label: <Translate id="notFound.tools">Tools</Translate>},
  {to: '/docs/', label: <Translate id="notFound.docs">Docs</Translate>},
  {to: '/results/', label: <Translate id="notFound.results">Race results</Translate>},
];

export default function NotFoundContent({className}: Props): ReactNode {
  return (
    <main className={clsx('container', styles.page, className)}>
      <div className={styles.hexBg} aria-hidden="true" />
      <p className={styles.code} aria-hidden="true">
        4<span>0</span>4
      </p>
      <div className={clsx('glass', styles.box)}>
        <Heading as="h1" className={styles.title}>
          <Translate id="notFound.title">
            Crashed into the gate
          </Translate>
        </Heading>
        <p>
          <Translate id="notFound.text">
            This page does not exist (any more). Maybe the link is old, or the address has a typo. Pick a line back to the track:
          </Translate>
        </p>
        <nav className={styles.links} aria-label="404">
          {links.map((l, i) => (
            <Link key={l.to} to={l.to} className={clsx('button', i === 0 ? 'button--primary' : 'button--secondary button--outline')}>
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
