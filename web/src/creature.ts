import * as THREE from 'three';
import { BODY_NAMES, HEAD, PARTS, type BodyName, type ShapeSpec } from '../../sim/spec.ts';

export const HIDER_COLOR = 0x2f63f2;
export const SEEKER_COLOR = 0xe8452c;

export type Mood = 'calm' | 'held' | 'blind';

export function geometryFor(shape: ShapeSpec): THREE.BufferGeometry {
  if (shape.kind === 'ball') return new THREE.SphereGeometry(shape.radius, 40, 28);
  if (shape.kind === 'capsule') {
    return new THREE.CapsuleGeometry(shape.radius, shape.halfHeight * 2, 12, 28);
  }
  return new THREE.BoxGeometry(...(shape.half.map((h) => h * 2) as [number, number, number]));
}

/** Un groupe par corps physique, dans l'ordre de `BODY_NAMES`, plus un visage. */
export class CreatureView {
  readonly parts: THREE.Group[];
  private readonly eyes: THREE.Group[] = [];
  private readonly mouth: THREE.Mesh;
  private nextBlink = 2;

  /** `lighter` : de 0 à 1, pour distinguer deux coéquipiers. */
  constructor(color: number, lighter = 0) {
    const skin = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
    skin.color.lerp(new THREE.Color(0xffffff), lighter);
    const shoes = new THREE.MeshStandardMaterial({ color: 0x1b2140, roughness: 0.6 });
    const materialOf = (name: BodyName) => (name.startsWith('foot') ? shoes : skin);

    this.parts = BODY_NAMES.map((name) => {
      const group = new THREE.Group();
      for (const part of PARTS[name]) {
        const mesh = new THREE.Mesh(geometryFor(part.shape), materialOf(name));
        mesh.position.set(...part.offset);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      return group;
    });

    const face = new THREE.Group();
    face.position.set(...HEAD.offset);
    this.parts[0]!.add(face);
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
    const black = new THREE.MeshStandardMaterial({ color: 0x1b2140, roughness: 0.2 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.085, 0.045, 0.145);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.085, 28, 20), white);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 16), black);
      pupil.position.set(-side * 0.012, 0, 0.05);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), white);
      glint.position.set(0.018 - side * 0.012, 0.022, 0.09);
      eye.add(ball, pupil, glint);
      ball.castShadow = true;
      this.eyes.push(eye);
      face.add(eye);
    }
    this.mouth = new THREE.Mesh(new THREE.SphereGeometry(0.03, 18, 14), black);
    this.mouth.position.set(0, -0.085, 0.178);
    face.add(this.mouth);
  }

  set visible(visible: boolean) {
    for (const part of this.parts) part.visible = visible;
  }

  /** Clignements, bouche bée quand on le soulève, yeux fermés quand il compte. */
  animateFace(time: number, mood: Mood): void {
    const held = mood === 'held';
    if (time > this.nextBlink + 0.13) this.nextBlink = time + 1.5 + Math.random() * 3.5;
    const lids = mood === 'blind' ? 0.08 : !held && time > this.nextBlink ? 0.08 : held ? 1.15 : 1;
    for (const eye of this.eyes) eye.scale.set(held ? 1.15 : 1, lids, 1);
    const open = held ? 1.5 : 0.4;
    this.mouth.scale.y += (open - this.mouth.scale.y) * 0.25;
    this.mouth.scale.z = 0.4;
  }
}
