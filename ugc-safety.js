/* BabKita UGC safety module: report content, block users, and admin report queue.
 * Report documents live in Firestore collection `contentReports`.
 * Blocked users are stored locally per account in localStorage key
 * `babkita_blocked_users` and their content is hidden across the app.
 */

var UGC_BLOCK_STORAGE_KEY = "babkita_blocked_users";
var UGC_REPORT_REASONS = [
  { value: "spam", label: "Spam atau promosi" },
  { value: "harassment", label: "Pelecehan atau perundungan" },
  { value: "hate", label: "Ujaran kebencian" },
  { value: "sexual", label: "Konten seksual" },
  { value: "violence", label: "Kekerasan atau ancaman" },
  { value: "copyright", label: "Pelanggaran hak cipta" },
  { value: "other", label: "Lainnya" }
];
var ugcReportSubmitting = false;
var ugcReportTarget = null;
var ugcAdminReports = [];
var ugcAdminReportsLoaded = false;

/* ===== Blocked users (localStorage) ===== */

function ugcBlockContextKey() {
  if (typeof currentUser !== "undefined" && currentUser && currentUser.uid) {
    return "user:" + currentUser.uid;
  }
  return "guest";
}

function ugcBlockedLoadAll() {
  try {
    var raw = window.localStorage.getItem(UGC_BLOCK_STORAGE_KEY);
    if (!raw) return {};
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === "object") ? parsed : {};
  } catch (e) {
    return {};
  }
}

function ugcBlockedSaveAll(all) {
  try {
    window.localStorage.setItem(UGC_BLOCK_STORAGE_KEY, JSON.stringify(all || {}));
  } catch (e) {
    console.warn("Daftar pengguna diblokir tidak dapat disimpan:", e);
  }
}

function ugcGetBlockedMap() {
  var all = ugcBlockedLoadAll();
  var key = ugcBlockContextKey();
  var map = all[key];
  return (map && typeof map === "object") ? map : {};
}

function ugcIsBlocked(uid) {
  if (!uid) return false;
  return !!ugcGetBlockedMap()[String(uid)];
}

function ugcBlockedList() {
  var map = ugcGetBlockedMap();
  return Object.keys(map).map(function(uid) {
    var item = map[uid] || {};
    return {
      uid: uid,
      name: item.name || "Pengguna BabKita",
      blockedAt: Number(item.blockedAt) || 0
    };
  }).sort(function(a, b) { return b.blockedAt - a.blockedAt; });
}

function ugcAfterBlockChange() {
  if (typeof renderCommunityPosts === "function" && typeof communityPostsLoaded !== "undefined" && communityPostsLoaded) {
    renderCommunityPosts();
  }
  if (typeof drawComs === "function" && typeof curBook !== "undefined" && curBook) {
    drawComs();
  }
  if (typeof drawBooks === "function" && typeof booksLoaded !== "undefined" && booksLoaded) {
    drawBooks();
  }
  if (typeof ugcRenderNovelSafetyActions === "function") ugcRenderNovelSafetyActions();
  ugcRenderBlockedUsersPanel();
}

function ugcBlockUser(uid, name) {
  uid = String(uid || "");
  if (!uid) return false;
  if (typeof currentUser !== "undefined" && currentUser && currentUser.uid === uid) {
    alert("Anda tidak dapat memblokir akun Anda sendiri.");
    return false;
  }
  var all = ugcBlockedLoadAll();
  var key = ugcBlockContextKey();
  if (!all[key] || typeof all[key] !== "object") all[key] = {};
  all[key][uid] = {
    uid: uid,
    name: String(name || "Pengguna BabKita").slice(0, 200),
    blockedAt: Date.now()
  };
  ugcBlockedSaveAll(all);
  ugcAfterBlockChange();
  return true;
}

