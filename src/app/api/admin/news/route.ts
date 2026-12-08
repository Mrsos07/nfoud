import { NextRequest, NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase';
import { requireAuth } from '@/lib/require-auth';
import { renderArticleHtml } from '@/lib/article-content';

const DEFAULT_LIMIT = 100;

function sanitizeSearchTerm(value: string) {
  return value.replace(/[{},]/g, ' ').replace(/[%]/g, '').trim();
}

function buildSearchFilter(query: string) {
  const term = sanitizeSearchTerm(query);

  return `title.ilike.%${term}%,excerpt.ilike.%${term}%,content.ilike.%${term}%,keywords::text.ilike.%${term}%`;
}

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const searchParams = request.nextUrl.searchParams;
  const id = (searchParams.get('id') || '').trim();
  const page = Math.max(Number(searchParams.get('page') || '1'), 1);
  const limit = Math.min(Math.max(Number(searchParams.get('limit') || DEFAULT_LIMIT), 1), 100);
  const search = (searchParams.get('q') || '').trim();
  const statusFilter = searchParams.get('status') === 'draft' ? 'draft' : null;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  if (id) {
    const { data, error } = await supabaseServer
      .from('news')
      .select('id, title, slug, category, status, created_at, excerpt, keywords, meta_description, content, editor_id, image_url, key_points, location, editors(name, position)')
      .eq('id', id)
      .single();

    if (error) {
      console.error('Admin news single GET failed:', error);
      return NextResponse.json({ error: 'Failed to fetch news item' }, { status: 500 });
    }

    return NextResponse.json({ item: { ...data, content_html: renderArticleHtml(data?.content || '') } });
  }

  let countQuery = supabaseServer
    .from('news')
    .select('*', { count: 'exact', head: true });

  let dataQuery = supabaseServer
    .from('news')
    .select('id, title, slug, category, status, created_at, excerpt, keywords, meta_description, editor_id, editors(name, position)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);

  if (statusFilter) {
    countQuery = countQuery.eq('status', statusFilter);
    dataQuery = dataQuery.eq('status', statusFilter);
  }

  if (search) {
    const filter = buildSearchFilter(search);
    countQuery = countQuery.or(filter);
    dataQuery = dataQuery.or(filter);
  }

  const [{ count, error: countError }, { data, error: dataError }] = await Promise.all([countQuery, dataQuery]);

  if (search && (countError || dataError)) {
    const fallbackCountQuery = supabaseServer
      .from('news')
      .select('*', { count: 'exact', head: true });

    const fallbackDataQuery = supabaseServer
      .from('news')
      .select('id, title, slug, category, status, created_at, excerpt, keywords, meta_description, editor_id, editors(name, position)', { count: 'exact' })
      .or(`title.ilike.%${sanitizeSearchTerm(search)}%,excerpt.ilike.%${sanitizeSearchTerm(search)}%,content.ilike.%${sanitizeSearchTerm(search)}%`)
      .order('created_at', { ascending: false })
      .range(from, to);

    const [{ count: fallbackCount, error: fallbackCountError }, { data: fallbackData, error: fallbackDataError }] = await Promise.all([fallbackCountQuery.or(`title.ilike.%${sanitizeSearchTerm(search)}%,excerpt.ilike.%${sanitizeSearchTerm(search)}%,content.ilike.%${sanitizeSearchTerm(search)}%`), fallbackDataQuery]);

    if (fallbackCountError || fallbackDataError) {
      console.error('Admin news GET failed:', fallbackCountError || fallbackDataError);
      return NextResponse.json({ error: 'Failed to fetch news' }, { status: 500 });
    }

    return NextResponse.json({
      items: fallbackData ?? [],
      pagination: {
        page,
        limit,
        total: fallbackCount ?? 0,
        totalPages: Math.max(Math.ceil((fallbackCount ?? 0) / limit), 1),
      },
    });
  }

  if (countError || dataError) {
    console.error('Admin news GET failed:', countError || dataError);
    return NextResponse.json({ error: 'Failed to fetch news' }, { status: 500 });
  }

  return NextResponse.json({
    items: data ?? [],
    pagination: {
      page,
      limit,
      total: count ?? 0,
      totalPages: Math.max(Math.ceil((count ?? 0) / limit), 1),
    },
  });
}

export async function DELETE(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json();
    const ids = Array.isArray(body?.ids) ? body.ids.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0) : [];

    if (ids.length === 0) {
      return NextResponse.json({ error: 'No ids provided' }, { status: 400 });
    }

    const { error } = await supabaseServer.from('news').delete().in('id', ids);

    if (error) {
      console.error('Admin news DELETE failed:', error);
      return NextResponse.json({ error: 'Failed to delete news' }, { status: 500 });
    }

    return NextResponse.json({ success: true, deletedCount: ids.length });
  } catch (error) {
    console.error('Admin news DELETE error:', error);
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  try {
    const body = await request.json();
    const id = typeof body?.id === 'string' ? body.id : '';

    if (!id) {
      return NextResponse.json({ error: 'Missing news id' }, { status: 400 });
    }

    const requestedStatus =
      body.status === 'draft' || body.status === 'published' ? (body.status as 'draft' | 'published') : undefined;

    const updateData = {
      title: typeof body.title === 'string' ? body.title.trim() : undefined,
      content: typeof body.content === 'string' ? body.content.trim() : undefined,
      excerpt: 'excerpt' in body ? (typeof body.excerpt === 'string' ? body.excerpt.trim() : null) : undefined,
      category: typeof body.category === 'string' ? body.category.trim() : undefined,
      editor_id: 'editor_id' in body ? (typeof body.editor_id === 'string' && body.editor_id.trim().length > 0 ? body.editor_id.trim() : null) : undefined,
      meta_description: 'meta_description' in body ? (typeof body.meta_description === 'string' ? body.meta_description.trim() : null) : undefined,
      keywords: Array.isArray(body.keywords)
        ? body.keywords.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined,
    };

    const payload: Record<string, unknown> = Object.fromEntries(Object.entries(updateData).filter(([, value]) => value !== undefined));

    if (requestedStatus) {
      const { data: current } = await supabaseServer
        .from('news')
        .select('status')
        .eq('id', id)
        .maybeSingle();
      payload.status = requestedStatus;
      const now = new Date().toISOString();
      payload.updated_at = now;
      if (current?.status === 'draft' && requestedStatus === 'published') {
        payload.created_at = now;
      }
    }

    if (Object.keys(payload).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const { data, error } = await supabaseServer
      .from('news')
      .update(payload)
      .eq('id', id)
      .select('id, title, slug, category, status, created_at, excerpt, keywords, meta_description, content, editor_id, editors(name, position)')
      .single();

    if (error) {
      console.error('Admin news PATCH failed:', error);
      return NextResponse.json({ error: 'Failed to update news' }, { status: 500 });
    }

    return NextResponse.json({ success: true, item: data });
  } catch (error) {
    console.error('Admin news PATCH error:', error);
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
}
