type Lineage = {
  parents: Map<symbol, symbol>;
  pending: number;
};

type Position = { lineage: Lineage; id: symbol };

/** Track page identity for rollback without retaining the cache contents of earlier pages. */
export function createPageHistory() {
  const positions = new WeakMap<object, Position>();
  return {
    record(before: object, after: object): Position {
      const previous = positions.get(before);
      const parent = previous?.lineage.pending ? previous : undefined;
      const lineage = parent?.lineage ?? { parents: new Map(), pending: 0 };
      const id = Symbol();
      if (parent) lineage.parents.set(id, parent.id);
      lineage.pending++;
      const position = { lineage, id };
      positions.set(after, position);
      return position;
    },
    distance(page: object, ancestor: Position): number | undefined {
      const current = positions.get(page);
      if (!current || current.lineage !== ancestor.lineage) return undefined;
      let steps = 0;
      for (let id: symbol | undefined = current.id; id; id = current.lineage.parents.get(id)) {
        if (id === ancestor.id) return steps;
        steps++;
      }
      return undefined;
    },
    settle({ lineage }: Position) {
      if (--lineage.pending === 0) lineage.parents.clear();
    },
  };
}