function ugcUnblockUser(uid) {
  uid = String(uid || "");
  if (!uid) return;
  var all = ugcBlockedLoadAll();
  var key = ugcBlockContextKey();
  if (all[key] && all[key][uid]) {
    delete all[key][uid];
    if (!Object.keys(all[key]).length) delete all[key];
    ugcBlockedSaveAll(all);
  }
  ugcAfterBlockChange();
}

function ugcClearBlockedForContext(uid) {
  if (!uid) return;
  var all = ugcBlockedLoadAll();
  delete all["user:" + uid];
  ugcBlockedSaveAll(all);
}

function ugcConfirmBlock(uid, name) {
  if (!uid) {
    alert("Pengguna ini tidak memiliki ID akun yang dapat diblokir.");
    return;
  }
  if (typeof currentUser !== "undefined" && currentUser && currentUser.uid === uid) return;
  var label = name || "pengguna ini";
  askConfirm({
    title: "Blokir Pengguna",
    message: "Blokir " + label + "? Postingan, komentar, dan novel dari pengguna ini akan disembunyikan di perangkat ini. Anda dapat membuka blokir kapan saja melalui Saya → Pengaturan.",
    confirmLabel: "Blokir",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    if (ugcBlockUser(uid, name)) {
      alert("Pengguna telah diblokir.");
    }
  });
}

function ugcRenderBlockedUsersPanel() {
  var panel = document.getElementById("blockedUsersPanel");
  var list = document.getElementById("blockedUsersList");
  if (!panel || !list) return;
  var blocked = ugcBlockedList();
  list.innerHTML = "";
  if (!blocked.length) {
    panel.style.display = "none";
    return;
  }
  panel.style.display = "block";
  blocked.forEach(function(item) {
    var row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid #e2e8f0;flex-wrap:wrap;";
    var nameEl = document.createElement("span");
    nameEl.style.cssText = "font-size:13px;font-weight:700;color:#1e293b;overflow-wrap:anywhere;";
    nameEl.textContent = item.name;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-outline";
    btn.style.cssText = "padding:7px 12px;font-size:12px;";
    btn.textContent = "Buka Blokir";
    btn.addEventListener("click", function() { ugcUnblockUser(item.uid); });
    row.appendChild(nameEl);
    row.appendChild(btn);
    list.appendChild(row);
  });
}

/* ===== Report modal ===== */

