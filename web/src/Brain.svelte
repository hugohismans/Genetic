<script lang="ts">
  import { onMount } from 'svelte';
  import type { Walker } from '../../evolution/walker.ts';

  let { source }: { source: () => Walker | undefined } = $props();
  let canvas: HTMLCanvasElement;

  /** Groupes d'entrées, dans l'ordre où `Walker` les remplit. */
  const SENSES: [string, number][] = [
    ['Angles', 10],
    ['Vitesses', 10],
    ['Équilibre', 10],
    ['Pieds', 2],
    ['Horloge', 2],
    ['Ordre', 3],
  ];
  const MUSCLES = ['Hanche', 'Pivot', 'Écart', 'Genou', 'Cheville'];
  const GAP = 0.9;
  const PLUS = '255, 201, 60';
  const MINUS = '110, 168, 255';

  interface Spot {
    x: number;
    y: number;
  }

  onMount(() => {
    const context = canvas.getContext('2d')!;
    let width = 0;
    let height = 0;
    let columns: Spot[][] = [];

    const layout = () => {
      const ratio = Math.min(devicePixelRatio, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const top = 12;
      const span = height - 2 * top;
      const spread = (x: number, slots: number[]): Spot[] => {
        const last = slots.at(-1)!;
        return slots.map((s) => ({ x, y: top + (span * s) / last }));
      };
      const inputs: number[] = [];
      SENSES.forEach(([, count], g) => {
        for (let i = 0; i < count; i++) inputs.push(inputs.length + g * GAP);
      });
      const outputs = Array.from({ length: 10 }, (_, i) => i + (i >= 5 ? GAP : 0));
      const hidden = Array.from({ length: 32 }, (_, i) => i);
      columns = [spread(70, inputs), spread(width / 2, hidden), spread(width - 78, outputs)];
    };

    const draw = () => {
      frame = requestAnimationFrame(draw);
      const walker = source();
      if (!walker || width === 0) return;
      const values = [walker.input, ...walker.network.layers.slice(0, -1), walker.action];
      const { weights } = walker.network;
      context.clearRect(0, 0, width, height);

      // Un trait par poids : son éclat est le signal qui y passe en ce moment (valeur × poids).
      let w = 0;
      for (let l = 1; l < columns.length; l++) {
        const from = columns[l - 1]!;
        const to = columns[l]!;
        const gain = l === 1 ? 1.4 : 2;
        for (const b of to) {
          from.forEach((a, i) => {
            const signal = values[l - 1]![i]! * weights[w++]!;
            const glow = Math.min(0.95, Math.abs(signal) * gain);
            if (glow < 0.08) return;
            context.strokeStyle = `rgba(${signal > 0 ? PLUS : MINUS}, ${glow})`;
            context.lineWidth = 0.4 + 1.4 * glow;
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
            context.stroke();
          });
          w++;
        }
      }

      columns.forEach((spots, l) => {
        const radius = Math.min(4.5, (height / spots.length) * 0.38);
        spots.forEach((s, i) => {
          const value = Math.max(-1, Math.min(1, values[l]![i]!));
          context.beginPath();
          context.arc(s.x, s.y, radius, 0, 7);
          context.fillStyle = '#39406a';
          context.fill();
          context.fillStyle = `rgba(${value > 0 ? PLUS : MINUS}, ${Math.abs(value)})`;
          context.fill();
        });
      });

      context.fillStyle = '#dfe4ff';
      context.font = '600 11px system-ui, sans-serif';
      context.textBaseline = 'middle';
      context.textAlign = 'right';
      let first = 0;
      for (const [label, count] of SENSES) {
        const a = columns[0]![first]!;
        const b = columns[0]![first + count - 1]!;
        context.fillText(label, 60, (a.y + b.y) / 2);
        first += count;
      }
      context.textAlign = 'left';
      columns[2]!.forEach((s, i) => {
        context.fillText(`${MUSCLES[i % 5]} ${i < 5 ? 'G' : 'D'}`, s.x + 9, s.y);
      });
    };

    const observer = new ResizeObserver(layout);
    observer.observe(canvas);
    let frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  });
</script>

<figure>
  <canvas
    bind:this={canvas}
    aria-label="Réseau de neurones en direct : 37 capteurs à gauche, 32 neurones au centre, 10 muscles à droite."
  ></canvas>
  <figcaption>
    <span class="plus"></span> pousse vers + <span class="minus"></span> pousse vers −
  </figcaption>
</figure>

<style>
  figure {
    margin: 0;
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 8px 6px 8px;
    border-radius: 18px;
    background: rgb(27 33 64 / 0.93);
    color: #dfe4ff;
  }
  canvas {
    flex: 1;
    min-height: 0;
    width: 100%;
  }
  figcaption {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 0.75rem;
    padding-top: 6px;
  }
  span {
    width: 14px;
    height: 3px;
    border-radius: 2px;
  }
  .plus {
    background: rgb(255 201 60);
  }
  .minus {
    background: rgb(110 168 255);
    margin-left: 8px;
  }
</style>
