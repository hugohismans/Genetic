import * as THREE from 'three';
import type { V3 } from '../../sim/math.ts';
import { FIELD, RANGE, type Space, type Viewer } from '../../sim/vision.ts';

const SLICES = 72;

/** Le champ de vision dessiné au sol, découpé par les murs exactement comme l'arbitre le calcule. */
export class GazeView {
  readonly mesh: THREE.Mesh;
  private readonly points = new Float32Array((SLICES + 2) * 3);
  private readonly attribute: THREE.BufferAttribute;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly direction: V3 = { x: 0, y: 0, z: 0 };

  constructor(color: number) {
    const geometry = new THREE.BufferGeometry();
    this.attribute = new THREE.BufferAttribute(this.points, 3);
    geometry.setAttribute('position', this.attribute);
    geometry.setIndex(Array.from({ length: SLICES }, (_, i) => [0, i + 1, i + 2]).flat());
    this.material = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.y = 0.015;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  update({ eye, gaze }: Viewer, space: Space, shown: boolean, alarmed: boolean): void {
    // Le regard au plafond ou au sol n'a pas de trace lisible.
    const flat = Math.hypot(gaze.x, gaze.z);
    this.mesh.visible = shown && flat > 0.5;
    if (!this.mesh.visible) return;
    this.material.opacity = alarmed ? 0.55 : 0.2;
    const heading = Math.atan2(gaze.x, gaze.z);
    this.points[0] = eye.x;
    this.points[2] = eye.z;
    for (let i = 0; i <= SLICES; i++) {
      const angle = heading + (i / SLICES - 0.5) * FIELD;
      this.direction.x = Math.sin(angle);
      this.direction.z = Math.cos(angle);
      const reach = space.clear(eye, this.direction, RANGE);
      this.points[3 * i + 3] = eye.x + this.direction.x * reach;
      this.points[3 * i + 5] = eye.z + this.direction.z * reach;
    }
    this.attribute.needsUpdate = true;
  }
}
