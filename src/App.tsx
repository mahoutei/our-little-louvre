import { useCollectionRefresh } from './exhibits/useCollectionRefresh';
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import type { Collection, WingAlley } from '../shared/types';
import { api } from './api/client';
import { demoCollection } from './api/demo';
import { useMuseumSound } from './audio/useMuseumSound';
import { useAuth } from './auth/AuthProvider';
import { AtriumFrames } from './exhibits/AtriumFrames';
import { parseCollection } from './exhibits/collection';
import { ExhibitPanel } from './exhibits/ExhibitPanel';
import { loadManifest } from './exhibits/manifest';
import type { DisplayExhibit } from './exhibits/manifest';
import { PhotoIndex } from './exhibits/PhotoIndex';
import { Icon } from './Icons';
import { Welcome } from './Welcome';
import { gsap, useMuseumMotion } from './motion';
import type { Room } from './museum/layout';
import { modelUrl } from './museum/layout';
import { visibleWingRooms } from './museum/wingLayout';

const loadMuseum = () => import('./museum/Museum');
const createMuseum = () => lazy(loadMuseum);
type View = 'welcome' | 'museum' | 'photos';

function RoomReveal({ room }: { room: Room }) {
  const veil = useRef<HTMLDivElement>(null);
  useMuseumMotion(veil, () => {
    gsap.fromTo(veil.current, { opacity: room === 'gallery' ? 0.66 : 0.78 },
      { opacity: 0, duration: 0.54, ease: 'power2.out', clearProps: 'opacity' });
  });
  return <div ref={veil} className={`room-reveal room-reveal--${room}`} aria-hidden="true" />;
}

class MuseumBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('The museum walkthrough could not open.', error);
    this.props.onFailure();
  }
  render() { return this.state.failed ? null : this.props.children; }
}

const ROOM_LABELS: Record<Room, { title: string; loading: string }> = {
  courtyard: { title: 'The Courtyard', loading: 'Opening the courtyard…' },
  gallery: { title: 'The Gallery of Us', loading: 'Opening the gallery…' },
};
const SOUND_ACTION = {
  off: 'Enable sound',
  loading: 'Cancel sound setup',
  on: 'Turn sound off',
  unavailable: 'Retry sound',
};

