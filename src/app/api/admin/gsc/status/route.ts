import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { SITE_URL } from '@/lib/constants';
import { getGscConnection } from '@/lib/stats/gsc-db';
import { getStatsSettings } from '@/lib/stats/settings';
import { gscEnvStatus } from '@/lib/stats/gsc-sync';
import { propertyMatchesSite } from '@/lib/stats/core';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  const env = gscEnvStatus();
  const [{ connection, tableMissing }, { settings }] = await Promise.all([
    getGscConnection(),
    getStatsSettings(),
  ]);

  const connected = Boolean(connection?.refresh_token_encrypted);

  return NextResponse.json({
    envConfigured: env.configured,
    missingEnvVars: env.missing,
    tablesMissing: tableMissing,
    connected,
    property: connection?.property ?? null,
    propertyMatchesSite: connection?.property ? propertyMatchesSite(connection.property, SITE_URL) : false,
    siteUrl: SITE_URL,
    connectedAt: connection?.connected_at ?? null,
    lastSuccessAt: connection?.last_success_at ?? null,
    lastSyncAttemptAt: connection?.last_sync_attempt_at ?? null,
    lastCompleteDate: connection?.last_complete_date ?? null,
    lastErrorCode: connection?.last_error_code ?? null,
    syncInProgress: connection?.sync_lock_until
      ? Date.parse(connection.sync_lock_until) > Date.now()
      : false,
    settings,
  });
}
