import { delay } from '../utils';

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 8000;

const RETRYABLE_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EHOSTUNREACH',
  'EPIPE',
]);

export class ExponentialBackoff {
  #current: number;

  readonly #initialMs: number;

  readonly #maxMs: number;

  readonly #multiplier: number;

  constructor(initialMs: number, maxMs: number, multiplier = 2) {
    this.#initialMs = initialMs;
    this.#maxMs = maxMs;
    this.#multiplier = multiplier;
    this.#current = initialMs;
  }

  // Return the next delay, advancing the backoff.
  next(): number {
    const wait = this.#current;
    this.#current = Math.min(this.#current * this.#multiplier, this.#maxMs);
    return wait;
  }

  reset(): void {
    this.#current = this.#initialMs;
  }
}

// Retry an async function with exponential backoff.
export async function withRetry<TResult>(
  fn: () => Promise<TResult>,
  options: {
    maxRetries: number;
    shouldRetry?: (error: Error) => boolean;
    onRetry?: (error: Error, attempt: number) => void;
  },
): Promise<TResult> {
  const { maxRetries, shouldRetry, onRetry } = options;
  const backoff = new ExponentialBackoff(INITIAL_BACKOFF_MS, MAX_BACKOFF_MS);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (rawError: unknown) {
      const error =
        rawError instanceof Error ? rawError : new Error(String(rawError));
      const canRetry =
        attempt < maxRetries && (shouldRetry ? shouldRetry(error) : true);
      if (!canRetry) {
        throw error;
      }
      onRetry?.(error, attempt + 1);
      await delay(backoff.next());
    }
  }
  throw new Error('Unreachable');
}

// Check if an error is transient and worth retrying.
export function isRetryableError(error: Error): boolean {
  const errorData = error as { message?: unknown; code?: unknown };
  const message =
    typeof errorData.message === 'string' ? errorData.message : '';
  const code = typeof errorData.code === 'string' ? errorData.code : '';
  if (RETRYABLE_CODES.has(code)) {
    return true;
  }
  return (
    message.includes('ECONNREFUSED') ||
    message.includes('ETIMEDOUT') ||
    message.includes('ECONNRESET')
  );
}
