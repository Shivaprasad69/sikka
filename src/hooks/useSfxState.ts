import { useEffect, useState } from 'react';
import { sfx } from '../lib/sfx';

export function useSfxState() {
  const [muted, setMuted] = useState(() => sfx.isMuted());
  const [volume, setVolume] = useState(() => sfx.getVolume());

  useEffect(() => {
    return sfx.subscribe(() => {
      setMuted(sfx.isMuted());
      setVolume(sfx.getVolume());
    });
  }, []);

  return {
    muted,
    volume,
    toggleMute: () => sfx.toggleMute(),
    setMuted: (next: boolean) => sfx.setMuted(next),
    setVolume: (next: number) => sfx.setVolume(next),
  };
}
