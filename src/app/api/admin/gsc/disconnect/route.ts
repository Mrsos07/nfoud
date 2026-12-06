import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { supabaseServer } from '@/lib/supabase';
import { decryptToken } from '@/lib/stats/crypto';
import { revokeToken } from '@/lib/stats/google';
import { getGscConnection, updateGscConnection, isMissingTableError } from '@/lib/stats/gsc-db';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  const { connection, tableMissing } = await getGscConnection();
  if (tableMissing) return NextResponse.json({ error: 'tables_missing' }, { status: 400 });
  if (!connection) return NextResponse.json({ error: 'not_configured' }, { status: 400 });

  const property = connection.property;

  // Best-effort revoke before dropping the stored credential.
  if (connection.refresh_token_encrypted) {
    try {
      await revokeToken({ token: decryptToken(connection.refresh_token_encrypted) });
    } catch {
      // Ignore — disconnect proceeds regardless.
    }
  }

  const { error } = await updateGscConnection({
    property: null,
    refresh_token_encrypted: null,
    scope: null,
    connected_at: null,
    oauth_state_nonce: null,
    oauth_state_expires_at: null,
    sync_lock_until: null,
    last_error: null,
    last_error_code: null,
    last_complete_date: null,
  });
  if (error) {
    if (isMissingTableError(error)) return NextResponse.json({ error: 'tables_missing' }, { status: 400 });
    return NextResponse.json({ error: 'unavailable' }, { status: 500 });
  }

  if (property) {
    await supabaseServer.from('gsc_daily_metrics').delete().eq('property', property);
    await supabaseServer.from('gsc_dimension_snapshots').delete().eq('property', property);
  }

  return NextResponse.json({ ok: true });
}
