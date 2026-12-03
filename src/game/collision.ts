import type { LaserDef, WallDef } from "./levels";

export function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;

  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-8) {
    return wx * wx + wz * wz;
  }

  let t = (wx * vx + wz * vz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const cx = ax + t * vx;
  const cz = az + t * vz;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

export function resolveCircleWalls(
  x: number,
  z: number,
  radius: number,
  walls: WallDef[],
  arenaHalfW: number,
  arenaHalfD: number
): { x: number; z: number } {
  let nx = Math.max(-arenaHalfW + radius, Math.min(arenaHalfW - radius, x));
  let nz = Math.max(-arenaHalfD + radius, Math.min(arenaHalfD - radius, z));

  for (const wall of walls) {
    const minX = wall.x - wall.w * 0.5;
    const maxX = wall.x + wall.w * 0.5;
    const minZ = wall.z - wall.d * 0.5;
    const maxZ = wall.z + wall.d * 0.5;

    const closestX = Math.max(minX, Math.min(maxX, nx));
    const closestZ = Math.max(minZ, Math.min(maxZ, nz));

    const dx = nx - closestX;
    const dz = nz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 1e-5) {
        const push = radius - dist;
        nx += (dx / dist) * push;
        nz += (dz / dist) * push;
      } else {
        // Center is inside AABB: push out toward nearest face
        const dLeft = Math.abs(nx - minX);
        const dRight = Math.abs(maxX - nx);
        const dTop = Math.abs(nz - minZ);
        const dBot = Math.abs(maxZ - nz);
        const minSide = Math.min(dLeft, dRight, dTop, dBot);
        if (minSide === dLeft) nx = minX - radius;
        else if (minSide === dRight) nx = maxX + radius;
        else if (minSide === dTop) nz = minZ - radius;
        else nz = maxZ + radius;
      }
    }
  }

  return { x: nx, z: nz };
}

export function computeLaserEndpoints(
  laser: LaserDef,
  timeSec: number
): { ax: number; az: number; bx: number; bz: number; cx: number; cz: number; angleRad: number } {
  const baseRad = (laser.angleDeg * Math.PI) / 180;
  const speed = laser.speed ?? 1.5;
  const phase = laser.phase ?? 0;

  let cx = laser.x;
  let cz = laser.z;
  let angleRad = baseRad;

  if (laser.mode === "rotate") {
    angleRad = baseRad + timeSec * speed + phase;
  } else if (laser.mode === "sweep") {
    const range = laser.sweepRange ?? 2.5;
    const offset = Math.sin(timeSec * speed + phase) * range;
    // Move perpendicular to beam direction
    cx += -Math.sin(baseRad) * offset;
    cz += Math.cos(baseRad) * offset;
  }

  const half = laser.length * 0.5;
  const dx = Math.cos(angleRad) * half;
  const dz = Math.sin(angleRad) * half;

  return {
    ax: cx - dx,
    az: cz - dz,
    bx: cx + dx,
    bz: cz + dz,
    cx,
    cz,
    angleRad,
  };
}

export function isPointInVisionCone(
  px: number,
  pz: number,
  droneX: number,
  droneZ: number,
  facingAngleRad: number,
  halfFovRad: number,
  range: number
): boolean {
  const dx = px - droneX;
  const dz = pz - droneZ;
  const distSq = dx * dx + dz * dz;
  if (distSq > range * range) return false;
  if (distSq < 0.04) return true;

  const angleToTarget = Math.atan2(dz, dx);
  let diff = angleToTarget - facingAngleRad;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  return Math.abs(diff) <= halfFovRad;
}

export function segmentIntersectsAABB(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  wall: WallDef
): boolean {
  const minX = wall.x - wall.w * 0.5;
  const maxX = wall.x + wall.w * 0.5;
  const minZ = wall.z - wall.d * 0.5;
  const maxZ = wall.z + wall.d * 0.5;

  const dx = bx - ax;
  const dz = bz - az;
  let tmin = 0;
  let tmax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (ax < minX || ax > maxX) return false;
  } else {
    let t1 = (minX - ax) / dx;
    let t2 = (maxX - ax) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (az < minZ || az > maxZ) return false;
  } else {
    let t1 = (minZ - az) / dz;
    let t2 = (maxZ - az) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return true;
}

export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  walls: WallDef[]
): boolean {
  for (const w of walls) {
    if (segmentIntersectsAABB(ax, az, bx, bz, w)) return false;
  }
  return true;
}
