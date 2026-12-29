import { parentPort, workerData } from 'node:worker_threads';
import { initPhysics } from '../sim/rapier.ts';
import { runScene, type SceneName } from './bench-scenes.ts';

const { scene, seconds, episode } = workerData as {
  scene: SceneName;
  seconds: number;
  episode: number;
};
await initPhysics();
runScene(scene, 1, 2);
parentPort!.postMessage('ready');
parentPort!.once('message', () => {
  parentPort!.postMessage(runScene(scene, seconds, episode));
  parentPort!.close();
});
