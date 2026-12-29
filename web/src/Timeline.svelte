<script module lang="ts">
  export interface Series {
    label: string;
    color: string;
    /** De 0 à 1 quand il y a plusieurs courbes. */
    values: number[];
  }
  /** Une histoire à parcourir : une génération par arrêt, une ou plusieurs courbes. */
  export interface Story {
    generations: number[];
    series: Series[];
    /** Arrêts où l'entraînement a changé de leçon. */
    marks: number[];
    note?: (index: number) => string;
  }
</script>

<script lang="ts">
  let { story, index, onpick }: { story: Story; index: number; onpick: (index: number) => void } = $props();

  const W = 1000;
  const H = 60;
  const { generations, series, marks } = $derived(story);
  const chosen = $derived(generations[index]!);
  const last = $derived(Math.max(1, generations.at(-1)!));
  // Racine carrée : les premières générations, où tout change, gardent de la place.
  const x = (generation: number) => Math.sqrt(generation / last) * W;
  const top = $derived(Math.max(0.1, ...series.flatMap((s) => s.values)));
  const y = (value: number) => H - 6 - (Math.max(0, value) / top) * (H - 14);
  const line = (values: number[]) => values.map((v, i) => `${x(generations[i]!).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

  function nearest(event: PointerEvent): void {
    if (event.type === 'pointermove' && event.buttons === 0) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    generations.forEach((g, i) => {
      if (Math.abs(x(g) - at) < Math.abs(x(generations[best]!) - at)) best = i;
    });
    if (best !== index) onpick(best);
  }
</script>

<section aria-label="Historique de l'entraînement">
  <div class="read">
    <strong>Génération {chosen}</strong>
    <span>
      {#if series.length > 1}
        {#each series as s (s.label)}<b style:background={s.color}></b>{s.label} {Math.round(s.values[index]! * 100)} %{/each}
      {/if}
      {story.note?.(index)}
    </span>
  </div>
  <div class="plot" onpointerdown={nearest} onpointermove={nearest} role="presentation">
    <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
      <line class="base" x1="0" x2={W} y1={H - 6} y2={H - 6} />
      {#each marks as m (m)}
        <line class="lesson" x1={x(generations[m]!)} x2={x(generations[m]!)} y1="0" y2={H - 6} />
      {/each}
      {#each series as s (s.label)}
        <polyline points={line(s.values)} style:stroke={s.color} />
      {/each}
      <line class="cursor" x1={x(chosen)} x2={x(chosen)} y1="0" y2={H} />
    </svg>
    {#each series as s (s.label)}
      <i style:left="{x(chosen) / 10}%" style:top="{(y(s.values[index]!) / H) * 100}%" style:background={s.color}></i>
    {/each}
  </div>
  <input
    type="range"
    min="0"
    max={generations.length - 1}
    value={index}
    aria-label="Génération affichée"
    aria-valuetext="Génération {chosen}"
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
  b {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin: 0 5px 0 12px;
    border-radius: 50%;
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
    pointer-events: none;
  }
  input {
    width: 100%;
    height: 28px;
    margin: 0;
    accent-color: var(--blue);
  }
</style>
