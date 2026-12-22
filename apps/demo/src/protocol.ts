// What the demo's page, its worker and its other tabs say to each other.

export type Call = {
  id: string;
  method: string;
  path: string;
  headers: [string, string][];
  body: ArrayBuffer | undefined;
};
export type Answer = {
  id: string;
  status: number;
  headers: [string, string][];
  body: ArrayBuffer;
};

/** From the page to its worker. */
export type ToWorker = { kind: "call"; call: Call } | { kind: "startOver" };
/** From the worker to its page. */
export type FromWorker =
  | { kind: "progress"; percent: number }
  | { kind: "ready"; clockOffset: number }
  | { kind: "answer"; answer: Answer }
  | { kind: "failed" }
  | { kind: "reload" };

/** What the page offers the app in its frame. */
export type DemoHost = {
  clockOffset: number;
  call: (call: Omit<Call, "id">) => Promise<Answer>;
  /** The app moved to this address. */
  moved: () => void;
  uploadRefused: () => void;
};
