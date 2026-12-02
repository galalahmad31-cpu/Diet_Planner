(() => {
  'use strict';
  const id = new URLSearchParams(location.search).get('id');
  const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (id && validId.test(id)) {
    location.replace('/articles/' + encodeURIComponent(id));
    return;
  }
  const loading = document.getElementById('articleLoading');
  const error = document.getElementById('articleError');
  if (loading) loading.hidden = true;
  if (error) error.hidden = false;
  const robots = document.querySelector('meta[name="robots"]');
  if (robots) robots.content = 'noindex,follow';
})();
