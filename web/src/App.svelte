<script lang="ts">
  import { onMount } from 'svelte';
  import type { LegWeights } from '../../evolution/creature.ts';
  import type { PublishedDuel } from '../../evolution/published-duel.ts';
  import { decodeWeights, type PublishedRun } from '../../evolution/published-run.ts';
  import { initPhysics } from '../../sim/rapier.ts';
  import Brain from './Brain.svelte';
  import { HuntShow } from './hunt-show.svelte.ts';
  import type { Show } from './show.ts';
  import { Stage } from './stage.ts';
  import Timeline from './Timeline.svelte';
  import { WalkShow } from './walk-show.svelte.ts';

  const SPEEDS = [1, 3, 0.25];

  let canvas: HTMLCanvasElement;
  let height = $state(1);
  let headerHeight = $state(0);
  let footerHeight = $state(0);
  let stage = $state.raw<Stage>();
  let shows = $state.raw<{ label: string; show: Show }[]>([]);
  let chosen = $state(0);
  const show = $derived(shows[chosen]?.show);

  let status = $state<'loading' | 'ready' | 'failed'>('loading');
  let paused = $state(false);
  let speed = $state(1);
  let gazing = $state(true);
  let touched = $state(false);
  let showBrain = $state(false);
  let mind = $state(0);

  onMount(() => {
    let gone = false;
    const load = async () => {
      const [duel, run, rise, frozen] = await Promise.all([
        fetchJson<PublishedDuel>('training/duel.json'),
        fetchJson<PublishedRun>('training/legs.json'),
        fetchJson<PublishedRun>('training/rise.json'),
        fetchJson<Record<keyof LegWeights, { weights: string }>>('brains/legs.json'),
        initPhysics(),
      ]);
      if (gone) return;
      const legs = { walk: decodeWeights(frozen.walk.weights), rise: decodeWeights(frozen.rise.weights) };
      const created = new Stage(canvas);
      shows = [
        { label: 'Cache-cache', show: new HuntShow(created, duel, legs) },
        { label: 'Marche', show: new WalkShow(created, run, decodeWeights(rise.champions.at(-1)!.weights)) },
      ];
      created.onFrame = () => {
        if (created.isHolding) touched = true;
        show?.watch();
      };
      created.onTap = (x, z) => {
        touched = true;
        show?.tap(x, z);
      };
      stage = created;
      show!.restart();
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

  async function fetchJson<T>(path: string): Promise<T> {
    const response = await fetch(`./${path}`);
    if (!response.ok) throw new Error(`${path} introuvable (${response.status})`);
    return (await response.json()) as T;
  }

  $effect(() => {
    stage?.setInsets(headerHeight / height, footerHeight / height);
  });

  function choose(next: number): void {
    if (next === chosen) return;
    chosen = next;
    mind = 0;
    touched = false;
    shows[next]!.show.restart();
  }

  function togglePause(): void {
    paused = !paused;
    if (stage) stage.paused = paused;
  }

  function toggleGaze(): void {
    gazing = !gazing;
    if (stage) stage.gazing = gazing;
  }

  function nextSpeed(): void {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    if (stage) stage.speed = speed;
  }
</script>

<main bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    aria-label="Plateau en 3D. Attrapez une créature ou une caisse pour la déplacer."
  ></canvas>

  <header bind:clientHeight={headerHeight}>
    <h1>Cache-cache évolutif</h1>
    {#if status === 'loading'}
      <p>Mise en place du plateau…</p>
    {:else if status === 'failed'}
      <p>Le plateau n'a pas pu démarrer. Rechargez la page, ou essayez un navigateur à jour.</p>
    {:else if show}
      <div class="group tabs" role="group" aria-label="Spectacle">
        {#each shows as s, i (s.label)}
          <button aria-pressed={chosen === i} onclick={() => choose(i)}>{s.label}</button>
        {/each}
      </div>
      <p class={['score', { fallen: show.alert }]}>{show.headline}</p>
      {#if !touched && !showBrain}
        <p class="hint">{show.hint}</p>
      {/if}
      {#if showBrain}
        <div class="brain">
          {#if show.minds.length > 1}
            <div class="group" role="group" aria-label="Cerveau affiché">
              {#each show.minds as m, i (m.label)}
                <button aria-pressed={mind === i} onclick={() => (mind = i)}>{m.label}</button>
              {/each}
            </div>
          {/if}
          {#key show.minds[mind]}
            <Brain view={show.minds[mind]!.view} />
          {/key}
        </div>
      {/if}
    {/if}
  </header>

  {#if show}
    <footer bind:clientHeight={footerHeight}>
      <div class="row">
        {#if chosen === 0}
          <button class="solo" aria-pressed={gazing} onclick={toggleGaze}>Regards</button>
        {/if}
        {#if show.toggleDuo}
          <button class="solo" aria-pressed={show.duo} onclick={() => show.toggleDuo?.()}>2 contre 2</button>
        {/if}
        <button class="solo" aria-pressed={showBrain} onclick={() => (showBrain = !showBrain)}>Cerveau</button>
        <button class="solo" onclick={() => show.shove()}>Bousculer</button>
        <button class="solo" onclick={() => show.restart()}>{chosen === 0 ? 'Autre arène' : 'Recommencer'}</button>
        <button class="solo" onclick={togglePause}>{paused ? 'Reprendre' : 'Pause'}</button>
        <button class="solo" aria-label="Vitesse ×{speed.toLocaleString('fr-FR')}, changer" onclick={nextSpeed}>
          ×{speed.toLocaleString('fr-FR')}
        </button>
      </div>
      <div class={{ aside: showBrain }}><Timeline story={show.story} index={show.index} onpick={(i) => show.pick(i)} /></div>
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
  .tabs {
    width: fit-content;
    margin-top: 8px;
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
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .brain .group {
    align-self: center;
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
