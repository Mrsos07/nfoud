-- الإحصائيات العامة (publication-stats.json) وتكامل Google Search Console
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor بعد site-settings-setup.sql
-- الجداول gsc_* محمية: RLS مفعّل بدون أي سياسة، ولا يصل إليها إلا الخادم عبر service role

-- تسريع عدّ الأخبار حسب تاريخ النشر
CREATE INDEX IF NOT EXISTS news_created_at_idx ON public.news (created_at);

-- اتصال Google Search Console (سطر واحد فقط)
CREATE TABLE IF NOT EXISTS public.gsc_connection (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  property TEXT,
  refresh_token_encrypted TEXT,
  scope TEXT,
  connected_at TIMESTAMPTZ,
  oauth_state_nonce TEXT,
  oauth_state_expires_at TIMESTAMPTZ,
  sync_lock_until TIMESTAMPTZ,
  last_sync_attempt_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_error TEXT,
  last_error_code TEXT,
  last_complete_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.gsc_connection (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- المقاييس اليومية كما يرجعها Google (تواريخ بتوقيت المحيط الهادئ)
CREATE TABLE IF NOT EXISTS public.gsc_daily_metrics (
  property TEXT NOT NULL,
  search_type TEXT NOT NULL DEFAULT 'web',
  date DATE NOT NULL,
  clicks BIGINT NOT NULL,
  impressions BIGINT NOT NULL,
  ctr DOUBLE PRECISION NOT NULL,
  position DOUBLE PRECISION NOT NULL,
  is_final BOOLEAN NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (property, search_type, date)
);

-- لقطات التفاصيل الاختيارية (أعلى الصفحات/الكلمات/الدول/الأجهزة/مظهر البحث)
CREATE TABLE IF NOT EXISTS public.gsc_dimension_snapshots (
  property TEXT NOT NULL,
  search_type TEXT NOT NULL DEFAULT 'web',
  dimension TEXT NOT NULL CHECK (dimension IN ('page', 'query', 'country', 'device', 'searchAppearance')),
  range_start DATE NOT NULL,
  range_end DATE NOT NULL,
  rows JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (property, search_type, dimension)
);

ALTER TABLE public.gsc_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gsc_daily_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gsc_dimension_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.gsc_connection FROM anon, authenticated;
REVOKE ALL ON public.gsc_daily_metrics FROM anon, authenticated;
REVOKE ALL ON public.gsc_dimension_snapshots FROM anon, authenticated;

-- إعدادات النشر العامة (قيم غير سرية في site_settings)
INSERT INTO public.site_settings (key, value) VALUES
  ('publication_stats_public', 'true'::jsonb),
  ('gsc_stats_public', 'false'::jsonb),
  ('gsc_publish_pages', 'false'::jsonb),
  ('gsc_publish_queries', 'false'::jsonb),
  ('gsc_publish_countries', 'false'::jsonb),
  ('gsc_publish_devices', 'false'::jsonb),
  ('gsc_publish_search_appearance', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
