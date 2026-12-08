// Click an image in a docs figure to see it full size; click or Escape closes it.
import type {ClientModule} from '@docusaurus/types';

function close(): void {
  document.querySelector('.img-zoom')?.remove();
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.img-zoom')) {
      close();
      return;
    }
    const img = target?.closest<HTMLImageElement>('.proj-fig img');
    if (!img || img.closest('a')) return;
    const overlay = document.createElement('div');
    overlay.className = 'img-zoom';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', img.alt);
    const big = document.createElement('img');
    big.src = img.currentSrc || img.src;
    big.alt = img.alt;
    overlay.appendChild(big);
    document.body.appendChild(overlay);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
}

const clientModule: ClientModule = {
  onRouteDidUpdate() {
    close();
  },
};

export default clientModule;
