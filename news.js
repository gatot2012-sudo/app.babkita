/* BabKita News & Announcements CMS. Collection: `news` (completely separate from books). */

var publicNews = [];
var publicNewsLoaded = false;
var publicNewsError = null;
var newsFilter = "semua";
var adminNewsItems = [];
var editingNewsId = null;

function newsDateNumber(item) {
  var candidates = [item.publishedAt, item.createdAt, item.updatedAt];
  for (var i = 0; i < candidates.length; i++) {
    var v = candidates[i];
    if (typeof v === "number" && isFinite(v)) return v;
    if (v && typeof v.toDate === "function") return v.toDate().getTime();
  }
  return 0;
}

function newsSortDesc(a, b) {
  return newsDateNumber(b) - newsDateNumber(a);
}

function newsTypeLabel(type) {
  if (type === "pengumuman") return "Pengumuman";
  if (type === "promosi") return "Promosi";
  return "Berita";
}

function newsStatusLabel(status) {
  return status === "published" ? "Dipublikasikan" : "Draft";
}

/* ===== Public side ===== */

function startNewsListener() {
  db.collection("news").where("status", "==", "published").onSnapshot(function(snapshot) {
    publicNewsError = null;
    publicNewsLoaded = true;
    publicNews = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    publicNews.sort(newsSortDesc);
    renderPublicNews();
  }, function(err) {
    publicNewsError = firestoreErrorMessage(err);
    publicNewsLoaded = true;
    renderPublicNews();
  });
}

function setNewsFilter(type) {
  newsFilter = type || "semua";
  renderPublicNews();
}

function openNewsList(type) {
  newsFilter = type || "semua";
  showView("news");
  renderCategories();
  renderPublicNews();
}

function getLegacyNewsItems() {
  if (typeof books === "undefined" || !books || !books.length) return [];
  var items = [];
  books.forEach(function(b) {
    if (!isNewsCategoryName(b.category)) return;
    var isAnnouncement = String(b.category || "").toLowerCase().indexOf("pengumuman") !== -1;
    var chaps = typeof getBookChapters === "function" ? getBookChapters(b) : [];
    var firstContent = (chaps && chaps[0] && chaps[0].content) ? chaps[0].content : (b.content || "");
    items.push({
      docId: "legacy:" + b.docId,
      legacyBookId: b.docId,
      title: b.title || "(Tanpa judul)",
      type: isAnnouncement ? "pengumuman" : "berita",
      summary: b.excerpt || "",
      content: firstContent,
      coverUrl: b.cover || "",
      publishedAt: b.createdAt || 0,
      authorName: b.author || "",
      status: "published",
      isLegacy: true
    });
  });
  return items;
}

function getCombinedPublicNews() {
  return publicNews.concat(getLegacyNewsItems()).sort(newsSortDesc);
}

/* ===== Homepage sections: Berita (post list) + Pengumuman (banner carousel) ===== */

var homeAnnTimer = null;

function homeNewsMetaText(item) {
  var dateText = typeof formatDateTime === "function" ? formatDateTime(newsDateNumber(item)) : "";
  return dateText + (item.authorName ? " · " + item.authorName : "");
}

function newsPlainSummary(item, maxLen) {
  var text = String(item.summary || "").trim();
  if (!text && item.content) {
    var tmp = document.createElement("div");
    tmp.innerHTML = typeof sanitizeHtml === "function" ? sanitizeHtml(item.content) : "";
    text = String(tmp.textContent || "").replace(/\s+/g, " ").trim();
  }
  if (maxLen && text.length > maxLen) {
    text = text.slice(0, maxLen - 1).trim() + "…";
  }
  return text;
}

function homeNewsStateElement(message, isError, isWarn) {
  var p = document.createElement("p");
  p.className = "home-news-state" + (isError ? " is-error" : "") + (isWarn ? " is-warn" : "");
  p.textContent = message;
  return p;
}

