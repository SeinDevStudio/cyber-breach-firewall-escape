import * as THREE from "three";
import { SECTORS, type DroneDef, type LaserDef, type SectorDef } from "./levels";
import {
  computeLaserEndpoints,
  hasLineOfSight,
  isPointInVisionCone,
  pointToSegmentDistSq,
  resolveCircleWalls,
} from "./collision";
import { SynthAudio } from "./audio";

export type GameMode =
  | "title"
  | "playing"
  | "dying"
  | "paused"
  | "sector_clear"
  | "caught"
  | "victory";

export interface HudSnapshot {
  mode: GameMode;
  sectorIndex: number;
  sectorCode: string;
  sectorName: string;
  nodesBreached: number;
  nodesTotal: number;
  elapsedSec: number;
  countdownSec: number | null;
  dashCharge: number; // 0..1
  breachProgress: number; // 0..1 (0 when not breaching)
  gateOpen: boolean;
  reason?: string;
}

interface NodeEntity {
  x: number;
  z: number;
  mesh: THREE.Mesh;
  ring: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  breached: boolean;
  progress: number;
}

interface LaserEntity {
  def: LaserDef;
  beam: THREE.Mesh;
}

interface DroneEntity {
  def: DroneDef;
  group: THREE.Group;
  x: number;
  z: number;
  wpIndex: number;
  angleRad: number;
}

const PLAYER_RADIUS = 0.42;
const PLAYER_SPEED = 5.8;
const DASH_SPEED = 14.5;
const DASH_DURATION = 0.18;
const DASH_COOLDOWN = 1.6;
const BREACH_DURATION = 1.1;

export class CyberBreachEngine {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private timer: THREE.Timer;
  private levelGroup: THREE.Group;
  private playerGroup: THREE.Group;
  private playerRig: {
    body: THREE.Group;
    leftArm: THREE.Mesh;
    rightArm: THREE.Mesh;
    leftLeg: THREE.Mesh;
    rightLeg: THREE.Mesh;
  };
  private playerMat: THREE.MeshStandardMaterial;
  private playerFacing = 0;
  private isMoving = false;
  private isHacking = false;
  private camYaw = Math.PI;
  private isDraggingCam = false;
  private activeCamPointerId: number | null = null;
  private lastPointerX = 0;
  private manualCamCooldown = 0;
  private gateMesh!: THREE.Mesh;
  private gateMat!: THREE.MeshStandardMaterial;

  private audio = new SynthAudio();
  private mode: GameMode = "title";
  private sectorIndex = 0;
  private sector: SectorDef = SECTORS[0];

  private playerX = 0;
  private playerZ = 0;
  private dashTimer = 0;
  private dashCooldownTimer = 0;
  private dashDirX = 0;
  private dashDirZ = -1;

  private elapsedTotalSec = 0;
  private sectorTimeSec = 0;
  private countdownSec: number | null = null;
  private lastTickSound = 0;

