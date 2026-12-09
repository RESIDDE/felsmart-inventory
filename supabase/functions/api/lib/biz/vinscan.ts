// Scan a VIN: a photo of the VIN plate, windscreen tag, door sticker or papers in; the vehicle's details out, ready to
// drop into the Add vehicle form.
//
// 1. A vision model on OpenRouter reads the photo: the VIN, and anything else it can see (colour on a paint-code
//    sticker, engine number, model on a plate). From the VIN and what it knows of the model it also suggests the rest
//    (body, fuel, drivetrain...), and says which details it read and which it only expects.
// 2. The VIN is checked (17 characters, no I/O/Q, the check digit) and looked up in NHTSA's free VIN database, which
//    fills gaps for cars built for, or like those sold in, North America. Other cars (most Chinese EVs) get little there.
//
// The OpenRouter key is a Supabase secret (OPENROUTER_API_KEY), never in the code or the browser. The model can be
// changed with OPENROUTER_VIN_MODEL. Nothing is stored: the form fills, and staff check it before saving.

import { AppError } from "../db.ts";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";
const MAX_IMAGE_CHARS = 560_000;   // the browser shrinks photos to fit; the API takes 600 KB bodies

export type Choices = { bodyTypes: string[]; fuels: string[]; transmissions: string[]; drivetrains: string[] };

// what the form can take, and how long each may be
const TEXT_FIELDS: Record<string, number> = {
  make: 40, model: 60, trim: 60, color: 40, interior_color: 40, engine_no: 40, engine_size: 40, origin_country: 60,
};
const NUMBER_FIELDS: Record<string, [number, number]> = {
  year: [1950, 2100], horsepower: [20, 2500], seats: [1, 60], doors: [1, 6], battery_kwh: [1, 300], range_km: [20, 2000],
};

// ---------------------------------------------------------------- the VIN itself

const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const TRANSLIT: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5,
  W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

/** Uppercase, no spaces or dashes; the letters a VIN never uses (I, O, Q) read as the digits they're mistaken for. */
export function cleanVin(s: string) {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/I/g, "1").replace(/[OQ]/g, "0");
}

/** Does the 9th character match the rest? Required in North America and China; many other cars skip it. */
export function checkDigitOk(vin: string) {
  if (!VIN_RE.test(vin)) return false;
  let total = 0;
  for (let i = 0; i < 17; i++) {
    const ch = vin[i];
    total += (/\d/.test(ch) ? Number(ch) : TRANSLIT[ch]) * WEIGHTS[i];
  }
  const want = total % 11 === 10 ? "X" : String(total % 11);
  return vin[8] === want;
}

// ---------------------------------------------------------------- reading the photo

function prompt(choices: Choices) {
  return `You read vehicle identification photos for a car dealership in Nigeria (cars imported from China, the US,
Europe, Japan, Korea and the Gulf). The photo may show a VIN plate, the VIN through the windscreen, a door-jamb sticker,
an engine bay, a registration or customs paper, or a screen.

Reply with ONE JSON object and nothing else:
{
  "vin": "the 17-character VIN exactly as printed, or null if you can't read one",
  "vin_unclear": "which characters you weren't sure of, or null",
  "make": "", "model": "", "year": 2024, "trim": "",
  "body_type": one of ${JSON.stringify(choices.bodyTypes)} or null,
  "fuel": one of ${JSON.stringify(choices.fuels)} or null,
  "transmission": one of ${JSON.stringify(choices.transmissions)} or null,
  "drivetrain": one of ${JSON.stringify(choices.drivetrains)} or null,
  "color": "exterior colour in plain English (e.g. Pearl White), or null",
  "interior_color": null, "engine_no": null, "engine_size": "e.g. 2.5 L, or Electric motor",
  "horsepower": null, "seats": null, "doors": null, "battery_kwh": null, "range_km": null,
  "origin_country": "country of manufacture, from the VIN's first characters",
  "read": ["the keys you actually READ in the photo"],
  "note": "one short sentence for staff: what the photo shows and anything to double-check"
}

Rules:
- Use the VIN's world manufacturer code (first 3 characters) and model year (10th character) to decide make, year
  and origin. Fill model, trim and specs from your knowledge of that make's VIN pattern and line-up when you are
  reasonably sure; otherwise null. Never invent an engine number or colour you can't see.
- year is the MODEL year as a number. Numbers are plain numbers without units.
- "read" lists only keys taken from text or colour visible in the photo; everything else counts as inferred.
- If there's no vehicle information in the photo, set vin to null and say so in note.`;
}