function homeNewsImageSrc(item) {
  return typeof safeImageSrc === "function" ? safeImageSrc(item.coverUrl) : "";
}

function buildHomeNewsCard(item) {
  var card = document.createElement("div");
  card.className = "home-news-card";
  card.setAttribute("role", "button");
  card.setAttribute("tabindex", "0");
  card.setAttribute("data-news-id", item.docId);

  var thumb = document.createElement("div");
  thumb.className = "home-news-thumb";
  function homeNewsThumbFallback() {
    thumb.innerHTML = "";
    var label = document.createElement("span");
    label.className = "home-news-thumb-label";
    label.textContent = "Berita";
    thumb.appendChild(label);
  }
  var src = homeNewsImageSrc(item);
  if (src) {
    var img = document.createElement("img");
    img.src = src;
    img.alt = item.title || "Gambar berita";
    img.loading = "lazy";
    img.addEventListener("error", homeNewsThumbFallback);
    thumb.appendChild(img);
  } else {
    homeNewsThumbFallback();
  }

  var body = document.createElement("div");
  body.className = "home-news-body";

  var meta = document.createElement("div");
  meta.className = "home-news-meta";
  meta.textContent = homeNewsMetaText(item);

  var title = document.createElement("h3");
  title.className = "home-news-title";
  title.textContent = item.title || "(Tanpa judul)";

  body.appendChild(meta);
  body.appendChild(title);

  var summaryText = newsPlainSummary(item, 140);
  if (summaryText) {
    var summary = document.createElement("p");
    summary.className = "home-news-summary";
    summary.textContent = summaryText;
    body.appendChild(summary);
  }

  card.appendChild(thumb);
  card.appendChild(body);

  function openIt() { openNewsDetail(item.docId); }
  card.addEventListener("click", openIt);
  card.addEventListener("keydown", function(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openIt();
    }
  });
  return card;
}

function homeAnnSyncDots(track, idxOverride) {
  var wrap = track && track.parentElement;
  if (!wrap) return;
  var dots = wrap.querySelectorAll(".home-ann-dot");
  if (!dots.length) return;
  var width = track.clientWidth;
  var idx = idxOverride !== undefined ? idxOverride : (width ? Math.round(track.scrollLeft / width) : 0);
  for (var i = 0; i < dots.length; i++) {
    dots[i].classList.toggle("active", i === idx);
  }
}

function homeAnnScrollTo(track, left) {
  if (!track) return;
  var width = track.clientWidth || 1;
  var before = track.scrollLeft;
  homeAnnSyncDots(track, Math.round(left / width));
  try {
    track.scrollTo({ left: left, behavior: "smooth" });
  } catch (e) {
    track.scrollLeft = left;
    return;
  }
  setTimeout(function() {
    if (Math.abs(track.scrollLeft - before) < 1 && Math.abs(track.scrollLeft - left) >= 1) {
      track.scrollLeft = left;
    }
  }, 300);
}

function homeAnnStep(track, dir) {
  if (!track || !track.clientWidth) return;
  var total = track.querySelectorAll(".home-ann-slide").length;
  if (total <= 1) return;
  var idx = Math.round(track.scrollLeft / track.clientWidth);
  var next = (idx + dir + total) % total;
  homeAnnScrollTo(track, next * track.clientWidth);
}

