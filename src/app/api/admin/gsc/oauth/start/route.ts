import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { signState } from '@/lib/stats/crypto';
import { WEBMASTERS_SCOPE } from '@/lib/stats/google';
import { gscEnvStatus, gscRedirectUri } from '@/lib/stats/gsc-sync';
import { getGscConnection, isMissingTableError } from '@/lib/stats/gsc-db';
import { supabaseServer } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const STATE_TTL_SECONDS = 10 * 60;

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  const env = gscEnvStatus();
  if (!env.configured) {
    return NextResponse.json({ error: 'not_configured', missingEnvVars: env.missing }, { status: 400 });
  }

  const { tableMissing } = await getGscConnection();
  if (tableMissing) {
    return NextResponse.json({ error: 'tables_missing' }, { status: 400 });
  }

  const nonce = randomBytes(16).toString('hex');
  const exp = Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS;

  const { error } = await supabaseServer
    .from('gsc_connection')
    .upsert(
      {
        id: 1,
        oauth_state_nonce: nonce,
        oauth_state_expires_at: new Date(exp * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  if (error) {
    if (isMissingTableError(error)) return NextResponse.json({ error: 'tables_missing' }, { status: 400 });
    return NextResponse.json({ error: 'unavailable' }, { status: 500 });
  }

  const state = signState({ nonce, exp });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', process.env.GOOGLE_OAUTH_CLIENT_ID ?? '');
  url.searchParams.set('redirect_uri', gscRedirectUri());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', WEBMASTERS_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);

  return NextResponse.json({ url: url.toString() });
}