async function readPhoto(image: string, choices: Choices) {
  const key = Deno.env.get("OPENROUTER_API_KEY");
  if (!key) throw new AppError("VIN scanning isn't set up yet: the OpenRouter key hasn't been added to the server.", 503);
  const model = Deno.env.get("OPENROUTER_VIN_MODEL") || DEFAULT_MODEL;
  let res: Response;
  try {
    res = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "Felsmart ERP" },
      body: JSON.stringify({
        model,
        temperature: 0,
        // the model may think before it answers, and that counts too: leave plenty of room for the JSON
        max_tokens: 4000,
        messages: [
          { role: "system", content: prompt(choices) },
          { role: "user", content: [
            { type: "text", text: "Read this vehicle photo." },
            { type: "image_url", image_url: { url: image } },
          ] },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new AppError("The photo reader didn't answer in time. Try again.", 502);
  }
  if (!res.ok) {
    console.error("openrouter", res.status, (await res.text()).slice(0, 300));
    if (res.status === 401 || res.status === 403) throw new AppError("The OpenRouter key was refused. Check it in the server settings.", 502);
    if (res.status === 402) throw new AppError("The OpenRouter account is out of credit.", 502);
    if (res.status === 429) throw new AppError("Too many scans at once. Wait a moment and try again.", 429);
    throw new AppError("The photo reader had a problem. Try again, or type the details.", 502);
  }
  const data = await res.json();
  const content = String(data?.choices?.[0]?.message?.content ?? "");
  if (data?.choices?.[0]?.finish_reason === "length") console.error("openrouter reply cut off", content.length);
  const json = content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
  try {
    return JSON.parse(json);
  } catch {
    console.error("openrouter reply not JSON", content.slice(0, 300));
    throw new AppError("Couldn't make sense of that photo. Try a sharper, closer photo of the VIN.", 502);
  }
}

// ---------------------------------------------------------------- the VIN database

/** NHTSA's decoder: free, no key. Only what it actually knows comes back. */
async function nhtsa(vin: string, choices: Choices): Promise<Record<string, any>> {
  try {
    const res = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`,
      { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return {};
    const r = (await res.json())?.Results?.[0] || {};
    const v = (k: string) => {
      const x = String(r[k] ?? "").trim();
      return x && x !== "0" && !/^not applicable$/i.test(x) ? x : "";
    };
    const out: Record<string, any> = {};
    if (v("Make")) out.make = titleCase(v("Make"));
    if (v("Model")) out.model = v("Model");
    if (v("ModelYear")) out.year = Number(v("ModelYear"));
    if (v("Trim") || v("Series")) out.trim = v("Trim") || v("Series");
    if (v("Doors")) out.doors = Number(v("Doors"));
    if (v("Seats")) out.seats = Number(v("Seats"));
    if (v("DisplacementL")) out.engine_size = `${Number(v("DisplacementL")).toFixed(1)} L`;
    if (v("EngineHP")) out.horsepower = Math.round(Number(v("EngineHP")));
    if (v("PlantCountry")) out.origin_country = titleCase(v("PlantCountry"));
    const body = v("BodyClass").toLowerCase();
    const bodyMap: [RegExp, string][] = [[/sport utility|suv/, "SUV"], [/crossover/, "Crossover"], [/sedan/, "Sedan"],
      [/hatchback/, "Hatchback"], [/pickup/, "Pickup"], [/van|minivan/, "Van / minivan"], [/coupe/, "Coupe"],
      [/convertible|cabriolet/, "Convertible"], [/wagon/, "Wagon"], [/bus/, "Bus"], [/truck/, "Truck"]];
    const b = bodyMap.find(([re]) => re.test(body));
    if (b && choices.bodyTypes.includes(b[1])) out.body_type = b[1];
    const fuel = `${v("FuelTypePrimary")} ${v("ElectrificationLevel")}`.toLowerCase();
    if (/plug-in|phev/.test(fuel)) out.fuel = "Plug-in hybrid";
    else if (/bev|battery electric|^electric/.test(fuel)) out.fuel = "Electric";
    else if (/hybrid|hev/.test(fuel)) out.fuel = "Hybrid";
    else if (/diesel/.test(fuel)) out.fuel = "Diesel";
    else if (/gasoline|petrol/.test(fuel)) out.fuel = "Petrol";
    const drive = v("DriveType").toLowerCase();
    if (/4x4|4wd|four/.test(drive)) out.drivetrain = "4WD";
    else if (/awd|all/.test(drive)) out.drivetrain = "AWD";
    else if (/fwd|front/.test(drive)) out.drivetrain = "FWD";
    else if (/rwd|rear/.test(drive)) out.drivetrain = "RWD";
    const tr = v("TransmissionStyle").toLowerCase();
    if (/manual/.test(tr)) out.transmission = "Manual";
    else if (tr) out.transmission = "Automatic";
    return out;
  } catch {
    return {};   // the lookup is a bonus: the scan still works without it
  }
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bBmw\b/, "BMW").replace(/\bByd\b/, "BYD").replace(/\bGac\b/, "GAC");

// ---------------------------------------------------------------- putting it together

/** Only values the form can take: known choices, sensible numbers, trimmed text. */
function tidy(raw: Record<string, any>, choices: Choices) {
  const out: Record<string, any> = {};
  for (const [k, max] of Object.entries(TEXT_FIELDS)) {
    const s = typeof raw[k] === "string" ? raw[k].replace(/\s+/g, " ").trim() : "";
    if (s && !/^(null|unknown|n\/a)$/i.test(s)) out[k] = s.slice(0, max);
  }
  for (const [k, [lo, hi]] of Object.entries(NUMBER_FIELDS)) {
    const n = Number(String(raw[k] ?? "").replace(/[^\d.]/g, ""));
    if (raw[k] != null && Number.isFinite(n) && n >= lo && n <= hi) out[k] = k === "battery_kwh" ? Math.round(n * 10) / 10 : Math.round(n);
  }
  const pick = (k: string, list: string[]) => {
    const hit = list.find((x) => x.toLowerCase() === String(raw[k] ?? "").toLowerCase());
    if (hit) out[k] = hit;
  };
  pick("body_type", choices.bodyTypes);
  pick("fuel", choices.fuels);
  pick("transmission", choices.transmissions);
  pick("drivetrain", choices.drivetrains);
  return out;
}

export async function scanVin(body: any, choices: Choices) {
  const image = String(body?.image || "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) throw new AppError("Choose a photo (JPG, PNG or WebP).");
  if (image.length > MAX_IMAGE_CHARS) throw new AppError("That photo is too large. Try a smaller one.");

  const raw = await readPhoto(image, choices);
  const vinRaw = raw?.vin ? cleanVin(raw.vin) : "";
  const vin = VIN_RE.test(vinRaw) ? vinRaw : "";
  const fields: Record<string, any> = tidy(raw || {}, choices);
  const read = new Set<string>((Array.isArray(raw?.read) ? raw.read : []).map(String));
  const fromDb: string[] = [];

  if (vin) {
    fields.vin = vin;
    read.add("vin");
    // the database fills only what the photo reader left out; where both have a make or year, the VIN rules
    const db = await nhtsa(vin, choices);
    for (const [k, v] of Object.entries(db)) {
      if (fields[k] == null || ((k === "make" || k === "year") && !read.has(k))) { fields[k] = v; fromDb.push(k); }
    }
  } else if (vinRaw) {
    fields.vin = vinRaw.slice(0, 17);
  }

  const warnings: string[] = [];
  if (!fields.vin) warnings.push("No VIN could be read from this photo.");
  else if (!vin) warnings.push(`The VIN read has ${vinRaw.length} characters, not 17: check it against the car.`);
  else if (!checkDigitOk(vin)) warnings.push("The VIN's check digit (9th character) doesn't match: compare it with the car. Some non-US cars don't use one.");
  if (raw?.vin_unclear) warnings.push(`Unsure of: ${String(raw.vin_unclear).slice(0, 120)}.`);

  return {
    fields,
    read: [...read].filter((k) => k in fields),
    from_database: fromDb,
    note: typeof raw?.note === "string" ? raw.note.slice(0, 500) : "",
    warnings,
  };
}
