/** Transport supplied by the Broto script context. No credentials are stored here. */
export interface X2Http {
  request(
    url: RequestInfo | URL,
    options?: RequestInit & {
      timeoutMs?: number;
      transport?: "auto" | "gm" | "fetch";
      cacheMode?: "on" | "off";
    },
  ): Promise<Response>;
}

export interface XOperation<Input> {
  readonly name: string;
  readonly id: string;
  readonly variables: (input: Input) => Record<string, unknown>;
  readonly features?: Readonly<Record<string, boolean>>;
  readonly fieldToggles?: Readonly<Record<string, boolean>>;
}

export function defineOperation<Input>(
  name: string,
  id: string,
  variables: (input: Input) => Record<string, unknown>,
  options: { features?: Record<string, boolean>; fieldToggles?: Record<string, boolean> } = {},
): XOperation<Input> {
  return Object.freeze({ name, id, variables, ...options });
}

export type XEntity = {
  id: string;
  kind: "tweet" | "user" | "trend";
  text?: string;
  handle?: string;
  raw: Record<string, unknown>;
};
