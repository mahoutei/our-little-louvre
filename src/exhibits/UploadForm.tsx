import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { Collection, ExhibitFields } from '../../shared/types';
import { fieldsFrom, validateExhibitFields } from '../../shared/validation';
import { api } from '../api/client';
import { Icon } from '../Icons';
import { describeBytes } from '../studio/image';
import type { PreparedImage } from '../studio/image';
import { parseCollection } from './collection';
import { Field, uploadPhoto, usePhotoDraft } from './ExhibitEditor';

const EMPTY_FIELDS: ExhibitFields = { title: '', caption: '', alt: '', dateLabel: '' };

export type UploadDraft = { galleryIndex?: number; fields: ExhibitFields; prepared: PreparedImage; reset: () => void };

export async function createPhoto(token: string, { fields, prepared, galleryIndex }: UploadDraft, atriumSlotIndex?: number) {
  const photo = await uploadPhoto(token, prepared);
  const result = await api.createExhibit(token, { ...fields, ...photo, galleryIndex, atriumSlotIndex }, atriumSlotIndex === undefined ? undefined : 'gallery').catch(async (error: unknown) => {
    await api.discardUploads(token, [photo.imagePath, photo.thumbPath]).catch(() => undefined);
    throw error;
  });
  return { ...result, collection: parseCollection(result.collection) };
}

export default function UploadForm({ busy, onSubmit, collection }: {
  collection?: Collection;
  busy: boolean;
  onSubmit: (input: UploadDraft) => Promise<void>;
}) {
  const [destination,setDestination] = useState('');
  const photo = usePhotoDraft();
  const { prepared, preview, preparing } = photo;
  const [fields, setFields] = useState<ExhibitFields>(EMPTY_FIELDS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  function choose(file?: File) {
    setErrors({});
    void photo.choose(file);
  }

  function reset() {
    photo.reset();
    setFields(EMPTY_FIELDS);
    setErrors({});
    if (input.current) input.current.value = '';
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!prepared) {
      setErrors({ file: 'Choose a photograph first.' });
      return;
    }
    const next = fieldsFrom(fields);
    const found = validateExhibitFields(next);
    if (Object.keys(found).length) {
      setErrors(found as Record<string, string>);
      return;
    }
    setErrors({});
    if (collection?.galleries && !destination) { setErrors({gallery:'Choose where to hang this photo.'}); return; }
    void onSubmit({ galleryIndex: destination ? +destination : undefined, fields: next, prepared, reset });
  }

  return <form className="studio-upload" onSubmit={submit} noValidate>
    {collection?.galleries && <label className="gallery-choice">Hang in
      <select value={destination} onChange={e=>setDestination(e.target.value)}>
        <option value="">Choose a gallery</option>
        {collection.galleries.filter(r=>r.index!==-5 && r.index!==0).map(r=><option key={r.index} value={r.index}>{r.name}</option>)}
        {collection.atriumFrames?.some(f=>f.style && !f.occupied) && <option value="0">{collection.galleries.find(r=>r.index===0)?.name} · Fountain</option>}
      </select>
      <small>Full galleries continue in the passage near the letter. The fountain holds six favorites.</small>
      {errors.gallery && <span role="alert">{errors.gallery}</span>}
    </label>}
    <div className={`studio-drop${drag ? ' studio-drop--over' : ''}${preview ? ' studio-drop--filled' : ''}`}
      onDragOver={(event) => { event.preventDefault(); if (!busy) setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(event) => { event.preventDefault(); setDrag(false); if (!busy) choose(event.dataTransfer.files[0]); }}>
      {preview ? <img src={preview} alt="The photograph you chose" />
        : <div className="studio-drop-copy">
          <Icon name="collection" size={30} />
          <strong>Drop a photograph here</strong>
          <span>or choose one from your phone or computer</span>
        </div>}
      <button type="button" className="button button--outline studio-file-button" disabled={busy} onClick={() => input.current?.click()}>
        {preview ? 'Choose another' : 'Choose a photograph'}
      </button>
      <input ref={input} type="file" accept="image/*" hidden disabled={busy} onChange={(event: ChangeEvent<HTMLInputElement>) => choose(event.target.files?.[0])} />
    </div>
    {preparing && <p className="studio-hint" role="status">Preparing the photograph…</p>}
    {prepared && <p className="studio-hint studio-ready"><Icon name="key" size={15} /> Ready · {prepared.width} × {prepared.height} · {describeBytes(prepared.bytes)}</p>}
    {(photo.error || errors.file) && <p className="studio-field-error" role="alert">{photo.error ?? errors.file}</p>}

    <div className="studio-form-grid">
      <Field id="photo-title" label="Title" error={errors.title}>
        <input id="photo-title" value={fields.title} maxLength={80} required placeholder="The evening we stayed longer"
          onChange={(event) => setFields((current) => ({ ...current, title: event.target.value }))} />
      </Field>
      <Field id="photo-date" label="Date" hint="Optional — “June 2024” or “Our first winter”." error={errors.dateLabel}>
        <input id="photo-date" value={fields.dateLabel ?? ''} maxLength={60} placeholder="June 2024"
          onChange={(event) => setFields((current) => ({ ...current, dateLabel: event.target.value }))} />
      </Field>
    </div>
    <Field id="photo-story" label="The story" hint="The line that will hang beside the photograph." error={errors.caption}>
      <textarea id="photo-story" value={fields.caption} rows={3} maxLength={600} required placeholder="We took the long way home and the lights were still on."
        onChange={(event) => setFields((current) => ({ ...current, caption: event.target.value }))} />
    </Field>
    <Field id="photo-alt" label="Describe the photograph" hint="For anyone who cannot see the image." error={errors.alt}>
      <input id="photo-alt" value={fields.alt} maxLength={240} required placeholder="Two coffee cups on a sunlit café table"
        onChange={(event) => setFields((current) => ({ ...current, alt: event.target.value }))} />
    </Field>

    <button className="button button--gold studio-submit" type="submit" disabled={busy || !prepared}>
      <Icon name="arrow" /> {busy ? 'Hanging the photograph…' : 'Hang this photograph'}
    </button>
  </form>;
}