function ensureUgcReportModal() {
  var modal = document.getElementById("ugcReportModal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "ugcReportModal";
  modal.className = "modal hidden";
  modal.innerHTML =
    '<div class="modal-box" style="max-width:460px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
        '<h3 style="margin:0;">🚩 Laporkan Konten</h3>' +
        '<button type="button" id="ugcReportCloseBtn" style="border:none;background:none;font-size:18px;cursor:pointer;">X</button>' +
      '</div>' +
      '<p style="font-size:12.5px;color:#64748b;line-height:1.55;margin-bottom:12px;">Laporan Anda akan ditinjau oleh admin BabKita. Konten yang melanggar ketentuan dapat dihapus.</p>' +
      '<div id="ugcReportTargetBox" style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;font-size:12.5px;color:#475569;line-height:1.5;margin-bottom:14px;overflow-wrap:anywhere;"></div>' +
      '<label for="ugcReportReason" style="font-size:12.5px;font-weight:700;color:#334155;display:block;margin-bottom:6px;">Alasan laporan</label>' +
      '<select id="ugcReportReason" style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:12px;background:#fff;">' +
        '<option value="">Pilih alasan...</option>' +
        UGC_REPORT_REASONS.map(function(r) {
          return '<option value="' + r.value + '">' + r.label + '</option>';
        }).join("") +
      '</select>' +
      '<label for="ugcReportDetails" style="font-size:12.5px;font-weight:700;color:#334155;display:block;margin-bottom:6px;">Detail tambahan (opsional)</label>' +
      '<textarea id="ugcReportDetails" maxlength="500" rows="3" placeholder="Jelaskan masalahnya secara singkat..." style="width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px;resize:vertical;margin-bottom:14px;"></textarea>' +
      '<div style="display:flex;gap:10px;justify-content:flex-end;">' +
        '<button type="button" id="ugcReportCancelBtn" class="btn btn-outline">Batal</button>' +
        '<button type="button" id="ugcReportSubmitBtn" class="btn" style="background:#dc2626;color:#fff;border:1px solid #dc2626;">Kirim Laporan</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(modal);
  document.getElementById("ugcReportCloseBtn").addEventListener("click", function() {
    if (typeof closeModal === "function") closeModal("ugcReportModal");
    else modal.classList.add("hidden");
  });
  document.getElementById("ugcReportCancelBtn").addEventListener("click", function() {
    if (typeof closeModal === "function") closeModal("ugcReportModal");
    else modal.classList.add("hidden");
  });
  document.getElementById("ugcReportSubmitBtn").addEventListener("click", submitUgcReport);
  return modal;
}

function ugcOpenReportModal(target) {
  if (typeof currentUser === "undefined" || !currentUser) {
    alert("Silakan masuk dengan Google terlebih dahulu untuk mengirim laporan.");
    if (typeof openModal === "function") openModal("authModal");
    return;
  }
  ugcReportTarget = target || null;
  if (!ugcReportTarget) return;
  var modal = ensureUgcReportModal();
  var box = document.getElementById("ugcReportTargetBox");
  if (box) {
    box.innerHTML = "";
    var authorEl = document.createElement("div");
    authorEl.style.fontWeight = "800";
    authorEl.style.color = "#1e293b";
    authorEl.textContent = "Konten oleh " + (target.authorName || "Pengguna BabKita");
    var prevEl = document.createElement("div");
    prevEl.style.marginTop = "4px";
    prevEl.textContent = String(target.preview || "").slice(0, 300) || "(Tanpa pratinjau)";
    box.appendChild(authorEl);
    box.appendChild(prevEl);
  }
  var reasonEl = document.getElementById("ugcReportReason");
  var detailsEl = document.getElementById("ugcReportDetails");
  if (reasonEl) reasonEl.value = "";
  if (detailsEl) detailsEl.value = "";
  if (typeof openModal === "function") openModal("ugcReportModal");
  else modal.classList.remove("hidden");
}

function submitUgcReport() {
  if (ugcReportSubmitting) return;
  if (typeof currentUser === "undefined" || !currentUser) {
    alert("Silakan masuk terlebih dahulu.");
    return;
  }
  if (!ugcReportTarget) {
    alert("Konten yang dilaporkan tidak ditemukan.");
    return;
  }
  var reasonEl = document.getElementById("ugcReportReason");
  var detailsEl = document.getElementById("ugcReportDetails");
  var submitBtn = document.getElementById("ugcReportSubmitBtn");
  var reason = reasonEl ? reasonEl.value : "";
  var details = detailsEl ? detailsEl.value.trim() : "";

  if (!reason) {
    alert("Pilih alasan laporan terlebih dahulu.");
    if (reasonEl) reasonEl.focus();
    return;
  }
  if (details.length > 500) {
    alert("Detail tambahan maksimal 500 karakter.");
    return;
  }

  var target = ugcReportTarget;
  var reporter = currentUser;
  var payload = {
    reporterUid: reporter.uid,
    reporterName: (typeof userDisplayName === "function" ? userDisplayName(reporter) : (reporter.displayName || reporter.email || "Pengguna")).slice(0, 200),
    targetType: String(target.type || ""),
    targetId: String(target.id || "").slice(0, 300),
    targetParentId: String(target.parentId || "").slice(0, 300),
    targetCommentIndex: (typeof target.commentIndex === "number" && isFinite(target.commentIndex)) ? Math.floor(target.commentIndex) : -1,
    targetAuthorUid: String(target.authorUid || "").slice(0, 128),
    targetAuthorName: String(target.authorName || "").slice(0, 200),
    targetPreview: String(target.preview || "").slice(0, 500),
    reason: reason,
    details: details,
    status: "open",
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  };

  ugcReportSubmitting = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Mengirim...";
  }

  db.collection("contentReports").add(payload).then(function() {
    ugcReportSubmitting = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim Laporan";
    }
    if (typeof closeModal === "function") closeModal("ugcReportModal");
    else {
      var modal = document.getElementById("ugcReportModal");
      if (modal) modal.classList.add("hidden");
    }
    ugcReportTarget = null;
    alert("Laporan berhasil dikirim. Terima kasih telah membantu menjaga keamanan komunitas BabKita.");
  }).catch(function(err) {
    ugcReportSubmitting = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim Laporan";
    }
    alert("Gagal mengirim laporan: " + firestoreErrorMessage(err));
  });
}

