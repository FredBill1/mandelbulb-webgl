import './style.css';
import { OrbitController } from './orbit-controller';
import { collectHardwareProfile, detectDefaultQuality } from './quality';
import { MandelbulbRenderer } from './renderer';
import { createDefaultViewerState } from './types';
import { ViewerControls } from './viewer-controls';

const canvas = getElement<HTMLCanvasElement>('viewer');
const interactionHint = getElement<HTMLElement>('interaction-hint');
const errorMessage = getElement<HTMLElement>('error-message');
const errorTitle = getElement<HTMLElement>('error-title');
const errorDetail = getElement<HTMLElement>('error-detail');

const state = createDefaultViewerState();
const detectedQuality = detectDefaultQuality(
  collectHardwareProfile(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1),
);
let qualitySettings = detectedQuality.settings;
let renderer: MandelbulbRenderer | null = null;
let animationFrame = 0;
let renderPending = false;
let resizePending = true;
let hasInteracted = false;

const requestRender = (): void => {
  renderPending = true;
  scheduleRenderPump();
};

const scheduleRenderPump = (): void => {
  if (animationFrame !== 0) return;
  animationFrame = requestAnimationFrame(renderPump);
};

const renderPump = (): void => {
  animationFrame = 0;
  const activeRenderer = renderer;
  if (!activeRenderer || !renderPending) return;

  if (!activeRenderer.canSubmitFrame()) {
    scheduleRenderPump();
    return;
  }

  if (resizePending) {
    const rect = canvas.getBoundingClientRect();
    activeRenderer.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    resizePending = false;
  }

  renderPending = false;
  activeRenderer.render(state);
};

const markInteracted = (): void => {
  if (!hasInteracted) {
    hasInteracted = true;
    interactionHint.classList.add('is-hidden');
  }
};

new ViewerControls(
  state,
  () => {
    markInteracted();
    requestRender();
  },
  {
    initialQualityTier: detectedQuality.tier,
    initialQuality: qualitySettings,
    automaticallySelected: true,
    onQualityChange: (quality) => {
      qualitySettings = { ...quality };
      renderer?.setQuality(qualitySettings);
      resizePending = true;
      markInteracted();
      requestRender();
    },
  },
);

const orbitController = new OrbitController(canvas, state, () => {
  markInteracted();
  requestRender();
});

const resizeRenderer = (): void => {
  resizePending = true;
  requestRender();
};

const showError = (title: string, detail: string): void => {
  errorTitle.textContent = title;
  errorDetail.textContent = detail;
  errorMessage.hidden = false;
};

const hideError = (): void => {
  errorMessage.hidden = true;
};

const initializeRenderer = (): void => {
  try {
    renderer?.dispose();
    renderer = new MandelbulbRenderer(canvas, qualitySettings);
    resizePending = true;
    hideError();
    requestRender();
    document.body.classList.add('is-ready');
  } catch (error) {
    renderer = null;
    const detail = error instanceof Error ? error.message : 'Unknown WebGL initialization error.';
    showError('Unable to start WebGL2', detail);
  }
};

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  if (animationFrame !== 0) cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  renderPending = true;
  resizePending = true;
  renderer = null;
  showError('Graphics context paused', 'Waiting for the browser to restore the renderer.');
});

canvas.addEventListener('webglcontextrestored', () => {
  initializeRenderer();
});

const resizeObserver = new ResizeObserver(resizeRenderer);
resizeObserver.observe(canvas);
window.addEventListener('resize', resizeRenderer, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) requestRender();
});

initializeRenderer();

window.addEventListener('beforeunload', () => {
  orbitController.destroy();
  resizeObserver.disconnect();
  renderer?.dispose();
});

function getElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Required element "#${id}" was not found.`);
  return element as T;
}
