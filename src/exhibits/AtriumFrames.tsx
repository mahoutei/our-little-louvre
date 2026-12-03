import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { AtriumFrameStyle, Collection } from '../../shared/types';
import { api, ApiError } from '../api/client';
import { Icon } from '../Icons';
import { parseCollection } from './collection';
import type { UploadDraft } from './UploadForm';

const loadUpload = () => import('./UploadForm');
const UploadForm = lazy(loadUpload);
const finishes = { bronze: 'Bronze', limestone: 'Limestone' } as const;

export function AtriumFrames({ collection, initialSlot, getToken, onChange, onClose, focusFallback }: {
  collection: Collection;
  initialSlot?: number;
  getToken: () => Promise<string | null>;
  onChange: (collection: Collection) => void;
  onClose: () => void;
  focusFallback: RefObject<HTMLElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [slotIndex, setSlotIndex] = useState(initialSlot);
  const [mode, setMode] = useState<'manage' | 'upload' | 'remove'>('manage');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const frames = collection.atriumFrames ?? [];
  const slot = frames.find((frame) => frame.slotIndex === slotIndex);
  const photo = collection.wing.alleys.find(({ index }) => index === 0)?.exhibits
    .find((exhibit) => exhibit.slotIndex === slotIndex);

  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
      if (document.activeElement !== previous || previous === document.body) focusFallback.current?.focus({ preventScroll: true });
    };
  }, [focusFallback]);

  useEffect(() => {
    content.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [slotIndex, mode, slot?.style, slot?.occupied]);

  function show(next: typeof mode, index = slotIndex) {
    setSlotIndex(index);
    setMode(next);
    setError(undefined);
  }

  async function change(save: (token: string) => Promise<Collection>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    let token: string | null = null;
    try {
      token = await getToken();
      if (!token) throw new Error('Your key has expired. Sign in again.');
      onChange(await save(token));
      setMode('manage');
    } catch (error) {
      if (token && error instanceof ApiError && error.status === 409) {
        const refresh = await api.collection(token).then(({ collection }) => parseCollection(collection)).catch(() => undefined);
        if (refresh) {
          onChange(refresh);
          const updated = refresh.atriumFrames?.find((frame) => frame.slotIndex === slotIndex);
          if (mode !== 'upload' || !updated?.style || updated.occupied) setMode('manage');
        }
      }
      setError(error instanceof ApiError && error.fields ? Object.values(error.fields).join(' ')
        : error instanceof Error ? error.message : 'The frame could not be changed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function setFinish(style: AtriumFrameStyle | null) {
    if (!slot || slot.style === style) return;
    void change(async (token) => parseCollection((await api.updateAtriumFrame(token, slot.slotIndex, style)).collection));
  }

  async function addPhoto(draft: UploadDraft) {
    if (!slot?.style || slot.occupied) return;
    await change(async (token) => {
      const { createPhoto } = await loadUpload();
      return (await createPhoto(token, draft, slot.slotIndex)).collection;
    });
  }

  return <dialog ref={dialog} className="exhibit-dialog exhibit-dialog--form atrium-dialog" aria-labelledby="atrium-title"
    onCancel={(event) => {
      event.preventDefault();
      if (busy) return;
      if (mode === 'manage') onClose();
      else show('manage');
    }}>
    <button type="button" className="icon-button dialog-close" onClick={onClose} disabled={busy} aria-label="Close Atrium frames"><Icon name="close" /></button>
    <div className="dialog-content" ref={content}>
      <div className="exhibit-form">
        <h2 id="atrium-title" ref={slot ? undefined : heading} tabIndex={-1}>Atrium frames</h2>
        {slot ? <div className="atrium-frame-detail">
          <button type="button" className="button button--text atrium-frame-back" disabled={busy}
            onClick={() => { show('manage'); setSlotIndex(undefined); }}><Icon name="back" /> All frames</button>
          <h3 ref={heading} tabIndex={-1}>
            {mode === 'upload' ? `Add photo to frame ${slot.slotIndex + 1}` : mode === 'remove' ? 'Remove this frame?' : `Frame ${slot.slotIndex + 1}`}
          </h3>
          {mode === 'remove' ? <>
            <p>The plinth will stay in the Atrium.{slot.occupied ? ' Your photograph will stay in the collection.' : ''}</p>
            <div className="button-row">
              <button type="button" className="button button--outline" disabled={busy} onClick={() => show('manage')}>Keep frame</button>
              <button type="button" className="button button--danger" disabled={busy} onClick={() => setFinish(null)}>{busy ? 'Removing…' : 'Confirm removal'}</button>
            </div>
          </> : mode === 'upload' ? <>
            <Suspense fallback={<p role="status">Opening the photo form…</p>}>
              <UploadForm busy={busy} onSubmit={addPhoto} />
            </Suspense>
            <button type="button" className="button button--text atrium-frame-back" disabled={busy} onClick={() => show('manage')}>Cancel</button>
          </> : <>
            <p role="status">{photo?.title ?? (slot.occupied ? 'A photograph is stored in this frame.' : slot.style ? 'This frame is empty.' : 'This frame has been removed.')}</p>
            <div className="button-row" role="group" aria-label={slot.style ? 'Frame finish' : 'Restore frame'}>
              {(Object.keys(finishes) as AtriumFrameStyle[]).map((style) => <button key={style} type="button"
                className={`button button--${slot.style === style ? 'gold' : 'outline'}`} disabled={busy}
                aria-pressed={slot.style ? slot.style === style : undefined} onClick={() => setFinish(style)}>
                {slot.style ? finishes[style] : `Restore as ${style}`}
              </button>)}
            </div>
            {slot.style && <div className="button-row">
              {!slot.occupied && <button type="button" className="button button--gold" disabled={busy} onClick={() => show('upload')}>Add photo</button>}
              <button type="button" className="button button--text" disabled={busy} onClick={() => show('remove')}>Remove frame</button>
            </div>}
            {busy && <p className="atrium-frame-progress" role="status">Saving frame…</p>}
          </>}
        </div> : <div className="atrium-frame-list" role="group" aria-label="Choose a frame">
          {frames.map((frame) => <button key={frame.slotIndex} type="button" className="button button--outline"
            onClick={() => show('manage', frame.slotIndex)}>
            <span>Frame {frame.slotIndex + 1}</span>
            <small>{frame.style ? `${finishes[frame.style]} · ${frame.occupied ? 'In use' : 'Empty'}` : 'Removed'}</small>
          </button>)}
        </div>}
        {error && <p className="exhibit-photo-error" role="alert">{error}</p>}
      </div>
    </div>
  </dialog>;
}
