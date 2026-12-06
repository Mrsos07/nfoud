// Backend-only Google OAuth + Search Console client. No new npm deps; fetch is injectable.
import { mapGoogleError } from './core.ts';

export const WEBMASTERS_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

type FetchImpl = typeof fetch;
export type GoogleErrorCode = ReturnType<typeof mapGoogleError>;
type Result<T> = { ok: true; value: T } | { ok: false; code: GoogleErrorCode };

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function googleRequest<T>(
  fetchImpl: FetchImpl,
  url: string,
  init: RequestInit
): Promise<Result<T>> {
  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    return { ok: false, code: 'unavailable' };
  }
  if (!response.ok) {
    return { ok: false, code: mapGoogleError(response.status, await parseBody(response)) };
  }
  return { ok: true, value: (await parseBody(response)) as T };
}

export type OAuthTokens = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
};

function tokenRequest(fetchImpl: FetchImpl, params: Record<string, string>) {
  return googleRequest<OAuthTokens>(fetchImpl, 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
}

export function exchangeCodeForTokens(
  args: { code: string; redirectUri: string; clientId: string; clientSecret: string },
  fetchImpl: FetchImpl = fetch
) {
  return tokenRequest(fetchImpl, {
    code: args.code,
    client_id: args.clientId,
    client_secret: args.clientSecret,
    redirect_uri: args.redirectUri,
    grant_type: 'authorization_code',
  });
}

export function refreshAccessToken(
  args: { refreshToken: string; clientId: string; clientSecret: string },
  fetchImpl: FetchImpl = fetch
) {
  return tokenRequest(fetchImpl, {
    refresh_token: args.refreshToken,
    client_id: args.clientId,
    client_secret: args.clientSecret,
    grant_type: 'refresh_token',
  });
}

export type SiteEntry = { siteUrl: string; permissionLevel?: string };

export async function listSites(
  args: { accessToken: string },
  fetchImpl: FetchImpl = fetch
): Promise<Result<SiteEntry[]>> {
  const result = await googleRequest<{ siteEntry?: SiteEntry[] }>(
    fetchImpl,
    'https://www.googleapis.com/webmasters/v3/sites',
    { headers: { Authorization: `Bearer ${args.accessToken}` } }
  );
  if (!result.ok) return result;
  return { ok: true, value: result.value.siteEntry ?? [] };
}

export function querySearchAnalytics(
  args: {
    accessToken: string;
    property: string;
    request: {
      startDate: string;
      endDate: string;
      dimensions?: string[];
      rowLimit?: number;
      type?: string;
      aggregationType?: string;
      dataState?: string;
    };
  },
  fetchImpl: FetchImpl = fetch
) {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(args.property)}/searchAnalytics/query`;
  return googleRequest<unknown>(fetchImpl, url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${args.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'web',
      aggregationType: 'byProperty',
      dataState: 'all',
      ...args.request,
    }),
  });
}

export async function revokeToken(args: { token: string }, fetchImpl: FetchImpl = fetch): Promise<void> {
  try {
    await fetchImpl('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: args.token }).toString(),
    });
  } catch {
    // Best effort — disconnect proceeds regardless.
  }
}
