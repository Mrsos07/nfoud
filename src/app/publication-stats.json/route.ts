import { NextRequest, NextResponse, after } from 'next/server';
import {
  parseStatsQuery,
  listDates,
  classifyGscDays,
  aggregateTotals,
  type StatsQuery,
} from '@/lib/stats/core';
import { getPublicationStats } from '@/lib/stats/publication';
import { getStatsSettings, type StatsSettings } from '@/lib/stats/settings';
import { getGscConnection, getDailyMetrics, getDimensionSnapshots, type DimensionKey } from '@/lib/stats/gsc-db';
import { syncSearchConsole, gscEnvStatus } from '@/lib/stats/gsc-sync';

export const dynamic = 'force-dynamic';

const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60 * 1000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'X-Robots-Tag': 'noindex',
};

const CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
};

const FRESHNESS_MS = 12 * 60 * 60 * 1000;
const STALE_MS = 36 * 60 * 60 * 1000;

const DIMENSION_OUTPUT_NAMES: Record<DimensionKey, string> = {
  page: 'top_pages',
  query: 'top_queries',
  country: 'countries',
  device: 'devices',
  searchAppearance: 'search_appearance',
};

const DIMENSION_TOGGLE_KEYS: Record<DimensionKey, keyof StatsSettings> = {
  page: 'gsc_publish_pages',
  query: 'gsc_publish_queries',
  country: 'gsc_publish_countries',
  device: 'gsc_publish_devices',
  searchAppearance: 'gsc_publish_search_appearance',
};

function clientIp(request: NextRequest): string {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'unknown';
}

function checkRateLimit(ip: string): { limited: boolean; retryAfter: number } {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [key, bucket] of rateBuckets) {
      if (bucket.resetAt <= now) rateBuckets.delete(key);
    }
    if (rateBuckets.size > 5000) rateBuckets.clear();
  }
  let bucket = rateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  return { limited: bucket.count > RATE_LIMIT, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  const cache = status === 200 ? CACHE_HEADERS : { 'Cache-Control': 'no-store' };
  return NextResponse.json(body, { status, headers: { ...JSON_HEADERS, ...cache, ...extraHeaders } });
}

async function buildPublicationSection(params: StatsQuery, enabled: boolean) {
  if (!enabled) {
    return { publication_status: 'disabled' as const, total_published: null, daily: [] };
  }
  const stats = await getPublicationStats(params);
  return { publication_status: 'available' as const, total_published: stats.total_published, daily: stats.daily };
}

async function buildSearchConsoleSection(params: StatsQuery, settings: StatsSettings) {
  if (!settings.gsc_stats_public) {
    return { status: 'disabled' as const, daily: [] };
  }

  const env = gscEnvStatus();
  const { connection, tableMissing } = await getGscConnection();
  if (!env.configured || tableMissing || !connection?.property || !connection.refresh_token_encrypted) {
    return { status: 'not_configured' as const, daily: [] };
  }

  const property = connection.property;
  const dates = listDates(params.from, params.to);
  const { rows, tableMissing: metricsMissing } = await getDailyMetrics(property, params.from, params.to);

  if (metricsMissing) {
    return { status: 'not_configured' as const, daily: [] };
  }

  const lastSuccessAtMs = connection.last_success_at ? Date.parse(connection.last_success_at) : null;
  const nowMs = Date.now();
  const lastSyncOk = !connection.last_error_code;
  const hasData = rows.size > 0 || connection.last_success_at != null;

  let status: 'available' | 'stale' | 'error';
  if (lastSuccessAtMs == null) {
    status = 'error';
  } else if (nowMs - lastSuccessAtMs <= STALE_MS && lastSyncOk) {
    status = 'available';
  } else {
    status = 'stale';
  }

  // Kick off a background refresh when data is older than 12h (lock prevents stampedes).
  if (lastSuccessAtMs == null || nowMs - lastSuccessAtMs > FRESHNESS_MS) {
    after(() => syncSearchConsole());
  }

  const daily = classifyGscDays(dates, rows, {
    lastSyncedThrough: connection.last_complete_date,
    firstIncompleteDate: null,
  });

  const enabledDimensions = (Object.keys(DIMENSION_TOGGLE_KEYS) as DimensionKey[]).filter(
    (dimension) => settings[DIMENSION_TOGGLE_KEYS[dimension]]
  );
  const { snapshots } = await getDimensionSnapshots(property, enabledDimensions);

  const section: Record<string, unknown> = {
    status,
    property,
    search_type: 'web',
    aggregation_type: 'byProperty',
    timezone: 'America/Los_Angeles',
    source_origin: 'independent_google_oauth',
    generated_at: connection.last_success_at,
    last_complete_date: connection.last_complete_date,
    last_sync_status: connection.last_error_code ?? 'ok',
    date_basis:
      'Search Console dates (Pacific Time); same from/to calendar dates as requested, not converted',
    totals: aggregateTotals(daily),
    daily,
  };

  for (const dimension of enabledDimensions) {
    const snapshot = snapshots.get(dimension);
    if (snapshot) {
      section[DIMENSION_OUTPUT_NAMES[dimension]] = {
        range_start: snapshot.range_start,
        range_end: snapshot.range_end,
        rows: snapshot.rows,
        note: 'Top rows only; not a complete breakdown',
      };
    }
  }

  if (!hasData && status === 'error') {
    section.daily = [];
  }

  return section;
}

export async function GET(request: NextRequest) {
  const rate = checkRateLimit(clientIp(request));
  if (rate.limited) {
    return jsonResponse({ error: 'Rate limit exceeded' }, 429, { 'Retry-After': String(rate.retryAfter) });
  }

  const parsed = parseStatsQuery(request.nextUrl.searchParams, new Date());
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error }, 400);
  }
  const params = parsed.value;

  const { settings } = await getStatsSettings();

  const [publication, searchConsole] = await Promise.allSettled([
    buildPublicationSection(params, settings.publication_stats_public),
    buildSearchConsoleSection(params, settings),
  ]);

  const publicationSection =
    publication.status === 'fulfilled'
      ? publication.value
      : { publication_status: 'error' as const, total_published: null, daily: [] };
  const searchConsoleSection =
    searchConsole.status === 'fulfilled' ? searchConsole.value : { status: 'error' as const, daily: [] };

  return jsonResponse({
    schema_version: '1.0',
    generated_at: new Date().toISOString(),
    timezone: params.timezone,
    from: params.from,
    to: params.to,
    content_types: params.contentTypes,
    ...publicationSection,
    search_console: searchConsoleSection,
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}
