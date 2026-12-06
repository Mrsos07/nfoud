import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { syncSearchConsole } from '@/lib/stats/gsc-sync';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  const result = await syncSearchConsole({ force: true });
  if (!result.ok) {
    return NextResponse.json({ error: result.code }, { status: result.code === 'not_configured' ? 400 : 502 });
  }
  return NextResponse.json(result);
}
