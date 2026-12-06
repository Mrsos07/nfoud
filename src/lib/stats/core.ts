// Pure helpers for /publication-stats.json — zero imports, unit-testable with node --test.

export const SUPPORTED_CONTENT_TYPES = ['article'] as const;
export const DEFAULT_TIMEZONE = 'Asia/Riyadh';
export const MAX_SPAN_DAYS = 31;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type StatsQuery = {
  from: string;
  to: string;
  timezone: string;
  contentTypes: string[];
};

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isRealDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function todayInTimeZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function listDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let current = from;
  while (current <= to) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

export function parseStatsQuery(
  params: URLSearchParams,
  now: Date
): { ok: true; value: StatsQuery } | { ok: false; error: string } {
  const timezone = (params.get('timezone') || DEFAULT_TIMEZONE).trim();
  if (!isValidTimeZone(timezone)) {
    return { ok: false, error: `Invalid timezone "${timezone}". Use an IANA name like "Asia/Riyadh".` };
  }

  const fromParam = params.get('from')?.trim() || '';
  const toParam = params.get('to')?.trim() || '';
  let from: string;
  let to: string;

  if (!fromParam && !toParam) {
    to = todayInTimeZone(now, timezone);
    from = addDays(to, -6);
  } else if (!fromParam || !toParam) {
    return { ok: false, error: 'Both "from" and "to" are required together (YYYY-MM-DD).' };
  } else {
    if (!isRealDate(fromParam)) return { ok: false, error: `Invalid "from" date "${fromParam}".` };
    if (!isRealDate(toParam)) return { ok: false, error: `Invalid "to" date "${toParam}".` };
    from = fromParam;
    to = toParam;
  }

  if (from > to) {
    return { ok: false, error: '"from" must be on or before "to".' };
  }

  if (listDates(from, to).length > MAX_SPAN_DAYS) {
    return { ok: false, error: `Date span must be ${MAX_SPAN_DAYS} days or fewer.` };
  }

  const rawTypes = params.get('content_types');
  let contentTypes: string[];
  if (!rawTypes) {
    contentTypes = [...SUPPORTED_CONTENT_TYPES];
  } else {
    contentTypes = [...new Set(rawTypes.split(',').map((t) => t.trim()).filter(Boolean))];
    const unknown = contentTypes.filter((t) => !(SUPPORTED_CONTENT_TYPES as readonly string[]).includes(t));
    if (unknown.length > 0) {
      return {
        ok: false,
        error: `Unsupported content_types: ${unknown.join(', ')}. Supported: ${SUPPORTED_CONTENT_TYPES.join(', ')}.`,
      };
    }
    if (contentTypes.length === 0) contentTypes = [...SUPPORTED_CONTENT_TYPES];
  }

  return { ok: true, value: { from, to, timezone, contentTypes } };
}

function timeZoneOffsetMs(timeZone: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - utcMs;
}

// UTC instant of local midnight for `date` (YYYY-MM-DD) in `timeZone`, correct across DST.
export function zonedDayStartUtc(date: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const localMidnightAsUtc = Date.UTC(y, m - 1, d);
  let utcMs = localMidnightAsUtc;
  for (let i = 0; i < 2; i++) {
    utcMs = localMidnightAsUtc - timeZoneOffsetMs(timeZone, utcMs);
  }
  return new Date(utcMs);
}

export type GscDayInput = {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  is_final?: boolean;
};

export type GscDay = {
  date: string;
  clicks: number | null;
  impressions: number | null;
  ctr: number | null;
  position: number | null;
  is_final: boolean;
  data_state: 'final' | 'preliminary' | 'unavailable';
};

export function weightedPosition(rows: { impressions: number; position: number }[]): number | null {
  let weightedSum = 0;
  let impressionsSum = 0;
  for (const row of rows) {
    weightedSum += row.position * row.impressions;
    impressionsSum += row.impressions;
  }
  return impressionsSum > 0 ? weightedSum / impressionsSum : null;
}

export function aggregateTotals(days: { clicks: number | null; impressions: number | null; position: number | null }[]) {
  let clicks = 0;
  let impressions = 0;
  const positionRows: { impressions: number; position: number }[] = [];
  for (const day of days) {
    if (day.clicks == null || day.impressions == null) continue;
    clicks += day.clicks;
    impressions += day.impressions;
    if (day.position != null) {
      positionRows.push({ impressions: day.impressions, position: day.position });
    }
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : null,
    position: weightedPosition(positionRows),
  };
}

export function classifyGscDays(
  dates: string[],
  rowsByDate: Map<string, GscDayInput>,
  opts: { lastSyncedThrough: string | null; firstIncompleteDate: string | null }
): GscDay[] {
  return dates.map((date) => {
    const row = rowsByDate.get(date);
    if (!row) {
      return {
        date,
        clicks: null,
        impressions: null,
        ctr: null,
        position: null,
        is_final: false,
        data_state: 'unavailable',
      };
    }
    const isFinal = row.is_final === true || (opts.firstIncompleteDate != null && date < opts.firstIncompleteDate);
    return {
      date,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      is_final: isFinal,
      data_state: isFinal ? 'final' : 'preliminary',
    };
  });
}

export function parseSearchAnalyticsResponse(json: unknown): {
  rows: { date: string; clicks: number; impressions: number; ctr: number; position: number }[];
  firstIncompleteDate: string | null;
} {
  const root = (json ?? {}) as {
    rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }>;
    metadata?: { first_incomplete_date?: string };
  };
  const rows = (root.rows ?? []).map((row) => ({
    date: row.keys?.[0] ?? '',
    clicks: row.clicks ?? 0,
    impressions: row.impressions ?? 0,
    ctr: row.ctr ?? 0,
    position: row.position ?? 0,
  }));
  return { rows, firstIncompleteDate: root.metadata?.first_incomplete_date ?? null };
}

export function propertyMatchesSite(property: string, siteUrl: string): boolean {
  const normalizeHost = (host: string) => host.toLowerCase().replace(/^www\./, '');
  let siteHost: string;
  try {
    siteHost = normalizeHost(new URL(siteUrl.includes('://') ? siteUrl : `https://${siteUrl}`).hostname);
  } catch {
    return false;
  }

  if (property.startsWith('sc-domain:')) {
    return normalizeHost(property.slice('sc-domain:'.length)) === siteHost;
  }

  try {
    const propertyHost = normalizeHost(new URL(property).hostname);
    return propertyHost === siteHost;
  } catch {
    return false;
  }
}

export function mapGoogleError(status: number, body: unknown): 'reauth_required' | 'permission_denied' | 'rate_limited' | 'unavailable' {
  if (status === 429) return 'rate_limited';
  if (status === 403) return 'permission_denied';
  if (status === 401) return 'reauth_required';
  if (status === 400) {
    const text = typeof body === 'string' ? body : JSON.stringify(body ?? '');
    if (text.includes('invalid_grant')) return 'reauth_required';
  }
  return 'unavailable';
}
