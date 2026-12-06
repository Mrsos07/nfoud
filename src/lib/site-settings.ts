import { supabaseServer } from '@/lib/supabase';

export const LIVE_COVERAGE_KEY = 'live_coverage_enabled';

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

export async function getLiveCoverageSetting(): Promise<{ enabled: boolean; tableMissing: boolean }> {
  try {
    const { data, error } = await supabaseServer
      .from('site_settings')
      .select('value')
      .eq('key', LIVE_COVERAGE_KEY)
      .maybeSingle();

    if (error) {
      const tableMissing = MISSING_TABLE_CODES.has(error?.code ?? '');
      if (!tableMissing && !String(error.message).includes('Dynamic server usage')) {
        console.error('Error reading site_settings:', error);
      }
      return { enabled: true, tableMissing };
    }

    if (!data) {
      return { enabled: true, tableMissing: false };
    }

    return { enabled: data?.value === true, tableMissing: false };
  } catch (error) {
    console.error('Error in getLiveCoverageSetting:', error);
    return { enabled: true, tableMissing: false };
  }
}

export async function isLiveCoverageEnabled(): Promise<boolean> {
  const { enabled } = await getLiveCoverageSetting();
  return enabled;
}

export async function setLiveCoverageEnabled(enabled: boolean) {
  const { error } = await supabaseServer
    .from('site_settings')
    .upsert(
      { key: LIVE_COVERAGE_KEY, value: enabled, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );

  return { error };
}