  private nodes: NodeEntity[] = [];
  private lasers: LaserEntity[] = [];
  private drones: DroneEntity[] = [];
  private debris: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
  }> = [];
  private dyingTimer = 0;
  private caughtReason = "";

  private keys = new Set<string>();
  private touchMove = { x: 0, z: 0 };
  private onHudUpdate: (snap: HudSnapshot) => void;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.onHudUpdate = onHudUpdate;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0e14);
    this.scene.fog = new THREE.FogExp2(0x0b0e14, 0.028);

    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 120);
    this.camera.position.set(0, 14, 13);

    this.timer = new THREE.Timer();
    this.timer.connect(document);

    // Tactical Ambient & Key Light
    this.scene.add(new THREE.AmbientLight(0x94a3b8, 0.55));
    const dirLight = new THREE.DirectionalLight(0xe2e8f0, 1.4);
    dirLight.position.set(10, 18, 12);
    this.scene.add(dirLight);

    this.levelGroup = new THREE.Group();
    this.scene.add(this.levelGroup);

    // Player Mesh (Articulated Low-Poly Cyber Stealth Agent)
    this.playerGroup = new THREE.Group();
    this.playerMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.6,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.35,
      metalness: 0.55,
      emissive: 0x1e293b,
      emissiveIntensity: 0.35,
    });
    const playerGlow = new THREE.PointLight(0x38bdf8, 1.4, 4.0);
    playerGlow.position.set(0, 1.1, 0);
    this.playerGroup.add(playerGlow);
    const bodyGroup = new THREE.Group();

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.24), armorMat);
    torso.position.y = 0.66;
    bodyGroup.add(torso);

    const coreStrip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.26), this.playerMat);
    coreStrip.position.y = 0.68;
    bodyGroup.add(coreStrip);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), armorMat);
    head.position.y = 1.08;
    bodyGroup.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.06), this.playerMat);
    visor.position.set(0, 1.09, 0.14);
    bodyGroup.add(visor);

    const makeLimb = (w: number, h: number, d: number, x: number, y: number) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      geo.translate(0, -h * 0.5, 0);
      const m = new THREE.Mesh(geo, armorMat);
      m.position.set(x, y, 0);
      bodyGroup.add(m);
      return m;
    };

    const leftArm = makeLimb(0.13, 0.40, 0.13, -0.29, 0.86);
    const rightArm = makeLimb(0.13, 0.40, 0.13, 0.29, 0.86);
    const leftLeg = makeLimb(0.16, 0.42, 0.16, -0.11, 0.42);
    const rightLeg = makeLimb(0.16, 0.42, 0.16, 0.11, 0.42);

    this.playerRig = { body: bodyGroup, leftArm, rightArm, leftLeg, rightLeg };
    this.playerGroup.add(bodyGroup);

    const baseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.44, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.04;
    this.playerGroup.add(baseRing);
    this.scene.add(this.playerGroup);

    this.loadSector(0);
    this.bindEvents();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  private bindEvents() {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);
    document.addEventListener("fullscreenchange", handleResize);

    const TRACKED_KEYS = new Set([
      "KeyW", "KeyA", "KeyS", "KeyD",
      "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
      "KeyQ", "KeyE",
    ]);

    window.addEventListener("keydown", (e) => {
      const code = e.code;
      if (TRACKED_KEYS.has(code)) {
        if (code.startsWith("Arrow")) e.preventDefault();
        this.keys.add(code);
      }
      if ((code === "ShiftLeft" || code === "ShiftRight") && this.mode === "playing") {
        this.triggerDash();
      }
      if (code === "Escape" && (this.mode === "playing" || this.mode === "paused")) {
        this.togglePause();
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });
    const clearInputs = () => {
      this.keys.clear();
      this.touchMove = { x: 0, z: 0 };
      this.isDraggingCam = false;
      this.activeCamPointerId = null;
    };
    window.addEventListener("blur", clearInputs);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearInputs();
    });

    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", (e) => {
      if (this.mode !== "playing") return;
      this.isDraggingCam = true;
      this.activeCamPointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.manualCamCooldown = 2.5;
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture is unsupported
      }
    });
    window.addEventListener("pointermove", (e) => {
      if (!this.isDraggingCam || this.mode !== "playing") return;
      if (this.activeCamPointerId !== null && e.pointerId !== this.activeCamPointerId) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.camYaw -= dx * 0.0075;
      this.manualCamCooldown = 2.5;
    });
    const endCamDrag = (e: PointerEvent) => {
      if (this.activeCamPointerId !== null && e.pointerId !== this.activeCamPointerId) return;
      this.isDraggingCam = false;
      this.activeCamPointerId = null;
    };
    window.addEventListener("pointerup", endCamDrag);
    window.addEventListener("pointercancel", endCamDrag);
  }

  setTouchVector(x: number, z: number) {
    this.touchMove.x = x;
    this.touchMove.z = z;
  }

  toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    if (!next && this.mode === "playing") {
      this.audio.startBgm();
    }
    return next;
  }

  triggerDash() {
    if (this.mode !== "playing" || this.dashCooldownTimer > 0 || this.dashTimer > 0) return;
    const mv = this.getMoveInput();
    if (mv.x !== 0 || mv.z !== 0) {
      this.dashDirX = mv.x;
      this.dashDirZ = mv.z;
    }
    this.dashTimer = DASH_DURATION;
    this.dashCooldownTimer = DASH_COOLDOWN;
    this.audio.playDash();
    this.emitHud(true);
  }

  startNewRun() {
    this.elapsedTotalSec = 0;
    this.loadSector(0);
    this.mode = "playing";
    this.audio.startBgm();
    this.emitHud(true);
  }

  retrySector() {
    this.loadSector(this.sectorIndex);
    this.mode = "playing";
    this.audio.startBgm();
    this.emitHud(true);
  }

  nextSector() {
    if (this.sectorIndex + 1 < SECTORS.length) {
      this.loadSector(this.sectorIndex + 1);
      this.mode = "playing";
      this.audio.startBgm();
      this.emitHud(true);
    }
  }

  returnToTitle() {
    this.loadSector(0);
    this.mode = "title";
    this.audio.stopBgm();
    this.emitHud(true);
  }

  togglePause() {
    if (this.mode === "playing") {
      this.mode = "paused";
      this.audio.stopBgm();
      this.emitHud(true);
    } else if (this.mode === "paused") {
      this.mode = "playing";
      this.audio.startBgm();
      this.emitHud(true);
    }
  }

  private clearLevelGroup() {
    while (this.levelGroup.children.length > 0) {
      const child = this.levelGroup.children[0];
      this.levelGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    }
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
      d.mesh.geometry.dispose();
      (d.mesh.material as THREE.Material).dispose();
    }
    this.debris = [];
    this.nodes = [];
    this.lasers = [];
    this.drones = [];
  }

  private loadSector(index: number) {
    this.clearLevelGroup();
    this.keys.clear();
    this.touchMove = { x: 0, z: 0 };
    this.isDraggingCam = false;
    this.sectorIndex = index;
    this.sector = SECTORS[index];
    this.sectorTimeSec = 0;
    this.countdownSec = this.sector.timeLimitSec;
    this.dashTimer = 0;
    this.dashCooldownTimer = 0;

    this.playerX = this.sector.spawn[0];
    this.playerZ = this.sector.spawn[1];
    this.camYaw = Math.PI * 0.78;
    this.playerFacing = this.camYaw;
    this.dashDirX = Math.sin(this.camYaw);
    this.dashDirZ = Math.cos(this.camYaw);
    this.isHacking = false;
    this.isMoving = false;
    this.playerGroup.visible = true;
    this.playerGroup.position.set(this.playerX, 0, this.playerZ);

    const w = this.sector.arenaHalfW * 2;
    const d = this.sector.arenaHalfD * 2;

    // Matte Slate Floor + Subtle Architectural Grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ color: 0x131822, roughness: 0.85, metalness: 0.2 })
    );
    floor.rotation.x = -Math.PI / 2;
    this.levelGroup.add(floor);

    const grid = new THREE.GridHelper(Math.max(w, d), 24, 0x1e293b, 0x1a2232);
    grid.position.y = 0.01;
    this.levelGroup.add(grid);

    // Enclosed Indoor Vault Perimeter Walls + Overhead Rafters
    const borderMat = new THREE.MeshStandardMaterial({ color: 0x182030, roughness: 0.65, metalness: 0.4 });
    const borderTrimMat = new THREE.MeshBasicMaterial({ color: 0x334155 });
    const wallH = 3.2;
    const borders: Array<[number, number, number, number]> = [
      [0, -this.sector.arenaHalfD - 0.3, w + 1.2, 0.6],
      [0, this.sector.arenaHalfD + 0.3, w + 1.2, 0.6],
      [-this.sector.arenaHalfW - 0.3, 0, 0.6, d],
      [this.sector.arenaHalfW + 0.3, 0, 0.6, d],
    ];
    for (const [bx, bz, bw, bd] of borders) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, wallH, bd), borderMat);
      b.position.set(bx, wallH * 0.5, bz);
      this.levelGroup.add(b);
      const bTrim = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.04, 0.08, bd + 0.04), borderTrimMat);
      bTrim.position.set(bx, wallH - 0.15, bz);
      this.levelGroup.add(bTrim);
    }

    // Overhead ceiling beams to frame the enclosed room without blocking top-down camera
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x111722, roughness: 0.8 });
    for (let bz = -this.sector.arenaHalfD + 3; bz <= this.sector.arenaHalfD - 3; bz += 6) {
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.25, 0.35), beamMat);
      rafter.position.set(0, wallH + 0.12, bz);
      this.levelGroup.add(rafter);
    }

    // Server Rack Walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x182030, roughness: 0.55, metalness: 0.5 });
    const trimMat = new THREE.MeshBasicMaterial({ color: 0x334155 });
    for (const wall of this.sector.walls) {
      const h = wall.h ?? 2.4;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(wall.w, h, wall.d), wallMat);
      mesh.position.set(wall.x, h * 0.5, wall.z);
      this.levelGroup.add(mesh);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(wall.w + 0.04, 0.06, wall.d + 0.04), trimMat);
      trim.position.set(wall.x, h - 0.1, wall.z);
      this.levelGroup.add(trim);
    }

    // Data Nodes
    for (const [nx, nz] of this.sector.nodes) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: 1.1,
        roughness: 0.25,
      });
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), mat);
      mesh.position.set(nx, 0.85, nz);
      this.levelGroup.add(mesh);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.15, 1.24, 32),
        new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(nx, 0.03, nz);
      this.levelGroup.add(ring);

      this.nodes.push({ x: nx, z: nz, mesh, ring, mat, breached: false, progress: 0 });
    }

    // Extraction Gate
    this.gateMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    this.gateMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.14, 24), this.gateMat);
    this.gateMesh.position.set(this.sector.gate[0], 0.07, this.sector.gate[1]);
    this.levelGroup.add(this.gateMesh);

    // Firewall Lasers
    const laserMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    for (const ldef of this.sector.lasers) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, ldef.length, 8), laserMat);
      beam.rotation.z = Math.PI / 2;
      beam.position.set(ldef.x, 0.6, ldef.z);
      this.levelGroup.add(beam);
      this.lasers.push({ def: ldef, beam });
    }

    // IDS Patrol Drones
    const droneMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.7 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    for (const ddef of this.sector.drones) {
      const group = new THREE.Group();
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 0.7), droneMat);
      chassis.position.y = 0.85;
      group.add(chassis);

      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.12), eyeMat);
      eye.position.set(0.35, 0.85, 0);
      group.add(eye);

      // Vision Cone on floor (+X forward in local space)
      const halfRad = (ddef.coneHalfAngleDeg * Math.PI) / 180;
      const coneShape = new THREE.Shape();
      coneShape.moveTo(0, 0);
      const segs = 14;
      for (let i = 0; i <= segs; i++) {
        const a = -halfRad + (i / segs) * halfRad * 2;
        coneShape.lineTo(Math.cos(a) * ddef.coneRange, Math.sin(a) * ddef.coneRange);
      }
      coneShape.closePath();
      const coneGeo = new THREE.ShapeGeometry(coneShape);
      const coneMesh = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({
          color: 0xf43f5e,
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
        })
      );
      coneMesh.rotation.x = Math.PI / 2;
      coneMesh.position.y = 0.03;
      group.add(coneMesh);

      const [sx, sz] = ddef.waypoints[0];
      group.position.set(sx, 0, sz);
      this.levelGroup.add(group);
      this.drones.push({ def: ddef, group, x: sx, z: sz, wpIndex: 1 % ddef.waypoints.length, angleRad: 0 });
    }
  }

  private getMoveInput(): { x: number; z: number } {
    let forward = 0;
    let strafe = 0;
    forward -= this.touchMove.z;
    strafe += this.touchMove.x;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) forward += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) forward -= 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) strafe -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) strafe += 1;

    const len = Math.hypot(forward, strafe);
    if (len <= 1e-4) return { x: 0, z: 0 };

    const nf = forward / len;
    const ns = strafe / len;
    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    // Forward = (sinY, cosY), Right = Forward x Up = (-cosY, sinY)
    return {
      x: sinY * nf - cosY * ns,
      z: cosY * nf + sinY * ns,
    };
  }

  private tick() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);

    if (this.mode === "title") {
      this.sectorTimeSec += dt;
      const angle = this.sectorTimeSec * 0.22;
      this.camera.position.set(Math.sin(angle) * 14, 11.5, Math.cos(angle) * 14);
      this.camera.lookAt(0, 0.5, 0);
      this.updateEntitiesVisual(dt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.mode === "dying") {
      this.dyingTimer -= dt;
      for (const d of this.debris) {
        d.vy -= 18 * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y = Math.max(0.08, d.mesh.position.y + d.vy * dt);
        d.mesh.position.z += d.vz * dt;
        d.mesh.rotation.x += d.rx * dt;
        d.mesh.rotation.y += d.ry * dt;
        if (d.mesh.position.y <= 0.08 && d.vy < 0) {
          d.vy *= -0.35;
          d.vx *= 0.7;
          d.vz *= 0.7;
        }
      }
      // Subtle impact camera shake
      const shake = Math.max(0, this.dyingTimer) * 0.14;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
      this.camera.lookAt(this.playerX, 0.7, this.playerZ);

      if (this.dyingTimer <= 0) {
        this.mode = "caught";
        this.emitHud(true, this.caughtReason);
      }
      this.renderer.render(this.scene, this.camera);
      return;
    }

    if (this.mode === "playing") {
      this.elapsedTotalSec += dt;
      this.sectorTimeSec += dt;

      if (this.countdownSec !== null) {
        this.countdownSec = Math.max(0, this.countdownSec - dt);
        if (this.countdownSec <= 0) {
          this.triggerCaught("Core lockdown timer expired.");
        }
      }

      const rotatingManual = this.keys.has("KeyQ") || this.keys.has("KeyE") || this.isDraggingCam;
      if (this.keys.has("KeyQ")) {
        this.camYaw += dt * 2.1;
        this.manualCamCooldown = 2.5;
      }
      if (this.keys.has("KeyE")) {
        this.camYaw -= dt * 2.1;
        this.manualCamCooldown = 2.5;
      }
      this.manualCamCooldown = Math.max(0, this.manualCamCooldown - dt);

      this.updatePlayer(dt);

      // Gently align camera behind character's facing direction only after manual camera cooldown
      if (this.isMoving && !rotatingManual && this.manualCamCooldown <= 0) {
        let yawDiff = this.playerFacing - this.camYaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        this.camYaw += yawDiff * Math.min(1, dt * 1.4);
      }

      this.updateDrones(dt);
      this.updateEntitiesVisual(dt);
      this.checkHazardsAndObjectives(dt);

      // Close third-person chase camera behind player (clamped inside room walls)
      const camDist = 3.2;
      const camHeight = 1.85;
      const rawCamX = this.playerX - Math.sin(this.camYaw) * camDist;
      const rawCamZ = this.playerZ - Math.cos(this.camYaw) * camDist;
      const clampedCamX = Math.max(
        -this.sector.arenaHalfW + 0.5,
        Math.min(this.sector.arenaHalfW - 0.5, rawCamX)
      );
      const clampedCamZ = Math.max(
        -this.sector.arenaHalfD + 0.5,
        Math.min(this.sector.arenaHalfD - 0.5, rawCamZ)
      );

      const lerpAlpha = Math.min(1, dt * 10);
      this.camera.position.x += (clampedCamX - this.camera.position.x) * lerpAlpha;
      this.camera.position.y += (camHeight - this.camera.position.y) * lerpAlpha;
      this.camera.position.z += (clampedCamZ - this.camera.position.z) * lerpAlpha;

      const lookAheadX = this.playerX + Math.sin(this.camYaw) * 1.5;
      const lookAheadZ = this.playerZ + Math.cos(this.camYaw) * 1.5;
      this.camera.lookAt(lookAheadX, 1.05, lookAheadZ);

      if (this.sectorTimeSec - this.lastTickSound >= 0.08) {
        this.emitHud(false);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  private updatePlayer(dt: number) {
    if (this.dashCooldownTimer > 0) {
      this.dashCooldownTimer = Math.max(0, this.dashCooldownTimer - dt);
    }

    let vx = 0;
    let vz = 0;
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      vx = this.dashDirX * DASH_SPEED;
      vz = this.dashDirZ * DASH_SPEED;
      this.playerMat.emissiveIntensity = 2.6;
    } else {
      const mv = this.getMoveInput();
      if (mv.x !== 0 || mv.z !== 0) {
        this.dashDirX = mv.x;
        this.dashDirZ = mv.z;
      }
      vx = mv.x * PLAYER_SPEED;
      vz = mv.z * PLAYER_SPEED;
      this.playerMat.emissiveIntensity = 1.2;
    }

    const resolved = resolveCircleWalls(
      this.playerX + vx * dt,
      this.playerZ + vz * dt,
      PLAYER_RADIUS,
      this.sector.walls,
      this.sector.arenaHalfW,
      this.sector.arenaHalfD
    );
    this.playerX = resolved.x;
    this.playerZ = resolved.z;
    this.playerGroup.position.set(this.playerX, 0, this.playerZ);

    this.isMoving = Math.hypot(vx, vz) > 0.1;
    if (this.isMoving) {
      const targetAngle = Math.atan2(vx, vz);
      let diff = targetAngle - this.playerFacing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerFacing += diff * Math.min(1, dt * 14);
    }
    this.playerRig.body.rotation.y = this.playerFacing;

    if (this.dashTimer > 0) {
      this.playerRig.body.rotation.x = 0.35;
      this.playerRig.leftLeg.rotation.x = -0.5;
      this.playerRig.rightLeg.rotation.x = 0.5;
      this.playerRig.leftArm.rotation.x = 0.6;
      this.playerRig.rightArm.rotation.x = 0.6;
    } else if (this.isHacking && !this.isMoving) {
      // Hacking animation: arms raised typing rapidly toward the data node
      const typeWave = Math.sin(this.sectorTimeSec * 28) * 0.28;
      this.playerRig.body.rotation.x = 0.16;
      this.playerRig.leftArm.rotation.x = -1.15 + typeWave;
      this.playerRig.rightArm.rotation.x = -1.15 - typeWave;
      this.playerRig.leftLeg.rotation.x = 0;
      this.playerRig.rightLeg.rotation.x = 0;
    } else if (this.isMoving) {
      const swing = Math.sin(this.sectorTimeSec * 14) * 0.65;
      this.playerRig.body.rotation.x = 0.12;
      this.playerRig.leftLeg.rotation.x = swing;
      this.playerRig.rightLeg.rotation.x = -swing;
      this.playerRig.leftArm.rotation.x = -swing * 0.85;
      this.playerRig.rightArm.rotation.x = swing * 0.85;
    } else {
      this.playerRig.body.rotation.x = 0;
      this.playerRig.leftLeg.rotation.x = 0;
      this.playerRig.rightLeg.rotation.x = 0;
      this.playerRig.leftArm.rotation.x = 0;
      this.playerRig.rightArm.rotation.x = 0;
    }
  }

  private updateDrones(dt: number) {
    for (const d of this.drones) {
      const [tx, tz] = d.def.waypoints[d.wpIndex];
      const dx = tx - d.x;
      const dz = tz - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.15) {
        d.wpIndex = (d.wpIndex + 1) % d.def.waypoints.length;
      } else {
        const step = Math.min(dist, d.def.speed * dt);
        d.x += (dx / dist) * step;
        d.z += (dz / dist) * step;
        d.angleRad = Math.atan2(dz, dx);
        d.group.position.set(d.x, 0, d.z);
        d.group.rotation.y = -d.angleRad;
      }
    }
  }

  private updateEntitiesVisual(dt: number) {
    for (const l of this.lasers) {
      const ep = computeLaserEndpoints(l.def, this.sectorTimeSec);
      l.beam.position.set(ep.cx, 0.6, ep.cz);
      l.beam.rotation.y = -ep.angleRad;
    }
    for (const n of this.nodes) {
      n.mesh.rotation.y += dt * (n.breached ? 0.5 : 1.8);
      n.mesh.position.y = 0.85 + Math.sin(this.sectorTimeSec * 2.4 + n.x) * 0.08;
    }
  }

  private checkHazardsAndObjectives(dt: number) {
    const isPhasing = this.dashTimer > 0;

    if (!isPhasing) {
      // Laser hit check
      for (const l of this.lasers) {
        const ep = computeLaserEndpoints(l.def, this.sectorTimeSec);
        const distSq = pointToSegmentDistSq(this.playerX, this.playerZ, ep.ax, ep.az, ep.bx, ep.bz);
        if (distSq < (PLAYER_RADIUS * 0.82) ** 2) {
          this.triggerCaught("Firewall laser beam severed your connection.");
          return;
        }
      }

      // Drone vision cone check
      for (const d of this.drones) {
        const halfRad = (d.def.coneHalfAngleDeg * Math.PI) / 180;
        if (
          isPointInVisionCone(
            this.playerX,
            this.playerZ,
            d.x,
            d.z,
            d.angleRad,
            halfRad,
            d.def.coneRange
          ) &&
          hasLineOfSight(d.x, d.z, this.playerX, this.playerZ, this.sector.walls)
        ) {
          this.triggerCaught("Spotted by an IDS patrol drone scanner.");
          return;
        }
      }
    }

    // Node breaching
    let hackingAny = false;
    for (const n of this.nodes) {
      if (n.breached) continue;
      const dist = Math.hypot(this.playerX - n.x, this.playerZ - n.z);
      if (dist <= 1.45) {
        hackingAny = true;
        n.progress = Math.min(1, n.progress + dt / BREACH_DURATION);
        n.mat.color.setHex(0xfbbf24);
        n.mat.emissive.setHex(0xf59e0b);
        n.mesh.rotation.y += dt * 6.0;
        const pulse = 1.0 + Math.sin(this.sectorTimeSec * 16) * 0.12;
        n.ring.scale.set(pulse, pulse, 1);
        if (this.sectorTimeSec - this.lastTickSound > 0.18) {
          this.lastTickSound = this.sectorTimeSec;
          this.audio.playHackTick(n.progress);
        }
        if (n.progress >= 1) {
          n.breached = true;
          n.mat.color.setHex(0x334155);
          n.mat.emissive.setHex(0x0f172a);
          n.mat.emissiveIntensity = 0.2;
          n.ring.scale.set(1, 1, 1);
          (n.ring.material as THREE.MeshBasicMaterial).opacity = 0.1;
          this.audio.playNodeBreached();
          this.emitHud(true);
        }
      } else if (n.progress > 0) {
        n.progress = Math.max(0, n.progress - dt * 0.6);
        n.ring.scale.set(1, 1, 1);
        if (n.progress === 0) {
          n.mat.color.setHex(0x34d399);
          n.mat.emissive.setHex(0x10b981);
        }
      }
    }
    this.isHacking = hackingAny;

    // Check gate open & extraction
    const allBreached = this.nodes.every((n) => n.breached);
    if (allBreached) {
      this.gateMat.color.setHex(0x34d399);
      this.gateMat.emissive.setHex(0x10b981);
      this.gateMat.emissiveIntensity = 1.6;
      const gateDist = Math.hypot(
        this.playerX - this.sector.gate[0],
        this.playerZ - this.sector.gate[1]
      );
      if (gateDist <= 1.05) {
        this.audio.playSectorClear();
        if (this.sectorIndex + 1 >= SECTORS.length) {
          this.mode = "victory";
        } else {
          this.mode = "sector_clear";
        }
        this.emitHud(true);
      }
    }
  }

  private triggerCaught(reason: string) {
    if (this.mode === "dying" || this.mode === "caught") return;
    this.mode = "dying";
    this.dyingTimer = 0.85;
    this.caughtReason = reason;
    this.keys.clear();
    this.touchMove = { x: 0, z: 0 };
    this.playerGroup.visible = false;
    this.audio.playCaught();

    for (let i = 0; i < 16; i++) {
      const isCore = i % 3 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: isCore ? 0x38bdf8 : i % 2 === 0 ? 0xf43f5e : 0x64748b,
      });
      const size = isCore ? 0.14 : 0.2;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
      mesh.position.set(
        this.playerX + (Math.random() - 0.5) * 0.3,
        0.4 + Math.random() * 0.7,
        this.playerZ + (Math.random() - 0.5) * 0.3
      );
      this.scene.add(mesh);
      const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 2.5 + Math.random() * 4.5;
      this.debris.push({
        mesh,
        vx: Math.cos(angle) * speed,
        vy: 3.2 + Math.random() * 4.0,
        vz: Math.sin(angle) * speed,
        rx: (Math.random() - 0.5) * 12,
        ry: (Math.random() - 0.5) * 12,
      });
    }
  }

  private emitHud(force: boolean, reason?: string) {
    if (force) this.lastTickSound = this.sectorTimeSec;
    const breachedCount = this.nodes.filter((n) => n.breached).length;
    const activeNode = this.nodes.find((n) => !n.breached && n.progress > 0);
    const dashCharge =
      this.dashCooldownTimer <= 0 ? 1 : 1 - this.dashCooldownTimer / DASH_COOLDOWN;

    this.onHudUpdate({
      mode: this.mode,
      sectorIndex: this.sectorIndex,
      sectorCode: this.sector.code,
      sectorName: this.sector.name,
      nodesBreached: breachedCount,
      nodesTotal: this.nodes.length,
      elapsedSec: this.elapsedTotalSec,
      countdownSec: this.countdownSec,
      dashCharge,
      breachProgress: activeNode ? activeNode.progress : 0,
      gateOpen: breachedCount === this.nodes.length,
      reason,
    });
  }
}
