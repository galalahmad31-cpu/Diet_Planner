(() => {
  "use strict";
  const access = window.DietPlannerAccess;
  const sb = access?.supabaseClient;
  const $ = (id) => document.getElementById(id);
  const PAGE_SIZE = 20;
  const state = { books: [], settings: null, user: null, activeBook: null, appliedCoupon: null, offset: 0, hasMore: false, loading: false, searchTimer: null, detailId: null };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[ch]));
  const money = value => Number(value || 0).toLocaleString("ar-EG",{maximumFractionDigits:2}) + " جنيه";
  const coverUrl = path => path ? sb.storage.from("book-covers").getPublicUrl(path).data.publicUrl : "";
  function showCatalogError(message) { $("booksGrid").innerHTML = ""; $("booksEmpty").hidden = false; $("booksEmpty").textContent = message; }
  function render() {
    const query = $("booksSearch").value.trim().toLocaleLowerCase();
    const category = $("booksCategory").value;
    const rows = state.books.filter(book => {
      if (category && book.category !== category) return false;
      return !query || [book.title,book.author,book.category,book.description].join(" ").toLocaleLowerCase().includes(query);
    });
    $("booksCount").textContent = rows.length + (state.hasMore ? "+ كتاب" : " كتاب");
    $("booksEmpty").hidden = rows.length > 0;
    $("booksGrid").innerHTML = rows.map(book => {
      const image = coverUrl(book.cover_thumb_path || book.cover_path);
      return '<article class="book-card"><div class="book-cover">' +
        (image ? '<img src="' + esc(image) + '" alt="غلاف ' + esc(book.title) + '" loading="lazy" decoding="async" fetchpriority="low">' : '<div class="book-cover-placeholder"><i class="fa-solid fa-book-open"></i></div>') +
        '<span class="book-price-tag">' + (book.is_free ? "مجاني" : esc(money(book.price))) + '</span></div>' +
        '<div class="book-card-copy"><span class="book-category">' + esc(book.category || "مرجع علمي") + '</span><h3>' + esc(book.title) + '</h3>' +
        (book.author ? '<span class="book-author">' + esc(book.author) + '</span>' : '<span class="book-author">Diet Planner</span>') +
        '<a class="book-card-action" href="/books/' + encodeURIComponent(book.id) + '">عرض التفاصيل <i class="fa-solid fa-arrow-left"></i></a></div></article>';
    }).join("");
  }
  function loginPrompt() {
    const next = location.pathname + location.search + location.hash;
    const destination = new URL("/login.html", window.location.origin);
    destination.searchParams.set("next", next);
    destination.hash = "register";
    window.location.assign(destination.toString());
  }
  function renderBookDetails(book) {
    if (state.activeBook?.id !== book.id) state.appliedCoupon = null;
    state.activeBook = book;
    const root = $("bookDetailPage");
    if (!root) return;
    const image = coverUrl(book.cover_path);
    const features = Array.isArray(book.features) ? book.features.filter(Boolean) : [];
    const price = book.is_free ? "مجاني" : money(book.price);
    document.title = book.title + " | مكتبة الكتب العلمية - Diet Planner";
    const description = String(book.description || "تفاصيل هذا المرجع العلمي من مكتبة Diet Planner.").slice(0, 155);
    const meta = document.querySelector('meta[name="description"]'); if (meta) meta.content = description;
    const canonical = document.querySelector('link[rel="canonical"]'); if (canonical) canonical.href = location.origin + location.pathname;
    const ogTitle = document.querySelector('meta[property="og:title"]'); if (ogTitle) ogTitle.content = book.title;
    const ogDescription = document.querySelector('meta[property="og:description"]'); if (ogDescription) ogDescription.content = description;
    const ogUrl = document.querySelector('meta[property="og:url"]'); if (ogUrl) ogUrl.content = location.origin + location.pathname;
    const ogImage = document.querySelector('meta[property="og:image"]'); if (ogImage && image) ogImage.content = image;
    root.innerHTML =
      '<nav class="book-detail-breadcrumb" aria-label="مسار التنقل"><a href="/books.html"><i class="fa-solid fa-arrow-right"></i> مكتبة الكتب</a><span>/</span><span>' + esc(book.title) + '</span></nav>' +
      '<article class="book-detail-page-card"><div class="book-detail-page-cover-wrap">' +
      (image ? '<img class="book-detail-page-cover" src="' + esc(image) + '" alt="غلاف ' + esc(book.title) + '">' : '<div class="book-detail-page-cover book-cover-placeholder"><i class="fa-solid fa-book-open"></i></div>') +
      '<span class="book-price-tag">' + esc(price) + '</span></div><div class="book-detail-page-content">' +
      '<span class="book-detail-page-kicker">' + esc(book.category || "مرجع علمي") + '</span><h1>' + esc(book.title) + '</h1>' +
      '<div class="book-detail-page-meta">' + (book.author ? '<span><i class="fa-solid fa-user-pen"></i> ' + esc(book.author) + '</span>' : '') + '<span><i class="fa-solid fa-tag"></i> ' + esc(book.category || "مرجع علمي") + '</span></div>' +
      '<section class="book-detail-description-section"><h2>نبذة عن الكتاب</h2><p class="book-detail-description">' + esc(book.description || "لا يوجد وصف إضافي لهذا الكتاب.") + '</p></section>' +
      (features.length ? '<section class="book-detail-features-section"><h2>ماذا ستجد داخل الكتاب؟</h2><ul class="book-detail-features">' + features.map(item => '<li><i class="fa-solid fa-check"></i><span>' + esc(item) + '</span></li>').join("") + '</ul></section>' : '') +
      '<section class="book-detail-access-section"><div class="book-detail-price">' + esc(price) + '<small>' + (book.is_free ? "بدون رسوم" : "دفع مرة واحدة") + '</small></div><div id="bookAccessArea"></div></section></div></article>' +
      '<footer class="books-footer">Diet Planner <span>•</span> مكتبة الكتب العلمية</footer>';
    if (!state.user) {
      $("bookAccessArea").innerHTML = '<button class="book-primary-action" type="button" data-book-login><i class="fa-solid fa-right-to-bracket"></i> تسجيل الدخول للحصول على الكتاب</button><p class="book-secondary-note">يمكنك تصفح تفاصيل الكتاب دون تسجيل، ويلزم تسجيل الدخول للحصول عليه.</p>';
      return;
    }
    if (book.is_free) {
      $("bookAccessArea").innerHTML = '<button class="book-primary-action" type="button" data-book-free><i class="fa-solid fa-arrow-up-right-from-square"></i> الحصول على الكتاب مجانًا</button>';
      return;
    }
    renderPaidAccess(book);
  }
  async function renderPaidAccess(book) {
    const area = $("bookAccessArea");
    area.innerHTML = '<div class="book-status"><i class="fa-solid fa-spinner fa-spin"></i> جاري التحقق من حالة طلبك...</div>';
    const { data, error } = await sb.from("book_orders").select("id,status,created_at").eq("book_id", book.id).eq("user_id", state.user.id).order("created_at",{ascending:false}).limit(1).maybeSingle();
    if (error) { area.innerHTML = '<div class="book-status">تعذر التحقق من الطلب. حاول تحديث الصفحة.</div>'; console.error(error); return; }
    if (data?.status === "approved") {
      area.innerHTML = '<div class="book-status approved"><i class="fa-solid fa-circle-check"></i> تم تأكيد الدفع. يمكنك الحصول على الكتاب الآن.</div><button class="book-primary-action" type="button" data-book-delivery><i class="fa-brands fa-telegram"></i> فتح رابط الكتاب</button>';
      return;
    }
    if (data?.status === "pending") {
      area.innerHTML = '<div class="book-status pending"><i class="fa-solid fa-clock"></i> طلبك قيد المراجعة. سيظهر رابط الكتاب هنا بعد تأكيد التحويل من الإدارة.</div>';
      return;
    }
    renderPaymentForm(book, data?.status === "rejected");
  }
  function renderPaymentForm(book, rejected) {
    const settings = state.settings || {};
    const area = $("bookAccessArea");
    const coupon = state.appliedCoupon;
    if (!settings.payment_method || !settings.payment_details) {
      area.innerHTML = '<div class="book-status">الشراء غير متاح مؤقتًا حتى تضيف الإدارة بيانات التحويل.</div>';
      return;
    }

    area.innerHTML =
      '<section class="book-payment-panel" aria-label="إتمام شراء الكتاب">' +
        '<div class="book-coupon-panel">' +
          '<div class="book-field-heading"><label for="bookCouponCode">كود الخصم</label><span>اختياري</span></div>' +
          '<div class="book-coupon-entry">' +
            '<input id="bookCouponCode" type="text" maxlength="40" autocomplete="off" spellcheck="false" dir="ltr" placeholder="أدخل الكود" value="' + esc(coupon?.code || '') + '">' +
            '<button type="button" data-book-coupon-apply>تطبيق</button>' +
          '</div>' +
          (coupon
            ? '<div class="book-coupon-summary"><span>السعر الأصلي: <s>' + esc(money(coupon.original_amount)) + '</s></span><span>الخصم: <strong>' + esc(money(coupon.discount_amount)) + '</strong></span></div>'
            : '') +
          '<p class="book-secondary-note" id="bookCouponMessage" role="status" aria-live="polite">' +
            (coupon ? 'تم تطبيق الكوبون. حوّل المبلغ النهائي الموضح أدناه.' : 'أدخل الكود واضغط تطبيق للتحقق من الخصم.') +
          '</p>' +
        '</div>' +
        '<section class="book-transfer-block" aria-label="بيانات التحويل">' +
          '<h4>بيانات التحويل</h4>' +
          '<div class="book-transfer-details"><strong>' + esc(settings.payment_method) + '</strong><span>' + esc(settings.payment_details) + '</span></div>' +
          (settings.payment_instructions ? '<p class="book-transfer-instructions">' + esc(settings.payment_instructions) + '</p>' : '') +
          '<div class="book-payment-amount"><span>المبلغ المطلوب تحويله</span><strong>' + esc(money(coupon?.final_amount ?? book.price)) + '</strong></div>' +
        '</section>' +
        '<div class="book-proof-block">' +
          '<label for="bookPaymentProof">صورة إيصال التحويل</label>' +
          '<input id="bookPaymentProof" type="file" accept="image/jpeg,image/png,image/webp" required aria-required="true">' +
        '</div>' +
        '<button class="book-primary-action" type="button" data-book-submit><i class="fa-solid fa-paper-plane"></i> ' +
          (rejected ? 'إعادة إرسال الإيصال' : 'تأكيد طلب الدفع') +
        '</button>' +
        '<p class="book-secondary-note book-payment-note">يُتاح الكتاب بعد مراجعة الإيصال واعتماد الدفع من الإدارة.</p>' +
      '</section>';
  }
  async function applyBookCoupon(book,button){
    const code=$("bookCouponCode")?.value?.trim(),message=$("bookCouponMessage");
    if(!code){if(message)message.textContent="أدخل كود الخصم أولًا.";return;}
    button.disabled=true;button.textContent="جارٍ التحقق...";
    try{const {data,error}=await sb.rpc("preview_book_coupon",{p_book_id:book.id,p_code:code});if(error)throw error;if(!data||!data.final_amount)throw new Error("تعذر التحقق من الكوبون.");state.appliedCoupon=data;renderPaymentForm(book,false);}
    catch(error){console.error("Book coupon validation failed:",error);if(message)message.textContent=({coupon_invalid_or_expired:"الكود غير صحيح أو انتهت صلاحيته.",coupon_not_applicable_to_book:"هذا الكوبون غير مخصص لهذا الكتاب.",coupon_usage_limit_reached:"اكتمل الحد الأقصى لاستخدام هذا الكوبون.",coupon_already_submitted:"تم إرسال طلب بهذا الكوبون بالفعل."})[error.message]||error.message||"تعذر التحقق من الكوبون.";button.disabled=false;button.textContent="تطبيق";}
  }
  async function submitPayment(book, button) {
    if (state.appliedCoupon && $("bookCouponCode")?.value?.trim().toUpperCase() !== state.appliedCoupon.code) {
      alert("غيّرت كود الخصم. اضغط «تطبيق» للتحقق منه مرة أخرى قبل إرسال الإيصال."); return;
    }
    const file = $("bookPaymentProof")?.files?.[0];
    if (!file) { alert("اختر صورة إيصال التحويل أولًا."); return; }
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      alert("يرجى اختيار صورة JPG أو PNG أو WEBP لا يتجاوز حجمها 5 ميجابايت."); return;
    }
    const originalText = button.textContent;
    button.disabled = true; button.textContent = "جاري إرسال الطلب...";
    const extension = ({ "image/jpeg":"jpg","image/png":"png","image/webp":"webp" })[file.type];
    const path = state.user.id + "/" + crypto.randomUUID() + "." + extension;
    try {
      const { error: uploadError } = await sb.storage.from("book-payment-proofs").upload(path,file,{contentType:file.type,upsert:false});
      if (uploadError) throw uploadError;
      const orderResult=state.appliedCoupon?await sb.rpc("submit_book_coupon_order",{p_book_id:book.id,p_code:state.appliedCoupon.code,p_payment_proof_path:path}):await sb.from("book_orders").insert({user_id:state.user.id,book_id:book.id,amount:book.price,payment_proof_path:path,status:"pending"});
      if(orderResult.error){await sb.storage.from("book-payment-proofs").remove([path]);if(orderResult.error.code==="23505")throw new Error("لديك طلب شراء قائم لهذا الكتاب بالفعل.");throw orderResult.error;}
      renderBookDetails(book);
      const area = $("bookAccessArea");
      area.innerHTML = '<div class="book-status pending"><i class="fa-solid fa-clock"></i> تم إرسال طلبك بنجاح، وهو الآن قيد المراجعة. سيظهر رابط الكتاب بعد تأكيد الدفع.</div>';
    } catch (error) {
      console.error("Book order submission failed:",error);
      button.disabled = false; button.textContent = originalText;
      alert(error.message || "تعذر إرسال الطلب. حاول مرة أخرى.");
    }
  }
  async function deliverBook(book, button) {
    button.disabled = true;
    try {
      const { data,error } = await sb.rpc("get_book_delivery_link",{p_book_id:book.id});
      if (error) throw error;
      if (!data || !/^https?:\/\//i.test(data)) throw new Error("رابط تسليم الكتاب غير متاح حاليًا.");
      window.location.assign(data);
    } catch (error) {
      console.error("Book delivery lookup failed:",error);
      alert(error.message || "تعذر فتح رابط الكتاب.");
    } finally { button.disabled = false; }
  }
  async function loadCatalog(reset = true) {
    if (!sb || state.loading) return;
    if (reset) {
      state.offset = 0;
      state.hasMore = false;
      state.books = [];
      $("booksGrid").innerHTML = '<div class="books-state"><i class="fa-solid fa-spinner fa-spin"></i> جاري تحميل الكتب...</div>';
      $("booksLoadMore").hidden = true;
    }
    state.loading = true;
    const button = $("booksLoadMore");
    if (button) { button.disabled = true; button.textContent = "جاري التحميل..."; }
    try {
      let query = sb.from("books")
        .select("id,title,author,category,description,features,price,is_free,cover_path,cover_thumb_path")
        .eq("status", "published")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(state.offset, state.offset + PAGE_SIZE);
      const search = $("booksSearch").value.trim();
      const category = $("booksCategory").value;
      if (search) {
        const safe = search.replace(/[,%()]/g, " ").trim();
        if (safe) query = query.or("title.ilike.%"+safe+"%,author.ilike.%"+safe+"%,description.ilike.%"+safe+"%");
      }
      if (category) query = query.eq("category", category);
      const { data, error } = await query;
      if (error) throw error;
      const received = data || [];
      const page = received.slice(0, PAGE_SIZE);
      state.books = reset ? page : state.books.concat(page);
      state.offset += page.length;
      state.hasMore = received.length > PAGE_SIZE;
      render();
      $("booksLoadMore").hidden = !state.hasMore;
    } catch (error) {
      console.error("Public books catalog page failed:", error);
      if (reset) showCatalogError("تعذر تحميل الكتب حاليًا. حاول تحديث الصفحة.");
      else $("booksLoadMore").textContent = "تعذر التحميل — حاول مرة أخرى";
    } finally {
      state.loading = false;
      if (button) { button.disabled = false; button.textContent = "عرض المزيد"; }
    }
  }
  async function initialize() {
    if (!sb) {
      const root = $("bookDetailPage");
      if (root) root.textContent = "تعذر الاتصال بالمكتبة حاليًا.";
      else showCatalogError("تعذر الاتصال بالمكتبة حاليًا.");
      return;
    }
    const pathMatch = location.pathname.match(/^\/books\/([0-9a-f-]{36})\/?$/i);
    const queryId = new URLSearchParams(location.search).get("id");
    const validQueryId = queryId && /^[0-9a-f-]{36}$/i.test(queryId) ? queryId : null;
    state.detailId = pathMatch ? pathMatch[1] : validQueryId;

    // Vercel rewrites /books/:id to /book.html?id=:id without changing
    // the browser URL. Also support direct /book.html?id=:id visits.
    const detailRoot = $("bookDetailPage");
    if (detailRoot && !state.detailId) {
      document.title = "الكتاب غير متاح | Diet Planner";
      detailRoot.innerHTML = '<section class="book-not-found"><i class="fa-solid fa-book-open"></i><h1>رابط الكتاب غير صالح</h1><p>ارجع إلى المكتبة واختر الكتاب مرة أخرى.</p><a href="/books.html">العودة إلى مكتبة الكتب</a></section>';
      return;
    }

    try {
      const [settingsResult, user] = await Promise.all([
        sb.from("book_store_settings").select("payment_method,payment_details,payment_instructions").eq("id", true).maybeSingle(),
        access?.getCurrentUser?.() || Promise.resolve(null)
      ]);
      if (settingsResult.error) {
        console.warn("Book store settings unavailable:", settingsResult.error);
        state.settings = {};
      } else state.settings = settingsResult.data || {};
      state.user = user;
      if (state.detailId) {
        const root = $("bookDetailPage");
        if (!root) return;
        root.innerHTML = '<div class="books-state"><i class="fa-solid fa-spinner fa-spin"></i> جاري تحميل بيانات الكتاب...</div>';
        const { data, error } = await sb.from("books")
          .select("id,title,author,category,description,features,price,is_free,cover_path,cover_thumb_path")
          .eq("id", state.detailId).eq("status", "published").maybeSingle();
        if (error) throw error;
        if (!data) {
          document.title = "الكتاب غير متاح | Diet Planner";
          root.innerHTML = '<section class="book-not-found"><i class="fa-solid fa-book-open"></i><h1>هذا الكتاب غير متاح</h1><p>قد يكون الكتاب غير منشور أو تم نقله من المكتبة.</p><a href="/books.html">العودة إلى مكتبة الكتب</a></section>';
          return;
        }
        renderBookDetails(data);
        return;
      }
      const categoriesResult = await sb.rpc("get_published_book_categories");
      if (categoriesResult.error) throw categoriesResult.error;
      const categories = (categoriesResult.data || []).map(row => row.category).filter(Boolean);
      $("booksCategory").innerHTML = '<option value="">كل التصنيفات</option>' + categories.map(category => '<option value="' + esc(category) + '">' + esc(category) + '</option>').join("");
      await loadCatalog(true);
    } catch (error) {
      console.error("Public books page failed:", error);
      const root = $("bookDetailPage");
      if (root) root.innerHTML = '<section class="book-not-found"><i class="fa-solid fa-triangle-exclamation"></i><h1>تعذر تحميل الكتاب</h1><p>حاول تحديث الصفحة بعد قليل.</p><a href="/books.html">العودة إلى مكتبة الكتب</a></section>';
      else showCatalogError("تعذر تحميل الكتب حاليًا. حاول تحديث الصفحة.");
    }
  }
  if ($("booksSearch")) {
    $("booksSearch").addEventListener("input", () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => loadCatalog(true), 250);
    });
    $("booksCategory").addEventListener("change", () => loadCatalog(true));
    $("booksLoadMore").addEventListener("click", () => loadCatalog(false));
  }
  if ($("bookDetailPage")) {
    $("bookDetailPage").addEventListener("click", event => {
      const target = event.target.closest("button");
      if (!target) return;
      if (target.hasAttribute("data-book-login")) loginPrompt();
      else if (target.hasAttribute("data-book-free") && state.activeBook) deliverBook(state.activeBook, target);
      else if (target.hasAttribute("data-book-delivery") && state.activeBook) deliverBook(state.activeBook, target);
      else if (target.hasAttribute("data-book-submit") && state.activeBook) submitPayment(state.activeBook, target);
      else if (target.hasAttribute("data-book-coupon-apply") && state.activeBook) applyBookCoupon(state.activeBook, target);
    });
  }
  initialize();
})();