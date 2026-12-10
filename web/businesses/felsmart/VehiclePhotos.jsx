// Photos of a vehicle (front, back, side, interior…): up to 5, each shrunk to a small WebP in the browser before it's
// sent. The add/edit form keeps them in a list and saves them after the vehicle itself (see savePhotos).
import { useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { photoToWebp } from "../../shared/lib/webp.js";
import Dialog from "../../app/components/Dialog.jsx";

export const MAX_PHOTOS = 5;

/** In the form: the photos so far ({ id } for saved ones, { image } only for new), add and remove. */
export function PhotoPicker({ photos, onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState("");
  const room = MAX_PHOTOS - photos.length;

  async function pick(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setError("");
    const take = files.slice(0, room);
    if (files.length > room) setError(`Only ${MAX_PHOTOS} photos per vehicle: ${files.length - room} left out.`);
    setBusy(take.length);
    const added = [];
    for (const file of take) {
      try {
        added.push({ key: `${Date.now()}-${Math.random()}`, image: await photoToWebp(file) });
      } catch (err) {
        setError(err.message || "That photo couldn't be used.");
      }
      setBusy((n) => n - 1);
    }
    onChange((cur) => [...cur, ...added].slice(0, MAX_PHOTOS));
  }

  return (
    <div className="photo-picker">
      <ul className="photo-grid">
        {photos.map((p, i) => (
          <li key={p.id || p.key} className="photo-tile">
            <img src={p.image} alt={`Vehicle photo ${i + 1}`} />
            {i === 0 ? <span className="photo-badge">Main</span> : null}
            <button type="button" className="photo-remove" aria-label={`Remove photo ${i + 1}`}
              onClick={() => onChange((cur) => cur.filter((x) => x !== p))}><Icon name="x" size={14} /></button>
          </li>
        ))}
        {Array.from({ length: busy }, (_, i) => <li key={`busy-${i}`} className="photo-tile is-busy"><Spinner /></li>)}
        {room > busy ? (
          <li className="photo-tile is-add">
            <button type="button" onClick={() => input.current?.click()} disabled={busy > 0}>
              <Icon name="camera" size={20} /><span className="small">Add photo</span><span className="muted xsmall">{photos.length + busy} of {MAX_PHOTOS}</span>
            </button>
          </li>
        ) : null}
      </ul>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={pick} />
      <span className="field-hint">Up to {MAX_PHOTOS}: front, back, sides and interior. Each is shrunk to a small WebP before it's saved. The first is the main photo.</span>
      {error ? <span className="field-hint bad" role="alert">{error}</span> : null}
    </div>
  );
}

/**
 * After the vehicle is saved: remove the photos taken out and upload the new ones, in order. Returns an error message
 * if any photo didn't save (the vehicle itself is saved either way).
 */
export async function savePhotos(biz, vehicleId, before, after) {
  const kept = new Set(after.filter((p) => p.id).map((p) => p.id));
  let failed = 0;
  for (const p of before) {
    if (!kept.has(p.id)) {
      try { await api.post(biz.api(`/vehicles/${vehicleId}/photos/${p.id}/delete`), {}); } catch { failed++; }
    }
  }
  for (const p of after) {
    if (!p.id) {
      try { await api.post(biz.api(`/vehicles/${vehicleId}/photos`), { image: p.image }); } catch { failed++; }
    }
  }
  return failed ? `${failed} ${failed === 1 ? "photo" : "photos"} didn't save. Edit the vehicle to try again.` : null;
}

/** In the vehicle's details: the photos in a row; tap one to see it large. */
export function PhotoStrip({ photos, title }) {
  const [open, setOpen] = useState(null);
  if (!photos?.length) return null;
  return (
    <>
      <ul className="photo-strip">
        {photos.map((p, i) => (
          <li key={p.id}>
            <button type="button" onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1} of ${photos.length}`}>
              <img src={p.image} alt={`${title}, photo ${i + 1}`} loading="lazy" />
            </button>
          </li>
        ))}
      </ul>
      {open !== null ? (
        <Dialog title={`${title} · photo ${open + 1} of ${photos.length}`} onClose={() => setOpen(null)} width={980}>
          <div className="photo-view">
            <img src={photos[open].image} alt={`${title}, photo ${open + 1}`} />
            {photos.length > 1 ? (
              <div className="row wrap" style={{ justifyContent: "center" }}>
                <button type="button" className="btn btn-sm" onClick={() => setOpen((open + photos.length - 1) % photos.length)}>
                  <Icon name="chevronLeft" size={16} />Previous</button>
                <button type="button" className="btn btn-sm" onClick={() => setOpen((open + 1) % photos.length)}>
                  Next<Icon name="chevronRight" size={16} /></button>
              </div>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
