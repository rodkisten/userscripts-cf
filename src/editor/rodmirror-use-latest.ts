import { useRef } from "react";

/** Keeps a stable ref pointing to the latest callback or value. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);

  ref.current = value;

  return ref;
}
