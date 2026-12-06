// Shared helpers for the admin GSC API routes.
import { decryptToken } from './crypto';
import { refreshAccessToken } from './google';
import type { GscConnection } from './gsc-db';
import type { GoogleErrorCode } from './google';

export async function getFreshAccessToken(
  connection: GscConnection
): Promise<{ ok: true; accessToken: string } | { ok: false; code: GoogleErrorCode | 'not_configured' }> {
  if (!connection.refresh_token_encrypted) return { ok: false, code: 'not_configured' };

  let refreshToken: string;
  try {
    refreshToken = decryptToken(connection.refresh_token_encrypted);
  } catch {
    return { ok: false, code: 'unavailable' };
  }

  const result = await refreshAccessToken({
    refreshToken,
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '',
  });
  if (!result.ok) return { ok: false, code: result.code };
  return { ok: true, accessToken: result.value.access_token };
}
