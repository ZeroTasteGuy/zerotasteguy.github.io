import {useState, type ReactNode} from 'react';
import clsx from 'clsx';
import ThemedImage from '@theme/ThemedImage';
import useBaseUrl from '@docusaurus/useBaseUrl';
import Heading from '@theme/Heading';
import Translate, {translate} from '@docusaurus/Translate';
import {sponsors, type Sponsor} from '@site/src/data/sponsors';
import styles from './Sponsors.module.css';

function Logo({s}: {s: Sponsor}) {
  const light = useBaseUrl(s.logo ?? '');
  const dark = useBaseUrl(s.logoDark ?? s.logo ?? '');
  if (!s.logo) return <span className={styles.wordmark}>{s.name}</span>;
  return (
    <ThemedImage
      className={clsx(styles.logo, s.invertInDark && styles.invertInDark)}
      sources={{light, dark}}
      alt={s.name}
      width={s.width}
      height={s.height}
    />
  );
}

function Item({s, hidden}: {s: Sponsor; hidden?: boolean}) {
  // The second copy of the list only exists to make the loop seamless,
  // so it is hidden from screen readers and keyboard focus.
  const props = hidden ? {'aria-hidden': true, tabIndex: -1} : {};
  return (
    <li className={styles.item} aria-hidden={hidden || undefined}>
      {s.url ? (
        <a className={styles.link} href={s.url} target="_blank" rel="noopener noreferrer" title={s.name} {...props}>
          <Logo s={s} />
        </a>
      ) : (
        <span className={styles.link} title={s.name}>
          <Logo s={s} />
        </span>
      )}
    </li>
  );
}

export default function Sponsors(): ReactNode {
  // Moving content must be pausable (WCAG 2.2.2). It also pauses on hover and focus.
  const [paused, setPaused] = useState(false);
  const label = paused
    ? translate({id: 'home.sponsors.play', message: 'Play the sponsor strip'})
    : translate({id: 'home.sponsors.pause', message: 'Pause the sponsor strip'});
  return (
    <section className={styles.section} aria-labelledby="sponsors-heading">
      <Heading as="h2" id="sponsors-heading" className="section-title">
        <Translate id="home.sponsors.heading">Sponsors</Translate>
      </Heading>
      <div className={clsx('glass', styles.box, paused && styles.paused)}>
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setPaused(p => !p)}
          aria-pressed={paused}
          aria-label={label}
          title={label}>
          {paused ? (
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M4 2.5h3v11H4zm5 0h3v11H9z" fill="currentColor" />
            </svg>
          )}
        </button>
        <div className={styles.viewport}>
          <ul className={styles.track}>
            {sponsors.map(s => (
              <Item key={s.name} s={s} />
            ))}
            {sponsors.map(s => (
              <Item key={`${s.name}-copy`} s={s} hidden />
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
