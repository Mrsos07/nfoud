'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type GscStatus = {
  envConfigured: boolean;
  missingEnvVars: string[];
  tablesMissing: boolean;
  connected: boolean;
  property: string | null;
  propertyMatchesSite: boolean;
  siteUrl: string;
  connectedAt: string | null;
  lastSuccessAt: string | null;
  lastSyncAttemptAt: string | null;
  lastCompleteDate: string | null;
  lastErrorCode: string | null;
  syncInProgress: boolean;
  settings: Record<string, boolean>;
};

type PropertyEntry = { property: string; permissionLevel: string | null; matchesSite: boolean };

const ERROR_LABELS: Record<string, string> = {
  reauth_required: 'انتهت صلاحية الربط — أعد ربط الحساب',
  permission_denied: 'لا توجد صلاحية على الموقع في Search Console',
  rate_limited: 'تم تجاوز حد الطلبات مؤقتًا — ستتم إعادة المحاولة لاحقًا',
  unavailable: 'تعذّر الوصول إلى خدمة Google حاليًا',
  locked: 'المزامنة قيد التنفيذ بالفعل',
  not_configured: 'الربط غير مُعدّ بعد',
};

function Toggle({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={`flex items-center justify-between gap-4 rounded-xl border border-border bg-background px-4 py-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <span>
        <span className="block text-sm font-bold text-foreground">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-5 w-5 accent-[#c9a227]"
      />
    </label>
  );
}

async function adminFetch(path: string, options: RequestInit = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

export default function PublicStatsPage() {
  const [status, setStatus] = useState<GscStatus | null>(null);
  const [properties, setProperties] = useState<PropertyEntry[]>([]);
  const [loadingProperties, setLoadingProperties] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const result = await adminFetch('/api/admin/gsc/status');
    if (result.ok) setStatus(result.body as GscStatus);
  }, []);

  useEffect(() => {
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const gsc = params.get('gsc');
      await Promise.resolve();
      if (gsc === 'connected') {
        setNotice('تم ربط حساب Google بنجاح. اختر الموقع ثم ابدأ المزامنة.');
      } else if (gsc === 'error') {
        setNotice(`تعذّر إكمال ربط Google (${params.get('reason') ?? 'error'}).`);
      }
      await loadStatus();
    })();
  }, [loadStatus]);

  const updateSetting = async (key: string, value: boolean) => {
    setStatus((prev) => (prev ? { ...prev, settings: { ...prev.settings, [key]: value } } : prev));
    const result = await adminFetch('/api/admin/gsc/settings', {
      method: 'POST',
      body: JSON.stringify({ key, value }),
    });
    if (!result.ok) {
      setNotice('تعذّر حفظ الإعداد.');
      void loadStatus();
    }
  };

  const connectGoogle = async () => {
    setBusy('connect');
    const result = await adminFetch('/api/admin/gsc/oauth/start', { method: 'POST' });
    setBusy(null);
    if (result.ok && result.body.url) {
      window.location.href = result.body.url;
    } else {
      setNotice('تعذّر بدء ربط Google — تحقق من متغيرات البيئة أولاً.');
    }
  };

  const loadProperties = async () => {
    setLoadingProperties(true);
    const result = await adminFetch('/api/admin/gsc/properties');
    setLoadingProperties(false);
    if (result.ok) {
      setProperties(result.body.properties ?? []);
    } else {
      setNotice(`تعذّر جلب مواقع Search Console (${result.body.error ?? result.status}).`);
    }
  };

  const selectProperty = async (property: string) => {
    setBusy('property');
    const result = await adminFetch('/api/admin/gsc/property', {
      method: 'POST',
      body: JSON.stringify({ property }),
    });
    setBusy(null);
    if (!result.ok) {
      setNotice('لا يمكن اختيار هذا الموقع — يجب أن يطابق نطاق الموقع.');
    }
    void loadStatus();
  };

  const syncNow = async () => {
    setBusy('sync');
    const result = await adminFetch('/api/admin/gsc/sync', { method: 'POST' });
    setBusy(null);
    setNotice(result.ok ? 'اكتملت المزامنة بنجاح.' : `فشلت المزامنة (${result.body.error ?? result.status}).`);
    void loadStatus();
  };

  const disconnect = async () => {
    setBusy('disconnect');
    const result = await adminFetch('/api/admin/gsc/disconnect', { method: 'POST' });
    setBusy(null);
    setNotice(result.ok ? 'تم فصل الاتصال وحذف بيانات Search Console المخزنة.' : 'تعذّر فصل الاتصال.');
    setProperties([]);
    void loadStatus();
  };

  if (!status) {
    return (
      <section className="space-y-6">
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground animate-pulse">
          جاري تحميل إعدادات الإحصائيات…
        </div>
      </section>
    );
  }

  const s = status.settings;
  const card = 'rounded-2xl border border-border bg-card p-5 shadow-sm';
  const btn =
    'inline-flex min-h-9 items-center justify-center rounded-xl border px-4 py-2 text-sm font-bold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50';
  const btnGold = `${btn} border-gold bg-gold text-primary hover:bg-gold/90`;
  const btnPlain = `${btn} border-border text-foreground hover:bg-secondary`;

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-2xl md:text-3xl font-bold text-foreground">الإحصائيات العامة</h2>
        <p className="mt-2 text-muted-foreground">
          تحكم في نقطة النهاية العامة <code dir="ltr" className="text-sm">/publication-stats.json</code> وربط Google Search Console.
        </p>
      </div>

      {notice && (
        <p className="rounded-xl border border-border bg-secondary/40 px-4 py-3 text-sm font-medium text-foreground">
          {notice}
        </p>
      )}

      <div className={card}>
        <h3 className="text-lg font-bold text-foreground">إحصائيات النشر</h3>
        <p className="mt-1 text-sm text-muted-foreground">عدد الأخبار المنشورة يوميًا — بيانات داخلية بالكامل.</p>
        <div className="mt-4 space-y-3">
          <Toggle
            label="إتاحة إحصائيات النشر للعموم"
            description="عند الإيقاف يظهر publication_status = disabled للزوار"
            checked={s.publication_stats_public ?? true}
            onChange={(value) => void updateSetting('publication_stats_public', value)}
          />
          <a
            href="/publication-stats.json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block text-sm font-bold text-gold hover:text-gold/80"
            dir="ltr"
          >
            /publication-stats.json ↗
          </a>
        </div>
      </div>

      <div className={card}>
        <h3 className="text-lg font-bold text-foreground">Google Search Console — إحصائيات البحث</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          ربط مستقل بصلاحية قراءة فقط. لا يُعرض شيء للزوار إلا عند تفعيل الإتاحة والمزامنة بنجاح.
        </p>

        {!status.envConfigured && (
          <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-700 dark:text-amber-400">
            متغيرات بيئة ناقصة: <code dir="ltr">{status.missingEnvVars.join(', ')}</code> — أضفها في Render ثم أعد النشر.
          </p>
        )}

        {status.tablesMissing && (
          <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-700 dark:text-amber-400">
            جداول Search Console غير موجودة. شغّل ملف public-stats-setup.sql في Supabase.
          </p>
        )}

        <div className="mt-4 space-y-3">
          <Toggle
            label="إتاحة إحصائيات البحث للعموم"
            description="يتطلب ربطًا ناجحًا وبيانات مُزامَنة"
            checked={s.gsc_stats_public ?? false}
            onChange={(value) => void updateSetting('gsc_stats_public', value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Toggle label="أعلى الصفحات" checked={s.gsc_publish_pages ?? false} onChange={(v) => void updateSetting('gsc_publish_pages', v)} />
            <Toggle label="أعلى الكلمات المفتاحية" checked={s.gsc_publish_queries ?? false} onChange={(v) => void updateSetting('gsc_publish_queries', v)} />
            <Toggle label="الدول" checked={s.gsc_publish_countries ?? false} onChange={(v) => void updateSetting('gsc_publish_countries', v)} />
            <Toggle label="الأجهزة" checked={s.gsc_publish_devices ?? false} onChange={(v) => void updateSetting('gsc_publish_devices', v)} />
            <Toggle label="مظهر البحث" checked={s.gsc_publish_search_appearance ?? false} onChange={(v) => void updateSetting('gsc_publish_search_appearance', v)} />
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-muted-foreground space-y-1">
              <p>
                الحالة:{' '}
                <span className="font-bold text-foreground">
                  {status.connected ? `مرتبط${status.property ? ` — ${status.property}` : ' (لم يُختر الموقع بعد)'}` : 'غير مرتبط'}
                </span>
              </p>
              <p>آخر مزامنة ناجحة: {status.lastSuccessAt ? new Date(status.lastSuccessAt).toLocaleString('ar-SA') : 'لا يوجد'}</p>
              <p>آخر يوم بيانات مكتمل: {status.lastCompleteDate ?? 'لا يوجد'}</p>
              {status.lastErrorCode && (
                <p className="text-destructive font-medium">
                  آخر خطأ: {ERROR_LABELS[status.lastErrorCode] ?? status.lastErrorCode}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {!status.connected && (
                <button
                  type="button"
                  onClick={() => void connectGoogle()}
                  disabled={!status.envConfigured || status.tablesMissing || busy === 'connect'}
                  className={btnGold}
                >
                  {busy === 'connect' ? 'جاري التحويل…' : 'ربط Google (قراءة فقط)'}
                </button>
              )}
              {status.connected && (
                <>
                  <button type="button" onClick={() => void loadProperties()} disabled={loadingProperties} className={btnPlain}>
                    {loadingProperties ? 'جاري الجلب…' : 'عرض المواقع'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void syncNow()}
                    disabled={!status.property || busy === 'sync' || status.syncInProgress}
                    className={btnGold}
                  >
                    {busy === 'sync' || status.syncInProgress ? 'جاري المزامنة…' : 'مزامنة الآن'}
                  </button>
                  <button type="button" onClick={() => void disconnect()} disabled={busy === 'disconnect'} className={btnPlain}>
                    فصل الاتصال
                  </button>
                </>
              )}
            </div>
          </div>

          {properties.length > 0 && (
            <ul className="mt-4 space-y-2">
              {properties.map((entry) => (
                <li
                  key={entry.property}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                    entry.matchesSite ? 'border-border bg-background' : 'border-border/50 bg-secondary/30 opacity-60'
                  }`}
                >
                  <span dir="ltr" className="font-medium text-foreground">{entry.property}</span>
                  {entry.property === status.property ? (
                    <span className="text-xs font-bold text-gold">الموقع الحالي</span>
                  ) : entry.matchesSite ? (
                    <button
                      type="button"
                      onClick={() => void selectProperty(entry.property)}
                      disabled={busy === 'property'}
                      className={btnGold}
                    >
                      اختيار
                    </button>
                  ) : (
                    <span className="text-xs text-muted-foreground">لا يطابق نطاق الموقع</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
