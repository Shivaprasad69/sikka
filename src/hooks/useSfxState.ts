import { useEffect, useState } from 'react';
import { sfx } from '../lib/sfx';

export function useSfxState() {
  const [muted, setMuted] = useState(() => sfx.isMuted());
  const [volume, setVolume] = useState(() => sfx.getVolume());
  const [hapticsEnabled, setHapticsEnabled] = useState(() => sfx.isHapticsEnabled());

  useEffect(() => {
    return sfx.subscribe(() => {
      setMuted(sfx.isMuted());
      setVolume(sfx.getVolume());
      setHapticsEnabled(sfx.isHapticsEnabled());
    });
  }, []);

  return {
    muted,
    volume,
    hapticsEnabled,
    toggleMute: () => sfx.toggleMute(),
    setMuted: (next: boolean) => sfx.setMuted(next),
    setVolume: (next: number) => sfx.setVolume(next),
    toggleHaptics: () => sfx.toggleHaptics(),
    setHapticsEnabled: (next: boolean) => sfx.setHapticsEnabled(next),
  };
}