function renderHomeAnnouncementCarousel(items) {
  var wrap = document.getElementById("homeAnnouncementCarousel");
  if (!wrap) return;

  if (homeAnnTimer) {
    clearInterval(homeAnnTimer);
    homeAnnTimer = null;
  }
  wrap.innerHTML = "";
  wrap.className = "home-ann-wrap";

  var track = document.createElement("div");
  track.className = "home-ann-track";

  items.forEach(function(item) {
    var slide = document.createElement("div");
    slide.className = "home-ann-slide";
    slide.setAttribute("role", "button");
    slide.setAttribute("tabindex", "0");
    slide.setAttribute("data-news-id", item.docId);

    var src = homeNewsImageSrc(item);
    if (src) {
      slide.classList.add("has-image");
      var bg = document.createElement("img");
      bg.className = "home-ann-bg";
      bg.alt = item.title || "Gambar pengumuman";
      bg.loading = "lazy";
      bg.addEventListener("error", function() {
        if (bg.parentNode) bg.parentNode.removeChild(bg);
        slide.classList.remove("has-image");
      });
      bg.src = src;
      slide.appendChild(bg);
    }

    var content = document.createElement("div");
    content.className = "home-ann-content";

    var badge = document.createElement("span");
    badge.className = "home-ann-badge";
    badge.textContent = "Pengumuman";

    var title = document.createElement("h3");
    title.className = "home-ann-title";
    title.textContent = item.title || "(Tanpa judul)";

    content.appendChild(badge);
    content.appendChild(title);

    var summaryText = newsPlainSummary(item, 160);
    if (summaryText) {
      var summary = document.createElement("p");
      summary.className = "home-ann-summary";
      summary.textContent = summaryText;
      content.appendChild(summary);
    }

    var meta = document.createElement("div");
    meta.className = "home-ann-meta";
    meta.textContent = homeNewsMetaText(item);
    content.appendChild(meta);

    slide.appendChild(content);

    function openIt() { openNewsDetail(item.docId); }
    slide.addEventListener("click", openIt);
    slide.addEventListener("keydown", function(e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openIt();
      }
    });
    track.appendChild(slide);
  });

  wrap.appendChild(track);

  var total = items.length;
  if (total <= 1) return;

  var dotsBox = document.createElement("div");
  dotsBox.className = "home-ann-dots";
  var dots = [];
  for (var i = 0; i < total; i++) {
    (function(index) {
      var dot = document.createElement("button");
      dot.type = "button";
      dot.className = "home-ann-dot" + (index === 0 ? " active" : "");
      dot.setAttribute("aria-label", "Pengumuman " + (index + 1));
      dot.addEventListener("click", function() {
        homeAnnScrollTo(track, index * track.clientWidth);
      });
      dotsBox.appendChild(dot);
      dots.push(dot);
    })(i);
  }
  wrap.appendChild(dotsBox);

  var prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "home-ann-nav prev";
  prevBtn.setAttribute("aria-label", "Pengumuman sebelumnya");
  prevBtn.innerHTML = "&#10094;";
  prevBtn.addEventListener("click", function() { homeAnnStep(track, -1); });

  var nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "home-ann-nav next";
  nextBtn.setAttribute("aria-label", "Pengumuman berikutnya");
  nextBtn.innerHTML = "&#10095;";
  nextBtn.addEventListener("click", function() { homeAnnStep(track, 1); });

  wrap.appendChild(prevBtn);
  wrap.appendChild(nextBtn);

  var annScrollTimer = null;
  track.addEventListener("scroll", function() {
    if (annScrollTimer) clearTimeout(annScrollTimer);
    annScrollTimer = setTimeout(function() {
      if (!track.clientWidth) return;
      homeAnnSyncDots(track);
    }, 120);
  });

  homeAnnTimer = setInterval(function() {
    if (!document.body.contains(track)) {
      clearInterval(homeAnnTimer);
      homeAnnTimer = null;
      return;
    }
    homeAnnStep(track, 1);
  }, 5000);
}

