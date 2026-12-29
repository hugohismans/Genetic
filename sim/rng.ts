/** Générateur pseudo-aléatoire avec graine (sfc32). Son état est lisible pour les sauvegardes. */
export type RngState = [number, number, number, number];

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number | RngState) {
    if (typeof seed === 'number') {
      this.a = 0x9e3779b9;
      this.b = 0x243f6a88;
      this.c = seed | 0;
      this.d = 1;
      for (let i = 0; i < 15; i++) this.next();
    } else {
      [this.a, this.b, this.c, this.d] = seed;
    }
  }

  get state(): RngState {
    return [this.a, this.b, this.c, this.d];
  }

  /** Uniforme dans [0, 1[. */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Loi normale centrée réduite. Sans valeur mise en cache, pour que `state` suffise à reprendre. */
  gaussian(): number {
    return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next());
  }
}
