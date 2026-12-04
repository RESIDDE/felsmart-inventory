// Supabase Edge Function "api": the Felsmart Group ERP's back end. The React site (on Vercel) calls
// https://<project>.supabase.co/functions/v1/api/... for everything it shows and saves.
//
// Settings (Edge Function secrets):
//   ERP_OPEN_SIGNIN   "0" (default): staff sign in with their email and password. "1" opens it: pressing Sign in goes
//                     straight in, no password (for trying the app only: anyone with the address gets in).
//   ERP_ALLOWED_ORIGINS  comma-separated site addresses allowed to call the API, e.g. https://felsmart.vercel.app
//                        (default: any site; sign-in still needs a session token either way)
// SUPABASE_DB_URL is provided by Supabase.

import postgres from "npm:postgres@3.4.7";
import { makeHandler } from "./lib/api.ts";
import { pgTypes } from "./lib/pgtypes.ts";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 4, idle_timeout: 20, types: pgTypes });

const origins = (Deno.env.get("ERP_ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);

Deno.serve(makeHandler(sql, {
  openSignin: Deno.env.get("ERP_OPEN_SIGNIN") === "1",
  allowOrigins: origins.length ? origins : "*",
}));
