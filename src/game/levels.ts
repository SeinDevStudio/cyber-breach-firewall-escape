export interface WallDef {
  x: number;
  z: number;
  w: number;
  d: number;
  h?: number;
}

export interface LaserDef {
  mode: "static" | "sweep" | "rotate";
  x: number;
  z: number;
  length: number;
  angleDeg: number;
  /** For sweep mode: amplitude in meters perpendicular to beam */
  sweepRange?: number;
  /** Speed in rad/s */
  speed?: number;
  phase?: number;
}

export interface DroneDef {
  waypoints: Array<[number, number]>;
  speed: number;
  coneRange: number;
  coneHalfAngleDeg: number;
}

export interface SectorDef {
  id: number;
  code: string;
  name: string;
  arenaHalfW: number;
  arenaHalfD: number;
  spawn: [number, number];
  gate: [number, number];
  nodes: Array<[number, number]>;
  walls: WallDef[];
  lasers: LaserDef[];
  drones: DroneDef[];
  timeLimitSec: number | null;
}

export const SECTORS: SectorDef[] = [
  {
    id: 1,
    code: "SECTOR 01",
    name: "Perimeter",
    arenaHalfW: 10,
    arenaHalfD: 9,
    spawn: [-7.5, 6.5],
    gate: [7.5, -6.5],
    nodes: [[0, -1.5]],
    walls: [
      { x: -3.5, z: 2.0, w: 1.4, d: 6.0, h: 2.4 },
      { x: 3.5, z: -2.0, w: 1.4, d: 6.0, h: 2.4 },
    ],
    lasers: [
      { mode: "static", x: -3.5, z: -4.5, length: 5.5, angleDeg: 0 },
      { mode: "sweep", x: 0, z: 2.5, length: 5.2, angleDeg: 90, sweepRange: 2.8, speed: 1.6, phase: 0 },
    ],
    drones: [],
    timeLimitSec: null,
  },
  {
    id: 2,
    code: "SECTOR 02",
    name: "Relay Corridor",
    arenaHalfW: 11,
    arenaHalfD: 9.5,
    spawn: [-8.5, 7.0],
    gate: [8.5, -7.0],
    nodes: [
      [-1.5, -5.5],
      [2.5, 4.5],
    ],
    walls: [
      { x: -4.5, z: 0.5, w: 1.4, d: 9.0, h: 2.6 },
      { x: 0.5, z: -1.0, w: 1.4, d: 8.5, h: 2.6 },
      { x: 5.2, z: 1.5, w: 1.4, d: 8.5, h: 2.6 },
    ],
    lasers: [
      { mode: "sweep", x: -2.0, z: 0.5, length: 3.4, angleDeg: 0, sweepRange: 3.2, speed: 2.1, phase: 0 },
      { mode: "sweep", x: 2.8, z: -1.0, length: 3.4, angleDeg: 0, sweepRange: 3.2, speed: 2.1, phase: 3.14 },
      { mode: "static", x: 6.8, z: -4.5, length: 3.8, angleDeg: 0 },
    ],
    drones: [],
    timeLimitSec: null,
  },
  {
    id: 3,
    code: "SECTOR 03",
    name: "IDS Patrol",
    arenaHalfW: 11.5,
    arenaHalfD: 10,
    spawn: [-9.0, 7.5],
    gate: [9.0, -7.5],
    nodes: [
      [-5.5, -5.5],
      [4.5, 4.0],
    ],
    walls: [
      { x: -2.0, z: 3.5, w: 4.5, d: 1.4, h: 2.6 },
      { x: 2.5, z: -3.5, w: 4.5, d: 1.4, h: 2.6 },
      { x: 0.0, z: 0.0, w: 2.2, d: 2.2, h: 3.0 },
    ],
    lasers: [
      { mode: "rotate", x: 0, z: 0, length: 5.6, angleDeg: 0, speed: 1.15, phase: 0 },
      { mode: "sweep", x: -6.5, z: 0.5, length: 4.2, angleDeg: 0, sweepRange: 2.5, speed: 1.9, phase: 1.2 },
    ],
    drones: [
      {
        waypoints: [
          [6.5, 6.5],
          [6.5, -5.5],
          [-4.5, -5.5],
          [6.5, -5.5],
        ],
        speed: 3.2,
        coneRange: 5.2,
        coneHalfAngleDeg: 28,
      },
    ],
    timeLimitSec: null,
  },
  {
    id: 4,
    code: "SECTOR 04",
    name: "DMZ Crossfire",
    arenaHalfW: 12,
    arenaHalfD: 10.5,
    spawn: [-9.5, 8.0],
    gate: [9.5, -8.0],
    nodes: [
      [-6.5, -6.5],
      [0.0, 0.5],
      [6.5, 6.5],
    ],
    walls: [
      { x: -4.5, z: 4.0, w: 1.5, d: 5.5, h: 2.8 },
      { x: -4.5, z: -4.0, w: 1.5, d: 4.5, h: 2.8 },
      { x: 4.5, z: 4.0, w: 1.5, d: 4.5, h: 2.8 },
      { x: 4.5, z: -4.0, w: 1.5, d: 5.5, h: 2.8 },
    ],
    lasers: [
      { mode: "rotate", x: 0, z: 4.5, length: 4.6, angleDeg: 0, speed: 1.45, phase: 0 },
      { mode: "rotate", x: 0, z: -4.5, length: 4.6, angleDeg: 90, speed: -1.45, phase: 0 },
      { mode: "sweep", x: -7.5, z: 0.0, length: 4.0, angleDeg: 0, sweepRange: 3.2, speed: 2.2, phase: 0 },
    ],
    drones: [
      {
        waypoints: [
          [-1.8, 7.5],
          [-1.8, -7.5],
        ],
        speed: 3.5,
        coneRange: 5.0,
        coneHalfAngleDeg: 26,
      },
      {
        waypoints: [
          [7.5, -2.5],
          [7.5, 7.5],
        ],
        speed: 3.5,
        coneRange: 5.0,
        coneHalfAngleDeg: 26,
      },
    ],
    timeLimitSec: null,
  },
  {
    id: 5,
    code: "SECTOR 05",
    name: "Core Vault",
    arenaHalfW: 12.5,
    arenaHalfD: 11,
    spawn: [-10.0, 8.5],
    gate: [10.0, -8.5],
    nodes: [
      [-6.5, -7.0],
      [0.0, -3.2],
      [6.5, 6.5],
    ],
    walls: [
      { x: -5.5, z: 3.5, w: 1.6, d: 6.0, h: 3.0 },
      { x: -1.5, z: -5.5, w: 5.5, d: 1.6, h: 3.0 },
      { x: 1.5, z: 4.5, w: 5.5, d: 1.6, h: 3.0 },
      { x: 5.5, z: -3.5, w: 1.6, d: 6.0, h: 3.0 },
    ],
    lasers: [
      { mode: "rotate", x: 0, z: 0, length: 4.8, angleDeg: 0, speed: 1.05, phase: 0 },
      { mode: "sweep", x: -8.0, z: -2.0, length: 4.0, angleDeg: 0, sweepRange: 3.2, speed: 2.0, phase: 0.5 },
      { mode: "sweep", x: 8.0, z: 2.0, length: 4.0, angleDeg: 0, sweepRange: 3.2, speed: 2.0, phase: 2.1 },
    ],
    drones: [
      {
        waypoints: [
          [-2.5, 8.0],
          [7.5, 8.0],
          [7.5, 0.5],
          [-2.5, 8.0],
        ],
        speed: 3.1,
        coneRange: 4.5,
        coneHalfAngleDeg: 25,
      },
      {
        waypoints: [
          [2.5, -8.0],
          [-7.5, -8.0],
          [-7.5, -0.5],
          [2.5, -8.0],
        ],
        speed: 3.1,
        coneRange: 4.5,
        coneHalfAngleDeg: 25,
      },
    ],
    timeLimitSec: 65,
  },
];
