/**
 * Fork-only: the team server every fork app connects to on its own. The Windows installer asks
 * for its link once, `https://<server address>#t3token=<access token>`, and the launcher hands
 * it to the app. The token comes from `t3 auth session issue` on the team server.
 */
export interface TeamServerLink {
  readonly httpBaseUrl: string;
  readonly token: string;
}

export function parseTeamServerLink(raw: string | null | undefined): TeamServerLink | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const token = new URLSearchParams(url.hash.slice(1)).get("t3token")?.trim();
  if (!token) return null;
  url.hash = "";
  return { httpBaseUrl: url.origin, token };
}

const ADDED_STORAGE_KEY = "t3code:team-server-added:v1";

/** The link is added once; someone who later removes the server keeps it removed. */
export function teamServerAlreadyAdded(link: TeamServerLink): boolean {
  try {
    return window.localStorage.getItem(ADDED_STORAGE_KEY) === teamServerKey(link);
  } catch {
    return false;
  }
}

export function markTeamServerAdded(link: TeamServerLink): void {
  try {
    window.localStorage.setItem(ADDED_STORAGE_KEY, teamServerKey(link));
  } catch {}
}

// The token stays out of storage: a new token for the same server is added again.
function teamServerKey(link: TeamServerLink): string {
  let hash = 0;
  for (const char of `${link.httpBaseUrl}#${link.token}`) {
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  }
  return `${link.httpBaseUrl}#${(hash >>> 0).toString(36)}`;
}
