import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { hillPoints } from '../../sim/ramp.ts';
import type { RigidBody } from '../../sim/rapier.ts';
import { CRATE_HALF, DT, GROUND_RADIUS, PLAYGROUND_HILL, type Simulation } from '../../sim/simulation.ts';
import { CreatureView, HIDER_COLOR } from './creature.ts';

/** Hauteur à laquelle un objet saisi flotte au-dessus de sa position de départ. */
const LIFT = 0.45;
/** Au plus tant de pas par image : un appareil lent ralentit le temps au lieu de se bloquer. */
const MAX_STEPS_PER_FRAME = 12;

interface Tracked {
  body: RigidBody;
  view: THREE.Object3D;
  fromP: THREE.Vector3;
  toP: THREE.Vector3;
  fromQ: THREE.Quaternion;
  toQ: THREE.Quaternion;
}

/** Fait avancer une simulation à pas fixe, la dessine et permet de la manipuler. */
export class Stage {
  speed = 1;
  paused = false;
  onFrame: (() => void) | undefined;
  /** Un appui bref sur le plateau, en coordonnées du sol. */
  onTap: ((x: number, z: number) => void) | undefined;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.1, 80);
  private readonly controls: OrbitControls;
  private readonly creature = new CreatureView(HIDER_COLOR);
  private readonly crates: THREE.Mesh[] = [];
  private readonly ray = new THREE.Raycaster();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly dragPoint = new THREE.Vector3();
  private readonly resizer: ResizeObserver;
  private sim: Simulation | undefined;
  private tracked: Tracked[] = [];
  private debt = 0;
  private shift = 0.09;
  private last = 0;
  private pointer: number | null = null;
  private holdsCreature = false;
  private tap: { id: number; x: number; y: number; at: number } | null = null;
  private readonly flag = buildFlag();

  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0xffc93c);

    // Avant OrbitControls : la saisie doit pouvoir couper la caméra pour ce même appui.
    canvas.addEventListener('pointerdown', this.pointerDown);
    canvas.addEventListener('pointermove', this.pointerMove);
    canvas.addEventListener('pointerup', this.pointerUp);
    canvas.addEventListener('pointercancel', this.pointerUp);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0.45, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 2.5;
    this.controls.maxDistance = 22;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;

    this.buildPlayground();
    this.scene.add(this.flag);
    this.scene.add(...this.creature.parts);

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas.parentElement!);
    this.resize();
    this.frameCamera();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  load(sim: Simulation): void {
    this.drop();
    this.sim?.dispose();
    this.sim = sim;
    this.debt = 0;
    const track = (body: RigidBody, view: THREE.Object3D): Tracked => {
      const item: Tracked = {
        body,
        view,
        fromP: new THREE.Vector3(),
        toP: new THREE.Vector3(),
        fromQ: new THREE.Quaternion(),
        toQ: new THREE.Quaternion(),
      };
      readPose(item);
      item.fromP.copy(item.toP);
      item.fromQ.copy(item.toQ);
      return item;
    };
    this.tracked = [
      ...sim.biped.bodies.map((body, i) => track(body, this.creature.parts[i]!)),
      ...sim.crates.map((body, i) => track(body, this.crates[i]!)),
    ];
  }

  showFlag(x: number, z: number): void {
    this.flag.position.set(x, this.sim?.groundAt(x, z) ?? 0, z);
  }

  /** Part de la hauteur masquée en haut et en bas par l'interface : la scène se centre entre les deux. */
  setInsets(top: number, bottom: number): void {
    this.shift = (bottom - top) / 2;
    this.resize();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizer.disconnect();
    this.controls.dispose();
    this.sim?.dispose();
    this.renderer.dispose();
  }

  private frame(now: number): void {
    const elapsed = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.sim && !this.paused) {
      this.debt += elapsed * this.speed;
      let steps = Math.floor(this.debt / DT);
      this.debt -= steps * DT;
      steps = Math.min(steps, MAX_STEPS_PER_FRAME);
      for (let i = 0; i < steps; i++) {
        for (const t of this.tracked) {
          t.fromP.copy(t.toP);
          t.fromQ.copy(t.toQ);
        }
        this.sim.step();
        for (const t of this.tracked) readPose(t);
      }
    }
    const blend = this.debt / DT;
    for (const t of this.tracked) {
      t.view.position.lerpVectors(t.fromP, t.toP, blend);
      t.view.quaternion.slerpQuaternions(t.fromQ, t.toQ, blend);
    }
    this.creature.animateFace(now / 1000, this.holdsCreature);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  }

  private aim(event: PointerEvent): THREE.Ray {
    const box = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2,
      ),
      this.camera,
    );
    return this.ray.ray;
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    if (!event.isPrimary) this.tap = null;
    if (!this.sim || this.pointer !== null || !event.isPrimary || event.button !== 0) return;
    const { origin, direction } = this.aim(event);
    const point = this.sim.grab(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: direction.x, y: direction.y, z: direction.z },
    );
    if (!point) {
      this.tap = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp };
      return;
    }
    this.pointer = event.pointerId;
    this.holdsCreature = this.sim.holdsCreature;
    this.controls.enabled = false;
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.style.cursor = 'grabbing';
    this.dragPlane.constant = -(point.y + LIFT);
    this.sim.drag({ x: point.x, y: point.y + LIFT, z: point.z });
  };

  private readonly pointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer || !this.sim) return;
    if (!this.aim(event).intersectPlane(this.dragPlane, this.dragPoint)) return;
    // Près de l'horizon, le plan file à l'infini : on reste autour du plateau.
    const height = this.dragPoint.y;
    this.dragPoint.y = 0;
    this.dragPoint.clampLength(0, GROUND_RADIUS + 1);
    this.sim.drag({ x: this.dragPoint.x, y: height, z: this.dragPoint.z });
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    if (event.pointerId === this.pointer) return this.drop();
    const { tap } = this;
    this.tap = null;
    if (!tap || event.type !== 'pointerup' || event.pointerId !== tap.id) return;
    const still = Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 8;
    if (!still || event.timeStamp - tap.at > 400) return;
    this.dragPlane.constant = 0;
    if (!this.aim(event).intersectPlane(this.dragPlane, this.dragPoint)) return;
    if (this.dragPoint.length() < GROUND_RADIUS - 0.4) this.onTap?.(this.dragPoint.x, this.dragPoint.z);
  };

  private drop(): void {
    this.sim?.release();
    this.pointer = null;
    this.holdsCreature = false;
    this.controls.enabled = true;
    this.canvas.style.cursor = '';
  }

  private buildPlayground(): void {
    this.scene.add(new THREE.HemisphereLight(0xfff6df, 0x5a9c6a, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(4, 9, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.02;
    const half = GROUND_RADIUS + 0.5;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, far: 25 });
    this.scene.add(sun);

    const board = (radius: number, height: number, y: number, color: number) => {
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, height, 96),
        new THREE.MeshStandardMaterial({ color, roughness: 0.9 }),
      );
      mesh.position.y = y;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    board(GROUND_RADIUS, 0.5, -0.25, 0x3fae74);
    board(GROUND_RADIUS + 0.25, 0.35, -0.5, 0xd9573c);

    // Marquage de cour de récré, au ras du sol : purement visuel.
    const paint = new THREE.MeshStandardMaterial({ color: 0xe9fbe9, roughness: 1 });
    for (const [inner, outer] of [[0.95, 1.02], [3.4, 3.47]] as const) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 96), paint);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.004;
      ring.receiveShadow = true;
      this.scene.add(ring);
    }

    const points = hillPoints(PLAYGROUND_HILL);
    const corners = Array.from({ length: points.length / 3 }, (_, i) => new THREE.Vector3().fromArray(points, i * 3));
    const hill = new THREE.Mesh(
      new ConvexGeometry(corners),
      new THREE.MeshStandardMaterial({ color: 0x9b6cf0, roughness: 0.8 }),
    );
    hill.position.set(PLAYGROUND_HILL.x, 0, PLAYGROUND_HILL.z);
    hill.rotation.y = PLAYGROUND_HILL.yaw;
    hill.castShadow = true;
    hill.receiveShadow = true;
    this.scene.add(hill);

    for (const color of [0xff5a43, 0xffe08a]) {
      const size = CRATE_HALF * 2;
      const crate = new THREE.Mesh(
        new RoundedBoxGeometry(size, size, size, 4, 0.05),
        new THREE.MeshStandardMaterial({ color, roughness: 0.6 }),
      );
      crate.castShadow = true;
      crate.receiveShadow = true;
      this.crates.push(crate);
      this.scene.add(crate);
    }
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Remonte l'image pour laisser la place aux commandes, en bas.
    this.camera.setViewOffset(w, h, 0, h * this.shift, w, h);
  }

  /** Tout le plateau en paysage ; en vertical, on se rapproche de la créature et des caisses. */
  private frameCamera(): void {
    const distance = this.camera.aspect > 1 ? 14 : 13;
    this.camera.position
      .set(0.42, 0.55, 1)
      .normalize()
      .multiplyScalar(distance)
      .add(this.controls.target);
    this.controls.update();
  }
}

function buildFlag(): THREE.Group {
  const flag = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.8, 12),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
  );
  pole.position.y = 0.4;
  const triangle = new THREE.Shape([
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.34, 0.12),
    new THREE.Vector2(0, 0.24),
  ]);
  const cloth = new THREE.Mesh(
    new THREE.ExtrudeGeometry(triangle, { depth: 0.015, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: 0xff8a1f, roughness: 0.7 }),
  );
  cloth.position.set(0.01, 0.55, 0);
  flag.add(pole, cloth);
  flag.traverse((o) => (o.castShadow = true));
  return flag;
}

function readPose(t: Tracked): void {
  t.toP.copy(t.body.translation());
  t.toQ.copy(t.body.rotation());
}
