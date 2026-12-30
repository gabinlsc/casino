'use client';

import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isMuted, onMuteChange, setMuted, sfx, unlockAudio } from '@/lib/sound';

export function SoundToggle() {
  const [muted, setLocal] = useState(false);
  useEffect(() => {
    setLocal(isMuted());
    return onMuteChange(() => setLocal(isMuted()));
  }, []);
  return (
    <button
      className="btn btn-dark !px-3"
      aria-label={muted ? 'Activer le son' : 'Couper le son'}
      aria-pressed={muted}
      title={muted ? 'Activer le son' : 'Couper le son'}
      onClick={() => {
        const next = !muted;
        setMuted(next);
        if (!next) {
          unlockAudio();
          sfx.chip();
        }
      }}
    >
      {muted ? (
        <VolumeX className="h-5 w-5" strokeWidth={2.2} aria-hidden />
      ) : (
        <Volume2 className="h-5 w-5" strokeWidth={2.2} aria-hidden />
      )}
    </button>
  );
}
