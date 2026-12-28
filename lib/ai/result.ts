/** What an AI route answers. Shared by the server and the browser. */
export type AiSuccess<T> = {
  ok: true;
  data: T;
  model: string;
  /** Total waiting time, including a failed first try. */
  ms: number;
  usage: { inputTokens: number; outputTokens: number };
};

export type AiFailure = {
  ok: false;
  /**
   * busy: too many requests, worth waiting for. setup: the key or model is wrong, so trying again
   * will not help. failed: anything else.
   */
  kind: "busy" | "setup" | "failed";
  error: string;
  retryAfterMs?: number;
};

export type AiResult<T> = AiSuccess<T> | AiFailure;
