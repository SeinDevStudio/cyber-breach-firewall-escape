import { describe, expect, it } from "vitest";
import {
  computeLaserEndpoints,
  hasLineOfSight,
  isPointInVisionCone,
  pointToSegmentDistSq,
  resolveCircleWalls,
} from "./collision";
import { SECTORS } from "./levels";

describe("game collision math", () => {
  it("computes exact distance squared from point to laser segment", () => {
    expect(pointToSegmentDistSq(0, 1, -3, 0, 3, 0)).toBeCloseTo(1);
    expect(pointToSegmentDistSq(5, 0, -3, 0, 3, 0)).toBeCloseTo(4);
  });

  it("pushes player circle smoothly out of server walls and clamps arena", () => {
    const walls = [{ x: 0, z: 0, w: 2, d: 2 }];
    const pushed = resolveCircleWalls(0.9, 0, 0.45, walls, 10, 10);
    expect(pushed.x).toBeGreaterThanOrEqual(1.44);

    const clamped = resolveCircleWalls(25, -25, 0.45, [], 10, 9);
    expect(clamped.x).toBeCloseTo(9.55);
    expect(clamped.z).toBeCloseTo(-8.55);
  });

  it("detects player inside IDS drone vision cone and respects wall occlusion", () => {
    const fov = (30 * Math.PI) / 180;
    expect(isPointInVisionCone(3, 0.2, 0, 0, 0, fov, 5)).toBe(true);
    expect(isPointInVisionCone(6, 0, 0, 0, 0, fov, 5)).toBe(false);
    expect(isPointInVisionCone(-2, 0, 0, 0, 0, fov, 5)).toBe(false);

    const walls = [{ x: 1.5, z: 0, w: 0.8, d: 3.0 }];
    expect(hasLineOfSight(0, 0, 3, 0, walls)).toBe(false);
    expect(hasLineOfSight(0, 0, 0, 3, walls)).toBe(true);
  });

  it("rotates laser endpoints over time", () => {
    const res = computeLaserEndpoints(
      { mode: "rotate", x: 0, z: 0, length: 4, angleDeg: 0, speed: Math.PI / 2 },
      1.0
    );
    expect(res.ax).toBeCloseTo(0, 4);
    expect(res.az).toBeCloseTo(-2, 4);
    expect(res.bx).toBeCloseTo(0, 4);
    expect(res.bz).toBeCloseTo(2, 4);
  });
});

describe("sector layout & safety audit (Sectors 1-5)", () => {
  it("ensures spawn, nodes, and extraction gate never overlap walls or initial lasers", () => {
    const radius = 0.42;
    for (const sector of SECTORS) {
      const checkPoints: Array<[number, number]> = [
        sector.spawn,
        sector.gate,
        ...sector.nodes,
      ];

      for (const [px, pz] of checkPoints) {
        const resolved = resolveCircleWalls(
          px,
          pz,
          radius,
          sector.walls,
          sector.arenaHalfW,
          sector.arenaHalfD
        );
        expect(resolved.x).toBeCloseTo(px, 3);
        expect(resolved.z).toBeCloseTo(pz, 3);
      }

      // Ensure player spawn is safe from all lasers at t=0
      for (const l of sector.lasers) {
        const ep = computeLaserEndpoints(l, 0);
        const distSq = pointToSegmentDistSq(
          sector.spawn[0],
          sector.spawn[1],
          ep.ax,
          ep.az,
          ep.bx,
          ep.bz
        );
        expect(distSq).toBeGreaterThan((radius * 1.5) ** 2);
      }
    }
  });
});
