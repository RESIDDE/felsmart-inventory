// Scan a VIN: pick or take a photo of the VIN (plate, windscreen, door sticker, papers) and the vehicle form fills.
// The photo is shrunk in the browser, read on the server (see supabase/functions/api/lib/biz/vinscan.ts) and nothing
// is saved until staff press Save. One Undo puts the form back as it was.
import { useRef, useState } from "react";
import Icon from "../../shared/components/Icon.jsx";
import { Spinner } from "../../shared/components/ui.jsx";
import { api } from "../../shared/lib/api.js";
import { useBiz } from "../../app/business.jsx";

const MAX_CHARS = 540_000;   // the API takes 600 KB; a photo this size still shows the VIN sharply

// form field → how it's named to staff
const LABELS = {
  vin: "VIN", make: "make", model: "model", year: "year", trim: "trim", body_type: "body type", color: "colour",
  interior_color: "interior colour", engine_no: "engine number", engine_size: "engine size", horsepower: "horsepower",
  seats: "seats", doors: "doors", fuel: "fuel", transmission: "transmission", drivetrain: "drivetrain",
  battery_kwh: "battery size", range_km: "range",
};

/** A photo as a JPEG data URL, longest side at most 1600 px, small enough to send. */
async function shrink(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser can't open that photo. Use a JPG or PNG (on iPhone, set the camera to Most Compatible).");
  }
  for (const [side, quality] of [[1600, 0.85], [1400, 0.8], [1200, 0.75], [1000, 0.7]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= MAX_CHARS) return url;
  }
  throw new Error("That photo is too large. Try a closer, smaller photo of the VIN.");
}

/**
 * fill(fields) gets the details as form strings and returns the form as it was before, for Undo.
 */
export default function VinScan({ fill, undo }) {
  const biz = useBiz();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);   // { filled: [keys], read, guessed, note, warnings, built, preview }
  const [preview, setPreview] = useState("");

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";   // the same photo can be picked again
    if (!file) return;
    setError("");
    setResult(null);
    setBusy(true);
    try {
      const image = await shrink(file);
      setPreview(image);
      const r = await api.post(biz.api("/vehicles/scan-vin"), { image });
      const fields = {};
      for (const k of Object.keys(LABELS)) if (r.fields[k] != null && r.fields[k] !== "") fields[k] = String(r.fields[k]);
      const filled = Object.keys(fields);
      if (filled.length) fill(fields);
      setResult({
        filled,
        read: filled.filter((k) => r.read.includes(k)),
        guessed: filled.filter((k) => !r.read.includes(k)),
        database: r.from_database.filter((k) => filled.includes(k)),
        note: r.note, warnings: r.warnings, built: r.fields.origin_country,
      });
    } catch (err) {
      setError(err.message || "Couldn't read that photo.");
    } finally {
      setBusy(false);
    }
  }

  const words = (keys) => keys.map((k) => LABELS[k]).join(", ");
  return (
    <div className={`vin-scan${result || error ? " has-result" : ""}`}>
      <div className="vin-scan-row">
        {preview ? <img className="vin-scan-thumb" src={preview} alt="The photo scanned" /> : <span className="vin-scan-ico"><Icon name="scan" size={20} /></span>}
        <div className="grow stack-sm">
          <b>Scan the VIN from a photo</b>
          <span className="muted xsmall">
            {busy ? "Reading the photo… this can take up to half a minute." : "A clear photo of the VIN plate, windscreen tag, door sticker or papers fills in the details below."}
          </span>
        </div>
        <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
        <button type="button" className="btn btn-sm" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? <Spinner /> : <Icon name="camera" size={16} />}{busy ? "Reading…" : preview ? "Another photo" : "Choose photo"}
        </button>
      </div>
      {error ? <p className="field-hint bad" role="alert">{error}</p> : null}
      {result ? (
        <div className="vin-scan-result" role="status">
          {result.filled.length ? (
            <p className="small">
              <Icon name="check" size={14} /> Filled {result.filled.length} {result.filled.length === 1 ? "detail" : "details"}.
              {result.read.length ? <> Read from the photo: <b>{words(result.read)}</b>.</> : null}
              {result.guessed.length ? <> Worked out from the VIN{result.database.length ? " and the VIN database" : ""}: <b>{words(result.guessed)}</b>. Check these against the car.</> : null}
            </p>
          ) : <p className="small">Nothing could be filled in from this photo.</p>}
          {result.built ? <p className="muted xsmall">Built in {result.built}.</p> : null}
          {result.note ? <p className="muted xsmall">{result.note}</p> : null}
          {result.warnings.map((w) => <p key={w} className="xsmall warn-text"><Icon name="alert" size={13} /> {w}</p>)}
          {result.filled.length ? (
            <button type="button" className="link-btn small" onClick={() => { undo(); setResult(null); setPreview(""); }}>Undo: put the form back</button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
