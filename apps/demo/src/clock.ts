/** The moment every demo starts at: the fake school's day (packages/fake-data), 10 in the morning. */
export const DEMO_START = Date.parse("2026-12-09T15:00:00Z");

/** Moves this page's or worker's clock by `offset` milliseconds, so the screens agree with the school. */
export function moveClock(offset: number) {
  const now = () => RealDate.now() + offset;
  const RealDate = Date;
  globalThis.Date = new Proxy(RealDate, {
    apply: () => new RealDate(now()).toString(),
    construct: (target, args: unknown[], newTarget: () => void) => {
      const date: unknown = Reflect.construct(target, args.length ? args : [now()], newTarget);
      return date instanceof RealDate ? date : new RealDate(now());
    },
    get: (target, key, receiver): unknown =>
      key === "now" ? now : Reflect.get(target, key, receiver),
  });
}
