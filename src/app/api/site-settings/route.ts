import { NextResponse } from 'next/server';
import { isLiveCoverageEnabled } from '@/lib/site-settings';

export const dynamic = 'force-dynamic';

export async function GET() {
  const liveCoverageEnabled = await isLiveCoverageEnabled();
  return NextResponse.json({ liveCoverageEnabled });
}
