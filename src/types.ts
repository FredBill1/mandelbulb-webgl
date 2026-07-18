import { quaternionFromYawPitch, type Quaternion } from './quaternion';

export interface ViewerState {
  polarOffsetDeg: number;
  cameraOrientation: Quaternion;
  distance: number;
  power: number;
  iterations: number;
}

export const LIMITS = {
  polarOffsetDeg: { min: 0, max: 180 },
  distance: { min: 0.5, max: 8 },
  power: { min: 2, max: 16 },
  iterations: { min: 4, max: 20 },
} as const;

export function createDefaultViewerState(): ViewerState {
  return {
    polarOffsetDeg: 45,
    cameraOrientation: quaternionFromYawPitch(
      (129 * Math.PI) / 180,
      (-23 * Math.PI) / 180,
    ),
    distance: 4.2,
    power: 8,
    iterations: 12,
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
