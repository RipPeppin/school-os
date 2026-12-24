import { errorKind } from "@school-os/contract";
import { QueryCache } from "@tanstack/react-query";

/** Drops the data of a refused query that asked for it (`forgetOnRefusal`). */
export const queryCache = () =>
  new QueryCache({
    onError: (error, query) => {
      if (query.meta?.["forgetOnRefusal"] && ["forbidden", "notFound"].includes(errorKind(error)))
        // Back to never loaded, so the screen shows what it shows when the first load is refused.
        query.setState({ data: undefined, dataUpdateCount: 0 });
    },
  });
