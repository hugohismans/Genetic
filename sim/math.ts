export interface V3 {
  x: number;
  y: number;
  z: number;
}
export interface Quat extends V3 {
  w: number;
}

export const quat = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });
export const vec3 = (): V3 => ({ x: 0, y: 0, z: 0 });

/** v exprimé dans le repère de q (rotation inverse). */
export function toLocal(out: V3, q: Quat, x: number, y: number, z: number): V3 {
  const tx = 2 * (q.z * y - q.y * z);
  const ty = 2 * (q.x * z - q.z * x);
  const tz = 2 * (q.y * x - q.x * y);
  out.x = x + q.w * tx + (q.z * ty - q.y * tz);
  out.y = y + q.w * ty + (q.x * tz - q.z * tx);
  out.z = z + q.w * tz + (q.y * tx - q.x * ty);
  return out;
}

/** v, donné dans le repère de q, exprimé dans le monde. */
export function toWorld(out: V3, q: Quat, x: number, y: number, z: number): V3 {
  const tx = 2 * (q.y * z - q.z * y);
  const ty = 2 * (q.z * x - q.x * z);
  const tz = 2 * (q.x * y - q.y * x);
  out.x = x + q.w * tx + (q.y * tz - q.z * ty);
  out.y = y + q.w * ty + (q.z * tx - q.x * tz);
  out.z = z + q.w * tz + (q.x * ty - q.y * tx);
  return out;
}

/** Rotation de b vue depuis a, en vecteur axe × angle (composantes ≈ angles des moteurs). */
export function relativeRotation(out: V3, a: Quat, b: Quat): V3 {
  let w = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
  let x = a.w * b.x - a.x * b.w - a.y * b.z + a.z * b.y;
  let y = a.w * b.y + a.x * b.z - a.y * b.w - a.z * b.x;
  let z = a.w * b.z - a.x * b.y + a.y * b.x - a.z * b.w;
  if (w < 0) {
    w = -w;
    x = -x;
    y = -y;
    z = -z;
  }
  const s = Math.sqrt(x * x + y * y + z * z);
  const k = s < 1e-6 ? 2 : (2 * Math.atan2(s, w)) / s;
  out.x = x * k;
  out.y = y * k;
  out.z = z * k;
  return out;
}
