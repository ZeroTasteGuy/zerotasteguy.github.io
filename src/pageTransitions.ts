// Page transitions for links inside the site (Docusaurus swaps pages without a
// reload, so the browser's own cross-page transition does not run).
// The old page is captured when navigation starts; the new page is shown with
// the wipe defined in src/css/custom.css once React has rendered it.
// Browsers without the View Transitions API, and visitors who ask for reduced
// motion, simply get the normal instant page change.
import type {ClientModule} from '@docusaurus/types';

type Doc = Document & {startViewTransition?: (cb: () => Promise<void>) => unknown};

let finish: (() => void) | null = null;

const done = () => {
  finish?.();
  finish = null;
};

const module: ClientModule = {
  onRouteUpdate({location, previousLocation}) {
    if (!previousLocation || previousLocation.pathname === location.pathname) return;
    const doc = document as Doc;
    if (!doc.startViewTransition) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    done();
    doc.startViewTransition(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
          // Never hold the page if something goes wrong.
          setTimeout(resolve, 1500);
        }),
    );
  },
  onRouteDidUpdate({location, previousLocation}) {
    if (previousLocation && previousLocation.pathname !== location.pathname) {
      // Let React paint the new page first.
      requestAnimationFrame(done);
    }
  },
};

export default module;
