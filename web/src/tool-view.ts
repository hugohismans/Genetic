import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CRATE, RAMP, rampPoints, type Tool } from '../../sim/tools.ts';
import { HIDER_COLOR, SEEKER_COLOR } from './creature.ts';

const CRATE_COLOR = 0xff9d4d;
const RAMP_COLOR = 0xffe08a;
const EDGE = 0xfff3d6;

/** Une caisse ou une rampe. Verrouillée, elle porte un cadenas aux couleurs de l'équipe. */
export class ToolView {
  readonly object = new THREE.Group();
  private readonly tool: Tool;
  private readonly lock: THREE.Group;
  private readonly paint = new THREE.MeshStandardMaterial({ roughness: 0.45 });
  private readonly disposables: { dispose(): void }[] = [this.paint];
  private size = 0;

  constructor(tool: Tool) {
    this.tool = tool;
    const crate = tool.kind === 'crate';
    const box = (extra: number, height: number, round: number) =>
      new RoundedBoxGeometry(2 * tool.halfX + extra, height, 2 * tool.halfZ + extra, 4, round);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = this.object) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      this.disposables.push(geometry, material);
      return mesh;
    };
    const skin = new THREE.MeshStandardMaterial({ color: crate ? CRATE_COLOR : RAMP_COLOR, roughness: 0.65 });
    if (crate) {
      add(box(0, CRATE.height, 0.05), skin).position.y = CRATE.height / 2;
      const trim = new THREE.MeshStandardMaterial({ color: EDGE, roughness: 0.7 });
      for (const y of [0.16, CRATE.height - 0.16]) {
        add(box(0.03, 0.1, 0.03), trim).position.y = y;
      }
    } else {
      const points = rampPoints();
      const corners = Array.from({ length: points.length / 3 }, (_, i) => new THREE.Vector3().fromArray(points, i * 3));
      add(new ConvexGeometry(corners), skin).rotation.y = (tool.turn * Math.PI) / 2;
    }

    this.lock = new THREE.Group();
    add(new RoundedBoxGeometry(0.34, 0.28, 0.14, 3, 0.04), this.paint, this.lock);
    const metal = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
    add(new THREE.TorusGeometry(0.1, 0.03, 12, 24, Math.PI), metal, this.lock).position.y = 0.14;
    this.lock.position.y = (crate ? CRATE.height : RAMP.height) + 0.28;
    this.object.add(this.lock);
  }

  /** À chaque image : le cadenas apparaît d'un petit bond et reste face à la caméra. */
  update(camera: THREE.Camera): void {
    const { owner } = this.tool;
    if (owner) this.paint.color.set(owner === 'hider' ? HIDER_COLOR : SEEKER_COLOR);
    this.size += ((owner ? 1 : 0) - this.size) * 0.2;
    this.lock.visible = this.size > 0.02;
    this.lock.scale.setScalar(this.size);
    this.lock.quaternion.copy(this.object.quaternion).invert().multiply(camera.quaternion);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
