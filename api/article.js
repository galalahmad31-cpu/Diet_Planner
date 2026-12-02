const SUPABASE_URL = 'https://zwxnmnfoknfbzvptnpmv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_A6u5kWAdL60bYpz1wRyv6w_J2p896iY';
const BASE_URL = 'https://diet-planner-eg.vercel.app';
const ARTICLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED_TAGS = new Set(['A','B','BLOCKQUOTE','BR','DIV','EM','H1','H2','H3','H4','H5','H6','I','LI','OL','P','SPAN','STRONG','SUB','SUP','TABLE','TBODY','TD','TFOOT','TH','THEAD','TR','U','UL']);
const DROP_CONTENT_TAGS = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','FORM','INPUT','BUTTON','TEXTAREA','SELECT','OPTION','SVG','MATH','TEMPLATE','NOSCRIPT','VIDEO','AUDIO','SOURCE','IMG','LINK','META','BASE']);
const VOID_TAGS = new Set(['BR','IMG','INPUT','LINK','META','BASE','SOURCE','HR']);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function safeUrl(value) {
  const url = String(value || '').trim();
  return /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(url) ? url : '';
}
function safeStyle(value) {
  const rules = {
    color:/^(#[0-9a-f]{3,8}|[a-z]{1,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i,
    'background-color':/^(#[0-9a-f]{3,8}|[a-z]{1,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i,
    'font-size':/^\d{1,3}(?:\.\d{1,2})?(?:px|pt|em|rem|%)$/i,
    'text-align':/^(left|right|center|justify|start|end)$/i,
    direction:/^(ltr|rtl)$/i,
    'font-weight':/^(normal|bold|[1-9]00)$/i,
    'font-style':/^(normal|italic|oblique)$/i,
    'text-decoration':/^(none|underline|line-through|overline)$/i
  };
  return String(value || '').split(';').map(rule => {
    const i=rule.indexOf(':'); if(i<1)return '';
    const key=rule.slice(0,i).trim().toLowerCase(), val=rule.slice(i+1).trim();
    return rules[key]?.test(val) ? key+':'+val : '';
  }).filter(Boolean).join(';');
}

/* Server-side allow-list sanitizer matching the public article editor policy. */
function sanitizeArticleHtml(input) {
  const tokens=String(input ?? '').match(/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+|</g)||[];
  const output=[], blocked=[];
  for(const token of tokens) {
    if(token.startsWith('<!--')||/^<!/i.test(token))continue;
    const m=token.match(/^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)\b([^>]*)>$/);
    if(!m){if(!blocked.length)output.push(token==='<'?'&lt;':token);continue;}
    const closing=m[1]==='/', tag=m[2].toUpperCase(), tail=m[3]||'';
    const selfClosing=/\/\s*$/.test(tail)||VOID_TAGS.has(tag);
    if(blocked.length){
      if(DROP_CONTENT_TAGS.has(tag)){
        if(closing){const i=blocked.lastIndexOf(tag);if(i!==-1)blocked.splice(i);}
        else if(!selfClosing)blocked.push(tag);
      }
      continue;
    }
    if(DROP_CONTENT_TAGS.has(tag)){if(!closing&&!selfClosing)blocked.push(tag);continue;}
    if(!ALLOWED_TAGS.has(tag))continue;
    if(closing){if(!VOID_TAGS.has(tag))output.push('</'+tag.toLowerCase()+'>');continue;}
    const attrs=[], raw=tail.replace(/\/\s*$/,'');
    const pattern=/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    let a;
    while((a=pattern.exec(raw))){
      const name=a[1].toLowerCase(), value=a[2]??a[3]??a[4]??'';
      if(tag==='A'&&name==='href'){const href=safeUrl(value);if(href)attrs.push('href="'+escapeHtml(href)+'"');}
      else if(name==='dir'&&/^(ltr|rtl|auto)$/i.test(value))attrs.push('dir="'+value.toLowerCase()+'"');
      else if((tag==='TD'||tag==='TH')&&(name==='colspan'||name==='rowspan')&&/^[1-9]\d{0,2}$/.test(value))attrs.push(name+'="'+value+'"');
      else if(name==='style'){const style=safeStyle(value);if(style)attrs.push('style="'+escapeHtml(style)+'"');}
      else if(name==='title')attrs.push('title="'+escapeHtml(value)+'"');
    }
    if(tag==='A'&&attrs.some(x=>x.startsWith('href=')))attrs.push('target="_blank"','rel="noopener noreferrer"');
    output.push('<'+tag.toLowerCase()+(attrs.length?' '+attrs.join(' '):'')+'>');
  }
  return output.join('');
}
function plainText(html) {
  return String(html||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&#x27;/gi,"'").replace(/\s+/g,' ').trim();
}
function notFound(res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  return res.status(404).send('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>المقال غير متاح | Diet Planner</title></head><body><main><h1>المقال غير متاح</h1><p>قد يكون المقال غير منشور أو تم نقله.</p><a href="/article.html">العودة إلى المقالات</a></main></body></html>');
}

module.exports = async function handler(req,res) {
  const id=String(req.query?.id||'');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).send('Method Not Allowed');
  }
  if(!ARTICLE_ID.test(id))return notFound(res);
  try {
    const endpoint=new URL(SUPABASE_URL+'/rest/v1/articles');
    endpoint.searchParams.set('select','id,title,author_name,content,visibility,published_at,created_at,updated_at');
    endpoint.searchParams.set('id','eq.'+id);
    endpoint.searchParams.set('visibility','eq.public');
    endpoint.searchParams.set('published_at','not.is.null');
    endpoint.searchParams.set('and','(published_at.lte.'+new Date().toISOString()+')');
    endpoint.searchParams.set('limit','1');
    const response=await fetch(endpoint.toString(),{headers:{apikey:SUPABASE_KEY,Accept:'application/json'}});
    if(!response.ok)throw new Error('Article lookup failed: '+response.status);
    const rows=await response.json(), article=rows[0];
    if(!article)return notFound(res);

    const title=String(article.title||'مقال في التغذية العلاجية').trim();
    const author=String(article.author_name||'Diet Planner').trim();
    const body=sanitizeArticleHtml(article.content||'');
    const description=(plainText(body)||title).slice(0,155);
    const canonical=BASE_URL+'/articles/'+encodeURIComponent(article.id);
    const published=article.published_at||article.created_at||article.updated_at;
    const modified=article.updated_at||article.published_at||article.created_at;
    const articleText=plainText(body).slice(0,5000);
    const schema={
      '@context':'https://schema.org','@type':'Article',headline:title,description,
      author:{'@type':'Person',name:author},publisher:{'@type':'Organization',name:'Diet Planner'},
      mainEntityOfPage:{'@type':'WebPage','@id':canonical},
      ...(published?{datePublished:published}:{}),...(modified?{dateModified:modified}:{}),
      articleSection:'التغذية العلاجية',inLanguage:'ar',articleBody:articleText
    };
    const jsonLd=JSON.stringify(schema).replace(/</g,'\\u003c');
    const dateLabel=published?escapeHtml(new Intl.DateTimeFormat('ar-EG',{dateStyle:'long'}).format(new Date(published))):'';

    const html=[
      '<!doctype html>','<html lang="ar" dir="rtl">','<head>',
      '<meta charset="utf-8">','<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>'+escapeHtml(title)+' | مقالات التغذية العلاجية - Diet Planner</title>',
      '<meta name="description" content="'+escapeHtml(description)+'">',
      '<meta name="robots" content="index,follow,max-image-preview:large">',
      '<link rel="canonical" href="'+escapeHtml(canonical)+'">',
      '<meta property="og:type" content="article"><meta property="og:site_name" content="Diet Planner">',
      '<meta property="og:title" content="'+escapeHtml(title)+'"><meta property="og:description" content="'+escapeHtml(description)+'">',
      '<meta property="og:url" content="'+escapeHtml(canonical)+'">',
      '<meta name="twitter:card" content="summary"><meta name="twitter:title" content="'+escapeHtml(title)+'">',
      '<meta name="twitter:description" content="'+escapeHtml(description)+'">',
      '<script type="application/ld+json">'+jsonLd+'</script>',
      '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
      '<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap" rel="stylesheet">',
      '<link rel="stylesheet" href="/css/tailwind.css"><link rel="stylesheet" href="/css/design-tokens.css">',
      '<link rel="stylesheet" href="/css/light-theme.css"><link rel="stylesheet" href="/css/dark-theme.css">',
      '<link rel="stylesheet" href="/css/components.css"><link rel="stylesheet" href="/css/article.css"><link rel="stylesheet" href="/css/app-header.css">',
      '<style>.article-page{max-width:900px;margin:auto;padding:24px 16px 48px}.article-card{background:var(--surface,#fff);border:1px solid var(--border,#e2e8f0);border-radius:24px;padding:clamp(20px,4vw,40px);box-shadow:0 8px 30px rgba(15,23,42,.06)}.article-kicker{color:#0f766e;font-weight:800;font-size:.85rem;margin-bottom:12px}.article-title{font-size:clamp(1.8rem,4vw,2.5rem);font-weight:800;line-height:1.7;margin:0}.article-meta{display:flex;flex-wrap:wrap;gap:8px 20px;color:#64748b;font-size:.82rem;border-bottom:1px solid #e2e8f0;padding:14px 0 18px}.article-body{line-height:2.05;font-size:1rem;overflow-wrap:anywhere;padding-top:24px}.article-body h1,.article-body h2,.article-body h3{font-weight:800;line-height:1.7;margin:1.5em 0 .6em}.article-body p{margin:0 0 1em}.article-body ul,.article-body ol{padding-inline-start:1.5rem;margin:1em 0}.article-body table{width:100%;border-collapse:collapse;margin:1.25rem 0}.article-body td,.article-body th{border:1px solid #dbe4e4;padding:.55rem;text-align:start}.article-body blockquote{border-inline-start:4px solid #178f84;padding:.5rem 1rem;background:#eef7f6;border-radius:.5rem}.article-body a{color:#11786f;text-decoration:underline}.article-body img{max-width:100%;height:auto}</style>',
      '<script src="/js/theme.js" defer></script><script src="/js/app-header.js" defer></script>',
      '</head><body><main class="article-page">',
      '<div data-dp-app-header data-dp-header-variant="public" data-page-title="المقال"></div>',
      '<nav style="display:flex;justify-content:space-between;gap:12px;margin:18px 0"><a href="/article.html">← جميع المقالات</a><a href="/login.html#register">ابدأ استخدام Diet Planner</a></nav>',
      '<article class="article-card"><div class="article-kicker">مقالات التغذية العلاجية</div>',
      '<h1 class="article-title">'+escapeHtml(title)+'</h1>',
      '<div class="article-meta"><span>بقلم: '+escapeHtml(author)+'</span>'+(published?'<time datetime="'+escapeHtml(published)+'">تاريخ النشر: '+dateLabel+'</time>':'')+'</div>',
      '<div class="article-body">'+body+'</div></article>',
      '<footer style="text-align:center;color:#94a3b8;font-size:12px;padding:28px 0">Diet Planner • Clinical Nutrition</footer>',
      '</main></body></html>'
    ].join('\n');

    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Cache-Control','public, s-maxage=300, stale-while-revalidate=600');
    res.setHeader('X-Content-Type-Options','nosniff');
    return res.status(200).send(html);
  } catch(error) {
    console.error('Article detail render failed:',error);
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    return res.status(500).send('Unable to load this article');
  }
};
