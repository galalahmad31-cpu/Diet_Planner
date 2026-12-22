const SUPABASE_URL = 'https://zwxnmnfoknfbzvptnpmv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_A6u5kWAdL60bYpz1wRyv6w_J2p896iY';
const BASE_URL = 'https://diet-planner-eg.vercel.app';

function escapeXml(value) {
  return String(value ?? '').replace(/[<>&"']/g, (char) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
  })[char]);
}
async function fetchAllRows(url, headers) {
  const rows = [];
  let offset = 0;
  const pageSize = 1000;
  while (true) {
    const pageUrl = new URL(url.toString());
    pageUrl.searchParams.set('limit', String(pageSize));
    pageUrl.searchParams.set('offset', String(offset));
    const response = await fetch(pageUrl.toString(), { headers });
    if (!response.ok) throw new Error('Sitemap data query failed: ' + response.status);
    const page = await response.json();
    rows.push(...page);
    if (page.length < pageSize) return rows;
    offset += page.length;
    if (rows.length > 50000) throw new Error('Sitemap exceeds the 50,000 URL limit');
  }
}

function sitemapUrl(loc, lastmod) {
  return '<url><loc>' + escapeXml(loc) + '</loc>' +
    (lastmod ? '<lastmod>' + escapeXml(lastmod) + '</lastmod>' : '') + '</url>';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).send('Method Not Allowed');
  }
  try {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const articlesUrl = new URL(SUPABASE_URL + '/rest/v1/articles');
    articlesUrl.searchParams.set('select', 'id,updated_at');
    articlesUrl.searchParams.set('visibility', 'eq.public');
    articlesUrl.searchParams.set('published_at', 'not.is.null');
    articlesUrl.searchParams.set('and', '(published_at.lte.' + now.toISOString() + ')');
    articlesUrl.searchParams.set('order', 'updated_at.desc');

    const booksUrl = new URL(SUPABASE_URL + '/rest/v1/books');
    booksUrl.searchParams.set('select', 'id,updated_at');
    booksUrl.searchParams.set('status', 'eq.published');
    booksUrl.searchParams.set('order', 'updated_at.desc');

    const jobsUrl = new URL(SUPABASE_URL + '/rest/v1/job_posts');
    jobsUrl.searchParams.set('select', 'id,updated_at,published_at');
    jobsUrl.searchParams.set('status', 'eq.published');
    jobsUrl.searchParams.set('published_at', 'lte.' + now.toISOString());
    jobsUrl.searchParams.set('or', '(expires_at.is.null,expires_at.gte.' + today + ')');
    jobsUrl.searchParams.set('order', 'published_at.desc');

    const headers = { apikey: SUPABASE_KEY, Accept: 'application/json' };
    const [articles, jobs, books] = await Promise.all([
      fetchAllRows(articlesUrl, headers),
      fetchAllRows(jobsUrl, headers),
      fetchAllRows(booksUrl, headers)
    ]);

    const pages = [
      { loc: BASE_URL + '/' },
      { loc: BASE_URL + '/about.html' },
      { loc: BASE_URL + '/article.html' },
      { loc: BASE_URL + '/books.html' },
      { loc: BASE_URL + '/jobs.html' }
    ];
    const articlePages = articles.map(article => ({
      loc: BASE_URL + '/articles/' + encodeURIComponent(article.id),
      lastmod: article.updated_at || undefined
    }));
    const bookPages = books.map(book => ({
      loc: BASE_URL + '/books/' + encodeURIComponent(book.id),
      lastmod: book.updated_at || undefined
    }));
    const jobPages = jobs.map(job => ({
      loc: BASE_URL + '/jobs/' + encodeURIComponent(job.id),
      lastmod: job.updated_at || job.published_at || undefined
    }));
    const unique = new Map();
    [...pages, ...articlePages, ...jobPages, ...bookPages].forEach(page => unique.set(page.loc, page));
    const urls = Array.from(unique.values()).map(page => sitemapUrl(page.loc, page.lastmod)).join('');
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls + '</urlset>';

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).send(xml);
  } catch (error) {
    console.error('Sitemap generation failed:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).send('Unable to generate sitemap');
  }
};
