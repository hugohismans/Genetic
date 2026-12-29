<script lang="ts">
  import { PROGRAMS, type Lesson } from '../../evolution/lessons.ts';
  import type { PublishedRun } from '../../evolution/published-run.ts';

  let { run, index, onpick }: { run: PublishedRun; index: number; onpick: (index: number) => void } = $props();

  const LESSONS: readonly Lesson[] = Object.values(PROGRAMS).flatMap((p) => p.lessons as readonly Lesson[]);
  const W = 1000;
  const H = 60;
  const champions = $derived(run.champions);
  const chosen = $derived(champions[index]!);
  const last = $derived(Math.max(1, champions.at(-1)!.generation));
  // Racine carrée : les premières générations, où tout change, gardent de la place.
  const x = (generation: number) => Math.sqrt(generation / last) * W;
  const top = $derived(Math.max(...champions.map((c) => c.score), 0.1));
  const y = (score: number) => H - 6 - (Math.max(0, score) / top) * (H - 14);
  const line = $derived(champions.map((c) => `${x(c.generation).toFixed(1)},${y(c.score).toFixed(1)}`).join(' '));
  const starts = $derived(
    champions.filter((c, i) => i > 0 && c.lesson !== champions[i - 1]!.lesson).map((c) => x(c.generation)),
  );
  const lesson = $derived(LESSONS.find((l) => l.id === chosen.lesson)?.label ?? '');

  function nearest(event: PointerEvent): void {
    if (event.type === 'pointermove' && event.buttons === 0) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    champions.forEach((c, i) => {
      if (Math.abs(x(c.generation) - at) < Math.abs(x(champions[best]!.generation) - at)) best = i;
    });
    if (best !== index) onpick(best);
  }
</script>

<section aria-label="Historique de l'entraînement">
  <div class="read">
    <strong>Génération {chosen.generation}</strong>
    <span>Leçon : {lesson.toLowerCase()}. Examen : {Math.round(chosen.success * 100)} %</span>
  </div>
  <div class="plot" onpointerdown={nearest} onpointermove={nearest} role="presentation">
    <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
      <line class="base" x1="0" x2={W} y1={H - 6} y2={H - 6} />
      {#each starts as s (s)}
        <line class="lesson" x1={s} x2={s} y1="0" y2={H - 6} />
      {/each}
      <polyline points={line} />
      <line class="cursor" x1={x(chosen.generation)} x2={x(chosen.generation)} y1="0" y2={H} />
    </svg>
    <i style:left="{x(chosen.generation) / 10}%" style:top="{(y(chosen.score) / H) * 100}%"></i>
  </div>
  <input
    type="range"
    min="0"
    max={champions.length - 1}
    value={index}
    aria-label="Génération affichée"
    aria-valuetext="Génération {chosen.generation}"
    oninput={(e) => onpick(Number(e.currentTarget.value))}
  />
</section>

<style>
  section {
    pointer-events: auto;
    width: min(620px, 100%);
    padding: 10px 16px 6px;
    border-radius: 18px;
    background: var(--paper);
  }
  .read {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 12px;
    font-size: 0.85rem;
  }
  strong {
    font-size: 1.25rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .plot {
    position: relative;
    height: 54px;
    margin-top: 4px;
    touch-action: none;
    cursor: pointer;
  }
  svg {
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
  }
  polyline,
  line {
    fill: none;
    vector-effect: non-scaling-stroke;
  }
  polyline {
    stroke: var(--blue);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .base {
    stroke: #d5d9e8;
  }
  .lesson {
    stroke: #b9bfd6;
    stroke-dasharray: 3 3;
  }
  .cursor {
    stroke: var(--ink);
    stroke-width: 1;
  }
  i {
    position: absolute;
    width: 14px;
    height: 14px;
    margin: -7px 0 0 -7px;
    border-radius: 50%;
    border: 2px solid var(--paper);
    background: var(--blue);
    pointer-events: none;
  }
  input {
    width: 100%;
    height: 28px;
    margin: 0;
    accent-color: var(--blue);
  }
</style>
