/* BabKita Main Admin Dashboard: overview stats, novel management, users, donations (read-only). */

function onViewShown(v) {
  if (typeof v === "string" && v.indexOf("admin") === 0 && typeof renderAdminChrome === "function") {
    renderAdminChrome(v);
  }
  if (v === "admin") loadDashboardStats();
  else if (v === "adminNovels") renderAdminNovels();
  else if (v === "adminKategori") renderAdminCategories();
  else if (v === "adminNews") loadAdminNews();
  else if (v === "adminPages") loadAdminPages();
  else if (v === "adminUsers") renderAdminUsers();
  else if (v === "adminReports") {
    if (typeof loadAdminReports === "function") loadAdminReports();
  }
  else if (v === "adminDonations") loadAdminDonations();
  else if (v === "adminStore") {
    if (typeof loadAdminStoreProducts === "function") loadAdminStoreProducts();
    if (typeof loadAdminStoreShippingSetting === "function") loadAdminStoreShippingSetting();
    if (typeof loadAdminStoreOrders === "function") loadAdminStoreOrders();
  }
  else if (v === "adminEbook") {
    if (typeof loadAdminEbooks === "function") loadAdminEbooks();
  }
}

function onBooksUpdated() {
  var novelsView = document.getElementById("adminNovelsView");
  if (novelsView && !novelsView.classList.contains("hidden")) renderAdminNovels();
  var usersView = document.getElementById("adminUsersView");
  if (usersView && !usersView.classList.contains("hidden")) renderAdminUsers();
  var dashView = document.getElementById("adminView");
  if (dashView && !dashView.classList.contains("hidden")) updateBookCountStat();
}

function onCategoriesUpdated() {
  var catView = document.getElementById("adminKategoriView");
  if (catView && !catView.classList.contains("hidden")) renderAdminCategories();
  var novelsView = document.getElementById("adminNovelsView");
  if (novelsView && !novelsView.classList.contains("hidden")) {
    populateAdminNovelCategoryFilter();
    renderAdminNovels();
  }
}

/* ===== A. Dashboard overview ===== */

function updateBookCountStat() {
  var el = document.getElementById("adminTotalBooks");
  if (!el) return;
  if (!booksLoaded) {
    el.textContent = "Memuat...";
    return;
  }
  el.textContent = String(books.length);
}

function loadDashboardStats() {
  updateBookCountStat();

  // Users still have no reliable data source. Keep that stat honest.
  var usersEl = document.getElementById("adminTotalUsers");
  if (usersEl) usersEl.textContent = "Belum tersedia";

  // Ebook stat is the number of active digital books in storeProducts (shown in E-Perpus).
  var ebooksEl = document.getElementById("adminTotalEbooks");
  if (ebooksEl) {
    ebooksEl.textContent = "Memuat...";
    ebooksEl.removeAttribute("title");
    try {
      db.collection("storeProducts").get()
        .then(function(snapshot) {
          var activeEbooks = 0;
          snapshot.forEach(function(doc) {
            var data = doc.data() || {};
            if (data.type === "digital" && data.status === "active") activeEbooks++;
          });
          ebooksEl.textContent = String(activeEbooks);
        })
        .catch(function(err) {
          ebooksEl.textContent = "Tidak tersedia";
          ebooksEl.title = firestoreErrorMessage(err);
        });
    } catch (err) {
      ebooksEl.textContent = "Tidak tersedia";
      ebooksEl.title = firestoreErrorMessage(err);
    }
  }

  var donationEl = document.getElementById("adminTotalDonation");
  if (!donationEl) return;
  donationEl.textContent = "Memuat...";
  donationEl.removeAttribute("title");

  try {
    db.collection("donationTransactions").where("status", "==", "approved").get()
      .then(function(snapshot) {
        var total = 0;
        snapshot.forEach(function(doc) {
          total += Number((doc.data() || {}).amount) || 0;
        });
        donationEl.textContent = rupiahValue(total);
      })
      .catch(function(err) {
        donationEl.textContent = "Tidak tersedia";
        donationEl.title = firestoreErrorMessage(err);
      });
  } catch (err) {
    donationEl.textContent = "Tidak tersedia";
    donationEl.title = firestoreErrorMessage(err);
  }
}

/* ===== B. Novel and chapter management ===== */

var adminNovelSearchTerm = "";
var adminNovelCategoryValue = "Semua";

