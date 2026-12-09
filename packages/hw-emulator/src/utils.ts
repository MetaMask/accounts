export async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type AsyncMutex = {
  acquire(): Promise<{ release: () => void; wasQueued: boolean }>;
};

export function createAsyncMutex(): AsyncMutex {
  let chain: Promise<void> = Promise.resolve();
  let depth = 0;

  return {
    async acquire(): Promise<{ release: () => void; wasQueued: boolean }> {
      // Computed synchronously before awaiting so concurrent callers in the
      // same tick observe whether another holder is already queued.
      const wasQueued = depth > 0;
      depth += 1;

      let releaseSlot!: () => void;
      const slot = new Promise<void>((resolve) => {
        releaseSlot = resolve;
      });
      const prior = chain.catch(() => undefined);
      chain = prior.then(async () => slot);

      await prior;

      return {
        wasQueued,
        release: (): void => {
          depth -= 1;
          releaseSlot();
        },
      };
    },
  };
}
