import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { setStatsSetting, STATS_SETTING_KEYS, type StatsSettingKey } from '@/lib/stats/settings';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  let body: { key?: unknown; value?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const key = body.key;
  const value = body.value;
  if (typeof key !== 'string' || !(STATS_SETTING_KEYS as readonly string[]).includes(key) || typeof value !== 'boolean') {
    return NextResponse.json({ error: 'invalid_setting' }, { status: 400 });
  }

  const { error } = await setStatsSetting(key as StatsSettingKey, value);
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 500 });

  return NextResponse.json({ ok: true });
}
