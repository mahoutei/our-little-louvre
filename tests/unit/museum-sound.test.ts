import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMuseumSound } from '../../src/audio/museumSound';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function gainNode() {
  return {
    gain: { value: 1, cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function bufferSource() {
  return {
    buffer: null as AudioBuffer | null,
    loop: false,
    onended: null as (() => void) | null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

class AudioContextDouble extends EventTarget {
  static instances: AudioContextDouble[] = [];
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  gains: ReturnType<typeof gainNode>[] = [];
  sources: ReturnType<typeof bufferSource>[] = [];

  constructor() {
    super();
    AudioContextDouble.instances.push(this);
  }

  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  close = vi.fn(async () => { this.state = 'closed'; });
  decodeAudioData = vi.fn(async () => ({} as AudioBuffer));

  createGain() {
    const node = gainNode();
    this.gains.push(node);
    return node;
  }

  createBufferSource() {
    const source = bufferSource();
    this.sources.push(source);
    return source;
  }
}

describe('museum sound', () => {
  const visibility = { hidden: false };
  const fetchAudio = vi.fn(async (_url: string, _init?: RequestInit) => new Response(new ArrayBuffer(1)));
  const report = vi.fn();

  beforeEach(() => {
    AudioContextDouble.instances = [];
    visibility.hidden = false;
    fetchAudio.mockReset();
    report.mockReset();
    vi.stubGlobal('document', visibility);
    vi.stubGlobal('AudioContext', AudioContextDouble);
    vi.stubGlobal('fetch', fetchAudio);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function optIn() {
    const sound = createMuseumSound(report);
    sound.setScene('courtyard');
    sound.toggle();
    return { sound, context: AudioContextDouble.instances[0] };
  }

  it('leaves the audio context and assets untouched until an explicit opt-in', async () => {
    const sound = createMuseumSound(report);
    sound.setScene('gallery');
    sound.setVisibility();
    sound.playLatch();
    expect(AudioContextDouble.instances).toHaveLength(0);
    expect(fetchAudio).not.toHaveBeenCalled();

    sound.toggle();
    expect(AudioContextDouble.instances).toHaveLength(1);
    expect(AudioContextDouble.instances[0].resume).toHaveBeenCalledTimes(1);
    expect(fetchAudio).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenLastCalledWith('loading');
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));
    sound.dispose();
  });

  it('crossfades the room tones, ducks the gallery for a letter, and silences a silent scene', async () => {
    const { sound, context } = optIn();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));

    const [output, courtyard, gallery] = context.gains;
    const target = (node: ReturnType<typeof gainNode>) => node.gain.setTargetAtTime.mock.lastCall?.[0];
    expect(target(courtyard)).toBeGreaterThan(0);
    expect(target(gallery)).toBe(0);

    sound.setScene('gallery');
    expect(target(courtyard)).toBe(0);
    const galleryLevel = target(gallery);
    expect(galleryLevel).toBeGreaterThan(0);

    sound.setScene('letter');
    expect(target(gallery)).toBeGreaterThan(0);
    expect(target(gallery)).toBeLessThan(galleryLevel);

    sound.setScene('silent');
    expect(output.gain.value).toBe(0);
    sound.playLatch();
    expect(context.sources.every((source) => source.loop)).toBe(true);
    sound.dispose();
  });

  it('never replays a latch requested before its buffer is ready', async () => {
    const latchResponse = deferred<Response>();
    fetchAudio.mockImplementation((url) => url.endsWith('/latch.wav')
      ? latchResponse.promise
      : Promise.resolve(new Response(new ArrayBuffer(1))));
    const { sound, context } = optIn();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));

    sound.playLatch();
    expect(context.sources.every((source) => source.loop)).toBe(true);
    latchResponse.resolve(new Response(new ArrayBuffer(1)));
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(3));
    expect(context.sources.every((source) => source.loop)).toBe(true);

    sound.playLatch();
    const latch = context.sources.find((source) => !source.loop);
    expect(latch?.start).toHaveBeenCalledTimes(1);
    visibility.hidden = true;
    sound.setVisibility();
    expect(latch?.stop).toHaveBeenCalledTimes(1);
    sound.dispose();
  });

  it('keeps the ambience on when the optional latch cannot start', async () => {
    const { sound, context } = optIn();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));
    const create = vi.spyOn(context, 'createBufferSource').mockImplementationOnce(() => {
      throw new Error('Could not create another source');
    });

    expect(sound.playLatch).not.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenLastCalledWith('on');
    sound.dispose();
  });

  it('does not let a pending decode undo a mute', async () => {
    const audio = deferred<AudioBuffer>();
    const { sound, context } = optIn();
    context.decodeAudioData.mockReturnValue(audio.promise);
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledTimes(3));

    sound.toggle();
    audio.resolve({} as AudioBuffer);
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchAudio.mock.calls.every(([, init]) => init?.signal?.aborted)).toBe(true);
    expect(context.close).toHaveBeenCalledTimes(1);
    expect(context.sources).toHaveLength(0);
    expect(report).toHaveBeenLastCalledWith('off');
  });

  it('holds the volume at zero if the page hides during decoding', async () => {
    const audio = deferred<AudioBuffer>();
    const { sound, context } = optIn();
    context.decodeAudioData.mockReturnValue(audio.promise);
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalled());

    visibility.hidden = true;
    sound.setVisibility();
    expect(context.suspend).toHaveBeenCalledTimes(1);
    audio.resolve({} as AudioBuffer);
    await Promise.resolve();
    await Promise.resolve();
    expect(context.gains[0].gain.value).toBe(0);

    visibility.hidden = false;
    sound.setVisibility();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));
    expect(context.resume).toHaveBeenCalledTimes(2);
    expect(context.gains[0].gain.value).toBeGreaterThan(0);
    sound.dispose();
  });

  it('offers a retry when the browser blocks a visible return', async () => {
    const { sound, context } = optIn();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));

    visibility.hidden = true;
    sound.setVisibility();
    context.resume.mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    visibility.hidden = false;
    sound.setVisibility();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(report).toHaveBeenLastCalledWith('unavailable');
    expect(context.close).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    sound.toggle();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('on'));
    expect(AudioContextDouble.instances).toHaveLength(2);
    sound.dispose();
  });

  it('offers a retry if either ambience file fails to load', async () => {
    fetchAudio.mockResolvedValueOnce(new Response(null, { status: 503 }));
    const { sound, context } = optIn();
    await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith('unavailable'));
    expect(context.close).toHaveBeenCalledTimes(1);
    sound.dispose();
  });
});
