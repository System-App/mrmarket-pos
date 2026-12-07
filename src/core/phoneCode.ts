// The connection code the laptop shows for the phone ("MRMC1:" + base64url JSON).
// It holds the public Firebase web settings and the store id, never a password.

export interface ConnectionInfo {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storeId: string;
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '==='.slice((b64.length + 3) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
}

export function makeConnectionCode(c: ConnectionInfo): string {
  return `MRMC1:${toBase64Url(JSON.stringify({ k: c.apiKey, d: c.authDomain, p: c.projectId, a: c.appId, s: c.storeId }))}`;
}

export function parseConnectionCode(text: string): ConnectionInfo | null {
  const m = /MRMC1:([A-Za-z0-9_-]+)/.exec(text.trim());
  if (!m) return null;
  try {
    const j = JSON.parse(fromBase64Url(m[1])) as { k?: string; d?: string; p?: string; a?: string; s?: string };
    if (!j.k || !j.p || !j.a) return null;
    return { apiKey: j.k, authDomain: j.d || `${j.p}.firebaseapp.com`, projectId: j.p, appId: j.a, storeId: j.s || 'main' };
  } catch {
    return null;
  }
}
