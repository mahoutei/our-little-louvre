import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Collection } from '../../shared/types';
import { api, ApiError } from '../api/client';
import { Icon } from '../Icons';
import { gsap, useMuseumMotion } from '../motion';
import { parseCollection } from './collection';
import type { DisplayExhibit } from './manifest';

type Props = {
  exhibit: DisplayExhibit;
  letter?: string[];
  letterTitle?: string;
  startWithLetter?: boolean;
  focusFallback?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onManageFrame?: () => void;
  onLetterVisibilityChange?: (visible: boolean) => void;
  photoEditing?: {
    getToken: () => Promise<string | null>;
    onChange: (collection: Collection, removed: boolean) => void;
  };
};

export function ExhibitPanel({ exhibit, letter, letterTitle, startWithLetter, focusFallback, onClose, onManageFrame, onLetterVisibilityChange, photoEditing }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [showLetter, setShowLetter] = useState(Boolean(startWithLetter || (letter && !exhibit.published)));
  const [failedImage, setFailedImage] = useState<{ full: string; fallback?: string }>();
  const imageSource = failedImage?.full === exhibit.imageUrl ? failedImage.fallback : exhibit.imageUrl;
  const editVersion = useRef(exhibit.updatedAt);
  const [mode, setMode] = useState<'view' | 'edit' | 'remove' | 'removeFrame'>('view');
  const [editor, setEditor] = useState<typeof import('./ExhibitEditor')>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const readingLetter = showLetter && Boolean(letter);

  useMuseumMotion(dialog, () => {
    if (readingLetter) gsap.from(title.current, { opacity: 0.5, duration: 0.32, ease: 'power2.out', clearProps: 'opacity' });
  }, [readingLetter]);

  useEffect(() => {
    if (!readingLetter || !onLetterVisibilityChange) return;
    onLetterVisibilityChange(true);
    return () => onLetterVisibilityChange(false);
  }, [readingLetter, onLetterVisibilityChange]);

  useEffect(() => {
    const element = dialog.current!;
    const previous = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) previous.focus();
      else focusFallback?.current?.focus({ preventScroll: true });
    };
  }, [focusFallback]);

  useEffect(() => {
    content.current?.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [showLetter, mode]);

  function show(next: typeof mode) {
    setError(undefined);
    if (next !== 'view') editVersion.current = exhibit.updatedAt;
    setMode(next);
  }

  async function editPhoto() {
    setShowLetter(false);
    show('edit');
    if (editor) return;
    try {
      setEditor(await import('./ExhibitEditor'));
    } catch {
      setMode('view');
      setError('The photo editor could not open. Try again.');
    }
  }

  async function changePhoto(save: (token: string) => Promise<Collection>, removed = false) {
    if (!photoEditing || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const token = await photoEditing.getToken();
      if (!token) throw new Error('Your key has expired. Sign in again to change this photo.');
      photoEditing.onChange(await save(token), removed);
      if (!removed) show('view');
    } catch (error) {
      setError(error instanceof ApiError && error.fields ? Object.values(error.fields).join(' ')
        : error instanceof Error ? error.message : 'The photo could not be changed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className={`exhibit-dialog${showLetter ? ' exhibit-dialog--letter' : mode === 'view' ? '' : ' exhibit-dialog--form'}`}
      aria-labelledby="exhibit-title" onCancel={(event) => {
        event.preventDefault();
        if (busy) return;
        if (mode === 'view' || exhibit.empty) onClose();
        else show('view');
      }}>
      <button type="button" className="icon-button dialog-close" onClick={onClose} disabled={busy} aria-label="Close exhibit"><Icon name="close" /></button>
      <div className="dialog-content" ref={content}>
        {mode !== 'view' ? (
          <div className="exhibit-form">
            <h2 id="exhibit-title" ref={title} tabIndex={-1}>{mode === 'edit' ? (exhibit.empty?'Add photo':'Edit photo') : mode==='removeFrame' ? 'Remove this empty frame?' : 'Remove this photo?'}</h2>
            {mode === 'edit' ? editor ? (
              <editor.ExhibitEditor exhibit={exhibit} busy={busy} showVisibility={false} onCancel={() => exhibit.empty ? onClose() : show('view')}
                onSave={(patch, photo) => changePhoto((token) => editor.savePhoto(token, exhibit.id, { ...patch, updatedAt: editVersion.current }, photo, 'gallery'))} />
            ) : <p role="status">Opening the photo editor…</p> : <>
              {mode==='removeFrame' ? <p>You can add a frame here again from the museum map.</p> : <p>{exhibit.title} will be taken down. The frame stays in place. You can restore it in Private studio for 30 days.{letter ? ' The final letter will still be available.' : ''}</p>}
              <div className="button-row">
                <button type="button" className="button button--outline" disabled={busy} onClick={() => show('view')}>{mode==='removeFrame'?'Keep frame':'Keep photo'}</button>
                <button type="button" className="button button--danger" disabled={busy}
                  onClick={() => void changePhoto(async (token) => {
                    const result = mode==='removeFrame' ? await api.removeWallFrame(token,exhibit.id,editVersion.current) : await api.deleteExhibit(token, exhibit.id, 'gallery', editVersion.current);
                    return parseCollection(result.collection);
                  }, true)}>{busy ? 'Removing…' : 'Confirm removal'}</button>
              </div>
            </>}
            {error && <p className="exhibit-photo-error" role="alert">{error}</p>}
          </div>
        ) : showLetter && letter ? (
          <div className="letter-body">
            <Icon name="letter" size={30} />
            <h2 id="exhibit-title" ref={title} tabIndex={-1}>{letterTitle ?? 'A Letter for You'}</h2>
            {letter.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            {photoEditing && exhibit.empty && <button className="button button--outline" onClick={()=>void editPhoto()}>Add photo to this frame</button>}
            {exhibit.published && <button className="button button--outline" onClick={() => setShowLetter(false)}><Icon name="back" /> Back to photograph</button>}
          </div>
        ) : (
          <>
            {!exhibit.empty && <div className="exhibit-image">
              {imageSource ? <img src={imageSource} alt={exhibit.alt} onError={() => setFailedImage({
                full: exhibit.imageUrl,
                fallback: imageSource === exhibit.imageUrl && imageSource !== exhibit.thumbnailUrl ? exhibit.thumbnailUrl : undefined,
              })} /> : <p role="status">Photograph unavailable</p>}
            </div>}
            <div className="exhibit-copy">
              {exhibit.dateLabel && <p className="eyebrow">{exhibit.dateLabel}</p>}
              <h2 id="exhibit-title" ref={title} tabIndex={-1}>{exhibit.title}</h2>
              <p>{exhibit.caption}</p>
              {letter && <button className="button button--gold" onClick={() => setShowLetter(true)}><Icon name="letter" /> Read the letter</button>}
              {photoEditing && exhibit.empty && <button className="button button--gold" onClick={()=>void editPhoto()}>Add photo to this frame</button>}
              {photoEditing && exhibit.empty && !letter && !onManageFrame &&
                <button type="button" className="button button--text" onClick={()=>show('removeFrame')}>Remove empty frame</button>}
              {photoEditing && exhibit.published && <div className="button-row">
                <button type="button" className="button button--outline" onClick={() => void editPhoto()}>Edit photo</button>
                <button type="button" className="button button--text" onClick={() => show('remove')}>Remove photo</button>
                {onManageFrame && <button type="button" className="button button--outline" onClick={onManageFrame}>Manage frame</button>}
              </div>}
              {error && <p className="exhibit-photo-error" role="alert">{error}</p>}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