/* ===== Building report/block buttons ===== */

function ugcMakeActionButton(label, className, handler) {
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = className;
  btn.textContent = label;
  btn.addEventListener("click", function(ev) {
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
    handler();
  });
  return btn;
}

function ugcAppendCommunityPostActions(container, post) {
  if (!container || !post) return;
  var selfUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : "";
  if (selfUid && post.authorUid === selfUid) return;
  container.appendChild(ugcMakeActionButton("Laporkan", "community-report-btn", function() {
    ugcOpenReportModal({
      type: "post",
      id: post.postId,
      parentId: "",
      commentIndex: -1,
      authorUid: post.authorUid || "",
      authorName: post.authorName || "Pengguna BabKita",
      preview: post.content || ""
    });
  }));
  if (post.authorUid) {
    container.appendChild(ugcMakeActionButton("Blokir", "community-block-btn", function() {
      ugcConfirmBlock(post.authorUid, post.authorName || "Pengguna BabKita");
    }));
  }
}

function ugcAppendCommunityCommentActions(container, post, comment) {
  if (!container || !post || !comment) return;
  var selfUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : "";
  if (selfUid && comment.authorUid === selfUid) return;
  container.appendChild(ugcMakeActionButton("Laporkan", "community-report-btn", function() {
    ugcOpenReportModal({
      type: "comment",
      id: comment.commentId,
      parentId: post.postId,
      commentIndex: -1,
      authorUid: comment.authorUid || "",
      authorName: comment.authorName || "Pengguna BabKita",
      preview: comment.content || ""
    });
  }));
  if (comment.authorUid) {
    container.appendChild(ugcMakeActionButton("Blokir", "community-block-btn", function() {
      ugcConfirmBlock(comment.authorUid, comment.authorName || "Pengguna BabKita");
    }));
  }
}

function ugcAppendProfileBlockButton(container, info) {
  if (!container || !info || !info.uid) return;
  var selfUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : "";
  if (selfUid && info.uid === selfUid) return;
  var wrap = document.createElement("div");
  wrap.style.cssText = "margin-top:16px;";
  var blocked = ugcIsBlocked(info.uid);
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn " + (blocked ? "btn-outline" : "btn-amber");
  btn.style.width = "100%";
  btn.textContent = blocked ? "Buka Blokir Pengguna" : "Blokir Pengguna";
  btn.addEventListener("click", function() {
    if (blocked) {
      ugcUnblockUser(info.uid);
      if (typeof openCommunityProfile === "function") openCommunityProfile(info);
    } else {
      ugcConfirmBlock(info.uid, info.name || "Pengguna BabKita");
    }
  });
  wrap.appendChild(btn);
  container.appendChild(wrap);
}

/* ===== Novel (books) report/block hooks ===== */

