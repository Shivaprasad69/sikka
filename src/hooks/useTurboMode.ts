import { useCallback, useState } from 'react';

const TURBO_STORAGE_KEY = 'sikka_turbo_mode';

export function useTurboMode() {
  const [turbo, setTurboState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TURBO_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const setTurbo = useCallback((next: boolean) => {
    setTurboState(next);
    try {
      localStorage.setItem(TURBO_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTurbo = useCallback(() => {
    setTurbo(!turbo);
  }, [setTurbo, turbo]);

  return { turbo, setTurbo, toggleTurbo };
}
