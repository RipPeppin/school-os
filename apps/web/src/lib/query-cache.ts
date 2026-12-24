import { errorKind } from "@school-os/contract";
import { QueryCache } from "@tanstack/react-query";

/**
 * A refused query drops what it held: the server no longer gives this person that answer, and a
 * later failure must not bring it back.
 */
export const queryCache = () =>
  new QueryCache({
    onError: (error, query) => {
      if (["forbidden", "notFound"].includes(errorKind(error)))
        // Back to never loaded, so the screen shows what it shows when the first load is refused.
        query.setState({ data: undefined, dataUpdateCount: 0 });
    },
  });
