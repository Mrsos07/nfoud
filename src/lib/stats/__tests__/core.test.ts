import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStatsQuery,
  listDates,
  todayInTimeZone,
  zonedDayStartUtc,
  weightedPosition,
  aggregateTotals,
  classifyGscDays,
  parseSearchAnalyticsResponse,
  propertyMatchesSite,
  mapGoogleError,
} from '../core.ts';

const NOW = new Date('2026-12-06T12:00:00Z');

test('defaults: last 7 days inclusive of today in the request timezone', () => {
  const result = parseStatsQuery(new URLSearchParams(), NOW);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  // 2026-12-06 12:00 UTC is 2026-12-06 15:00 in Riyadh (UTC+3)
  assert.equal(result.value.to, '2026-12-06');
  assert.equal(result.value.from, '2026-11-30');
  assert.equal(result.value.timezone, 'Asia/Riyadh');
  assert.deepEqual(result.value.contentTypes, ['article']);
  assert.equal(listDates(result.value.from, result.value.to).length, 7);
});

test('default window respects timezone (UTC still on previous day)', () => {
  const lateUtc = new Date('2026-12-06T22:30:00Z'); // already Dec 7 in Riyadh
  const utcResult = parseStatsQuery(new URLSearchParams('timezone=UTC'), lateUtc);
  const riyadhResult = parseStatsQuery(new URLSearchParams(), lateUtc);
  assert.ok(utcResult.ok && riyadhResult.ok);
  if (utcResult.ok && riyadhResult.ok) {
    assert.equal(utcResult.value.to, '2026-12-06');
    assert.equal(riyadhResult.value.to, '2026-12-07');
  }
});

test('only "from" given -> error', () => {
  const result = parseStatsQuery(new URLSearchParams('from=2026-11-01'), NOW);
  assert.equal(result.ok, false);
});

test('from > to -> error', () => {
  const result = parseStatsQuery(new URLSearchParams('from=2026-11-10&to=2026-11-01'), NOW);
  assert.equal(result.ok, false);
});

test('31 days ok, 32 days error', () => {
  assert.equal(parseStatsQuery(new URLSearchParams('from=2026-11-01&to=2026-12-01'), NOW).ok, true);
  const over = parseStatsQuery(new URLSearchParams('from=2026-11-01&to=2026-12-02'), NOW);
  assert.equal(over.ok, false);
});

test('invalid calendar date 2026-02-30 -> error', () => {
  assert.equal(parseStatsQuery(new URLSearchParams('from=2026-02-30&to=2026-03-01'), NOW).ok, false);
});

test('invalid timezone -> error', () => {
  assert.equal(parseStatsQuery(new URLSearchParams('timezone=Bad/Zone'), NOW).ok, false);
});

test('unknown content type -> error listing supported types', () => {
  const result = parseStatsQuery(new URLSearchParams('content_types=video'), NOW);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /article/);
});

test('content_types deduped and trimmed', () => {
  const result = parseStatsQuery(new URLSearchParams('content_types= article ,article'), NOW);
  assert.ok(result.ok);
  if (result.ok) assert.deepEqual(result.value.contentTypes, ['article']);
});

test('zonedDayStartUtc Asia/Riyadh (UTC+3)', () => {
  assert.equal(zonedDayStartUtc('2026-12-06', 'Asia/Riyadh').toISOString(), '2026-12-05T21:00:00.000Z');
});

test('zonedDayStartUtc America/Los_Angeles across DST', () => {
  // PDT (UTC-7) until 2026-11-01, then PST (UTC-8)
  assert.equal(zonedDayStartUtc('2026-03-08', 'America/Los_Angeles').toISOString(), '2026-03-08T08:00:00.000Z');
  assert.equal(zonedDayStartUtc('2026-06-15', 'America/Los_Angeles').toISOString(), '2026-06-15T07:00:00.000Z');
  assert.equal(zonedDayStartUtc('2026-11-01', 'America/Los_Angeles').toISOString(), '2026-11-01T07:00:00.000Z');
  assert.equal(zonedDayStartUtc('2026-11-02', 'America/Los_Angeles').toISOString(), '2026-11-02T08:00:00.000Z');
});

test('weightedPosition beats naive mean', () => {
  const rows = [
    { impressions: 100, position: 2 },
    { impressions: 900, position: 10 },
  ];
  const weighted = weightedPosition(rows);
  assert.ok(weighted != null);
  assert.ok(Math.abs(weighted - 9.2) < 1e-9, `expected ~9.2, got ${weighted}`);
  assert.notEqual(weighted, 6); // naive mean would be 6
});

