// Sponsors shown in the scrolling logo strip on the homepage.
// Logos live in static/img/sponsors/. Each logo is shown in its own colours in
// light mode. For dark mode, either give a separate `logoDark` file or set
// `invertInDark` for black-only logos (they then show white).
export type Sponsor = {
  name: string;
  url?: string;
  logo?: string;
  logoDark?: string;
  invertInDark?: boolean;
  /** Logo size in px at the strip's 72 px height (keeps the layout still while logos load). */
  width?: number;
  height?: number;
};

export const sponsors: Sponsor[] = [
  {name: 'Tattu', url: 'https://gensace.de/', logo: '/img/sponsors/tattu.svg', invertInDark: true, width: 225, height: 72},
  {name: 'Gemfan', url: 'https://www.gemfanhobby.com/', logo: '/img/sponsors/gemfan.svg', logoDark: '/img/sponsors/gemfan-dark.svg', width: 329, height: 72},
  {name: 'T-Hobby', url: 'https://www.t-hobby.com/', logo: '/img/sponsors/t-hobby.svg', invertInDark: true, width: 505, height: 72},
  {name: 'Superbrezn', url: 'https://www.instagram.com/superbrezn/', logo: '/img/sponsors/superbrezn.svg', width: 95, height: 72},
  {name: 'Sticky Fingers', logo: '/img/sponsors/sticky-fingers.svg', width: 293, height: 72},
  {name: 'Rotormaniacs', url: 'https://www.instagram.com/rotormaniacs/', logo: '/img/sponsors/rotormaniacs.webp', width: 185, height: 72},
];
