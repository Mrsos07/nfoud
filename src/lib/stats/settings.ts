// Publication-stats + GSC public toggles stored in site_settings (single read query).
import { supabaseServer } from '@/lib/supabase';

export const STATS_SETTING_KEYS = [
  'publication_stats_public',
  'gsc_stats_public',
  'gsc_publish_pages',
  'gsc_publish_queries',
  'gsc_publish_countries',
  'gsc_publish_devices',
  'gsc_publish_search_appearance',
] as const;

export type StatsSettingKey = (typeof STATS_SETTING_KEYS)[number];

const DEFAULTS: Record<StatsSettingKey, boolean> = {
  publication_stats_public: true,
  gsc_stats_public: false,
  gsc_publish_pages: false,
  gsc_publish_queries: false,
  gsc_publish_countries: false,
  gsc_publish_devices: false,
  gsc_publish_search_appearance: false,
};

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

export type StatsSettings = Record<StatsSettingKey, boolean>;

export async function getStatsSettings(): Promise<{ settings: StatsSettings; tableMissing: boolean }> {
  try {
    const { data, error } = await supabaseServer
      .from('site_settings')
      .select('key, value')
      .in('key', [...STATS_SETTING_KEYS]);

    if (error) {
      const tableMissing = MISSING_TABLE_CODES.has(error?.code ?? '');
      if (!tableMissing && !String(error.message).includes('Dynamic server usage')) console.error('Error reading stats settings:', error);
      return { settings: { ...DEFAULTS }, tableMissing };
    }

    const settings = { ...DEFAULTS };
    for (const row of data ?? []) {
      if (row?.key in DEFAULTS && typeof row?.value === 'boolean') {
        settings[row.key as StatsSettingKey] = row.value;
      }
    }
    return { settings, tableMissing: false };
  } catch (error) {
    console.error('Error in getStatsSettings:', error);
    return { settings: { ...DEFAULTS }, tableMissing: false };
  }
}

export async function setStatsSetting(key: StatsSettingKey, value: boolean) {
  if (!STATS_SETTING_KEYS.includes(key)) {
    return { error: { message: 'Unknown setting key' } };
  }
  const { error } = await supabaseServer
    .from('site_settings')
    .upsert(
      { key, value, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
  return { error };
}
