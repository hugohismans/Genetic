/** Ce que le site lit d'un entraînement. */
export interface PublishedRun {
  name: string;
  createdAt: string;
  optimizer: string;
  population: number;
  sizes: number[];
  from?: { run: string; generation: number };
  generations: number;
  champions: PublishedChampion[];
  /** [génération, note du champion, part d'essais réussis]. */
  curve: [number, number, number][];
}

export interface PublishedChampion {
  generation: number;
  lesson: string;
  score: number;
  success: number;
  /** Float32 en base64. */
  weights: string;
}

export function decodeWeights(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}
