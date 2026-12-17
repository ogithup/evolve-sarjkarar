import { useEffect, useState } from 'react';

/** The value after it has stayed the same for `ms`; the first one at once. */
export function useDebounced<T>(value: T, ms: number): T {
  const [out, setOut] = useState(value);
  useEffect(() => { const id = setTimeout(() => setOut(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return out;
}