function populateAdminNovelCategoryFilter() {
  var select = document.getElementById("adminNovelCategoryFilter");
  if (!select) return;

  select.innerHTML = "";

  var allOpt = document.createElement("option");
  allOpt.value = "Semua";
  allOpt.textContent = "Semua Kategori";
  select.appendChild(allOpt);

  getCategoryNames(true).forEach(function(name) {
    var opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    select.appendChild(opt);
  });

  var desired = adminNovelCategoryValue || "Semua";
  var exists = Array.prototype.some.call(select.options, function(o) { return o.value === desired; });
  select.value = exists ? desired : "Semua";
  adminNovelCategoryValue = select.value;
}

function openAdminNovelsByCategory(name) {
  adminNovelCategoryValue = name || "Semua";
  adminNovelSearchTerm = "";
  var search = document.getElementById("adminNovelSearch");
  if (search) search.value = "";
  showView("adminNovels");
}

function onAdminNovelSearch() {
  var input = document.getElementById("adminNovelSearch");
  adminNovelSearchTerm = input ? input.value.trim().toLowerCase() : "";
  renderAdminNovels();
}

function onAdminNovelFilterChange() {
  var select = document.getElementById("adminNovelCategoryFilter");
  adminNovelCategoryValue = select ? select.value : "Semua";
  renderAdminNovels();
}

