// Server-only access to gsc_connection / gsc_daily_metrics / gsc_dimension_snapshots.
// These tables are service-role only; when they don't exist yet we report
// tableMissing so callers can surface "not_configured" gracefully.
import { supabaseServer } from '@/lib/supabase';
import type { GscDayInput } from './core';

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

export function isMissingTableError(error: { code?: string } | null | undefined): boolean {
  return MISSING_TABLE_CODES.has(error?.code ?? '');
}

export type GscConnection = {
  id: number;
  property: string | null;
  refresh_token_encrypted: string | null;
  scope: string | null;
  connected_at: string | null;
  oauth_state_nonce: string | null;
  oauth_state_expires_at: string | null;
  sync_lock_until: string | null;
  last_sync_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  last_error_code: string | null;
  last_complete_date: string | null;
  updated_at: string;
};

export async function getGscConnection(): Promise<{ connection: GscConnection | null; tableMissing: boolean }> {
  try {
    const { data, error } = await supabaseServer
      .from('gsc_connection')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      const tableMissing = isMissingTableError(error);
      if (!tableMissing) console.error('Error reading gsc_connection:', error);
      return { connection: null, tableMissing };
    }
    return { connection: (data as GscConnection | null) ?? null, tableMissing: false };
  } catch (error) {
    console.error('Error in getGscConnection:', error);
    return { connection: null, tableMissing: false };
  }
}

export async function updateGscConnection(patch: Record<string, unknown>) {
  const { error } = await supabaseServer
    .from('gsc_connection')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', 1);
  return { error };
}

export type DailyMetricRow = {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  is_final: boolean;
};

export async function getDailyMetrics(
  property: string,
  from: string,
  to: string
): Promise<{ rows: Map<string, GscDayInput>; tableMissing: boolean }> {
  const { data, error } = await supabaseServer
    .from('gsc_daily_metrics')
    .select('date, clicks, impressions, ctr, position, is_final')
    .eq('property', property)
    .eq('search_type', 'web')
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: true });

  if (error) {
    const tableMissing = isMissingTableError(error);
    if (!tableMissing) console.error('Error reading gsc_daily_metrics:', error);
    return { rows: new Map(), tableMissing };
  }

  const rows = new Map<string, GscDayInput>();
  for (const row of (data ?? []) as DailyMetricRow[]) {
    rows.set(row.date, {
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      is_final: row.is_final,
    });
  }
  return { rows, tableMissing: false };
}

export type DimensionKey = 'page' | 'query' | 'country' | 'device' | 'searchAppearance';
export const DIMENSION_KEYS: DimensionKey[] = ['page', 'query', 'country', 'device', 'searchAppearance'];

export type DimensionSnapshot = {
  range_start: string;
  range_end: string;
  rows: { key: string; clicks: number; impressions: number; ctr: number; position: number }[];
};

export async function getDimensionSnapshots(
  property: string,
  dimensions: DimensionKey[]
): Promise<{ snapshots: Map<DimensionKey, DimensionSnapshot>; tableMissing: boolean }> {
  const snapshots = new Map<DimensionKey, DimensionSnapshot>();
  if (dimensions.length === 0) return { snapshots, tableMissing: false };

  const { data, error } = await supabaseServer
    .from('gsc_dimension_snapshots')
    .select('dimension, range_start, range_end, rows')
    .eq('property', property)
    .eq('search_type', 'web')
    .in('dimension', dimensions);

  if (error) {
    const tableMissing = isMissingTableError(error);
    if (!tableMissing) console.error('Error reading gsc_dimension_snapshots:', error);
    return { snapshots, tableMissing };
  }

  for (const row of data ?? []) {
    snapshots.set(row.dimension as DimensionKey, {
      range_start: row.range_start,
      range_end: row.range_end,
      rows: Array.isArray(row.rows) ? row.rows : [],
    });
  }
  return { snapshots, tableMissing: false };
}