function ugcRenderNovelSafetyActions() {
  var container = document.getElementById("novelSafetyActions");
  if (!container || typeof curBook === "undefined" || !curBook) return;
  container.innerHTML = "";
  var selfUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : "";
  var authorUid = curBook.authorUid || "";
  if (selfUid && authorUid === selfUid) return;
  container.appendChild(ugcMakeActionButton("🚩 Laporkan Novel", "community-report-btn", function() {
    ugcOpenReportModal({
      type: "book",
      id: curBook.docId,
      parentId: "",
      commentIndex: -1,
      authorUid: authorUid,
      authorName: curBook.author || "Penulis BabKita",
      preview: (curBook.title || "") + (curBook.excerpt ? " — " + curBook.excerpt : "")
    });
  }));
  if (authorUid) {
    container.appendChild(ugcMakeActionButton("🚫 Blokir Penulis", "community-block-btn", function() {
      ugcConfirmBlock(authorUid, curBook.author || "Penulis BabKita");
    }));
  }
}

function ugcAppendNovelCommentActions(container, book, comment, commentIndex) {
  if (!container || !book || !comment) return;
  var selfUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : "";
  if (selfUid && comment.authorUid && comment.authorUid === selfUid) return;
  var reportBtn = document.createElement("button");
  reportBtn.type = "button";
  reportBtn.className = "community-report-btn";
  reportBtn.style.cssText = "padding:2px 8px;font-size:10.5px;margin-left:6px;";
  reportBtn.textContent = "Laporkan";
  reportBtn.addEventListener("click", function() {
    ugcOpenReportModal({
      type: "book_comment",
      id: book.docId,
      parentId: book.docId,
      commentIndex: commentIndex,
      authorUid: comment.authorUid || "",
      authorName: comment.user || "Pembaca",
      preview: comment.text || ""
    });
  });
  container.appendChild(reportBtn);
  if (comment.authorUid) {
    var blockBtn = document.createElement("button");
    blockBtn.type = "button";
    blockBtn.className = "community-block-btn";
    blockBtn.style.cssText = "padding:2px 8px;font-size:10.5px;margin-left:4px;";
    blockBtn.textContent = "Blokir";
    blockBtn.addEventListener("click", function() {
      ugcConfirmBlock(comment.authorUid, comment.user || "Pembaca");
    });
    container.appendChild(blockBtn);
  }
}

/* ===== Auth refresh ===== */

function ugcRefreshForAuth() {
  ugcRenderBlockedUsersPanel();
  if (typeof communityPostsLoaded !== "undefined" && communityPostsLoaded && typeof renderCommunityPosts === "function") {
    renderCommunityPosts();
  }
  if (typeof booksLoaded !== "undefined" && booksLoaded && typeof drawBooks === "function") {
    drawBooks();
  }
  if (typeof curBook !== "undefined" && curBook && typeof drawComs === "function") {
    drawComs();
  }
  ugcRenderNovelSafetyActions();
}

/* ===== Admin: content report moderation ===== */

function ugcReportStatusLabel(status) {
  if (status === "resolved") return "Selesai";
  if (status === "dismissed") return "Diabaikan";
  return "Terbuka";
}

function ugcReportTargetLabel(report) {
  var t = report.targetType;
  if (t === "post") return "Postingan Komunitas";
  if (t === "comment") return "Komentar Komunitas";
  if (t === "book") return "Novel";
  if (t === "book_comment") return "Komentar Novel";
  return t || "-";
}

function ugcReportReasonLabel(reason) {
  for (var i = 0; i < UGC_REPORT_REASONS.length; i++) {
    if (UGC_REPORT_REASONS[i].value === reason) return UGC_REPORT_REASONS[i].label;
  }
  return reason || "-";
}

function loadAdminReports() {
  var container = document.getElementById("adminReportsList");
  if (!container) return;
  if (typeof currentUser === "undefined" || !isMainAdmin(currentUser)) {
    container.textContent = "Halaman ini khusus Main Admin.";
    return;
  }
  container.textContent = "Memuat laporan konten...";
  ugcAdminReportsLoaded = false;
  db.collection("contentReports").orderBy("createdAt", "desc").limit(200).get().then(function(snap) {
    ugcAdminReports = snap.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    ugcAdminReportsLoaded = true;
    renderAdminReports();
  }).catch(function(err) {
    ugcAdminReportsLoaded = false;
    container.textContent = "Laporan konten gagal dimuat: " + firestoreErrorMessage(err) +
      " Pastikan aturan Firestore koleksi contentReports sudah dipublikasikan.";
  });
}

