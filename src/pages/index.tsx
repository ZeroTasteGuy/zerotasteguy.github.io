import type {ReactNode} from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import Heading from '@theme/Heading';
import Translate, {translate} from '@docusaurus/Translate';
import Sponsors from '@site/src/components/Sponsors';
import * as I from '@site/src/components/home/Icons';
import {usePluginData} from '@docusaurus/useGlobalData';
import type {LatestData, LatestRace} from '@site/plugins/latest';
import type {YearSummary} from '@site/plugins/race-results/types';
import {countryName, formatDate, formatDates, medal, ordinal, statusLabel, useLang, type Lang} from '@site/src/components/results/format';
import styles from './index.module.css';

// "Latest" cards (like Betaflight's news row). They are not written here: the
// "latest" plugin (plugins/latest) picks the newest docs pages and race results
// when the site is built, in the language being built.
function useLatest(): LatestData {
  return (usePluginData('latest') as LatestData | undefined) ?? {docs: [], races: []};
}

function RaceCard({r, lang}: {r: LatestRace; lang: Lang}): ReactNode {
  const where = [r.location, countryName(r.country, lang)].filter(Boolean).join(', ');
  const place = r.position
    ? r.pilots
      ? translate(
          {id: 'home.races.placeOf', message: '{place} of {pilots}'},
          {place: ordinal(r.position, lang), pilots: `${r.pilots.toLocaleString(lang === 'de' ? 'de-DE' : 'en-US')}${r.pilotsPlus ? '+' : ''}`},
        )
      : ordinal(r.position, lang)
    : undefined;
  return (
    <Link className={styles.latestCard} to={`/results/${r.slug}/`}>
      <span className={styles.latestLabel}>{formatDates(r, lang)}</span>
      <span className={styles.latestTitle}>{r.event}</span>
      {place && (
        <span className={styles.racePlace}>
          {medal(r.position)} {place}
        </span>
      )}
      <span className={styles.latestText}>
        {[r.class, where].filter(Boolean).join(' · ')}
        {r.status && <span className={styles.raceStatus}> · {statusLabel(r.status)}</span>}
      </span>
    </Link>
  );
}

// "About" boxes with a title tab on top (like Betaflight's About section).
type AboutBox = {key: string; icon: (p: {className?: string}) => ReactNode; title: string; text: ReactNode};

function useAbout(): AboutBox[] {
  return [
    {
      key: 'racing',
      icon: I.Trophy,
      title: translate({id: 'home.about.racing.title', message: 'Racing'}),
      text: (
        <Translate
          id="home.about.racing.text"
          values={{
            link: (
              <Link to="/results/">
                <Translate id="home.about.racing.link">Race results</Translate>
              </Link>
            ),
          }}>
          {'I race FPV drones at MultiGP and other events. My results are collected on the {link} page.'}
        </Translate>
      ),
    },
    {
      key: 'tools',
      icon: I.Wrench,
      title: translate({id: 'home.about.tools.title', message: 'Tools'}),
      text: (
        <Translate
          id="home.about.tools.text"
          values={{
            link: (
              <Link to="/tools/">
                <Translate id="home.about.tools.link">tools</Translate>
              </Link>
            ),
          }}>
          {'Free {link} that run in your browser. Nothing is uploaded: your footage stays on your computer.'}
        </Translate>
      ),
    },
    {
      key: 'laps',
      icon: I.Stopwatch,
      title: translate({id: 'home.about.laps.title', message: 'Lap timing'}),
      text: (
        <Translate id="home.about.laps.text" values={{link: <a href="/vltl/">Video Lap Tracking Lab</a>}}>
          {'{link} times laps frame by frame from your DVR. At races I fly with lap timers and help run them, and I build my own lap timers based on the ESP32-C5.'}
        </Translate>
      ),
    },
    {
      key: 'builds',
      icon: I.Gate,
      title: translate({id: 'home.about.builds.title', message: 'Builds'}),
      text: (
        <Translate
          id="home.about.builds.text"
          values={{
            link: (
              <Link to="/docs/projects/">
                <Translate id="home.about.builds.link">Projects</Translate>
              </Link>
            ),
          }}>
          {'Race gates and event hardware: crash-resistant gates for my club, aluminium gates for the European Championship designed in FreeCAD, and a plug-in Eurobox system for race control. All documented under {link}.'}
        </Translate>
      ),
    },
    {
      key: 'code',
      icon: I.Code,
      title: translate({id: 'home.about.code.title', message: 'Open source'}),
      text: (
        <Translate id="home.about.code.text" values={{link: <a href="https://github.com/ZeroTasteGuy">GitHub</a>}}>
          {'The code for this site and its tools is on {link}. Found a bug or have an idea? Open an issue.'}
        </Translate>
      ),
    },
    {
      key: 'community',
      icon: I.People,
      title: translate({id: 'home.about.community.title', message: 'Community'}),
      text: (
        <Translate
          id="home.about.community.text"
          values={{
            rd: (
              <Link to="/docs/projects/race-direction-and-timing/">
                <Translate id="home.about.community.rd">race direction and timing</Translate>
              </Link>
            ),
            euc: (
              <Link to="/docs/projects/eu-champs-race-gates/">MultiGP European Championship</Link>
            ),
          }}>
          {"I'm deputy head of the TSV Korntal drone department and do {rd} at races for TSV Korntal and Aircrasher. In 2026 I co-organised the {euc} in Aichtal: 104 pilots from about 21 countries."}
        </Translate>
      ),
    },
  ];
}