function renderAdminNovels() {
  var container = document.getElementById("adminNovelList");
  var countEl = document.getElementById("adminNovelCount");
  if (!container) return;

  populateAdminNovelCategoryFilter();

  if (!booksLoaded) {
    container.textContent = "Memuat daftar novel...";
    if (countEl) countEl.textContent = "";
    return;
  }

  var filterCat = adminNovelCategoryValue.toLowerCase();
  var list = books.filter(function(b) {
    var matchCat = adminNovelCategoryValue === "Semua" ||
      String(b.category || "").trim().toLowerCase() === filterCat;
    var haystack = (String(b.title || "") + " " + String(b.author || "") + " " + String(b.category || "")).toLowerCase();
    var matchSearch = !adminNovelSearchTerm || haystack.indexOf(adminNovelSearchTerm) !== -1;
    return matchCat && matchSearch;
  });

  if (countEl) {
    countEl.textContent = "Menampilkan " + list.length + " dari " + books.length + " novel";
  }

  container.innerHTML = "";

  var table = buildAdminTable(["Novel", "Kategori", "Bab", "Baca", "Sub", "Komentar", "Aksi"]);

  if (!list.length) {
    appendEmptyTableRow(table.tbody, 7, books.length
      ? "Tidak ada novel yang cocok dengan pencarian atau filter."
      : "Belum ada novel di koleksi books.");
    container.appendChild(table.wrap);
    return;
  }

  list.forEach(function(book) {
    var chapters = getBookChapters(book);
    var comments = book.comments || [];
    var tr = document.createElement("tr");

    var tdBook = document.createElement("td");
    tdBook.appendChild(buildAdminCell("adm-cell-title", book.title || "(Tanpa judul)"));
    tdBook.appendChild(buildAdminCell("adm-cell-sub", "oleh " + (book.author || "(Tanpa penulis)")));

    var tdCat = document.createElement("td");
    tdCat.textContent = book.category || "-";

    var tdChaps = document.createElement("td");
    tdChaps.textContent = String(chapters.length);

    var tdViews = document.createElement("td");
    tdViews.textContent = String(Number(book.views) || 0);

    var tdSubs = document.createElement("td");
    tdSubs.textContent = String(Number(book.subs) || 0);

    var tdComms = document.createElement("td");
    tdComms.textContent = String(comments.length);

    var tdActions = document.createElement("td");
    var actions = document.createElement("div");
    actions.className = "adm-actions";
    actions.appendChild(createActionButton("Detail", "#1e293b", "#f1f5f9", "#cbd5e1", function() {
      adminViewBook(book.docId);
    }));
    actions.appendChild(createActionButton("Edit", "#b45309", "#fffbeb", "#fde68a", function() {
      adminEditBook(book.docId);
    }));
    actions.appendChild(createActionButton("Hapus", "#b91c1c", "#fee2e2", "#fecaca", function() {
      adminDeleteBook(book.docId);
    }));
    tdActions.appendChild(actions);

    tr.appendChild(tdBook);
    tr.appendChild(tdCat);
    tr.appendChild(tdChaps);
    tr.appendChild(tdViews);
    tr.appendChild(tdSubs);
    tr.appendChild(tdComms);
    tr.appendChild(tdActions);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

function adminViewBook(docId) {
  openDetail(docId, { skipViewCount: true });
}

function adminEditBook(docId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }
  var book = books.find(function(b) { return b.docId === docId; });
  if (!book) return;
  curBook = book;
  openDetail(docId, { skipViewCount: true });
  startEditBook();
}

function adminDeleteBook(docId) {
  if (!isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }
  var book = books.find(function(b) { return b.docId === docId; });
  if (!book) return;

  var chapters = getBookChapters(book);
  var comments = book.comments || [];
  var message =
    'Novel "' + (book.title || "(Tanpa judul)") + '" oleh ' + (book.author || "(Tanpa penulis)") +
    ' akan dihapus permanen.\n\n' +
    "Dampak yang ikut terhapus: " + chapters.length + " bab, " + comments.length +
    " komentar, " + (Number(book.views) || 0) + " data pembaca, dan " +
    (Number(book.subs) || 0) + " subscribe.\n\n" +
    "Tindakan ini tidak dapat dibatalkan dari aplikasi.";

  askConfirm({
    title: "Hapus Novel Permanen",
    message: message,
    confirmLabel: "Ya, hapus permanen",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    db.collection("books").doc(docId).delete().then(function() {
      if (curBook && curBook.docId === docId) curBook = null;
      alert("Novel berhasil dihapus.");
      showView("adminNovels");
    }).catch(function(err) {
      alert("Gagal menghapus novel: " + firestoreErrorMessage(err));
    });
  });
}

/* ===== F. Users and authors (read-only, derived from novels) ===== */

function renderAdminUsers() {
  var container = document.getElementById("adminUsersList");
  if (!container) return;

  if (!booksLoaded) {
    container.textContent = "Memuat data penulis...";
    return;
  }

  var map = {};
  books.forEach(function(b) {
    var key = b.authorUid || b.authorEmail || ("name:" + (b.author || "tanpa-nama"));
    if (!map[key]) {
      map[key] = {
        name: b.author || "(Tanpa nama)",
        email: b.authorEmail || "",
        uid: b.authorUid || "",
        novels: 0,
        views: 0,
        subs: 0
      };
    }
    var entry = map[key];
    entry.novels += 1;
    entry.views += Number(b.views) || 0;
    entry.subs += Number(b.subs) || 0;
  });

  var list = Object.keys(map).map(function(k) { return map[k]; }).sort(function(a, b) {
    return b.novels - a.novels;
  });

  container.innerHTML = "";

  var table = buildAdminTable(["#", "Nama / Penulis", "Email", "UID", "Novel", "Total Baca", "Total Sub"]);

  if (!list.length) {
    appendEmptyTableRow(table.tbody, 7, "Belum ada data penulis karena belum ada novel.");
    container.appendChild(table.wrap);
    return;
  }

  list.forEach(function(user, index) {
    var tr = document.createElement("tr");

    var tdNo = document.createElement("td");
    tdNo.textContent = String(index + 1);

    var tdName = document.createElement("td");
    var nameEl = document.createElement("div");
    nameEl.className = "adm-cell-title";
    nameEl.textContent = user.name;
    if (user.uid && isMainAdmin({ uid: user.uid })) {
      var badge = document.createElement("span");
      badge.className = "adm-badge-soon";
      badge.style.background = "#fef3c7";
      badge.style.color = "#92400e";
      badge.style.borderColor = "#fde68a";
      badge.textContent = "Main Admin";
      nameEl.appendChild(badge);
    }
    tdName.appendChild(nameEl);

    var tdEmail = document.createElement("td");
    tdEmail.textContent = user.email || "-";

    var tdUid = document.createElement("td");
    tdUid.textContent = shortenUid(user.uid);

    var tdNovels = document.createElement("td");
    tdNovels.textContent = String(user.novels);

    var tdViews = document.createElement("td");
    tdViews.textContent = String(user.views);

    var tdSubs = document.createElement("td");
    tdSubs.textContent = String(user.subs);

    tr.appendChild(tdNo);
    tr.appendChild(tdName);
    tr.appendChild(tdEmail);
    tr.appendChild(tdUid);
    tr.appendChild(tdNovels);
    tr.appendChild(tdViews);
    tr.appendChild(tdSubs);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}

/* ===== G. Donations and revenue (read-only) ===== */

var adminDonationRows = [];
var adminDonationLoaded = false;

function adminDonationStatusLabel(status) {
  if (status === "approved") return "Disetujui";
  if (status === "pending") return "Menunggu verifikasi";
  if (status === "rejected") return "Ditolak";
  return "Status tidak diketahui";
}

function onAdminDonationStatusChange() {
  renderAdminDonations();
}

function loadAdminDonations() {
  var container = document.getElementById("adminDonationList");
  var summary = document.getElementById("adminDonationSummary");
  if (!container) return;

  adminDonationLoaded = false;
  container.textContent = "Memuat transaksi donasi...";
  if (summary) summary.innerHTML = "";

  db.collection("donationTransactions").get().then(function(snapshot) {
    adminDonationRows = snapshot.docs.map(function(doc) {
      var data = doc.data() || {};
      data.docId = doc.id;
      return data;
    });
    adminDonationRows.sort(function(a, b) {
      return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
    });
    adminDonationLoaded = true;
    renderAdminDonations();
  }).catch(function(err) {
    var errMsg = firestoreErrorMessage(err);
    container.textContent =
      "Data donasi tidak dapat dimuat: " + errMsg +
      " Pastikan aturan Firestore mengizinkan Main Admin membaca koleksi donationTransactions.";
  });
}

function renderAdminDonations() {
  var container = document.getElementById("adminDonationList");
  var summary = document.getElementById("adminDonationSummary");
  var filterSelect = document.getElementById("adminDonationStatusFilter");
  if (!container) return;
  if (!adminDonationLoaded) return;

  var filter = filterSelect ? filterSelect.value : "semua";

  var approvedTotal = 0;
  adminDonationRows.forEach(function(row) {
    if (row.status === "approved") approvedTotal += Number(row.amount) || 0;
  });

  if (summary) {
    summary.innerHTML = "";
    var cards = [
      { label: "Total donasi disetujui", value: rupiahValue(approvedTotal), color: "#92400e" },
      { label: "Hak penulis (70%)", value: rupiahValue(Math.round(approvedTotal * 0.7)), color: "#15803d" },
      { label: "Bagian BabKita (30%)", value: rupiahValue(approvedTotal - Math.round(approvedTotal * 0.7)), color: "#1d4ed8" }
    ];
    cards.forEach(function(card) {
      var box = document.createElement("div");
      box.className = "adm-info-card";
      var label = document.createElement("div");
      label.className = "adm-info-label";
      label.textContent = card.label;
      var value = document.createElement("div");
      value.className = "adm-info-value";
      value.style.color = card.color;
      value.textContent = card.value;
      box.appendChild(label);
      box.appendChild(value);
      summary.appendChild(box);
    });
  }

  var list = adminDonationRows.filter(function(row) {
    return filter === "semua" || row.status === filter;
  });

  container.innerHTML = "";

  var table = buildAdminTable(["Novel", "Nominal", "Status", "Penulis UID", "Tanggal"]);

  if (!list.length) {
    appendEmptyTableRow(table.tbody, 5, adminDonationRows.length
      ? "Tidak ada transaksi dengan status tersebut."
      : "Belum ada transaksi donasi di koleksi donationTransactions.");
    container.appendChild(table.wrap);
    return;
  }

  list.forEach(function(row) {
    var status = row.status || "";
    var tr = document.createElement("tr");

    var tdTitle = document.createElement("td");
    tdTitle.appendChild(buildAdminCell("adm-cell-title", row.bookTitle || "Donasi novel"));

    var tdAmount = document.createElement("td");
    var amountStrong = document.createElement("strong");
    amountStrong.textContent = rupiahValue(row.amount);
    tdAmount.appendChild(amountStrong);

    var tdStatus = document.createElement("td");
    var statusColors = status === "approved"
      ? ["#15803d", "#dcfce7"]
      : status === "pending"
        ? ["#b45309", "#fef3c7"]
        : status === "rejected"
          ? ["#b91c1c", "#fee2e2"]
          : ["#475569", "#f1f5f9"];
    tdStatus.appendChild(buildAdminStatusPill(
      adminDonationStatusLabel(status), statusColors[0], statusColors[1]
    ));

    var tdUid = document.createElement("td");
    tdUid.textContent = shortenUid(row.authorUid);

    var tdDate = document.createElement("td");
    tdDate.textContent = row.createdAt ? formatDateTime(row.createdAt) : "-";

    tr.appendChild(tdTitle);
    tr.appendChild(tdAmount);
    tr.appendChild(tdStatus);
    tr.appendChild(tdUid);
    tr.appendChild(tdDate);
    table.tbody.appendChild(tr);
  });

  container.appendChild(table.wrap);
}
