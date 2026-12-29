<script lang="ts">
  import { onMount } from 'svelte';
  import { decodeWeights, type PublishedRun } from '../../evolution/published-run.ts';
  import { Legs } from '../../evolution/legs.ts';
  import { initPhysics } from '../../sim/rapier.ts';
  import { Simulation } from '../../sim/simulation.ts';
  import Brain from './Brain.svelte';
  import { Guide } from './guide.ts';
  import { Stage } from './stage.ts';
  import Timeline from './Timeline.svelte';

  const SPEEDS = [0.25, 1, 3];
  /** Temps laissé à une chute avant de relancer un essai, en secondes simulées. */
  const REST = 2.5;
  /** Au-delà, il ne se relèvera plus : on relance aussi. */
  const RISE_LIMIT = 15;

  let canvas: HTMLCanvasElement;
  let height = $state(1);
  let headerHeight = $state(0);
  let footerHeight = $state(0);
  let stage = $state.raw<Stage>();
  let sim: Simulation | undefined;
  let legs: Legs | undefined;
  let guide: Guide | undefined;
  let run = $state.raw<PublishedRun>();
  let riseWeights: Float32Array | undefined;

  let status = $state<'loading' | 'ready' | 'failed'>('loading');
  let index = $state(0);
  let paused = $state(false);
  let speed = $state(1);
  let upright = $state(0);
  let posture = $state<'up' | 'down' | 'held'>('up');
  let rising = $state(false);
  let touched = $state(false);
  let showBrain = $state(false);
  let since = 0;
  let fellAt = 0;
  let attempt = 0;

  onMount(() => {
    let gone = false;
    const load = async () => {
      const [loaded, rise] = await Promise.all([fetchRun('legs'), fetchRun('rise'), initPhysics()]);
      if (gone) return;
      riseWeights = decodeWeights(rise.champions.at(-1)!.weights);
      run = loaded;
      index = loaded.champions.length - 1;
      const created = new Stage(canvas);
      created.onFrame = watch;
      created.onTap = (x, z) => {
        touched = true;
        guide?.place(x, z);
      };
      stage = created;
      restart();
      status = 'ready';
    };
    load().catch((error: unknown) => {
      console.error(error);
      status = 'failed';
    });
    return () => {
      gone = true;
      stage?.dispose();
    };
  });

  async function fetchRun(name: string): Promise<PublishedRun> {
    const response = await fetch(`./training/${name}.json`);
    if (!response.ok) throw new Error(`Champions « ${name} » introuvables (${response.status})`);
    return (await response.json()) as PublishedRun;
  }

  $effect(() => {
    stage?.setInsets(headerHeight / height, footerHeight / height);
  });

  function restart(): void {
    if (!stage || !run) return;
    const champion = run.champions[index]!;
    const weights = decodeWeights(champion.weights);
    // Se relever est appris en dernier : les époques plus anciennes restent à terre.
    const rise = champion.lesson === 'terrain' ? riseWeights : undefined;
    sim = new Simulation({
      seed: ++attempt,
      control: (biped, rng) => {
        const both = new Legs(biped, weights, rise);
        const orders = new Guide(rng);
        legs = both;
        guide = orders;
        return (_, time) => {
          orders.update(biped, both.command, time);
          both.decide();
        };
      },
    });
    stage.load(sim);
    upright = 0;
    since = 0;
    posture = 'up';
  }

  function watch(): void {
    if (!sim || !guide) return;
    stage!.showFlag(guide.flag.x, guide.flag.z);
    if (sim.isHolding) touched = true;
    if (sim.biped.torsoHeight() < -6) return restart();
    const next = sim.holdsCreature ? 'held' : sim.biped.hasFallen() ? 'down' : 'up';
    if (next === 'up') {
      if (posture !== 'up') since = sim.time;
      upright = sim.time - since;
    } else if (next === 'down') {
      if (posture !== 'down') fellAt = sim.time;
      if (posture === 'held') upright = 0;
      if (sim.time - fellAt > (legs?.rising ? RISE_LIMIT : REST) && !sim.isHolding) return restart();
    }
    posture = next;
    rising = legs?.rising ?? false;
  }

  function pick(next: number): void {
    index = next;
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

  const seconds = (t: number) =>
    t.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
</script>

<main bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    aria-label="Plateau en 3D. Attrapez la créature ou une caisse pour la déplacer, touchez le sol pour poser le drapeau."
  ></canvas>

  <header bind:clientHeight={headerHeight}>
    <h1>Cache-cache évolutif</h1>
    {#if status === 'loading'}
      <p>Mise en place du plateau…</p>
    {:else if status === 'failed'}
      <p>Le plateau n'a pas pu démarrer. Rechargez la page, ou essayez un navigateur à jour.</p>
    {:else}
      <p class={['score', { fallen: posture === 'down' }]}>
        {#if posture === 'held'}
          Dans les airs
        {:else if posture === 'up'}
          Debout depuis {seconds(upright)} s
        {:else if rising}
          Se relève…
        {:else if upright > 0}
          Par terre après {seconds(upright)} s
        {:else}
          Par terre
        {/if}
      </p>
      {#if !touched && !showBrain}
        <p class="hint">Touchez le sol pour déplacer le drapeau. Attrapez-le, ou une caisse, pour le promener.</p>
      {/if}
      {#if showBrain}
        <div class="brain"><Brain source={() => legs?.active} /></div>
      {/if}
    {/if}
  </header>

  {#if status === 'ready' && run}
    <footer bind:clientHeight={footerHeight}>
      <div class="row">
        <button class="solo" aria-pressed={showBrain} onclick={() => (showBrain = !showBrain)}>Cerveau</button>
        <button class="solo" onclick={() => sim?.shove(9)}>Bousculer</button>
        <button class="solo" onclick={restart}>Recommencer</button>
        <button class="solo" onclick={togglePause}>{paused ? 'Reprendre' : 'Pause'}</button>
        <div class="group" role="group" aria-label="Vitesse">
          {#each SPEEDS as s (s)}
            <button aria-pressed={speed === s} onclick={() => setSpeed(s)}>×{s.toLocaleString('fr-FR')}</button>
          {/each}
        </div>
      </div>
      <div class={{ aside: showBrain }}><Timeline {run} {index} onpick={pick} /></div>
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
    max-width: 34ch;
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
  button {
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
  button:focus-visible {
    outline: 3px solid var(--ink);
    outline-offset: 2px;
  }
  footer > div:last-child {
    display: grid;
    justify-items: center;
    width: 100%;
  }
  /* Petit écran : le cerveau prend la place de l'historique, la créature reste visible. */
  @media (max-width: 899px) {
    .aside {
      display: none !important;
    }
  }
  .brain {
    pointer-events: auto;
    height: min(34vh, 320px);
    margin-top: 10px;
  }
  @media (min-width: 900px) {
    .brain {
      position: absolute;
      top: 16px;
      right: 16px;
      width: 420px;
      height: min(62vh, 560px);
      margin: 0;
    }
  }
  @media (max-width: 480px) {
    button {
      padding: 0 10px;
      font-size: 0.88rem;
    }
  }
</style>
