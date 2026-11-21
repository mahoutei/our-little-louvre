import { useLayoutEffect, useState } from 'react';
import { createMuseumSound, type MuseumSoundScene, type MuseumSoundStatus } from './museumSound';

export function useMuseumSound(scene: MuseumSoundScene) {
  const [status, setStatus] = useState<MuseumSoundStatus>('off');
  const [sound] = useState(() => createMuseumSound(setStatus));

  useLayoutEffect(() => {
    sound.setScene(scene);
  }, [scene, sound]);

  useLayoutEffect(() => {
    document.addEventListener('visibilitychange', sound.setVisibility);
    return () => {
      document.removeEventListener('visibilitychange', sound.setVisibility);
      sound.dispose();
    };
  }, [sound]);

  return { status, toggle: sound.toggle, playLatch: sound.playLatch };
}
