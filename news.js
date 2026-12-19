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
  return type === "berita" ? "Berita" : "Pengumuman";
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

function renderPublicNews() {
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

  if (typeEl) typeEl.textContent = newsTypeLabel(item.type);
  if (titleEl) titleEl.textContent = item.title || "(Tanpa judul)";
  if (metaEl) metaEl.textContent = formatDateTime(newsDateNumber(item)) + (item.authorName ? " · " + item.authorName : "");
  if (contentEl) contentEl.innerHTML = sanitizeHtml(item.content || "");

  if (coverEl) {
    var src = safeImageSrc(item.coverUrl);
    if (src) {
      coverEl.src = src;
      coverEl.style.display = "block";
    } else {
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
  if (typeInput) typeInput.value = item ? (item.type === "pengumuman" ? "pengumuman" : "berita") : "berita";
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
  var now = Date.now();
  var payload = {
    title: title,
    type: (typeInput && typeInput.value === "pengumuman") ? "pengumuman" : "berita",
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
