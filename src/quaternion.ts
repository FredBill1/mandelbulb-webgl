export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export const IDENTITY_QUATERNION: Readonly<Quaternion> = {
  x: 0,
  y: 0,
  z: 0,
  w: 1,
};

export function quaternionFromAxisAngle(axis: Readonly<Vector3>, angle: number): Quaternion {
  const halfAngle = angle * 0.5;
  const scale = Math.sin(halfAngle);
  return {
    x: axis.x * scale,
    y: axis.y * scale,
    z: axis.z * scale,
    w: Math.cos(halfAngle),
  };
}

export function multiplyQuaternions(
  first: Readonly<Quaternion>,
  second: Readonly<Quaternion>,
): Quaternion {
  return {
    x:
      first.w * second.x +
      first.x * second.w +
      first.y * second.z -
      first.z * second.y,
    y:
      first.w * second.y -
      first.x * second.z +
      first.y * second.w +
      first.z * second.x,
    z:
      first.w * second.z +
      first.x * second.y -
      first.y * second.x +
      first.z * second.w,
    w:
      first.w * second.w -
      first.x * second.x -
      first.y * second.y -
      first.z * second.z,
  };
}

export function normalizeQuaternion(quaternion: Readonly<Quaternion>): Quaternion {
  const length = Math.hypot(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  if (length < Number.EPSILON) return { ...IDENTITY_QUATERNION };

  const inverseLength = 1 / length;
  return {
    x: quaternion.x * inverseLength,
    y: quaternion.y * inverseLength,
    z: quaternion.z * inverseLength,
    w: quaternion.w * inverseLength,
  };
}

export function rotateVector(
  quaternion: Readonly<Quaternion>,
  vector: Readonly<Vector3>,
): Vector3 {
  const tx = 2 * (quaternion.y * vector.z - quaternion.z * vector.y);
  const ty = 2 * (quaternion.z * vector.x - quaternion.x * vector.z);
  const tz = 2 * (quaternion.x * vector.y - quaternion.y * vector.x);

  return {
    x: vector.x + quaternion.w * tx + quaternion.y * tz - quaternion.z * ty,
    y: vector.y + quaternion.w * ty + quaternion.z * tx - quaternion.x * tz,
    z: vector.z + quaternion.w * tz + quaternion.x * ty - quaternion.y * tx,
  };
}

export function quaternionFromYawPitch(yaw: number, pitch: number): Quaternion {
  const yawRotation = quaternionFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
  const pitchRotation = quaternionFromAxisAngle({ x: 1, y: 0, z: 0 }, pitch);
  return normalizeQuaternion(multiplyQuaternions(yawRotation, pitchRotation));
}

export function applyLocalDragRotation(
  orientation: Readonly<Quaternion>,
  deltaX: number,
  deltaY: number,
  sensitivity: number,
): Quaternion {
  const pitch = -deltaY * sensitivity;
  const yaw = -deltaX * sensitivity;
  const angle = Math.hypot(pitch, yaw);
  if (angle < Number.EPSILON) return { ...orientation };

  const inverseAngle = 1 / angle;
  const localRotation = quaternionFromAxisAngle(
    { x: pitch * inverseAngle, y: yaw * inverseAngle, z: 0 },
    angle,
  );

  return normalizeQuaternion(multiplyQuaternions(orientation, localRotation));
}
