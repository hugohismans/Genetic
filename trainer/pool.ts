import { Worker } from 'node:worker_threads';

/** Message d'un fil : la réponse à la tâche `id`. */
export interface Reply<R> {
  id: number;
  result: R;
}

/** Répartit des tâches indépendantes sur plusieurs fils. Le résultat ne dépend pas de la répartition. */
export class Pool<Task, Result> {
  private readonly workers: Worker[];

  constructor(threads: number, script: URL, workerData?: unknown) {
    this.workers = Array.from({ length: threads }, () => new Worker(script, { workerData }));
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }

  /** Résultats dans l'ordre des tâches. */
  run(tasks: readonly Task[]): Promise<Result[]> {
    if (tasks.length === 0) return Promise.resolve([]);
    const results: Result[] = new Array(tasks.length);
    let next = 0;
    let pending = tasks.length;
    return new Promise((resolve, reject) => {
      const feed = (worker: Worker) => {
        if (next < tasks.length) worker.postMessage({ id: next, task: tasks[next++] });
      };
      const onMessage = this.workers.map((worker) => (reply: Reply<Result>) => {
        results[reply.id] = reply.result;
        if (--pending > 0) return feed(worker);
        stop();
        resolve(results);
      });
      const onError = (error: unknown) => {
        stop();
        reject(error);
      };
      const stop = () =>
        this.workers.forEach((worker, i) => {
          worker.off('message', onMessage[i]!);
          worker.off('error', onError);
        });
      this.workers.forEach((worker, i) => {
        worker.on('message', onMessage[i]!);
        worker.on('error', onError);
        feed(worker);
      });
    });
  }
}
