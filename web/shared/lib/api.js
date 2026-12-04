// Talks to the API: the Supabase Edge Function "api" (supabase/functions/api). Paths are written as "/api/...", and
// go to VITE_API_URL + path. Sign-in gives a session token, kept in this browser and sent with every call.

const API_URL = (import.meta.env.VITE_API_URL || "https://vodhnbzxyefbyodhxxeu.supabase.co/functions/v1").replace(/\/+$/, "");
const TOKEN_KEY = "erp_session";

function token() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function keepToken(value) {
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // private browsing without storage: the session lasts until the page is reloaded
  }
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Forget this browser's session token (after signing out). */
export function forgetSession() {
  keepToken(null);
}

let onSignedOut = null;

/** Called when the server says the session has ended (401), so the app can go to its sign-in page. */
export function setSignedOutHandler(fn) {
  onSignedOut = fn;
}

async function request(method, url, body) {
  let res;
  try {
    const headers = {};
    if (method === "POST") headers["Content-Type"] = "application/json";
    const t = token();
    if (t) headers["x-erp-session"] = t;
    res = await fetch(API_URL + url, {
      method,
      headers,
      body: method === "POST" ? JSON.stringify(body || {}) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const isSignIn = url.endsWith("/login") || url.endsWith("/signup");
    if (res.status === 401 && !isSignIn) {
      keepToken(null);
      if (onSignedOut) onSignedOut();
    }
    let message = data?.error || `Request failed (${res.status}).`;
    // "Not found." only comes back for an address the server doesn't have: the pages are newer than the server.
    if (res.status === 404 && data?.error === "Not found.") {
      message = "The server is running an older version of the app. Deploy the latest API (supabase/functions/api).";
    } else if (res.status >= 500 && !data) {
      message = "The server isn't answering. Try again in a moment.";
    }
    throw new ApiError(message, res.status);
  }
  if ((url === "/api/login" || url === "/api/signup") && data?.token) keepToken(data.token);
  if (url === "/api/logout") keepToken(null);
  return data;
}

export const api = {
  get: (url) => request("GET", url),
  post: (url, body) => request("POST", url, body),
};