test('weightedPosition null when total impressions = 0', () => {
  assert.equal(weightedPosition([{ impressions: 0, position: 5 }]), null);
  assert.equal(weightedPosition([]), null);
});

test('aggregateTotals: ctr is 0-1, skips unavailable days', () => {
  const totals = aggregateTotals([
    { clicks: 10, impressions: 200, position: 3 },
    { clicks: 30, impressions: 300, position: 5 },
    { clicks: null, impressions: null, position: null },
  ]);
  assert.equal(totals.clicks, 40);
  assert.equal(totals.impressions, 500);
  assert.equal(totals.ctr, 0.08);
  assert.equal(totals.position, (200 * 3 + 300 * 5) / 500);
});

test('classifyGscDays: missing day -> unavailable nulls (never zero-filled)', () => {
  const days = classifyGscDays(['2026-12-01', '2026-12-02', '2026-12-03'], new Map([
    ['2026-12-01', { clicks: 5, impressions: 100, ctr: 0.05, position: 4 }],
    ['2026-12-02', { clicks: 7, impressions: 120, ctr: 0.06, position: 3 }],
  ]), { lastSyncedThrough: '2026-12-03', firstIncompleteDate: '2026-12-02' });

  assert.equal(days[0].data_state, 'final');
  assert.equal(days[0].is_final, true);
  assert.equal(days[1].data_state, 'preliminary'); // row present but date >= firstIncompleteDate
  assert.equal(days[1].is_final, false);
  assert.equal(days[2].data_state, 'unavailable');
  assert.equal(days[2].clicks, null);
  assert.equal(days[2].impressions, null);
  assert.equal(days[2].ctr, null);
  assert.equal(days[2].position, null);
  assert.equal(days[2].is_final, false);
});

test('classifyGscDays: stored is_final honored when no firstIncompleteDate', () => {
  const days = classifyGscDays(['2026-12-01'], new Map([
    ['2026-12-01', { clicks: 5, impressions: 100, ctr: 0.05, position: 4, is_final: true }],
  ]), { lastSyncedThrough: null, firstIncompleteDate: null });
  assert.equal(days[0].data_state, 'final');
});

test('parseSearchAnalyticsResponse reads rows + metadata.first_incomplete_date', () => {
  const { rows, firstIncompleteDate } = parseSearchAnalyticsResponse({
    rows: [
      { keys: ['2026-12-01'], clicks: 10, impressions: 500, ctr: 0.02, position: 7.5 },
      { keys: ['2026-12-02'], clicks: 4, impressions: 200, ctr: 0.02, position: 8 },
    ],
    metadata: { first_incomplete_date: '2026-12-03' },
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].date, '2026-12-01');
  assert.equal(rows[0].clicks, 10);
  assert.equal(firstIncompleteDate, '2026-12-03');
});

test('parseSearchAnalyticsResponse without metadata -> null', () => {
  assert.equal(parseSearchAnalyticsResponse({ rows: [] }).firstIncompleteDate, null);
});

test('propertyMatchesSite', () => {
  const site = 'https://nfoud.com';
  assert.equal(propertyMatchesSite('sc-domain:nfoud.com', site), true);
  assert.equal(propertyMatchesSite('https://www.nfoud.com/', site), true);
  assert.equal(propertyMatchesSite('https://nfoud.com/', site), true);
  assert.equal(propertyMatchesSite('sc-domain:example.com', site), false);
  assert.equal(propertyMatchesSite('https://blog.nfoud.com/', site), false);
});

test('mapGoogleError', () => {
  assert.equal(mapGoogleError(400, { error: 'invalid_grant' }), 'reauth_required');
  assert.equal(mapGoogleError(401, {}), 'reauth_required');
  assert.equal(mapGoogleError(403, {}), 'permission_denied');
  assert.equal(mapGoogleError(429, {}), 'rate_limited');
  assert.equal(mapGoogleError(503, {}), 'unavailable');
  assert.equal(mapGoogleError(500, 'oops'), 'unavailable');
});

test('todayInTimeZone', () => {
  const now = new Date('2026-12-06T22:30:00Z');
  assert.equal(todayInTimeZone(now, 'UTC'), '2026-12-06');
  assert.equal(todayInTimeZone(now, 'Asia/Riyadh'), '2026-12-07');
});
