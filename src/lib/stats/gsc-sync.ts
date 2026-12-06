// Background sync of Google Search Console data into gsc_* tables.
// Runs only on the server (admin action / cron / after() from the public route).
import { supabaseServer } from '@/lib/supabase';
import { SITE_URL } from '@/lib/constants';
import { decryptToken } from './crypto';
import { querySearchAnalytics, refreshAccessToken } from './google';
import { parseSearchAnalyticsResponse, todayInTimeZone, addDays } from './core';
import { getStatsSettings } from './settings';
import { getGscConnection, updateGscConnection } from './gsc-db';

const GSC_TIMEZONE = 'America/Los_Angeles';
const LOCK_MINUTES = 5;
const SYNC_WINDOW_DAYS = 35;
const FULL_WINDOW_DAYS = 486;
const SNAPSHOT_RANGE_DAYS = 28;
const SNAPSHOT_ROW_LIMIT = 25;

export function gscEnvStatus() {
  const missing: string[] = [];
  if (!process.env.GOOGLE_OAUTH_CLIENT_ID) missing.push('GOOGLE_OAUTH_CLIENT_ID');
  if (!process.env.GOOGLE_OAUTH_CLIENT_SECRET) missing.push('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!process.env.GSC_TOKEN_ENCRYPTION_KEY) missing.push('GSC_TOKEN_ENCRYPTION_KEY');
  return { configured: missing.length === 0, missing };
}

export function gscRedirectUri(): string {
  return process.env.GOOGLE_OAUTH_REDIRECT_URI || `${SITE_URL}/api/gsc/oauth/callback`;
}

export type SyncResult = { ok: true; synced: number; snapshots: number } | { ok: false; code: string };

const DIMENSION_TOGGLES: Record<string, string> = {
  page: 'gsc_publish_pages',
  query: 'gsc_publish_queries',
  country: 'gsc_publish_countries',
  device: 'gsc_publish_devices',
  searchAppearance: 'gsc_publish_search_appearance',
};

async function acquireSyncLock(): Promise<boolean> {
  const lockUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
  const { data, error } = await supabaseServer
    .from('gsc_connection')
    .update({ sync_lock_until: lockUntil })
    .eq('id', 1)
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${new Date().toISOString()}`)
    .select('id');
  if (error) {
    console.error('Failed to acquire GSC sync lock:', error);
    return false;
  }
  return (data ?? []).length > 0;
}

async function releaseSyncLock() {
  await supabaseServer
    .from('gsc_connection')
    .update({ sync_lock_until: null })
    .eq('id', 1);
}

export async function syncSearchConsole(options?: { force?: boolean }): Promise<SyncResult> {
  const env = gscEnvStatus();
  if (!env.configured) return { ok: false, code: 'not_configured' };

  const { connection, tableMissing } = await getGscConnection();
  if (tableMissing || !connection?.refresh_token_encrypted || !connection.property) {
    return { ok: false, code: 'not_configured' };
  }

  // Non-forced callers (the public route's freshness trigger) skip when recently synced.
  if (
    !options?.force &&
    connection.last_success_at &&
    Date.now() - Date.parse(connection.last_success_at) < 60 * 60 * 1000
  ) {
    return { ok: false, code: 'fresh' };
  }

  if (!(await acquireSyncLock())) {
    return { ok: false, code: 'locked' };
  }

  const fail = async (code: string, message: string): Promise<SyncResult> => {
    await updateGscConnection({
      last_sync_attempt_at: new Date().toISOString(),
      last_error_code: code,
      last_error: message.slice(0, 200),
    });
    return { ok: false, code };
  };

  try {
    let refreshToken: string;
    try {
      refreshToken = decryptToken(connection.refresh_token_encrypted);
    } catch {
      return await fail('unavailable', 'Stored credential could not be decrypted');
    }

    const access = await refreshAccessToken({
      refreshToken,
      clientId: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '',
      clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '',
    });
    if (!access.ok) return await fail(access.code, `Token refresh failed (${access.code})`);

    const accessToken = access.value.access_token;
    const property = connection.property;
    const todayPt = todayInTimeZone(new Date(), GSC_TIMEZONE);

    // Full backfill (~16 months) on first sync, rolling 35-day window after that.
    const { count: existingRows } = await supabaseServer
      .from('gsc_daily_metrics')
      .select('date', { count: 'exact', head: true })
      .eq('property', property)
      .eq('search_type', 'web');
    const startDate = addDays(todayPt, -(existingRows && existingRows > 0 ? SYNC_WINDOW_DAYS : FULL_WINDOW_DAYS));

    const dailyResult = await querySearchAnalytics({
      accessToken,
      property,
      request: {
        startDate,
        endDate: todayPt,
        dimensions: ['date'],
        rowLimit: 25000,
      },
    });
    if (!dailyResult.ok) return await fail(dailyResult.code, `Daily query failed (${dailyResult.code})`);

    const { rows, firstIncompleteDate } = parseSearchAnalyticsResponse(dailyResult.value);
    const fallbackFinalCutoff = addDays(todayPt, -3);
    const isFinal = (date: string) =>
      firstIncompleteDate != null ? date < firstIncompleteDate : date <= fallbackFinalCutoff;

    const upserts = rows
      .filter((row) => row.date)
      .map((row) => ({
        property,
        search_type: 'web',
        date: row.date,
        clicks: row.clicks,
        impressions: row.impressions,
        ctr: row.ctr,
        position: row.position,
        is_final: isFinal(row.date),
        fetched_at: new Date().toISOString(),
      }));

    if (upserts.length > 0) {
      const { error } = await supabaseServer
        .from('gsc_daily_metrics')
        .upsert(upserts, { onConflict: 'property,search_type,date' });
      if (error) return await fail('unavailable', 'Failed to store daily metrics');
    }

    const finalDates = upserts.filter((row) => row.is_final).map((row) => row.date).sort();
    const lastCompleteDate =
      firstIncompleteDate != null
        ? addDays(firstIncompleteDate, -1)
        : (finalDates[finalDates.length - 1] ?? null);

    // Dimension snapshots — only for dimensions whose publish toggle is on.
    const { settings } = await getStatsSettings();
    const enabledDimensions = Object.entries(DIMENSION_TOGGLES)
      .filter(([, key]) => settings[key as keyof typeof settings])
      .map(([dimension]) => dimension);

    let snapshotsStored = 0;
    if (lastCompleteDate) {
      const rangeStart = addDays(lastCompleteDate, -(SNAPSHOT_RANGE_DAYS - 1));
      for (const dimension of enabledDimensions) {
        const result = await querySearchAnalytics({
          accessToken,
          property,
          request: {
            startDate: rangeStart,
            endDate: lastCompleteDate,
            dimensions: [dimension],
            rowLimit: SNAPSHOT_ROW_LIMIT,
          },
        });
        if (!result.ok) continue;

        const body = (result.value ?? {}) as { rows?: { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }[] };
        const snapshotRows = (body.rows ?? []).map((row) => ({
          key: row.keys?.[0] ?? '',
          clicks: row.clicks ?? 0,
          impressions: row.impressions ?? 0,
          ctr: row.ctr ?? 0,
          position: row.position ?? 0,
        }));

        const { error } = await supabaseServer
          .from('gsc_dimension_snapshots')
          .upsert(
            {
              property,
              search_type: 'web',
              dimension,
              range_start: rangeStart,
              range_end: lastCompleteDate,
              rows: snapshotRows,
              fetched_at: new Date().toISOString(),
            },
            { onConflict: 'property,search_type,dimension' }
          );
        if (!error) snapshotsStored += 1;
      }
    }

    await updateGscConnection({
      last_sync_attempt_at: new Date().toISOString(),
      last_success_at: new Date().toISOString(),
      last_error: null,
      last_error_code: null,
      last_complete_date: lastCompleteDate,
    });

    return { ok: true, synced: upserts.length, snapshots: snapshotsStored };
  } finally {
    await releaseSyncLock();
  }
}
