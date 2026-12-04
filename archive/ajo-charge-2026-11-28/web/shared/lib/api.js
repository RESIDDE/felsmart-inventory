// Talks to the Python API. Cookies carry the sign-in, so every call is same-origin.

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

let onSignedOut = null;

/** Called when the server says the session has ended (401), so the app can go to its sign-in page. */
export function setSignedOutHandler(fn) {
  onSignedOut = fn;
}

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: "same-origin",
      headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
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
    const isSignIn = url.endsWith("/login");
    if (res.status === 401 && !isSignIn && onSignedOut) onSignedOut();
    throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status);
  }
  return data;
}

export const api = {
  get: (url) => request("GET", url),
  post: (url, body) => request("POST", url, body),
};