function renderHomeNewsSections() {
  var beritaEl = document.getElementById("homeNewsList");
  var annEl = document.getElementById("homeAnnouncementCarousel");
  var noteEl = document.getElementById("homeNewsCmsNote");
  if (!beritaEl && !annEl) return;

  if (noteEl) noteEl.innerHTML = "";

  if (!publicNewsLoaded) {
    if (noteEl) noteEl.innerHTML = "";
    if (beritaEl) {
      beritaEl.className = "home-news-list";
      beritaEl.innerHTML = "";
      beritaEl.appendChild(homeNewsStateElement("Memuat berita...", false, false));
    }
    if (annEl) {
      if (homeAnnTimer) { clearInterval(homeAnnTimer); homeAnnTimer = null; }
      annEl.className = "home-ann-wrap is-empty";
      annEl.innerHTML = "";
      annEl.appendChild(homeNewsStateElement("Memuat pengumuman...", false, false));
    }
    return;
  }

  var legacyItems = getLegacyNewsItems();
  var all = getCombinedPublicNews();
  var berita = all.filter(function(item) { return item.type !== "pengumuman"; });
  var pengumuman = all.filter(function(item) { return item.type === "pengumuman"; });
  var cmsUnavailable = !!publicNewsError && !legacyItems.length;

  if (cmsUnavailable) {
    if (beritaEl) {
      beritaEl.className = "home-news-list";
      beritaEl.innerHTML = "";
      beritaEl.appendChild(homeNewsStateElement("Berita belum dapat dimuat: " + publicNewsError, true, false));
    }
    if (annEl) {
      if (homeAnnTimer) { clearInterval(homeAnnTimer); homeAnnTimer = null; }
      annEl.className = "home-ann-wrap is-empty";
      annEl.innerHTML = "";
      annEl.appendChild(homeNewsStateElement("Pengumuman belum dapat dimuat: " + publicNewsError, true, false));
    }
    return;
  }

  if (noteEl && publicNewsError && legacyItems.length) {
    noteEl.appendChild(homeNewsStateElement(
      "Berita dari CMS belum dapat dimuat (" + publicNewsError + "). Menampilkan postingan lama yang tersedia.",
      false,
      true
    ));
  }

  if (beritaEl) {
    beritaEl.className = "home-news-list";
    beritaEl.innerHTML = "";
    if (!berita.length) {
      beritaEl.appendChild(homeNewsStateElement("Belum ada berita yang dipublikasikan.", false, false));
    } else {
      berita.forEach(function(item) { beritaEl.appendChild(buildHomeNewsCard(item)); });
    }
  }

  if (annEl) {
    if (!pengumuman.length) {
      if (homeAnnTimer) { clearInterval(homeAnnTimer); homeAnnTimer = null; }
      annEl.className = "home-ann-wrap is-empty";
      annEl.innerHTML = "";
      annEl.appendChild(homeNewsStateElement("Belum ada pengumuman yang dipublikasikan.", false, false));
    } else {
      renderHomeAnnouncementCarousel(pengumuman);
    }
  }
}