function ugcAdminRemovePost(postId) {
  var ref = db.collection("communityPosts").doc(postId);
  return ref.get().then(function(snap) {
    if (!snap.exists) return;
    var data = snap.data() || {};
    if (data.status === "active") {
      return ref.update({ status: "deleting" }).then(function() {
        return accountDeletionCleanupPost(ref);
      });
    }
    if (data.status === "deleting") {
      return accountDeletionCleanupPost(ref);
    }
    return ref.delete();
  });
}

function ugcAdminRemoveBookComment(bookId, report) {
  var ref = db.collection("books").doc(bookId);
  return db.runTransaction(function(tx) {
    return tx.get(ref).then(function(snap) {
      if (!snap.exists) return;
      var data = snap.data() || {};
      var coms = Array.isArray(data.comments) ? data.comments.slice() : [];
      var preview = String(report.targetPreview || "");
      var authorName = String(report.targetAuthorName || "");
      var removeIdx = -1;
      for (var i = 0; i < coms.length; i++) {
        var c = coms[i] || {};
        if (String(c.text || "").slice(0, 500) === preview && (!authorName || String(c.user || "") === authorName)) {
          removeIdx = i;
          break;
        }
      }
      if (removeIdx === -1) {
        var idx = Number(report.targetCommentIndex);
        if (isFinite(idx) && idx >= 0 && idx < coms.length) {
          var cand = coms[idx] || {};
          if (String(cand.text || "").slice(0, 500) === preview) removeIdx = idx;
        }
      }
      if (removeIdx === -1) return;
      coms.splice(removeIdx, 1);
      tx.update(ref, { comments: coms });
    });
  });
}

function ugcAdminRemoveReportedContent(report) {
  if (!report) return Promise.resolve();
  if (report.targetType === "post") {
    return ugcAdminRemovePost(report.targetId);
  }
  if (report.targetType === "comment") {
    var commentRef = db.collection("communityPosts").doc(report.targetParentId)
      .collection("comments").doc(report.targetId);
    return commentRef.delete().catch(function(err) {
      if (err && err.code === "not-found") return;
      throw err;
    });
  }
  if (report.targetType === "book") {
    var bookRef = db.collection("books").doc(report.targetId);
    return bookRef.delete().catch(function(err) {
      if (err && err.code === "not-found") return;
      throw err;
    });
  }
  if (report.targetType === "book_comment") {
    return ugcAdminRemoveBookComment(report.targetId, report);
  }
  return Promise.resolve();
}

function ugcAdminUpdateReport(report, status, note) {
  return db.collection("contentReports").doc(report.docId).update({
    status: status,
    reviewedByUid: currentUser.uid,
    reviewedByName: (typeof userDisplayName === "function" ? userDisplayName(currentUser) : (currentUser.displayName || currentUser.email || "Admin")).slice(0, 200),
    reviewedAt: firebase.firestore.FieldValue.serverTimestamp(),
    resolutionNote: String(note || "").slice(0, 500)
  });
}

function ugcAdminRemoveHandler(report) {
  askConfirm({
    title: "Hapus Konten Dilaporkan",
    message: "Hapus konten yang dilaporkan ini? Untuk postingan komunitas, seluruh komentar ikut dihapus. Tindakan ini tidak dapat dibatalkan.",
    confirmLabel: "Hapus Konten",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    ugcAdminRemoveReportedContent(report).then(function() {
      return ugcAdminUpdateReport(report, "resolved", "Konten dihapus oleh admin.");
    }).then(function() {
      alert("Konten berhasil dihapus dan laporan diselesaikan.");
      loadAdminReports();
    }).catch(function(err) {
      alert("Gagal menghapus konten: " + firestoreErrorMessage(err));
    });
  });
}

