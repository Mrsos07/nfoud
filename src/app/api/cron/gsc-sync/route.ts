import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { syncSearchConsole } from '@/lib/stats/gsc-sync';

export const dynamic = 'force-dynamic';

function secretsEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'cron_not_configured' }, { status: 503 });
  }

  const provided = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  if (!provided || !secretsEqual(provided, secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const result = await syncSearchConsole({ force: true });
  if (!result.ok) {
    return NextResponse.json({ error: result.code }, { status: result.code === 'locked' ? 409 : 502 });
  }
  return NextResponse.json(result);
}
