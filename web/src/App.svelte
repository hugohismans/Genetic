<script lang="ts">
  import { onMount } from 'svelte';
  import type { Reflex } from '../../sim/controllers.ts';
  import { initPhysics } from '../../sim/rapier.ts';
  import { Simulation } from '../../sim/simulation.ts';
  import { Stage } from './stage.ts';

  const REFLEXES: { id: Reflex; label: string }[] = [
    { id: 'limp', label: 'Tout mou' },
    { id: 'pose', label: 'Se tient raide' },
    { id: 'wiggle', label: 'Gigote' },
  ];
  const SPEEDS = [0.25, 1, 3];
  const CHECK_STEPS = 600;

  let canvas: HTMLCanvasElement;
  let stage: Stage | undefined;
  let sim: Simulation | undefined;

  let status = $state<'loading' | 'ready' | 'failed'>('loading');
  let reflex = $state<Reflex>('pose');
  let seed = $state(1);
  let paused = $state(false);
  let speed = $state(1);
  let upright = $state(0);
  let posture = $state<'up' | 'down' | 'held'>('up');
  let touched = $state(false);
  let since = 0;
  let check = $state<{ rate: number; print: string } | null>(null);

  onMount(() => {
    let gone = false;
    initPhysics()
      .then(() => {
        if (gone) return;
        stage = new Stage(canvas);
        stage.onFrame = watch;
        restart();
        status = 'ready';
      })
      .catch((error: unknown) => {
        console.error(error);
        status = 'failed';
      });
    return () => {
      gone = true;
      stage?.dispose();
    };
  });

  function restart(): void {
    if (!stage) return;
    sim = new Simulation({ seed, reflex });
    stage.load(sim);
    upright = 0;
    since = 0;
    posture = 'up';
    check = null;
  }

  function watch(): void {
    if (!sim) return;
    if (sim.biped.torsoHeight() < -6) return restart();
    if (sim.isHolding) touched = true;
    const next = sim.holdsCreature ? 'held' : sim.biped.hasFallen() ? 'down' : 'up';
    if (next === 'up') {
      if (posture !== 'up') since = sim.time;
      upright = sim.time - since;
    } else if (posture === 'held') {
      upright = 0;
    }
    posture = next;
  }

  function choose(next: Reflex): void {
    reflex = next;
    restart();
  }

  function reseed(): void {
    seed = 1 + Math.floor(Math.random() * 9999);
    restart();
  }

  function togglePause(): void {
    paused = !paused;
    if (stage) stage.paused = paused;
  }

  function setSpeed(next: number): void {
    speed = next;
    if (stage) stage.speed = next;
  }

  /** Rejoue la même graine sans affichage : vitesse, et empreinte à comparer avec Node. */
  function measure(): void {
    const run = new Simulation({ seed, reflex });
    for (let i = 0; i < CHECK_STEPS; i++) run.step();
    const print = run.fingerprint();
    run.dispose();
    const speedRun = new Simulation({ seed, reflex });
    const start = performance.now();
    let steps = 0;
    while (performance.now() - start < 500) {
      speedRun.step();
      steps++;
    }
    const rate = (steps * 1000) / (performance.now() - start);
    speedRun.dispose();
    check = { rate, print };
  }

  const seconds = (t: number) => t.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
</script>