// "Follow" cards (in the spot of Betaflight's Team grid).
const follow = [
  {icon: I.YouTube, name: 'YouTube', handle: '@maxdax_fpv', href: 'https://www.youtube.com/@maxdax_fpv'},
  {icon: I.Instagram, name: 'Instagram', handle: '@maxdax_fpv', href: 'https://www.instagram.com/maxdax_fpv/'},
  {icon: I.GitHub, name: 'GitHub', handle: 'ZeroTasteGuy', href: 'https://github.com/ZeroTasteGuy'},
  {icon: I.Discord, name: 'Discord', handle: 'ZeroTasteGuy', href: 'https://discord.com/users/719888102218399754'},
];

// Timing strip under the wordmark: all-time totals from /results, shown like a lap timer.
function TimingStrip(): ReactNode {
  const {totals} = (usePluginData('race-results') as {totals?: YearSummary} | undefined) ?? {};
  if (!totals || !totals.races) return null;
  const items = [
    {n: totals.races, label: translate({id: 'home.timing.races', message: 'races'})},
    {n: totals.podiums, label: translate({id: 'home.timing.podiums', message: 'podiums'})},
    {n: totals.wins, label: translate({id: 'home.timing.wins', message: 'wins'})},
    {n: totals.countries.length, label: translate({id: 'home.timing.countries', message: 'countries'})},
  ];
  return (
    <Link to="/results/" className={styles.timing}>
      {items.map(i => (
        <span key={i.label} className={styles.timingItem}>
          <span className={styles.timingNum}>{String(i.n).padStart(2, '0')}</span>
          <span className={styles.timingLabel}>{i.label}</span>
        </span>
      ))}
    </Link>
  );
}

export default function Home(): ReactNode {
  const latest = useLatest();
  const lang = useLang();
  const about = useAbout();
  return (
    <Layout
      title={translate({id: 'home.title', message: 'FPV racing tools, docs and race results'})}
      description={translate({
        id: 'home.description',
        message: 'Free FPV tools that run in your browser, guides for each of them, build write-ups and every race result of FPV racer Max (MaxDax).',
      })}>
      <div className={styles.heroBg} aria-hidden="true" />
      <main className={`container ${styles.page}`}>
        <header className={styles.hero}>
          <Heading as="h1" className={styles.wordmark}>
            <span className={styles.wmAccent}>maxd</span>.ax
          </Heading>
          <TimingStrip />
        </header>

        <div className={`glass ${styles.intro}`}>
          <Heading as="h2" className={styles.introTitle}>
            <Translate id="home.intro.title">FPV tools, documentation and race results</Translate>
          </Heading>
          <p>
            <Translate id="home.intro.p1">
              Free tools for FPV pilots that run right in your browser, with guides for each of them.
            </Translate>
          </p>
          <p>
            <Translate id="home.intro.p2">
              From lap timing on your goggle footage to race results, everything I build and fly ends up here.
            </Translate>
          </p>
        </div>

        <Sponsors />

        <section className={styles.block}>
          <Heading as="h2" className="section-title">
            <Translate id="home.latest.heading">Latest</Translate>
          </Heading>
          <div className={styles.latest}>
            {latest.docs.map(d => (
              <Link key={d.id} className={styles.latestCard} to={d.permalink}>
                <span className={styles.latestLabel}>
                  {[d.category, formatDate(d.date, lang)].filter(Boolean).join(' · ')}
                </span>
                <span className={styles.latestTitle}>{d.title}</span>
                {d.description && <span className={styles.latestText}>{d.description}</span>}
              </Link>
            ))}
          </div>
          <Link className={styles.more} to="/docs/">
            <Translate id="home.latest.allDocs">All docs →</Translate>
          </Link>
        </section>

        {latest.races.length > 0 && (
          <section className={styles.block}>
            <Heading as="h2" className="section-title">
              <Translate id="home.races.heading">Latest races</Translate>
            </Heading>
            <div className={styles.latest}>
              {latest.races.map(r => (
                <RaceCard key={r.slug} r={r} lang={lang} />
              ))}
            </div>
            <Link className={styles.more} to="/results/">
              <Translate id="home.races.all">All race results →</Translate>
            </Link>
          </section>
        )}

        <section className={styles.block}>
          <Heading as="h2" className="section-title">
            <Translate id="home.about.heading">About</Translate>
          </Heading>
          <div className={styles.about}>
            {about.map(({key, icon: Icon, title, text}) => (
              <div key={key} className={styles.tabBox}>
                <div className={styles.tab}>
                  <Icon className={styles.tabIcon} />
                  {title}
                </div>
                <div className={styles.tabPanel}>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.block}>
          <Heading as="h2" className="section-title">
            <Translate id="home.follow.heading">Follow</Translate>
          </Heading>
          <div className={`glass ${styles.followBox}`}>
            {follow.map(({icon: Icon, name, handle, href}) => {
              const inner = (
                <>
                  <span className={styles.avatar}>
                    <Icon />
                  </span>
                  <span className={styles.followName}>{name}</span>
                  <span className={styles.followHandle}>{handle}</span>
                </>
              );
              return href ? (
                <a key={name} className={styles.followCard} href={href} target="_blank" rel="noopener noreferrer">
                  {inner}
                </a>
              ) : (
                <div key={name} className={styles.followCard}>
                  {inner}
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </Layout>
  );
}