function scrollToHomeAnnouncements() {
  if (typeof showView === "function") showView("home");
  var target = document.getElementById("homeAnnouncementCarousel");
  if (target && typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function renderPublicNews() {
  if (typeof renderCommunityNewsBoard === "function") renderCommunityNewsBoard();
  renderHomeNewsSections();
  var container = document.getElementById("newsList");
  var filterBar = document.getElementById("newsFilterBar");
  if (!container) return;

  if (filterBar) {
    Array.prototype.forEach.call(filterBar.querySelectorAll("button"), function(btn) {
      btn.classList.toggle("active", btn.dataset.newsFilter === newsFilter);
    });
  }

  container.innerHTML = "";

  var legacyItems = getLegacyNewsItems();
  if (!publicNewsLoaded) {
    container.textContent = "Memuat berita dan pengumuman...";
    return;
  }
  if (publicNewsError && !legacyItems.length) {
    var errEl = document.createElement("p");
    errEl.style.cssText = "font-size:13px;color:#b91c1c;padding:12px 0;";
    errEl.textContent = "Berita dan pengumuman belum dapat dimuat: " + publicNewsError;
    container.appendChild(errEl);
    return;
  }
  if (publicNewsError && legacyItems.length) {
    var noteEl = document.createElement("p");
    noteEl.style.cssText = "font-size:12px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;margin:0 0 12px;";
    noteEl.textContent = "Berita dari CMS belum dapat dimuat (" + publicNewsError + "). Menampilkan postingan lama yang tersedia.";
    container.appendChild(noteEl);
  }

  var list = getCombinedPublicNews().filter(function(item) {
    return newsFilter === "semua" || item.type === newsFilter;
  });

  if (!list.length) {
    var empty = document.createElement("p");
    empty.style.cssText = "font-size:13px;color:#64748b;padding:12px 0;";
    empty.textContent = newsFilter === "semua"
      ? "Belum ada berita atau pengumuman yang dipublikasikan."
      : "Belum ada " + newsTypeLabel(newsFilter).toLowerCase() + " yang dipublikasikan.";
    container.appendChild(empty);
    return;
  }

  list.forEach(function(item) {
    var card = document.createElement("div");
    card.style.cssText =
      "background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:12px;cursor:pointer;";

    var badge = document.createElement("span");
    badge.style.cssText =
      "display:inline-block;font-size:10px;font-weight:700;padding:3px 8px;border-radius:6px;" +
      "background:" + (item.type === "berita" ? "#e0f2fe" : "#fef3c7") + ";" +
      "color:" + (item.type === "berita" ? "#0369a1" : "#92400e") + ";";
    badge.textContent = newsTypeLabel(item.type);

    var title = document.createElement("h3");
    title.style.cssText = "font-size:16px;font-weight:800;margin:8px 0 4px;color:#1e293b;";
    title.textContent = item.title || "(Tanpa judul)";

    var meta = document.createElement("div");
    meta.style.cssText = "font-size:11px;color:#64748b;margin-bottom:6px;";
    meta.textContent = formatDateTime(newsDateNumber(item)) + (item.authorName ? " · " + item.authorName : "");

    card.appendChild(badge);
    card.appendChild(title);
    card.appendChild(meta);

    if (item.summary) {
      var summary = document.createElement("p");
      summary.style.cssText = "font-size:13px;color:#475569;line-height:1.6;margin:0;";
      summary.textContent = item.summary;
      card.appendChild(summary);
    }

    card.addEventListener("click", function() { openNewsDetail(item.docId); });
    container.appendChild(card);
  });
}

function openNewsDetail(docId) {
  var item = getCombinedPublicNews().find(function(n) { return n.docId === docId; });
  if (!item) return;

  var typeEl = document.getElementById("ndType");
  var titleEl = document.getElementById("ndTitle");
  var metaEl = document.getElementById("ndMeta");
  var contentEl = document.getElementById("ndContent");
  var coverEl = document.getElementById("ndCover");

  if (typeEl) {
    typeEl.textContent = newsTypeLabel(item.type);
    if (item.type === "promosi") {
      typeEl.style.background = "#dcfce7";
      typeEl.style.color = "#15803d";
    } else if (item.type === "pengumuman") {
      typeEl.style.background = "#fef3c7";
      typeEl.style.color = "#92400e";
    } else {
      typeEl.style.background = "#e0f2fe";
      typeEl.style.color = "#0369a1";
    }
  }
  if (titleEl) titleEl.textContent = item.title || "(Tanpa judul)";
  if (metaEl) metaEl.textContent = formatDateTime(newsDateNumber(item)) + (item.authorName ? " · " + item.authorName : "");
  if (contentEl) contentEl.innerHTML = sanitizeHtml(item.content || "");

  if (coverEl) {
    var src = safeImageSrc(item.coverUrl);
    if (src) {
      coverEl.onerror = function() {
        coverEl.onerror = null;
        coverEl.removeAttribute("src");
        coverEl.style.display = "none";
      };
      coverEl.src = src;
      coverEl.style.display = "block";
    } else {
      coverEl.onerror = null;
      coverEl.removeAttribute("src");
      coverEl.style.display = "none";
    }
  }

  showView("newsDetail");
}

/* ===== Admin side ===== */

function loadAdminNews() {
  var container = document.getElementById("adminNewsList");
  if (!container) return;
  container.textContent = "Memuat berita dan pengumuman...";

  db.collection("news").get().then(function(snapshot) {
    adminNewsItems = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    adminNewsItems.sort(newsSortDesc);
    renderAdminNews();
  }).catch(function(err) {
    container.textContent = "Berita dan pengumuman gagal dimuat: " + firestoreErrorMessage(err);
  });
}

function renderAdminNews() {
  var container = document.getElementById("adminNewsList");
  if (!container) return;
  container.innerHTML = "";
  var table = buildAdminTable(["Judul", "Jenis", "Status", "Diperbarui", "Aksi"]);

  if (!adminNewsItems.length) {
    appendEmptyTableRow(table.tbody, 5, "Belum ada berita atau pengumuman. Klik \"Tulis Baru\" untuk membuat.");
    container.appendChild(table.wrap);
    return;
  }

  adminNewsItems.forEach(function(item) {
    var isPublished = item.status === "published";
    var tr = document.createElement("tr");

    var tdTitle = document.createElement("td");
    tdTitle.appendChild(buildAdminCell("adm-cell-title", item.title || "(Tanpa judul)"));
    if (item.summary) {
      var shortSummary = item.summary.length > 90 ? item.summary.slice(0, 90) + "..." : item.summary;
      tdTitle.appendChild(buildAdminCell("adm-cell-sub", shortSummary));
    }

    var tdType = document.createElement("td");
    tdType.textContent = newsTypeLabel(item.type);

    var tdStatus = document.createElement("td");
    tdStatus.appendChild(buildAdminStatusPill(
      newsStatusLabel(item.status),
      isPublished ? "#15803d" : "#b45309",
      isPublished ? "#dcfce7" : "#fef3c7"
    ));

    var tdDate = document.createElement("td");
    tdDate.textContent = formatDateTime(newsDateNumber(item));

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";

    actions.appendChild(createActionButton("Ubah", "#b45309", "#fffbeb", "#fde68a", function() {
      openNewsEditor(item.docId);
    }));
    actions.appendChild(createActionButton(
      isPublished ? "Jadikan Draft" : "Publikasikan",
      isPublished ? "#334155" : "#15803d",
      isPublished ? "#f1f5f9" : "#dcfce7",
      isPublished ? "#cbd5e1" : "#86efac",
      function() { toggleNewsStatus(item.docId); }
    ));
    actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() {
      deleteNewsItem(item.docId);
    }));
    tdActions.appendChild(actions);

    tr.appendChild(tdTitle);
    tr.appendChild(tdType);
    tr.appendChild(tdStatus);
    tr.appendChild(tdDate);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function openNewsEditor(docId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }

  var item = docId ? adminNewsItems.find(function(n) { return n.docId === docId; }) : null;
  editingNewsId = item ? item.docId : null;

  var modalTitle = document.getElementById("newsModalTitle");
  if (modalTitle) modalTitle.textContent = item ? "Ubah Berita / Pengumuman" : "Tulis Berita / Pengumuman";

  var titleInput = document.getElementById("newsTitle");
  var typeInput = document.getElementById("newsType");
  var summaryInput = document.getElementById("newsSummary");
  var contentInput = document.getElementById("newsContent");
  var coverInput = document.getElementById("newsCoverUrl");
  var statusInput = document.getElementById("newsStatus");

  if (titleInput) titleInput.value = item ? (item.title || "") : "";
  if (typeInput) {
    typeInput.value = (item && (item.type === "pengumuman" || item.type === "promosi")) ? item.type : "berita";
  }
  if (summaryInput) summaryInput.value = item ? (item.summary || "") : "";
  if (contentInput) contentInput.innerHTML = item ? sanitizeHtml(item.content || "") : "";
  if (coverInput) coverInput.value = item ? (item.coverUrl || "") : "";
  if (statusInput) statusInput.value = item ? (item.status === "published" ? "published" : "draft") : "draft";

  openModal("newsModal");
}

function saveNews(e) {
  e.preventDefault();
  if (!isMainAdmin(currentUser)) {
    alert("Hanya Main Admin yang dapat menyimpan berita atau pengumuman.");
    return;
  }

  var titleInput = document.getElementById("newsTitle");
  var typeInput = document.getElementById("newsType");
  var summaryInput = document.getElementById("newsSummary");
  var contentInput = document.getElementById("newsContent");
  var coverInput = document.getElementById("newsCoverUrl");
  var statusInput = document.getElementById("newsStatus");
  var submitBtn = document.getElementById("newsSubmitBtn");

  var title = titleInput ? titleInput.value.trim() : "";
  var rawText = contentInput ? contentInput.innerText.trim() : "";
  var contentHtml = contentInput ? sanitizeHtml(contentInput.innerHTML) : "";
  var coverUrl = coverInput ? coverInput.value.trim() : "";

  if (!title) {
    alert("Judul wajib diisi.");
    return;
  }
  if (!rawText) {
    alert("Isi berita atau pengumuman wajib diisi.");
    return;
  }
  if (coverUrl && !/^https?:\/\//i.test(coverUrl)) {
    alert("URL gambar cover harus diawali http:// atau https://");
    return;
  }

  var status = (statusInput && statusInput.value === "published") ? "published" : "draft";
  var newsType = (typeInput && (typeInput.value === "pengumuman" || typeInput.value === "promosi"))
    ? typeInput.value
    : "berita";
  var now = Date.now();
  var payload = {
    title: title,
    type: newsType,
    summary: summaryInput ? summaryInput.value.trim() : "",
    content: contentHtml,
    coverUrl: coverUrl,
    status: status,
    updatedAt: now,
    updatedByUid: currentUser.uid
  };

  var existing = editingNewsId
    ? adminNewsItems.find(function(n) { return n.docId === editingNewsId; })
    : null;

  if (status === "published" && !(existing && existing.publishedAt)) {
    payload.publishedAt = now;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Menyimpan...";
  }

  var promise;
  if (editingNewsId) {
    promise = db.collection("news").doc(editingNewsId).update(payload);
  } else {
    payload.createdAt = now;
    payload.authorUid = currentUser.uid;
    payload.authorName = userDisplayName(currentUser);
    promise = db.collection("news").add(payload);
  }

  promise.then(function() {
    editingNewsId = null;
    closeModal("newsModal");
    loadAdminNews();
    alert("Berita/pengumuman berhasil disimpan.");
  }).catch(function(err) {
    alert("Gagal menyimpan berita/pengumuman: " + firestoreErrorMessage(err));
  }).then(function() {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Simpan";
    }
  });
}

function toggleNewsStatus(docId) {
  if (!isMainAdmin(currentUser)) return;
  var item = adminNewsItems.find(function(n) { return n.docId === docId; });
  if (!item) return;

  var toPublished = item.status !== "published";
  var payload = {
    status: toPublished ? "published" : "draft",
    updatedAt: Date.now()
  };
  if (toPublished) payload.publishedAt = item.publishedAt || Date.now();

  db.collection("news").doc(docId).update(payload).then(function() {
    loadAdminNews();
  }).catch(function(err) {
    alert("Gagal mengubah status: " + firestoreErrorMessage(err));
  });
}

function deleteNewsItem(docId) {
  if (!isMainAdmin(currentUser)) return;
  var item = adminNewsItems.find(function(n) { return n.docId === docId; });
  if (!item) return;

  askConfirm({
    title: "Hapus Berita / Pengumuman",
    message: 'Hapus "' + (item.title || "(Tanpa judul)") + '"?\n\nJika item ini sedang dipublikasikan, item akan langsung hilang dari halaman publik.',
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    db.collection("news").doc(docId).delete().then(function() {
      loadAdminNews();
    }).catch(function(err) {
      alert("Gagal menghapus: " + firestoreErrorMessage(err));
    });
  });
}
