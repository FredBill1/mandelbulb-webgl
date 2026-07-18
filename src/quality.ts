export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';
export type QualityPreset = QualityTier | 'custom';
export type AaSamples = 1 | 2 | 4;
export type GpuStatus = 'hardware' | 'software' | 'unavailable' | 'unknown';

export interface QualitySettings {
  resolutionScale: number;
  aaSamples: AaSamples;
  raySteps: number;
  shadowSteps: number;
  aoSamples: number;
}

export interface HardwareProfile {
  deviceMemoryGb?: number;
  hardwareConcurrency: number;
  nativePixelCount: number;
  isMobileLike: boolean;
  gpuStatus: GpuStatus;
  gpuRenderer?: string;
}

export interface QualityDetectionResult {
  tier: QualityTier;
  settings: QualitySettings;
  score: number;
  profile: HardwareProfile;
}

export const QUALITY_PRESETS: Readonly<Record<QualityTier, Readonly<QualitySettings>>> = {
  low: {
    resolutionScale: 0.55,
    aaSamples: 1,
    raySteps: 96,
    shadowSteps: 16,
    aoSamples: 2,
  },
  medium: {
    resolutionScale: 0.75,
    aaSamples: 1,
    raySteps: 128,
    shadowSteps: 24,
    aoSamples: 3,
  },
  high: {
    resolutionScale: 1,
    aaSamples: 2,
    raySteps: 144,
    shadowSteps: 40,
    aoSamples: 4,
  },
  ultra: {
    resolutionScale: 1,
    aaSamples: 4,
    raySteps: 160,
    shadowSteps: 48,
    aoSamples: 5,
  },
};

interface NavigatorWithDeviceMemory extends Navigator {
  readonly deviceMemory?: number;
}

interface DebugRendererInfoExtension {
  readonly UNMASKED_RENDERER_WEBGL: number;
}

export function cloneQualitySettings(settings: Readonly<QualitySettings>): QualitySettings {
  return { ...settings };
}

export function collectHardwareProfile(
  viewportWidth: number,
  viewportHeight: number,
  devicePixelRatio: number,
): HardwareProfile {
  const navigatorWithMemory = navigator as NavigatorWithDeviceMemory;
  const nativePixelRatio = Math.min(Math.max(devicePixelRatio || 1, 1), 2);
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const isMobileLike =
    isCoarsePointer ||
    (navigator.maxTouchPoints > 0 && Math.min(viewportWidth, viewportHeight) < 900);
  const gpu = detectGpu();

  return {
    deviceMemoryGb: navigatorWithMemory.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency || 0,
    nativePixelCount:
      Math.max(1, viewportWidth) *
      Math.max(1, viewportHeight) *
      nativePixelRatio *
      nativePixelRatio,
    isMobileLike,
    gpuStatus: gpu.status,
    gpuRenderer: gpu.renderer,
  };
}

export function detectDefaultQuality(profile: HardwareProfile): QualityDetectionResult {
  let score = 0;

  if (profile.deviceMemoryGb !== undefined) {
    if (profile.deviceMemoryGb >= 8) score += 2;
    else if (profile.deviceMemoryGb >= 4) score += 1;
    else if (profile.deviceMemoryGb <= 2) score -= 2;
  }

  if (profile.hardwareConcurrency >= 12) score += 2;
  else if (profile.hardwareConcurrency >= 8) score += 1;
  else if (profile.hardwareConcurrency > 0 && profile.hardwareConcurrency <= 4) score -= 1;

  if (profile.nativePixelCount > 5_000_000) score -= 2;
  else if (profile.nativePixelCount > 3_000_000) score -= 1;
  else if (profile.nativePixelCount < 1_500_000) score += 1;

  if (profile.isMobileLike) score -= 4;

  if (profile.gpuStatus === 'hardware') score += 1;
  else if (profile.gpuStatus === 'software') score -= 5;
  else if (profile.gpuStatus === 'unavailable') score -= 8;

  let tier: QualityTier;
  if (score <= -2) tier = 'low';
  else if (score <= 1) tier = 'medium';
  else if (score <= 4) tier = 'high';
  else tier = 'ultra';

  return {
    tier,
    settings: cloneQualitySettings(QUALITY_PRESETS[tier]),
    score,
    profile,
  };
}

function detectGpu(): { status: GpuStatus; renderer?: string } {
  const preferredContext = createProbeContext(true);
  const fallbackContext = preferredContext ? null : createProbeContext(false);
  const context = preferredContext ?? fallbackContext;

  if (!context) return { status: 'unavailable' };

  const extension = context.getExtension(
    'WEBGL_debug_renderer_info',
  ) as DebugRendererInfoExtension | null;
  const renderer = extension
    ? String(context.getParameter(extension.UNMASKED_RENDERER_WEBGL))
    : undefined;
  const isSoftwareRenderer = renderer
    ? /swiftshader|llvmpipe|lavapipe|software|basic render/i.test(renderer)
    : false;
  const status: GpuStatus =
    isSoftwareRenderer || fallbackContext ? 'software' : preferredContext ? 'hardware' : 'unknown';

  context.getExtension('WEBGL_lose_context')?.loseContext();
  return renderer ? { status, renderer } : { status };
}

function createProbeContext(failIfMajorPerformanceCaveat: boolean): WebGL2RenderingContext | null {
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  return probe.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat,
  });
}
