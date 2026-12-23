import type { WingAlley } from '../../shared/types';
import { Icon } from '../Icons';
import { wingRoomLabel } from './collection';
import type { DisplayExhibit, Manifest } from './manifest';

import { areaForAnchor, fixedRooms, type GalleryRoom } from '../../shared/galleries';

export function PhotoIndex({ manifest, wingRooms, onOpen, galleries = fixedRooms }: {
  galleries?: GalleryRoom[];
  manifest: Manifest;
  wingRooms: readonly WingAlley[];
  onOpen: (exhibit: DisplayExhibit, letter?: boolean) => void;
}) {
  const finale = manifest.exhibits.find(({ id }) => id === manifest.finale.exhibitId)!;
  const photos = manifest.exhibits.filter(({ id,published }) => published && id !== finale.id);
  const chapters = galleries.filter(r=>r.index<0 && r.index!==-5);
  const visible = wingRooms.map(r=>({...r,exhibits:r.exhibits.filter(e=>e.published)})).filter(r=>r.exhibits.length);
  return (
    <main className="collection-page" id="main-content">
      <header className="collection-heading">
        <p className="eyebrow">The collection</p>
        <h1>The Gallery of Us</h1>
        {(photos.length > 0 || wingRooms.length > 0 || finale.published) && <p>Choose a photograph to read its story.</p>}
      </header>
      {chapters.map(({name:chapter,index}) => {
        const exhibits = photos.filter(p=>areaForAnchor(p.anchor)===index);
        if (!exhibits.length) return null;
        return <section key={chapter} className="photo-section">
          <h2>{chapter}</h2>
          <div className="photo-grid">
            {exhibits.map((exhibit) => <button className="photo-card" key={exhibit.id} onClick={() => onOpen(exhibit)}>
              <span className="photo-card-image"><img src={exhibit.thumbnailUrl} alt="" loading="lazy" /></span>
              <span className="photo-card-label">{exhibit.title}<Icon name="arrow" /></span>
            </button>)}
          </div>
        </section>;
      })}
      {visible.length > 0 && <section className="new-wing" aria-labelledby="new-wing-heading">
        <header className="new-wing-heading">
          <h2 id="new-wing-heading">The New Wing</h2>
          <p>Memories we’ve added along the way.</p>
        </header>
        {visible.map(({ index, exhibits }) => <section className="wing-alley" key={index} aria-labelledby={`wing-room-${index}`}>
          <div className="wing-alley-heading"><h3 id={`wing-room-${index}`}>{galleries.find(r=>r.index===index)?.name ?? wingRoomLabel(index)}</h3></div>
          <div className="photo-grid">
            {exhibits.map((exhibit) => <button className="photo-card" key={exhibit.id} onClick={() => onOpen(exhibit)}>
              <span className="photo-card-image"><img src={exhibit.thumbnailUrl} alt="" loading="lazy" /></span>
              <span className="photo-card-label">{exhibit.title}<Icon name="arrow" /></span>
            </button>)}
          </div>
        </section>)}
      </section>}
      <section className={`collection-finale${finale.published ? '' : ' collection-finale--letter'}`} aria-labelledby="finale-heading">
        {finale.published && <img src={finale.thumbnailUrl} alt={finale.alt} loading="lazy" />}
        <div>
          <p className="eyebrow">{galleries.find(r=>r.index===-5)?.name ?? 'The final exhibit'}</p>
          <h2 id="finale-heading">{finale.title}</h2>
          <div className="button-row">
            {finale.published && <button className="button button--outline" onClick={() => onOpen(finale)}>View photograph <Icon name="arrow" /></button>}
            <button className="button button--gold" onClick={() => onOpen(finale, true)}><Icon name="letter" /> Read the letter</button>
          </div>
        </div>
      </section>
    </main>
  );
}
