import { useCollectionRefresh } from '../exhibits/useCollectionRefresh';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { GalleryPlanner } from './GalleryPlanner';
import { areaForAnchor } from '../../shared/galleries';
import { LIMITS } from '../../shared/config';
import type { Collection, ExhibitBase, ExhibitPatch, LetterView, MemberView, RemovedPhoto, RestoreTarget, StudioData } from '../../shared/types';
import { api, ApiError } from '../api/client';
import { demoCollection } from '../api/demo';
import { useAuth } from '../auth/AuthProvider';
import { parseCollection, wingRoomLabel } from '../exhibits/collection';
import { loadManifest } from '../exhibits/manifest';
import { Icon } from '../Icons';
import { ExhibitEditor, Field, savePhoto } from '../exhibits/ExhibitEditor';
import UploadForm, { createPhoto } from '../exhibits/UploadForm';
import type { UploadDraft } from '../exhibits/UploadForm';
import type { PreparedImage } from './image';

type Notice = { tone: 'good' | 'bad'; text: string; exhibitId?: string } | null;

function statsOf(collection: Collection): StudioData['stats'] {
  const wing = collection.wing.alleys.flatMap((alley) => alley.exhibits);
  return {
    originals: collection.manifest.exhibits.length,
    wing: collection.wing.total,
    published: [...collection.manifest.exhibits, ...wing].filter((exhibit) => exhibit.published).length,
    alleys: collection.wing.alleys.length,
    capacity: collection.wing.capacity,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong in the museum office.';
}

function NameForm({ member, busy, onSave }: { member: MemberView; busy: boolean; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(member.name);
  useEffect(() => setName(member.name), [member.name]);
  return <form className="studio-name" onSubmit={(event) => { event.preventDefault(); void onSave(name); }}>
    <label htmlFor="studio-name">Your name in the museum</label>
    <div>
      <input id="studio-name" value={name} maxLength={60} required onChange={(event) => setName(event.target.value)} />
      <button className="button button--outline" type="submit" disabled={busy || name.trim() === member.name || !name.trim()}>
        {busy ? 'Saving…' : 'Save name'}
      </button>
    </div>
  </form>;
}

function LetterEditor({ letter, readOnly, busy, onSave }: {
  letter: LetterView;
  readOnly: boolean;
  busy: boolean;
  onSave: (letter: { title: string; paragraphs: string[]; updatedAt: string }) => Promise<void>;
}) {
  const [title, setTitle] = useState(letter.title);
  const [paragraphs, setParagraphs] = useState(letter.paragraphs.length ? letter.paragraphs : ['']);
  const [error, setError] = useState<string>();
  function update(index: number, value: string) {
    setParagraphs((current) => current.map((paragraph, at) => at === index ? value : paragraph));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const clean = paragraphs.map((paragraph) => paragraph.trim()).filter(Boolean);
    if (!clean.length) {
      setError('The letter needs at least one paragraph.');
      return;
    }
    setError(undefined);
    void onSave({ title: title.trim() || 'A Letter for You', paragraphs: clean, updatedAt: letter.updatedAt });
  }
  return <form className="studio-letter" onSubmit={submit}>
    <Field id="letter-title" label="Title">
      <input id="letter-title" value={title} maxLength={LIMITS.letterTitleMax} readOnly={readOnly} onChange={(event) => setTitle(event.target.value)} />
    </Field>
    <div className="studio-paragraphs">
      {paragraphs.map((paragraph, index) => <div className="studio-paragraph" key={index}>
        <label htmlFor={`letter-paragraph-${index}`}>Paragraph {index + 1}</label>
        <textarea id={`letter-paragraph-${index}`} rows={index === 0 ? 2 : 4} value={paragraph} maxLength={LIMITS.letterParagraphMax} readOnly={readOnly}
          onChange={(event) => update(index, event.target.value)} />
        {!readOnly && paragraphs.length > 1 && <button type="button" className="studio-text-button" onClick={() => setParagraphs((current) => current.filter((_, at) => at !== index))}>
          Remove paragraph
        </button>}
      </div>)}
    </div>
    {!readOnly && <div className="studio-row-actions">
      <button className="button button--outline" type="button" disabled={busy || paragraphs.length >= LIMITS.letterParagraphsMax} onClick={() => setParagraphs((current) => [...current, ''])}>
        Add a paragraph
      </button>
      <button className="button button--gold" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save the letter'}</button>
    </div>}
    {error && <p className="studio-field-error" role="alert">{error}</p>}
    <p className="studio-hint">Last saved {new Date(letter.updatedAt).toLocaleString()}.</p>
  </form>;
}

function RemovedRow({ photo, targets, busy, onAction }: {
  photo: RemovedPhoto;
  targets: RestoreTarget[];
  busy: boolean;
  onAction: (target?: string) => void;
}) {
  const [target, setTarget] = useState(targets.some(frame => frame.id === photo.originalTarget) ? photo.originalTarget : '');
  return <li className="studio-item">
    <img className="studio-thumb" src={photo.thumbnailUrl} alt="" loading="lazy" />
    <div className="studio-item-copy">
      <p className="studio-item-where">{photo.originalLabel}</p>
      <h3>{photo.title}</h3>
      <p>Available until {new Date(photo.expiresAt).toLocaleString()}</p>
      <Field id={`restore-${photo.id}`} label="Restore to">
        <select id={`restore-${photo.id}`} value={target} disabled={busy || !targets.length} onChange={event => setTarget(event.target.value)}>
          <option value="">{targets.length ? 'Choose an empty frame' : 'No empty frames'}</option>
          {targets.map(frame => <option key={frame.id} value={frame.id}>{frame.label}</option>)}
        </select>
      </Field>
    </div>
    <div className="studio-item-actions">
      <button className="button button--outline" disabled={busy || !target} onClick={() => onAction(target)}>Restore</button>
      <button className="studio-text-button" disabled={busy} onClick={() => {
        if (window.confirm(`Permanently delete “${photo.title}”? This cannot be undone.`)) onAction();
      }}>Delete permanently</button>
    </div>
  </li>;
}

export function Studio() {
  const auth = useAuth();
  const { demo, token: getToken, updateMember, signOut } = auth;
  const [data, setData] = useState<StudioData>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [notice, setNotice] = useState<Notice>(null);
  const [uploading, setUploading] = useState(false);
  const [draft, setDraft] = useState<ExhibitBase>();
  const [confirm, setConfirm] = useState<ExhibitBase>();
  const [showRemoved, setShowRemoved] = useState(false);
  const [removed, setRemoved] = useState<{ photos: RemovedPhoto[]; targets: RestoreTarget[] }>();
  const [removedNotice, setRemovedNotice] = useState<Notice>(null);
  const [busyId, setBusyId] = useState<string>();
  const [savingLetter, setSavingLetter] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const savingCollection = uploading || Boolean(busyId) || savingLetter;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(undefined);
    try {
      if (demo) {
        const manifest = await loadManifest();
        const collection = demoCollection(manifest);
        setData({
          collection,
          letter: { title: 'A Letter for You', paragraphs: manifest.finale.letterParagraphs, updatedAt: new Date().toISOString() },
          stats: statsOf(collection),
        });
        return;
      }
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      const result = await api.studio(token);
      const collection = parseCollection(result.collection);
      setData({ ...result, collection, stats: statsOf(collection) });
    } catch (error) {
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, [demo, getToken]);

  useEffect(() => { void load(); }, [load]);

  const snapshot = data?.collection.manifest;
  useCollectionRefresh(demo ? undefined : snapshot, async () => {
    const token = await getToken();
    if (token) return parseCollection((await api.studio(token)).collection);
  }, collection => {
    setData(current => current && current.collection.manifest === snapshot
      ? { ...current, collection: { ...collection, member: current.collection.member }, stats: statsOf(collection) }
      : current);
  });

  useEffect(() => {
    if (!showRemoved || demo) return;
    let active = true;
    setRemoved(undefined);
    async function readRemoved() {
      try {
        const token = await getToken();
        if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
        const result = await api.removed(token);
        if (active) setRemoved(result);
      } catch (error) {
        if (active) setRemovedNotice({ tone: 'bad', text: messageOf(error) });
      }
    }
    void readRemoved();
    return () => { active = false; };
  }, [showRemoved, snapshot, demo, getToken]);

  async function recover(id: string, target?: string) {
    setBusyId(id);
    setRemovedNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      const result = target ? await api.restore(token, id, target) : await api.purge(token, id);
      applyCollection(parseCollection(result.collection));
      setRemovedNotice({ tone: 'good', text: target ? 'The photograph has been restored.' : 'The photograph was permanently deleted.' });
    } catch (error) {
      setRemovedNotice({ tone: 'bad', text: messageOf(error) });
    } finally {
      setBusyId(undefined);
    }
  }

  function applyCollection(collection: Collection) {
    setData((current) => current ? { ...current, collection, stats: statsOf(collection) } : current);
  }

  async function upload(input: UploadDraft) {
    if (demo) return;
    setUploading(true);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      const { collection, slot } = await createPhoto(token, input);
      applyCollection(collection);
      input.reset();
      const gallery = collection.galleries?.find(r=>r.index===slot.alleyIndex);
      if (gallery) {
        setNotice({tone:'good',text:(slot.newAlley?'New room opened. ':'')+gallery.name+' · Frame '+(slot.slotIndex+1)});
        return;
      }
      const spot = `${wingRoomLabel(slot.alleyIndex)}, frame ${slot.slotIndex + 1}`;
      setNotice({
        tone: 'good',
        text: slot.newAlley
          ? slot.alleyIndex === 0
            ? `${spot}. This is the first photograph in the Atrium.`
            : `${spot}. A new room opened for this photograph.`
          : `${spot}. ${slot.remainingInAlley} frame${slot.remainingInAlley === 1 ? '' : 's'} left in this room.`,
      });
    } catch (error) {
      setNotice({ tone: 'bad', text: messageOf(error) });
    } finally {
      setUploading(false);
    }
  }

  async function saveExhibit(id: string, patch: ExhibitPatch, photo?: PreparedImage) {
    if (demo) return;
    setBusyId(id);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      applyCollection(await savePhoto(token, id, patch, photo));
      setDraft(undefined);
      const replaced = photo && !draft?.empty && (draft?.published || draft?.origin === 'WING');
      setNotice({ tone: 'good', exhibitId: id, text: replaced
        ? 'The previous photograph is in Recently removed for 30 days.'
        : photo ? 'The photograph is in place.' : 'The label has been updated.' });
    } catch (error) {
      setNotice({ tone: 'bad', exhibitId: id, text: error instanceof ApiError && error.fields ? Object.values(error.fields).join(' ') : messageOf(error) });
    } finally {
      setBusyId(undefined);
    }
  }

  async function remove(exhibit: ExhibitBase) {
    if (demo) return;
    setBusyId(exhibit.id);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      const result = await api.deleteExhibit(token, exhibit.id, undefined, exhibit.updatedAt);
      applyCollection(parseCollection(result.collection));
      setConfirm(undefined);
      setNotice({ tone: 'good', exhibitId: exhibit.origin === 'ORIGINAL' ? exhibit.id : undefined,
        text: 'The frame stays in place. You can restore the photo from Recently removed for 30 days.' });
    } catch (error) {
      setNotice({ tone: 'bad', exhibitId: exhibit.id, text: messageOf(error) });
    } finally {
      setBusyId(undefined);
    }
  }

  function exhibitRow(exhibit: ExhibitBase, location: string) {
    const editing = draft?.id === exhibit.id;
    const empty = exhibit.empty || exhibit.origin === 'ORIGINAL' && !exhibit.published;
    const busy = busyId === exhibit.id;
    return <li key={exhibit.id} id={'mount-'+exhibit.id} className="studio-item">
      <img className="studio-thumb" src={exhibit.thumbnailUrl} alt="" loading="lazy" />
      <div className="studio-item-copy">
        <p className="studio-item-where">{location}</p>
        <h3>{exhibit.title}</h3>
        <p>{exhibit.dateLabel ? `${exhibit.dateLabel} · ` : ''}{exhibit.caption}</p>
        {exhibit.authorName && exhibit.origin === 'WING' && <p className="studio-byline">Hung by {exhibit.authorName}</p>}
      </div>
      {!demo && <div className="studio-item-actions">
        <button className="button button--outline" type="button" disabled={savingCollection}
          onClick={() => { setDraft(editing ? undefined : exhibit); setConfirm(undefined); }}>
          {editing ? 'Close' : empty ? 'Add photo' : 'Edit photo'}
        </button>
        {!empty && (confirm?.id === exhibit.id ? <>
          <button className="button button--danger" type="button" disabled={savingCollection}
            onClick={() => void remove(confirm)}>{busy ? 'Taking down…' : 'Remove it'}</button>
          <button className="studio-text-button" type="button" disabled={savingCollection} onClick={() => setConfirm(undefined)}>Keep it</button>
        </> : <button className="studio-text-button" type="button" disabled={savingCollection}
          onClick={() => { setConfirm(exhibit); setDraft(undefined); }}>Remove</button>)}
      </div>}
      {editing && <ExhibitEditor exhibit={draft} busy={savingCollection} onCancel={() => setDraft(undefined)}
        onSave={(patch, photo) => saveExhibit(exhibit.id, { ...patch, updatedAt: draft.updatedAt }, photo)} />}
      {notice?.exhibitId === exhibit.id && <p className={`studio-notice studio-notice--row studio-notice--${notice.tone}`}
        role={notice.tone === 'bad' ? 'alert' : 'status'}>{notice.text}</p>}
    </li>;
  }

  async function saveLetter(letter: { title: string; paragraphs: string[]; updatedAt: string }) {
    if (demo) return;
    setSavingLetter(true);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      const result = await api.saveLetter(token, letter);
      const collection = parseCollection(result.collection);
      setData((current) => current ? { ...current, collection, stats: statsOf(collection), letter: result.letter } : current);
      setNotice({ tone: 'good', text: 'The letter has been saved for the next visit.' });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await load();
        setNotice({ tone: 'bad', text: 'A newer letter was saved. The latest words are shown; make your changes again.' });
      } else {
        setNotice({ tone: 'bad', text: messageOf(error) });
      }
    } finally {
      setSavingLetter(false);
    }
  }

  async function saveName(name: string) {
    if (demo) return;
    setSavingName(true);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error('Your key has expired. Reload the page and sign in again.');
      const result = await api.updateProfile(token, name.trim());
      updateMember(result.member);
      setData((current) => current ? { ...current, collection: { ...current.collection, member: result.member } } : current);
      setNotice({ tone: 'good', text: 'Your name has been updated.' });
    } catch (error) {
      setNotice({ tone: 'bad', text: messageOf(error) });
    } finally {
      setSavingName(false);
    }
  }

  if (loading && !data) {
    return <div className="studio studio--state"><span className="loading-ring" /><p role="status">Opening the private studio…</p></div>;
  }
  if (!data) {
    return <div className="studio studio--state">
      <h1>The studio could not open</h1>
      <p role="alert">{loadError ?? 'The museum office did not answer.'}</p>
      <div className="button-row"><button className="button button--gold" onClick={() => void load()}>Try again</button><a className="button button--outline" href="/">Back to the museum</a></div>
    </div>;
  }

  const collection = data.collection;
  const wingPhotos = collection.wing.alleys.flatMap((alley) => alley.exhibits);
  const removedDraft = draft?.origin === 'WING' && !wingPhotos.some(photo => photo.id === draft.id) ? draft : undefined;
  const originals = collection.manifest.exhibits;
  const member = collection.member;

  return <div className="studio">
    <header className="studio-bar">
      <a className="wordmark" href="/" aria-label="Our Little Louvre">
        <img src="/temple.svg" alt="" width="35" height="35" /> <span>Our Little Louvre</span>
      </a>
      <div className="studio-bar-actions">
        <span className="studio-member">{member.name}</span>
        <a className="button button--outline" href="/"><Icon name="back" /> Museum</a>
        <button className="button button--glass" type="button" onClick={() => void signOut()}>Sign out</button>
      </div>
    </header>

    <main className="studio-main">
      <header className="studio-heading">
        <p className="eyebrow">Private studio</p>
        <h1>What should the museum hold?</h1>
        <p>Choose a gallery, add a wall frame, or fill an empty one. Taking down a photo leaves its frame in place.</p>
        <dl className="studio-stats">
          <div><dt>Original collection</dt><dd>{data.stats.originals}</dd></div>
          <div><dt>In the New Wing</dt><dd>{data.stats.wing}</dd></div>
          <div><dt>Rooms</dt><dd>{data.stats.alleys || 0}</dd></div>
          <div><dt>Frames each</dt><dd>{data.stats.capacity}</dd></div>
        </dl>
        {demo && <p className="studio-demo-note" role="status">This is the public preview. The private studio is read-only until one of the two keys is used.</p>}
      </header>

      {notice && !notice.exhibitId && <p className={`studio-notice studio-notice--${notice.tone}`} role={notice.tone === 'bad' ? 'alert' : 'status'}>{notice.text}</p>}

      {!demo && collection.galleries && <GalleryPlanner collection={collection} apply={applyCollection} token={getToken}
        busy={savingCollection || !!draft} setBusy={setBusyId} fill={frame=>{
          setDraft(frame);
          setConfirm(undefined);
          requestAnimationFrame(()=>document.getElementById('mount-'+frame.id)?.scrollIntoView({block:'start'}));
        }} />}
      <div className="studio-columns">
        <section className="studio-panel" aria-labelledby="studio-upload-heading">
          <div className="studio-panel-heading">
            <p className="eyebrow">New photograph</p>
            <h2 id="studio-upload-heading">Hang a memory</h2>
          </div>
          {demo ? <p className="studio-empty">Sign in with one of the two private addresses to add photographs.</p>
            : <UploadForm collection={collection} busy={savingCollection} onSubmit={upload} />}
        </section>

        <section className="studio-panel" aria-labelledby="studio-letter-heading">
          <div className="studio-panel-heading">
            <p className="eyebrow">The final exhibit</p>
            <h2 id="studio-letter-heading">The letter</h2>
            <p>The words at the end of the gallery. Only the two of you will read them.</p>
          </div>
          <LetterEditor key={data.letter.updatedAt} letter={data.letter} readOnly={demo} busy={savingCollection} onSave={saveLetter} />
        </section>
      </div>

      <section className="studio-panel" aria-labelledby="studio-name-heading">
        <div className="studio-panel-heading">
          <p className="eyebrow">Your signature</p>
          <h2 id="studio-name-heading">Name on the label</h2>
        </div>
        {demo ? <p className="studio-empty">The preview does not change names.</p>
          : <NameForm member={member} busy={savingName} onSave={saveName} />}
      </section>

      {!demo && <section className="studio-panel studio-collection" aria-labelledby="studio-removed-heading">
        <details onToggle={event => { setShowRemoved(event.currentTarget.open); setRemovedNotice(null); }}>
          <summary id="studio-removed-heading">Recently removed</summary>
          <p className="studio-hint">Removed and replaced photographs can be restored to an empty frame for 30 days.</p>
          {removedNotice && <p className={`studio-notice studio-notice--${removedNotice.tone}`} role={removedNotice.tone === 'bad' ? 'alert' : 'status'}>{removedNotice.text}</p>}
          {removed ? removed.photos.length ? <ul className="studio-list">
            {removed.photos.map(photo => <RemovedRow key={photo.id} photo={photo} targets={removed.targets}
              busy={savingCollection} onAction={target => void recover(photo.id, target)} />)}
          </ul> : <p className="studio-empty">No recently removed photographs.</p>
            : !removedNotice && <p role="status">Loading photographs…</p>}
        </details>
      </section>}

      <section className="studio-panel studio-collection" aria-labelledby="studio-wing-heading">
        <div className="studio-panel-heading studio-panel-heading--row">
          <div>
            <p className="eyebrow">The New Wing</p>
            <h2 id="studio-wing-heading">Your photographs</h2>
            <p>{collection.wing.total} photograph{collection.wing.total === 1 ? '' : 's'} hung across {data.stats.alleys || 0} room{data.stats.alleys === 1 ? '' : 's'}, {data.stats.capacity} frames in each.</p>
          </div>
        </div>
        {wingPhotos.length || removedDraft ? <ul className="studio-list">
          {[...wingPhotos.map((exhibit) => exhibitRow(exhibit,
            `${collection.galleries?.find(r=>r.index===exhibit.alleyIndex)?.name ?? wingRoomLabel(exhibit.alleyIndex)} · Frame ${exhibit.slotIndex + 1}${exhibit.empty ? ' · empty' : exhibit.published ? '' : ' · hidden'}`)),
            removedDraft && exhibitRow(removedDraft, 'Removed while you were editing')]}
        </ul> : <p className="studio-empty">{demo?'The New Wing is waiting for its first photograph.':'Choose a gallery above to hang your first photograph.'}</p>}
      </section>

      <section className="studio-panel studio-collection" aria-labelledby="studio-original-heading">
        <div className="studio-panel-heading">
          <p className="eyebrow">Gallery walls</p>
          <h2 id="studio-original-heading">The Gallery of Us</h2>
          <p>Edit the story, replace a photograph, or leave its frame empty for later.</p>
        </div>
        <ul className="studio-list">
          {originals.map((exhibit, index) => {
            const area=areaForAnchor(exhibit.anchor);
            const room=collection.galleries?.find(r=>r.index===area);
            const number=room ? originals.slice(0,index+1).filter(p=>areaForAnchor(p.anchor)===area).length : index+1;
            return exhibitRow(exhibit, (room?.name ?? 'Original')+' · Frame '+number+(exhibit.published?'':' · empty'));
          })}
        </ul>
      </section>
    </main>
  </div>;
}
