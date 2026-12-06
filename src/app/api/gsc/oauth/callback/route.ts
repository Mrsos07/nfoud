import { NextRequest, NextResponse } from 'next/server';
import { SITE_URL } from '@/lib/constants';
import { verifyState, encryptToken } from '@/lib/stats/crypto';
import { exchangeCodeForTokens, WEBMASTERS_SCOPE } from '@/lib/stats/google';
import { gscEnvStatus, gscRedirectUri } from '@/lib/stats/gsc-sync';
import { getGscConnection, updateGscConnection } from '@/lib/stats/gsc-db';

export const dynamic = 'force-dynamic';

// Redirect back to the same origin the OAuth flow started on — with a
// GOOGLE_OAUTH_REDIRECT_URI override (e.g. localhost) we must not bounce to production.
function dashboardUrl(): string {
  try {
    return `${new URL(gscRedirectUri()).origin}/dashboard-control-panel-2025/public-stats`;
  } catch {
    return `${SITE_URL}/dashboard-control-panel-2025/public-stats`;
  }
}

function redirectWith(reason: string) {
  return NextResponse.redirect(`${dashboardUrl()}?gsc=error&reason=${encodeURIComponent(reason)}`);
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const state = searchParams.get('state') ?? '';
  const code = searchParams.get('code') ?? '';
  const oauthError = searchParams.get('error');

  if (oauthError) return redirectWith(oauthError === 'access_denied' ? 'access_denied' : 'oauth_error');

  const env = gscEnvStatus();
  if (!env.configured) return redirectWith('not_configured');

  const payload = verifyState(state);
  if (!payload || !code) return redirectWith('invalid_state');

  const { connection, tableMissing } = await getGscConnection();
  if (tableMissing || !connection) return redirectWith('tables_missing');

  const nonceOk =
    connection.oauth_state_nonce === payload.nonce &&
    connection.oauth_state_expires_at != null &&
    Date.parse(connection.oauth_state_expires_at) > Date.now();

  // Single use: clear the nonce regardless of outcome.
  await updateGscConnection({ oauth_state_nonce: null, oauth_state_expires_at: null });

  if (!nonceOk) return redirectWith('invalid_state');

  const tokens = await exchangeCodeForTokens({
    code,
    redirectUri: gscRedirectUri(),
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '',
  });
  if (!tokens.ok) return redirectWith('exchange_failed');

  const grantedScopes = (tokens.value.scope ?? '').split(/\s+/);
  if (!tokens.value.refresh_token || !grantedScopes.includes(WEBMASTERS_SCOPE)) {
    return redirectWith('missing_scope');
  }

  let encrypted: string;
  try {
    encrypted = encryptToken(tokens.value.refresh_token);
  } catch {
    return redirectWith('not_configured');
  }

  const { error } = await updateGscConnection({
    refresh_token_encrypted: encrypted,
    scope: tokens.value.scope ?? WEBMASTERS_SCOPE,
    connected_at: new Date().toISOString(),
  });
  if (error) return redirectWith('unavailable');

  return NextResponse.redirect(`${dashboardUrl()}?gsc=connected`);
}