function ugcAdminResolveHandler(report, status, note) {
  ugcAdminUpdateReport(report, status, note).then(function() {
    loadAdminReports();
  }).catch(function(err) {
    alert("Gagal memperbarui laporan: " + firestoreErrorMessage(err));
  });
}

function renderAdminReports() {
  var container = document.getElementById("adminReportsList");
  if (!container) return;
  if (!ugcAdminReportsLoaded) return;
  container.innerHTML = "";
  var table = buildAdminTable(["Tanggal", "Pelapor", "Jenis Target", "Konten / Alasan", "Status", "Aksi"]);
  if (!ugcAdminReports.length) {
    appendEmptyTableRow(table.tbody, 6, "Belum ada laporan konten.");
    container.appendChild(table.wrap);
    return;
  }
  ugcAdminReports.forEach(function(report) {
    var tr = document.createElement("tr");

    var tdDate = document.createElement("td");
    tdDate.textContent = report.createdAt ? formatDateTime(report.createdAt) : "-";

    var tdReporter = document.createElement("td");
    tdReporter.appendChild(buildAdminCell("adm-cell-title", report.reporterName || "Pengguna"));
    tdReporter.appendChild(buildAdminCell("adm-cell-sub", shortenUid(report.reporterUid)));

    var tdType = document.createElement("td");
    tdType.appendChild(buildAdminCell("adm-cell-title", ugcReportTargetLabel(report)));
    tdType.appendChild(buildAdminCell("adm-cell-sub", String(report.targetId || "").slice(0, 60)));

    var tdContent = document.createElement("td");
    var authorLine = buildAdminCell("adm-cell-sub", "Oleh: " + (report.targetAuthorName || "-"));
    var preview = buildAdminCell("adm-cell-title", String(report.targetPreview || "(Tanpa pratinjau)").slice(0, 180));
    var reason = buildAdminCell("adm-cell-sub", "Alasan: " + ugcReportReasonLabel(report.reason));
    tdContent.appendChild(preview);
    tdContent.appendChild(authorLine);
    tdContent.appendChild(reason);
    if (report.details) {
      tdContent.appendChild(buildAdminCell("adm-cell-sub", "Detail: " + String(report.details).slice(0, 200)));
    }

    var tdStatus = document.createElement("td");
    var colors = report.status === "resolved"
      ? ["#15803d", "#dcfce7"]
      : report.status === "dismissed"
        ? ["#64748b", "#f1f5f9"]
        : ["#b45309", "#fef3c7"];
    tdStatus.appendChild(buildAdminStatusPill(ugcReportStatusLabel(report.status), colors[0], colors[1]));

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    if (!report.status || report.status === "open") {
      actions.appendChild(createActionButton("Hapus Konten", "#b91c1c", "#fee2e2", "#fecaca", function() {
        ugcAdminRemoveHandler(report);
      }));
      actions.appendChild(createActionButton("Selesaikan", "#15803d", "#dcfce7", "#bbf7d0", function() {
        ugcAdminResolveHandler(report, "resolved", "Ditandai selesai oleh admin.");
      }));
      actions.appendChild(createActionButton("Abaikan", "#475569", "#f1f5f9", "#e2e8f0", function() {
        ugcAdminResolveHandler(report, "dismissed", "Laporan diabaikan oleh admin.");
      }));
    } else {
      actions.appendChild(buildAdminCell("adm-cell-sub", report.resolutionNote || "Tidak ada catatan"));
    }
    tdActions.appendChild(actions);

    tr.appendChild(tdDate);
    tr.appendChild(tdReporter);
    tr.appendChild(tdType);
    tr.appendChild(tdContent);
    tr.appendChild(tdStatus);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });
  container.appendChild(table.wrap);
}

/* ===== Init ===== */

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", function() { ugcRenderBlockedUsersPanel(); });
} else {
  ugcRenderBlockedUsersPanel();
}
