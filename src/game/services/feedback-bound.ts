/**
 * The time bound of every lookup that feeds a feedback report (the storage names and estimate, the
 * run-save read, each zip, the picture's encoding): a browser call that never answers must not hold
 * the report back. Past the bound the part is left out and noted; the send never waits for it.
 */
import { FEEDBACK_LOOKUP_TIMEOUT_MS } from '../core/feedback-form';

/** What `within` gives when the bound passed first. */
export const TIMED_OUT = Symbol('timed-out');

/**
 * The answer of `work`, or `TIMED_OUT` when it has not answered within `ms`. A rejection reaches
 * the caller, as it would without the bound. The timer is always cleared.
 */
export function within<T>(
  work: PromiseLike<T>,
  ms: number = FEEDBACK_LOOKUP_TIMEOUT_MS,
): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
