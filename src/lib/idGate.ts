/**
 * Holds events tagged with an id until the id we care about is known, then forwards
 * only that id's events. Lets a listener be registered before the thing that emits
 * (e.g. a terminal) exists, so its first output is not lost.
 */
export function idGate<T>() {
  let target: number | undefined;
  let sink: ((value: T) => void) | undefined;
  const early: Array<[number, T]> = [];
  return {
    push(id: number, value: T): void {
      if (!sink) early.push([id, value]);
      else if (id === target) sink(value);
    },
    open(id: number, onValue: (value: T) => void): void {
      target = id;
      sink = onValue;
      for (const [from, value] of early.splice(0)) if (from === id) onValue(value);
    },
  };
}
