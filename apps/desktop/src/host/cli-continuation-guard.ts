/**
 * A CLI turn may hand Desktop any number of requests to carry out (a host command, an SSH run, a memory search, a Git action), each
 * one resuming the CLI with its result. Desktop stops the turn only when the CLI asks again for a request it already carried out in
 * this turn and nothing changed since: that is a loop, not progress. Stop stays available to the person the whole time.
 */
export function createCliContinuationGuard() {
  const handled = new Map<string, number>();
  return {
    /** True when the same request was already handled this turn at the same progress mark (no file change since). */
    repeats(request: unknown, progress: number) {
      const key = JSON.stringify(request);
      if (handled.get(key) === progress) return true;
      handled.set(key, progress);
      return false;
    },
  };
}
