// Publication counts for /publication-stats.json.
// PostgREST aggregate functions are disabled on this project (PGRST123), so we
// run one HEAD count per calendar day (no rows transferred), concurrency-limited.
import { supabaseServer } from '@/lib/supabase';
import { addDays, listDates, zonedDayStartUtc, type StatsQuery } from './core';
import { PUBLIC_NEWS_FILTER } from '@/lib/news-visibility';

const MEMO_TTL_MS = 5 * 60 * 1000;
const CONCURRENCY = 8;

type DailyCount = { date: string; published: number; content_type: 'article' };
export type PublicationStats = { total_published: number; daily: DailyCount[] };

const memo = new Map<string, { expires: number; value: PublicationStats }>();

async function countPublishedOn(date: string, timeZone: string, now: Date): Promise<number> {
  const dayStart = zonedDayStartUtc(date, timeZone);
  const nextDayStart = zonedDayStartUtc(addDays(date, 1), timeZone);

  const lower = dayStart;
  const upper = nextDayStart < now ? nextDayStart : now; // cap at now — created_at <= now()
  if (lower >= upper) return 0;

  const { count, error } = await supabaseServer
    .from('news')
    .select('id', { count: 'exact', head: true })
    .or(PUBLIC_NEWS_FILTER)
    .gte('created_at', lower.toISOString())
    .lt('created_at', upper.toISOString());

  if (error) {
    throw error;
  }
  return count ?? 0;
}

export async function getPublicationStats(params: StatsQuery): Promise<PublicationStats> {
  const key = JSON.stringify(params);
  const cached = memo.get(key);
  if (cached && cached.expires > Date.now()) {
    return cached.value;
  }

  const now = new Date();
  const dates = listDates(params.from, params.to);
  const daily: DailyCount[] = new Array(dates.length);

  let index = 0;
  async function worker() {
    while (index < dates.length) {
      const current = index++;
      const published = await countPublishedOn(dates[current], params.timezone, now);
      daily[current] = { date: dates[current], published, content_type: 'article' };
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, dates.length) }, worker));

  const value: PublicationStats = {
    total_published: daily.reduce((sum, day) => sum + day.published, 0),
    daily,
  };
  for (const [memoKey, entry] of memo) {
    if (entry.expires <= Date.now()) memo.delete(memoKey);
  }
  if (memo.size >= 500) {
    memo.delete(memo.keys().next().value as string);
  }
  memo.set(key, { expires: Date.now() + MEMO_TTL_MS, value });
  return value;
}
