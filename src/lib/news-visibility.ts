// Rows publicly visible in the news table: published plus legacy rows (NULL status).
// Everything else (currently 'draft') must never reach public surfaces.
export const PUBLIC_NEWS_FILTER = 'status.is.null,status.eq.published';
