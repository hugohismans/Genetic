/** Le bipède du navigateur, sans affichage : npm run headless -- --seed 7 --reflex pose --steps 600 */
import { parseArgs } from 'node:util';
import { REFLEXES, type Reflex } from '../sim/controllers.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Simulation, STEP_HZ } from '../sim/simulation.ts';

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: '1' },
    steps: { type: 'string', default: '600' },
    reflex: { type: 'string', default: 'pose' },
  },
});
if (!REFLEXES.includes(values.reflex as Reflex)) {
  throw new Error(`--reflex doit valoir ${REFLEXES.join(', ')}`);
}

await initPhysics();
const sim = new Simulation({ seed: Number(values.seed), control: values.reflex as Reflex });
let fall: number | undefined;
console.log('temps   hauteur  aplomb');
for (let i = 0; i < Number(values.steps); i++) {
  sim.step();
  if (fall === undefined && sim.biped.hasFallen()) fall = sim.time;
  if (sim.steps % (STEP_HZ / 2) === 0) {
    const { x, z } = sim.biped.bodies[0]!.translation();
    console.log(
      `${sim.time.toFixed(1).padStart(4)} s  ${sim.biped.torsoHeight().toFixed(3)} m  ` +
        `${sim.biped.uprightness().toFixed(3).padStart(6)}   (${x.toFixed(2)}, ${z.toFixed(2)})`,
    );
  }
}
console.log(fall === undefined ? 'Resté debout.' : `Tombé à ${fall.toFixed(2)} s.`);
console.log(`Empreinte après ${sim.steps} pas : ${sim.fingerprint()}`);
sim.dispose();
