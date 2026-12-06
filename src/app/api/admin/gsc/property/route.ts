import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { SITE_URL } from '@/lib/constants';
import { getGscConnection, updateGscConnection } from '@/lib/stats/gsc-db';
import { propertyMatchesSite } from '@/lib/stats/core';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  let property: unknown;
  try {
    property = (await request.json()).property;
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  if (typeof property !== 'string' || !propertyMatchesSite(property, SITE_URL)) {
    return NextResponse.json({ error: 'property_mismatch', siteUrl: SITE_URL }, { status: 400 });
  }

  const { connection, tableMissing } = await getGscConnection();
  if (tableMissing) return NextResponse.json({ error: 'tables_missing' }, { status: 400 });
  if (!connection?.refresh_token_encrypted) {
    return NextResponse.json({ error: 'not_configured' }, { status: 400 });
  }

  const { error } = await updateGscConnection({ property });
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 500 });

  return NextResponse.json({ ok: true, property });
}
