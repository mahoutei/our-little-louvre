export type MuseumSoundScene = 'silent' | 'courtyard' | 'gallery' | 'letter';
export type MuseumSoundStatus = 'off' | 'loading' | 'on' | 'unavailable';

const levels = {
  courtyard: [0.38, 0],
  gallery: [0, 0.34],
  letter: [0, 0.09],
};
const audioPath = `${import.meta.env.BASE_URL}media/after-hours-audio/`;

type Loop = { source: AudioBufferSourceNode; gain: GainNode };

type Session = {
  context: AudioContext;
  output: GainNode;
  abort: AbortController;
  awake: boolean;
  revision: number;
  onStateChange: () => void;
  resumeTimer?: ReturnType<typeof setTimeout>;
  loadTimer?: ReturnType<typeof setTimeout>;
  buffers?: [AudioBuffer, AudioBuffer];
  loops: Loop[];
  latchBuffer?: AudioBuffer;
  latch?: AudioBufferSourceNode;
};

async function loadAudio({ context, abort }: Session, name: string) {
  const response = await fetch(`${audioPath}${name}.wav`, { signal: abort.signal });
  if (!response.ok) throw new Error(`Could not load museum sound: ${name}`);
  const bytes = await response.arrayBuffer();
  abort.signal.throwIfAborted();
  return context.decodeAudioData(bytes);
}

function stopSource(source: AudioBufferSourceNode) {
  source.onended = null;
  source.disconnect();
  source.stop();
}

function silence(session: Session) {
  session.output.gain.value = 0;
  for (const { gain } of session.loops) {
    gain.gain.cancelScheduledValues(0);
    gain.gain.value = 0;
  }
  if (session.latch) {
    stopSource(session.latch);
    session.latch = undefined;
  }
}

function startLoop(session: Session, buffer: AudioBuffer) {
  const { context, output } = session;
  const gain = context.createGain();
  gain.gain.value = 0;
  gain.connect(output);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(gain);
  source.start();
  session.loops.push({ source, gain });
}

export function createMuseumSound(report: (status: MuseumSoundStatus) => void) {
  let status: MuseumSoundStatus = 'off';
  let scene: MuseumSoundScene = 'silent';
  let session: Session | undefined;

  function publish(next: MuseumSoundStatus) {
    if (status === next) return;
    status = next;
    report(next);
  }

  function stop() {
    const current = session;
    if (!current) return;
    session = undefined;
    current.abort.abort();
    clearTimeout(current.resumeTimer);
    clearTimeout(current.loadTimer);
    current.context.removeEventListener('statechange', current.onStateChange);
    silence(current);
    for (const { source, gain } of current.loops) {
      stopSource(source);
      gain.disconnect();
    }
    current.output.disconnect();
    void current.context.close().catch(() => {});
  }

  function fail(current: Session) {
    if (session !== current) return;
    stop();
    publish('unavailable');
  }

  function canPlay(current: Session) {
    return current.awake && current.context.state === 'running' && !document.hidden;
  }

  function render(current: Session) {
    if (session !== current) return;
    try {
      const ready = canPlay(current) && current.buffers;
      if (!ready || scene === 'silent') {
        silence(current);
      } else {
        if (!current.loops.length) {
          for (const buffer of ready) startLoop(current, buffer);
        }
        const time = current.context.currentTime;
        const mix = levels[scene];
        current.loops.forEach(({ gain }, index) => {
          gain.gain.cancelScheduledValues(time);
          gain.gain.setTargetAtTime(mix[index], time, 0.18);
        });
        current.output.gain.value = 1;
      }
      if (ready) publish('on');
    } catch {
      fail(current);
    }
  }

  function wake(current: Session) {
    const revision = ++current.revision;
    const stillCurrent = () => session === current && revision === current.revision;
    clearTimeout(current.resumeTimer);
    // Browsers may leave resume pending while waiting for a user gesture.
    current.resumeTimer = setTimeout(() => {
      if (stillCurrent()) fail(current);
    }, 2500);
    void current.context.resume().then(() => {
      if (!stillCurrent() || document.hidden) return;
      clearTimeout(current.resumeTimer);
      if (current.context.state !== 'running') {
        fail(current);
        return;
      }
      current.awake = true;
      render(current);
    }).catch(() => {
      if (stillCurrent()) fail(current);
    });
  }

  function toggle() {
    if (session) {
      stop();
      publish('off');
      return;
    }
    if (document.hidden) return;

    const Context = globalThis.AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    let context: AudioContext | undefined;
    try {
      if (!Context) throw new Error('Web Audio is unavailable');
      context = new Context();
      const output = context.createGain();
      const current: Session = {
        context,
        output,
        abort: new AbortController(),
        awake: false,
        revision: 0,
        loops: [],
        onStateChange: () => {
          if (current.awake && !document.hidden && current.context.state !== 'running') fail(current);
        },
      };
      session = current;
      output.gain.value = 0;
      output.connect(context.destination);
      context.addEventListener('statechange', current.onStateChange);
      publish('loading');
      wake(current);

      current.loadTimer = setTimeout(() => fail(current), 8000);
      void Promise.all([loadAudio(current, 'courtyard'), loadAudio(current, 'gallery')]).then((buffers) => {
        if (session !== current) return;
        clearTimeout(current.loadTimer);
        current.buffers = buffers;
        render(current);
      }).catch(() => fail(current));

      void loadAudio(current, 'latch').then((buffer) => {
        if (session === current) current.latchBuffer = buffer;
      }).catch(() => {});
    } catch {
      if (session) {
        fail(session);
      } else {
        void context?.close().catch(() => {});
        publish('unavailable');
      }
    }
  }

  function setVisibility() {
    const current = session;
    if (!current) return;
    if (!document.hidden) {
      wake(current);
      return;
    }
    const revision = ++current.revision;
    current.awake = false;
    clearTimeout(current.resumeTimer);
    silence(current);
    void current.context.suspend().catch(() => {
      if (revision === current.revision) fail(current);
    });
  }

  function playLatch() {
    const current = session;
    if (!current?.latchBuffer || status !== 'on' || scene === 'silent' || !canPlay(current)) return;
    let latch: AudioBufferSourceNode | undefined;
    try {
      if (current.latch) {
        stopSource(current.latch);
        current.latch = undefined;
      }
      const source = current.context.createBufferSource();
      latch = source;
      source.buffer = current.latchBuffer;
      source.connect(current.output);
      source.onended = () => {
        if (current.latch === source) current.latch = undefined;
        source.disconnect();
      };
      source.start();
      current.latch = source;
    } catch {
      latch?.disconnect();
    }
  }

  return {
    setScene(next: MuseumSoundScene) {
      if (scene === next) return;
      scene = next;
      if (session) render(session);
    },
    setVisibility,
    playLatch,
    toggle,
    dispose() {
      stop();
      status = 'off';
    },
  };
}
