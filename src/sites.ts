import { checkUrl, isPrivateHost } from "@b-agent/core";

/** `ask` names the exact site that the user has to allow first, or is null if the address may open now. */
export interface Address { readonly url: string; readonly ask: string | null }

/**
 * Public https websites open directly. Plain http, private addresses and other
 * ports need the user's permission for that exact site. Anything else is null.
 */
export function readAddress(raw: string, allowed: readonly string[]): Address | null {
  const s = raw.trim();
  if (!s || (/^[a-z][a-z\d+.-]*:\/\//i.test(s) && !/^https?:/i.test(s))) return null;
  let u: URL;
  try {
    // Devices on a local network rarely have https, so a bare private address means http.
    u = new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`);
    if (!/^https?:\/\//i.test(s) && !isPrivateHost(u.hostname)) u = new URL(`https://${s}`);
  } catch { return null; }
  const r = checkUrl(u.href, { exempt: allowed });
  if (r.ok) return { url: u.href, ask: null };
  return r.reason === "SCHEME" || r.reason === "PORT" || r.reason === "PRIVATE" ? { url: u.href, ask: u.origin } : null;
}
export const isSecure = (url: string): boolean => /^https:/i.test(url);