export function App() {
  const auth = useAuth();
  const { demo, token: getToken } = auth;
  const [Museum, setMuseum] = useState(createMuseum);
  const [view, setView] = useState<View>('welcome');
  const [room, setRoom] = useState<Room>('courtyard');
  const [ready, setReady] = useState<Room>();
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [collection, setCollection] = useState<Collection>();
  const [contentFailed, setContentFailed] = useState(false);
  const [selection, setSelection] = useState<{ exhibit: DisplayExhibit; letter?: boolean }>();
  const [atriumPanel, setAtriumPanel] = useState<{ initialSlot?: number }>();
  const [visited, setVisited] = useState(false);
  const [visitWingRooms, setVisitWingRooms] = useState<WingAlley[]>();
  const [reset, setReset] = useState(0);
  const [doorRequest, setDoorRequest] = useState(0);
  const [revealing, setRevealing] = useState(false);
  const [atDoor, setAtDoor] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [readingLetter, setReadingLetter] = useState(false);
  const load = useRef<Promise<Collection> | undefined>(undefined);
  const returnFromPhotos = useRef<'welcome' | 'museum'>('welcome');
  const region = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const hasLeftWelcome = useRef(false);
  const unlockRequested = useRef(false);
  const retryAttempt = useRef(0);
  const manifest = collection?.manifest;
  const wing = collection?.wing;
  const atriumFrames = collection?.atriumFrames;
  const selectedFrame = !demo && atriumFrames && selection
    ? wing?.alleys.find(({ index }) => index === 0)?.exhibits.find(({ id }) => id === selection.exhibit.id)?.slotIndex
    : undefined;
  const wingRooms = useMemo(() => visibleWingRooms(wing), [wing]);
  const { status: soundStatus, toggle: toggleSound, playLatch } = useMuseumSound(
    view !== 'museum' || failed || !ready ? 'silent' : ready === 'gallery' && readingLetter ? 'letter' : ready,
  );

  function showView(value: View) {
    if (value !== 'welcome') hasLeftWelcome.current = true;
    setMenuOpen(false);
    setView(value);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    region.current?.focus({ preventScroll: true });
  }, [view, room]);

  useEffect(() => {
    if (!menuOpen) return;
    const dismissOutside = (event: MouseEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setMenuOpen(false);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    document.addEventListener('click', dismissOutside);
    document.addEventListener('keydown', dismissWithEscape);
    return () => {
      document.removeEventListener('click', dismissOutside);
      document.removeEventListener('keydown', dismissWithEscape);
    };
  }, [menuOpen]);

  const loadCollection = useCallback(() => {
    if (load.current) return load.current;
    setContentFailed(false);
    const run = (async () => {
      if (demo) return demoCollection(await loadManifest());
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Sign in again.');
      const result = await api.collection(token);
      return parseCollection(result.collection);
    })();
    load.current = run;
    void run.then((next) => setCollection(next), () => {
      load.current = undefined;
      setContentFailed(true);
    });
    return run;
  }, [demo, getToken]);

  useEffect(() => { void loadCollection(); }, [loadCollection]);

  function retryCollection() {
    load.current = undefined;
    void loadCollection();
  }

  function browse() {
    if (view !== 'photos') returnFromPhotos.current = view === 'museum' ? 'museum' : 'welcome';
    void loadCollection();
    showView('photos');
  }

  function start(cinematic: boolean) {
    setRevealing(cinematic);
    void loadCollection();
    preload(modelUrl(room), { as: 'fetch', crossOrigin: 'anonymous' });
    setFailed(false);
    setVisited(true);
    showView('museum');
  }

  function welcome() {
    retryAttempt.current++;
    unlockRequested.current = false;
    setRetrying(false);
    setVisited(false);
    setVisitWingRooms(undefined);
    setReady(undefined);
    setFailed(false);
    setRoom('courtyard');
    setAtDoor(false);
    setUnlocking(false);
    showView('welcome');
  }

  async function retryWalkthrough() {
    const attempt = ++retryAttempt.current;
    setRetrying(true);
    try {
      const { clearRoomModel } = await loadMuseum();
      if (attempt !== retryAttempt.current) return;
      clearRoomModel(room);
      region.current?.focus({ preventScroll: true });
      setMuseum(createMuseum);
      setAtDoor(false);
      setFailed(false);
      setVisited(true);
    } catch {
      if (attempt === retryAttempt.current) window.location.reload();
    } finally {
      if (attempt === retryAttempt.current) setRetrying(false);
    }
  }

  const openExhibit = useCallback((exhibit: DisplayExhibit, letter?: boolean) => setSelection({ exhibit, letter }), []);
  const openAtriumFrame = useCallback((initialSlot: number) => setAtriumPanel({ initialSlot }), []);
  async function addWallFrame(index:number) {
    const token=await getToken();
    if (!token) throw new Error('Your key has expired. Sign in again.');
    applyCollectionChange(parseCollection((await api.addWallFrame(token,index)).collection));
  }

  function applyCollectionChange(next: Collection, removed = false) {
    load.current = Promise.resolve(next);
    if (visited) setVisitWingRooms((previous) => visibleWingRooms(next.wing, previous ?? wingRooms));
    setCollection(next);
    setSelection((current) => {
      if (!current || removed) return undefined;
      const match = ({ id }: DisplayExhibit) => id === current.exhibit.id;
      const exhibit = next.manifest.exhibits.find(match)
        ?? next.wing.alleys.flatMap(({ exhibits }) => exhibits).find(match);
      return exhibit ? { ...current, exhibit } : undefined;
    });
  }
  useCollectionRefresh(demo ? undefined : collection, async () => {
    const token = await getToken();
    if (token) return parseCollection((await api.collection(token)).collection);
  }, applyCollectionChange);
  const unlockDoor = useCallback(() => {
    if (unlockRequested.current) return;
    unlockRequested.current = true;
    setUnlocking(true);
    playLatch();
  }, [playLatch]);
  const enterGallery = useCallback(() => {
    setRoom('gallery');
    setAtDoor(false);
    setUnlocking(false);
  }, []);
  const finishReveal = useCallback(() => setRevealing(false), []);
  const failWalkthrough = useCallback(() => {
    setRevealing(false);
    unlockRequested.current = false;
    setFailed(true);
    setReady(undefined);
    setVisited(false);
    setUnlocking(false);
  }, []);
  const loading = !failed && ready !== room;
  const roomLabel = ROOM_LABELS[room];
  const soundControl = <button className="masthead-link" type="button" onClick={toggleSound}>
    <Icon name="sound" size={17} /> {SOUND_ACTION[soundStatus]}
  </button>;

  return (
    <div className={`app app--${view}`}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      {view !== 'welcome' && !revealing && <header className="masthead">
        <button className="wordmark" onClick={welcome} aria-label="Our Little Louvre, welcome">
          <img src="/temple.svg" alt="" width="35" height="35" /> <span>Our Little Louvre</span>
        </button>
        {view === 'museum' ? <div ref={menu} className="visit-menu" onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
        }}>
          <button ref={menuButton} className="button button--glass" type="button" aria-expanded={menuOpen} aria-controls="visit-options"
            onClick={() => setMenuOpen(!menuOpen)}><Icon name={menuOpen ? 'close' : 'menu'} /> Visit menu</button>
          <nav id="visit-options" className="visit-menu-panel" aria-label="Museum" hidden={!menuOpen}>
            <button className="masthead-link" type="button" onClick={browse}><Icon name="collection" /> Browse photos</button>
            {!demo && atriumFrames && <button className="masthead-link" type="button" onClick={() => {
              menuButton.current?.focus({ preventScroll: true });
              setMenuOpen(false);
              setAtriumPanel({});
            }}><Icon name="collection" /> Atrium frames</button>}
            <button className="masthead-link" type="button" disabled={loading || failed || unlocking} onClick={() => {
              setReset((current) => current + 1);
              setMenuOpen(false);
              menuButton.current?.focus();
            }}><Icon name="reset" /> Reset view</button>
            {soundControl}
            {!demo && <a className="masthead-link" href="/studio">Private studio</a>}
            {!demo && <button className="masthead-link" type="button" onClick={() => void auth.signOut()}>Sign out</button>}
          </nav>
        </div> : <nav className="masthead-actions" aria-label="Museum">
          <button className="masthead-link" onClick={() => showView(returnFromPhotos.current)}><Icon name="back" /> {returnFromPhotos.current === 'museum' ? 'Back to museum' : 'Back to invitation'}</button>
          {!auth.demo && <a className="masthead-link masthead-link--quiet" href="/studio">Private studio</a>}
        </nav>}
      </header>}
      {view === 'welcome' && <Welcome focusRegion={region} animateEntrance={!hasLeftWelcome.current}
        onStart={start} onBrowse={browse} soundControl={soundControl} />}
      {view === 'photos' && (
        <div className="photo-shell" ref={region as React.RefObject<HTMLDivElement>} tabIndex={-1}>
          {manifest ? <PhotoIndex galleries={collection?.galleries} manifest={manifest} wingRooms={wingRooms} onOpen={openExhibit} /> : <main id="main-content" className="center-state">
            {contentFailed ? <><h1>The photos couldn’t load</h1><button className="button button--gold" onClick={retryCollection}>Try again</button></> : <p role="status">Opening the collection…</p>}
          </main>}
        </div>
      )}
      {(view === 'museum' || visited) && (
        <main className={`walkthrough${menuOpen ? ' walkthrough--menu' : ''}`} id={view === 'museum' ? 'main-content' : undefined} ref={view === 'museum' ? region : undefined} tabIndex={-1} hidden={view !== 'museum'}>
          {menuOpen && <div className="visit-menu-backdrop" aria-hidden="true" onPointerDown={(event) => event.preventDefault()} />}
          {visited && !failed && <MuseumBoundary onFailure={failWalkthrough}>
            <Suspense fallback={null}>
              <Museum room={room} onAddWallFrame={demo ? undefined : addWallFrame} galleries={collection?.galleries} manifest={manifest} wingRooms={visitWingRooms ?? wingRooms}
                revealing={revealing} onRevealEnd={finishReveal}
                active={view === 'museum' && !revealing && !selection && !atriumPanel && !loading && !unlocking && !menuOpen} visible={view === 'museum'} reset={reset}
                atriumFrames={atriumFrames} onOpenAtriumFrame={!demo && atriumFrames ? openAtriumFrame : undefined}
                doorRequest={doorRequest} unlocking={unlocking} onDoorProximity={setAtDoor} onUnlock={unlockDoor}
                onReady={setReady} onDoorOpened={enterGallery} onOpen={openExhibit} onFailure={failWalkthrough} />
            </Suspense>
          </MuseumBoundary>}
          {revealing && <div className={`temple-title${loading ? '' : ' temple-title--ready'}`} role="status">
            Our Little Louvre{loading && <span className="entry-sr-only">{roomLabel.loading}</span>}
          </div>}
          {loading && !revealing && <div className="walkthrough-state" role="status"><span className="loading-ring" />{roomLabel.loading}</div>}
          {failed && <div className="walkthrough-state">
            <h1>The walkthrough is unavailable</h1>
            <div className="button-row walkthrough-recovery">
              <button className="button button--gold" disabled={retrying} onClick={retryWalkthrough}><Icon name="reset" /> {retrying ? 'Reopening…' : 'Retry walkthrough'}</button>
              <button className="button button--outline" onClick={browse}>Browse photos <Icon name="arrow" /></button>
            </div>
          </div>}
          {!loading && !failed && <>
            <RoomReveal key={room} room={room} />
            {revealing ? <div className="scene-actions">
              <button className="button button--glass" type="button" onClick={finishReveal}>Skip reveal</button>
            </div> : <div className="scene-caption"><h1>{roomLabel.title}</h1></div>}
            {room === 'courtyard' && !revealing && <div className="scene-actions">
              <button className="button button--gold" type="button" autoFocus={atDoor} disabled={unlocking}
                onClick={atDoor ? unlockDoor : () => setDoorRequest((current) => current + 1)}>
                <Icon name="key" />{unlocking ? 'Unlocking…' : atDoor ? 'Use brass key' : 'Approach the temple doors'}
              </button>
            </div>}
            {room === 'courtyard' && !revealing && atDoor && !unlocking && <p className="door-prompt">Press <kbd>E</kbd> or select Use brass key.</p>}
            {room === 'gallery' && contentFailed && <aside className="content-error">The exhibits couldn’t load. <button onClick={retryCollection}>Try again</button></aside>}
          </>}
        </main>
      )}
      {selection && <ExhibitPanel key={selection.exhibit.id} exhibit={selection.exhibit} startWithLetter={selection.letter} onClose={() => setSelection(undefined)}
        onLetterVisibilityChange={setReadingLetter}
        onManageFrame={selectedFrame === undefined ? undefined : () => {
          setSelection(undefined);
          openAtriumFrame(selectedFrame);
        }}
        focusFallback={region} photoEditing={demo ? undefined : { getToken, onChange: applyCollectionChange }}
        letter={selection.exhibit.id === manifest?.finale.exhibitId ? manifest.finale.letterParagraphs : undefined}
        letterTitle={manifest?.finale.letterTitle} />}
      {atriumPanel && collection && !demo && <AtriumFrames collection={collection} initialSlot={atriumPanel.initialSlot}
        getToken={getToken} onChange={applyCollectionChange} onClose={() => setAtriumPanel(undefined)} focusFallback={region} />}
    </div>
  );
}
