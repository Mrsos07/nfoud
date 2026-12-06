import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/require-auth';
import { SITE_URL } from '@/lib/constants';
import { getGscConnection } from '@/lib/stats/gsc-db';
import { getFreshAccessToken } from '@/lib/stats/gsc-admin';
import { listSites } from '@/lib/stats/google';
import { propertyMatchesSite } from '@/lib/stats/core';
import { gscEnvStatus } from '@/lib/stats/gsc-sync';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const denied = await requireAuth(request);
  if (denied) return denied;

  const env = gscEnvStatus();
  const { connection, tableMissing } = await getGscConnection();
  if (!env.configured || tableMissing || !connection?.refresh_token_encrypted) {
    return NextResponse.json({ error: 'not_configured' }, { status: 400 });
  }

  const access = await getFreshAccessToken(connection);
  if (!access.ok) {
    return NextResponse.json({ error: access.code }, { status: 502 });
  }

  const sites = await listSites({ accessToken: access.accessToken });
  if (!sites.ok) {
    return NextResponse.json({ error: sites.code }, { status: 502 });
  }

  return NextResponse.json({
    properties: sites.value.map((site) => ({
      property: site.siteUrl,
      permissionLevel: site.permissionLevel ?? null,
      matchesSite: propertyMatchesSite(site.siteUrl, SITE_URL),
    })),
  });
}