<main>
  <canvas bind:this={canvas} aria-label="Plateau en 3D. Attrapez la créature ou une caisse pour la déplacer."
  ></canvas>

  <header>
    <h1>Cache-cache évolutif</h1>
    {#if status === 'loading'}
      <p>Mise en place du plateau…</p>
    {:else if status === 'failed'}
      <p>La 3D n'a pas pu démarrer. Essayez un navigateur à jour, avec WebGL activé.</p>
    {:else}
      <p>Un corps, pas encore de cerveau.</p>
      <p class={['score', { fallen: posture === 'down' }]}>
        {#if posture === 'held'}
          Dans les airs
        {:else if posture === 'up'}
          Debout depuis {seconds(upright)} s
        {:else if upright > 0}
          Par terre après {seconds(upright)} s
        {:else}
          Par terre
        {/if}
      </p>
      {#if !touched}
        <p class="hint">Attrapez-le, ou une caisse, et promenez-le. Glissez dans le vide pour tourner.</p>
      {/if}
    {/if}
  </header>

  {#if status === 'ready'}
    <footer>
      <div class="row">
        <div class="group" role="group" aria-label="Commande des moteurs">
          {#each REFLEXES as r (r.id)}
            <button aria-pressed={reflex === r.id} onclick={() => choose(r.id)}>{r.label}</button>
          {/each}
        </div>
      </div>
      <div class="row">
        <button class="solo" onclick={() => sim?.shove(22)}>Bousculer</button>
        <button class="solo" onclick={restart}>Recommencer</button>
        <button class="solo" onclick={togglePause}>{paused ? 'Reprendre' : 'Pause'}</button>
        <div class="group" role="group" aria-label="Vitesse">
          {#each SPEEDS as s (s)}
            <button aria-pressed={speed === s} onclick={() => setSpeed(s)}>×{s.toLocaleString('fr-FR')}</button>
          {/each}
        </div>
      </div>
      <details>
        <summary>Graine {seed} et mesures</summary>
        <div class="row">
          <button class="solo" onclick={reseed}>Autre graine</button>
          <button class="solo" onclick={measure}>Mesurer</button>
        </div>
        {#if check}
          <p>
            {Math.round(check.rate).toLocaleString('fr-FR')} pas de simulation par seconde.<br />
            Empreinte après {CHECK_STEPS} pas : <code>{check.print}</code>
          </p>
          <p>À comparer avec <code>npm run headless -- --seed {seed} --reflex {reflex}</code></p>
        {/if}
      </details>
    </footer>
  {/if}
</main>

<style>
  main {
    position: relative;
    height: 100%;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
    cursor: grab;
  }
  header,
  footer {
    position: absolute;
    inset-inline: 0;
    pointer-events: none;
    padding: 16px max(16px, env(safe-area-inset-left));
  }
  header {
    top: env(safe-area-inset-top);
  }
  footer {
    bottom: env(safe-area-inset-bottom);
    display: grid;
    gap: 8px;
    justify-items: center;
  }
  h1 {
    margin: 0;
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: -0.01em;
  }
  p {
    margin: 2px 0 0;
    font-size: 0.95rem;
  }
  .score {
    margin-top: 8px;
    font-size: 1.1rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .fallen {
    color: #a3200f;
  }
  .hint {
    margin-top: 8px;
    max-width: 30ch;
    text-wrap: pretty;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }
  .group {
    display: flex;
    padding: 4px;
    border-radius: 16px;
    background: var(--paper);
  }
  button,
  summary {
    pointer-events: auto;
    min-height: 44px;
    border: 0;
    border-radius: 12px;
    padding: 0 14px;
    font: inherit;
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--ink);
    background: transparent;
    cursor: pointer;
    white-space: nowrap;
    touch-action: manipulation;
  }
  .group button {
    min-height: 40px;
  }
  .solo {
    min-height: 48px;
    border-radius: 16px;
    background: var(--paper);
  }
  button:hover {
    background: #e8ecfb;
  }
  button[aria-pressed='true'] {
    background: var(--blue);
    color: #fff;
  }
  button:focus-visible,
  summary:focus-visible {
    outline: 3px solid var(--ink);
    outline-offset: 2px;
  }
  details {
    text-align: center;
  }
  details p {
    pointer-events: auto;
    background: var(--paper);
    border-radius: 12px;
    padding: 8px 12px;
    margin-top: 8px;
    font-size: 0.85rem;
  }
  summary {
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    font-size: 0.85rem;
  }
  @media (max-width: 480px) {
    button {
      padding: 0 11px;
      font-size: 0.88rem;
    }
  }
</style>
