'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { authFetch } from '@/lib/auth';
import { getCategoryLabel, formatTimeAgo } from '@/lib/utils';
import { Calendar, Eye, Pencil, User, FileText, MapPin, Clock, HelpCircle, Settings, ExternalLink } from 'lucide-react';

type PreviewItem = {
  id: string;
  title: string;
  slug: string | null;
  category: string;
  status: string | null;
  created_at: string;
  excerpt: string | null;
  keywords: string[] | null;
  meta_description: string | null;
  content: string | null;
  content_html: string;
  editor_id: string | null;
  image_url: string | null;
  key_points: string[] | null;
  location: string | null;
  editors?: { name: string; position: string | null } | null;
};

function getKeyPointIcon(point: string) {
  const lowerPoint = point.toLowerCase();
  if (lowerPoint.startsWith('من')) return User;
  if (lowerPoint.startsWith('ماذا') || lowerPoint.startsWith('ما ')) return FileText;
  if (lowerPoint.startsWith('أين')) return MapPin;
  if (lowerPoint.startsWith('متى')) return Clock;
  if (lowerPoint.startsWith('لماذا')) return HelpCircle;
  if (lowerPoint.startsWith('كيف')) return Settings;
  return FileText;
}

export default function NewsPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [item, setItem] = useState<PreviewItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await authFetch(`/api/admin/news?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = (await response.json()) as { item?: PreviewItem; error?: string };
      if (!response.ok || !data.item) {
        throw new Error(data.error || 'Failed to load news item');
      }
      setItem(data.item);
    } catch (caught) {
      console.error(caught);
      setError('تعذر تحميل المعاينة.');
      setItem(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    (async () => {
      await Promise.resolve();
      await load();
    })();
  }, [load]);

  async function handlePublish() {
    if (!item) return;
    setPublishing(true);
    try {
      const response = await authFetch('/api/admin/news', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status: 'published' }),
      });
      if (!response.ok) {
        throw new Error('Failed to publish news');
      }
      await load();
    } catch (caught) {
      console.error(caught);
      window.alert('تعذر نشر المسودة.');
    } finally {
      setPublishing(false);
    }
  }

  if (loading) {
    return (
      <section className="space-y-6">
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground animate-pulse">
          جاري تحميل المعاينة…
        </div>
      </section>
    );
  }

  if (error || !item) {
    return (
      <section className="space-y-6">
        <div className="rounded-2xl border border-destructive/40 bg-card p-10 text-center">
          <p className="text-destructive font-medium">{error ?? 'الخبر غير موجود.'}</p>
          <button type="button" onClick={() => void load()} className="mt-4 rounded-xl border border-border px-4 py-2 text-sm font-bold transition hover:bg-secondary">
            إعادة المحاولة
          </button>
        </div>
      </section>
    );
  }

  const isDraft = item.status === 'draft';

  return (
    <section className="space-y-6">
      <div className={`rounded-2xl border p-5 shadow-sm ${isDraft ? 'border-amber-500/40 bg-amber-500/10' : 'border-border bg-card'}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Eye size={20} className={isDraft ? 'text-amber-600 dark:text-amber-400' : 'text-gold'} />
            <p className={`text-sm font-bold ${isDraft ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`}>
              {isDraft
                ? 'معاينة — هذه مسودة غير منشورة ولا يراها الزوار'
                : 'هذا الخبر منشور ويظهر للزوار'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isDraft && (
              <button
                type="button"
                onClick={() => void handlePublish()}
                disabled={publishing}
                className="inline-flex min-h-9 items-center justify-center rounded-xl border border-gold/50 bg-gold px-4 py-2 text-sm font-bold text-primary transition hover:bg-gold/90 disabled:opacity-50"
              >
                {publishing ? 'جاري النشر…' : 'نشر'}
              </button>
            )}
            {!isDraft && item.slug && (
              <Link href={`/article/${item.slug}`} target="_blank" className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-bold text-foreground transition hover:bg-secondary">
                <ExternalLink size={14} />
                عرض العامة
              </Link>
            )}
            <Link href={`/dashboard-control-panel-2025/news/edit/${item.id}`} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-bold text-foreground transition hover:bg-secondary">
              <Pencil size={14} />
              تعديل
            </Link>
          </div>
        </div>
      </div>

      <article className="rounded-2xl border border-border bg-card p-5 md:p-8">
        <div className="max-w-4xl mx-auto">
          <header>
            <span className="bg-accent text-accent-foreground px-4 py-1.5 rounded-md text-sm font-bold">
              {getCategoryLabel(item.category)}
            </span>
            <h1 className="mt-4 text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-bold mb-5 md:mb-8 leading-tight tracking-wide">
              {item.title}
            </h1>

            <div className="flex flex-wrap items-center gap-4 mb-5 md:mb-8 pb-4 md:pb-6 border-b-2 border-gold text-sm text-muted-foreground">
              {item.editors?.name && (
                <span className="font-semibold text-foreground">✍️ {item.editors.name}</span>
              )}
              <div className="flex items-center gap-2">
                <Calendar size={18} className="text-gold" aria-hidden="true" />
                <time dateTime={item.created_at}>{formatTimeAgo(item.created_at)}</time>
              </div>
            </div>
          </header>

          {item.image_url && (
            <figure className="mb-6 md:mb-8 rounded-lg overflow-hidden relative w-full h-[250px] sm:h-[300px] md:h-[400px]">
              <img
                src={item.image_url}
                alt={item.title}
                className="w-full h-full object-cover"
              />
            </figure>
          )}

          {item.excerpt && (
            <aside className="mb-6 md:mb-8 p-5 md:p-8 bg-secondary border-r-4 border-gold rounded-lg" role="complementary">
              <p className="text-lg md:text-2xl font-semibold leading-loose tracking-wide">{item.excerpt}</p>
            </aside>
          )}

          {Array.isArray(item.key_points) && item.key_points.length > 0 && (
            <aside className="mb-8 rounded-lg p-5 md:p-6 bg-secondary/40" role="complementary" aria-label="النقاط الرئيسية">
              <h2 className="text-2xl font-bold mb-4 text-foreground flex items-center gap-3">
                <span className="w-1 h-8 bg-gold rounded-full"></span>
                النقاط الرئيسية
              </h2>
              <ul className="space-y-3">
                {item.key_points.map((point, index) => {
                  const Icon = getKeyPointIcon(point);
                  return (
                    <li key={index} className="flex items-start gap-3 text-lg leading-relaxed text-foreground">
                      <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold/10" aria-hidden="true">
                        <Icon className="h-4 w-4 text-gold" />
                      </span>
                      <span>{point}</span>
                    </li>
                  );
                })}
              </ul>
            </aside>
          )}

          <section
            className="prose prose-2xl max-w-none prose-img:block prose-img:mx-auto prose-img:w-auto prose-img:max-h-[80vh] prose-figcaption:text-center prose-figcaption:text-sm prose-figcaption:text-muted-foreground"
            dangerouslySetInnerHTML={{ __html: item.content_html }}
          />
        </div>
      </article>
    </section>
  );
}
