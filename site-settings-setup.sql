-- إعدادات الموقع العامة (مثل إظهار/إخفاء التغطيات الحية)
-- شغّل هذا الملف مرة واحدة في Supabase SQL Editor

CREATE TABLE IF NOT EXISTS public.site_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

-- القراءة متاحة للجميع؛ الكتابة تتم فقط من الخادم عبر service role (يتجاوز RLS)
DROP POLICY IF EXISTS "site_settings_public_read" ON public.site_settings;
CREATE POLICY "site_settings_public_read"
  ON public.site_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- التغطيات الحية مخفية افتراضياً حتى تصبح جاهزة
INSERT INTO public.site_settings (key, value)
VALUES ('live_coverage_enabled', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
