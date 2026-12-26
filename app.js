var firebaseConfig = {
  apiKey: "AIzaSyBi8mrD3OLZ3CM3Xgc6LMSbVs2WWKA6HXg",
  authDomain: "babkita-app.firebaseapp.com",
  projectId: "babkita-app",
  storageBucket: "babkita-app.firebasestorage.app",
  messagingSenderId: "2848511454",
  appId: "1:2848511454:web:4bfb968f795608b29db94f"
};
firebase.initializeApp(firebaseConfig);
var db = firebase.firestore();
var auth = firebase.auth();

var selCat = "Semua", curBook = null, curChapIdx = 0, fSize = 17, currentUser = null, books = [];
var booksLoaded = false;
var autoOpenedFromUrl = false;
var bkNavRestoring = false;
var bkAuthLoginInProgress = false;
var bkAuthRedirectStarted = false;
auth.onAuthStateChanged(function(user) {
  currentUser = user;

  // MENU ADMIN HANYA UNTUK ADMIN UTAMA
  var adminNavBtn = document.getElementById("adminNavBtn");

  if (adminNavBtn) {
    adminNavBtn.style.display = isMainAdmin(user) ? "" : "none";
  }

  updateAuthUI();
});
function updateAuthUI() {
  var btn = document.getElementById("authBtn");
  var loggedOutBox = document.getElementById("loggedOutBox");
  var loggedInBox = document.getElementById("loggedInBox");
  var modalTitle = document.getElementById("authModalTitle");
  var emailInfo = document.getElementById("userEmailInfo");

  if (currentUser) {
    var displayName = userDisplayName(currentUser);
    if (btn) btn.textContent = "Halo, " + displayName;
    if (modalTitle) modalTitle.textContent = "Akun Penulis";
    if (emailInfo) {
      emailInfo.innerHTML = "";
      emailInfo.appendChild(document.createTextNode("Masuk sebagai "));
      var nameStrong = document.createElement("strong");
      nameStrong.textContent = displayName;
      emailInfo.appendChild(nameStrong);
      emailInfo.appendChild(document.createElement("br"));
      var emailSpan = document.createElement("span");
      emailSpan.style.fontSize = "12px";
      emailSpan.textContent = currentUser.email || "";
      emailInfo.appendChild(emailSpan);
    }
    if (loggedOutBox) loggedOutBox.classList.add("hidden");
    if (loggedInBox) loggedInBox.classList.remove("hidden");
  } else {
    if (btn) btn.textContent = "Daftar / Masuk";
    if (modalTitle) modalTitle.textContent = "Masuk ke BabKita";
    if (loggedOutBox) loggedOutBox.classList.remove("hidden");
    if (loggedInBox) loggedInBox.classList.add("hidden");
  }

  // Refresh tombol aksi jika sedang membuka halaman detail novel
  if (curBook) {
    syncBookActionButtons();
    renderChapterList();
  }
  renderSayaProfile();
  if (typeof refreshEbookAccess === "function") refreshEbookAccess(true);
  if (typeof refreshAdminIdentity === "function") refreshAdminIdentity();
  if (typeof onAuthUserChanged === "function") onAuthUserChanged(currentUser);
  if (typeof refreshCommunityAuthUI === "function") refreshCommunityAuthUI();
  if (typeof ugcRefreshForAuth === "function") ugcRefreshForAuth();
}

function syncBookActionButtons() {
  var allowed = canManageBook(curBook, currentUser);
  var editBtn = document.getElementById("editBookBtn");
  var addChapterBtn = document.getElementById("addChapterBtn");
  if (editBtn) editBtn.classList.toggle("hidden", !allowed);
  if (addChapterBtn) addChapterBtn.classList.toggle("hidden", !allowed);
}
// MENAMPILKAN PROFIL PENGGUNA DI MENU SAYA
function renderSayaProfile() {
  var nama = document.getElementById("sayaNama");
  var email = document.getElementById("sayaEmail");
  var status = document.getElementById("sayaStatus");
  var avatar = document.getElementById("sayaAvatar");
  var loginBtn = document.getElementById("sayaLoginBtn");

  if (currentUser) {
    var displayName = userDisplayName(currentUser);

    if (nama) nama.textContent = displayName;
    if (email) email.textContent = currentUser.email || "";
    if (status) status.textContent = "✓ Akun sudah terhubung";

    if (loginBtn) loginBtn.classList.add("hidden");

    if (avatar) {
      avatar.innerHTML = "";

      var photoSrc = safeImageSrc(currentUser.photoURL);
      if (photoSrc) {
        var foto = document.createElement("img");
        foto.src = photoSrc;
        foto.alt = "Foto profil";
        foto.style.cssText =
          "width:100%;height:100%;object-fit:cover;border-radius:50%;";
        avatar.appendChild(foto);
      } else {
        avatar.textContent = displayName.charAt(0).toUpperCase();
      }
    }
  } else {
    if (nama) nama.textContent = "Pengunjung BabKita";
    if (email) email.textContent =
      "Silakan masuk untuk menggunakan akun Anda.";
    if (status) status.textContent = "Belum login";
    if (avatar) avatar.textContent = "👤";
    if (loginBtn) loginBtn.classList.remove("hidden");
  }
}

function authPopupRedirectFallbackCodes(code) {
  return code === "auth/popup-blocked"
    || code === "auth/operation-not-supported-in-this-environment"
    || code === "auth/web-storage-unsupported"
    || code === "auth/unsupported-persistence-type";
}

function handleLoginRedirectResult(result) {
  if (!result || !result.user) return;
  closeModal("authModal");
  var nama = result.user.displayName || result.user.email;
  alert("Selamat datang, " + nama + "!");
}

function processAuthRedirectResult(result, error) {
  try {
    if (typeof accountDeletionHandleRedirectResult === "function"
        && accountDeletionHandleRedirectResult(result, error)) {
      return;
    }
  } catch (e) {
    console.error("Gagal memproses hasil verifikasi hapus akun:", e);
  }
  if (error) {
    console.warn("Gagal memproses hasil login redirect:", error);
    return;
  }
  handleLoginRedirectResult(result);
}

function startAuthRedirectResultHandling() {
  if (bkAuthRedirectStarted) return;
  bkAuthRedirectStarted = true;
  if (!auth || typeof auth.getRedirectResult !== "function") return;
  auth.getRedirectResult().then(function(result) {
    processAuthRedirectResult(result, null);
  }).catch(function(err) {
    processAuthRedirectResult(null, err);
  });
}

function loginWithGoogle() {
  if (bkAuthLoginInProgress) return;
  bkAuthLoginInProgress = true;
  var provider = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(provider)
    .then(function(result) {
      bkAuthLoginInProgress = false;
      handleLoginRedirectResult(result);
    })
    .catch(function(err) {
      var code = err && err.code ? err.code : "";
      if (authPopupRedirectFallbackCodes(code)) {
        return auth.signInWithRedirect(provider).then(function() {
          bkAuthLoginInProgress = false;
        }).catch(function(redirectErr) {
          bkAuthLoginInProgress = false;
          alert("Gagal masuk dengan Google: " + (redirectErr && redirectErr.message ? redirectErr.message : "Terjadi kesalahan."));
        });
      }
      bkAuthLoginInProgress = false;
      alert("Gagal masuk dengan Google: " + (err && err.message ? err.message : "Terjadi kesalahan."));
    });
}

function logoutGoogle() {
  auth.signOut().then(function() {
    closeModal("authModal");
    alert("Anda telah keluar dari akun.");
  });
}

function getBookChapters(b) {
  if (b.chapterList && b.chapterList.length) return b.chapterList;
  return [{ title: "Bab 1", content: b.content || "<p>Belum ada isi cerita.</p>" }];
}
function startApp() {
  updateAuthUI();
  renderCategories();
  startCategoriesListener();
  startNewsListener();
  if (typeof startStoreListener === "function") startStoreListener();
  document.getElementById("statusMsg").textContent = "Menghubungkan ke server BabKita...";
  db.collection("books").orderBy("createdAt", "desc").onSnapshot(function(snap) {
    books = [];
    snap.forEach(function(doc) {
      var d = doc.data();
      d.docId = doc.id;
      if (!d.comments) d.comments = [];
      books.push(d);
    });
    booksLoaded = true;
    var shelfCount = books.filter(function(b) { return !isNewsCategoryName(b.category); }).length;
    document.getElementById("statusMsg").textContent = shelfCount ? ("Menampilkan " + shelfCount + " buku") : "Belum ada buku. Klik + Menulis untuk mulai menerbitkan!";
    drawBooks();
    if (typeof renderPublicNews === "function" && typeof publicNewsLoaded !== "undefined" && publicNewsLoaded) {
      renderPublicNews();
    }
    if (!autoOpenedFromUrl && books.length > 0) {
      var params = new URLSearchParams(window.location.search);
      var idDariUrl = params.get("id");
      if (idDariUrl) {
        autoOpenedFromUrl = true;
        openDetail(idDariUrl);
      }
    }

    if (curBook) {
      var updated = books.find(function(b) { return b.docId === curBook.docId; });
      if (updated) { curBook = updated; renderChapterList(); }
    }
    if (typeof onBooksUpdated === "function") onBooksUpdated();
    if (typeof refreshCommunityAuthorBadges === "function") refreshCommunityAuthorBadges();
  }, function(err) {
    document.getElementById("statusMsg").textContent = "Error database: " + err.message;
  });
}

function pickCat(c) {
  selCat = c;
  if (typeof showView === "function") showView("home");
  var titleEl = document.getElementById("shelfTitle");
  if (titleEl) {
    titleEl.innerHTML = "";
    titleEl.appendChild(document.createTextNode(c === "Semua" ? "Buku Terbaru" : c + " "));
    if (c !== "Semua") {
      var backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.textContent = "← Semua Kategori";
      backBtn.style.cssText = "margin-left:auto;font-size:11px;padding:4px 10px;border-radius:99px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;";
      backBtn.addEventListener("click", function() { pickCat("Semua"); });
      titleEl.appendChild(backBtn);
    }
  }
  renderCategories();
  drawBooks();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function buildBookCard(b) {
  var totalBab = b.chapterList ? b.chapterList.length : (b.chapters || 1);

  var card = document.createElement("div");
  card.className = "card";
  card.addEventListener("click", function() { openDetail(b.docId); });

  var coverWrap = document.createElement("div");
  coverWrap.className = "card-cover";
  coverWrap.style.cssText = "background:linear-gradient(160deg,#1e293b,#0f172a);position:relative;";

  function buildBookCoverFallback() {
    var fallback = document.createElement("div");
    fallback.style.cssText = "position:absolute;inset:0;padding:10px;display:flex;flex-direction:column;justify-content:space-between;color:#fff;";
    var fbTitle = document.createElement("div");
    fbTitle.style.cssText = "margin-top:22px;font-size:12px;font-weight:bold;";
    fbTitle.textContent = b.title || "";
    var fbAuthor = document.createElement("div");
    fbAuthor.style.cssText = "font-size:10px;color:#fcd34d;";
    fbAuthor.textContent = b.author || "";
    fallback.appendChild(fbTitle);
    fallback.appendChild(fbAuthor);
    return fallback;
  }
  var coverSrc = safeImageSrc(b.cover);
  if (coverSrc) {
    var img = document.createElement("img");
    img.alt = "Cover " + (b.title || "");
    img.style.cssText = "width:100%;height:100%;object-fit:cover;";
    img.addEventListener("error", function() {
      if (img.parentNode === coverWrap) coverWrap.removeChild(img);
      if (!coverWrap.querySelector(".book-cover-fallback")) {
        var fb = buildBookCoverFallback();
        fb.className = "book-cover-fallback";
        if (badge && badge.parentNode === coverWrap) coverWrap.insertBefore(fb, badge);
        else coverWrap.appendChild(fb);
      }
    });
    img.src = coverSrc;
    coverWrap.appendChild(img);
  } else {
    var fallback = buildBookCoverFallback();
    fallback.className = "book-cover-fallback";
    coverWrap.appendChild(fallback);
  }

  var badge = document.createElement("span");
  badge.className = "badge-cat";
  badge.textContent = b.category || "";
  coverWrap.appendChild(badge);

  var body = document.createElement("div");
  body.className = "card-body";

  var titleBox = document.createElement("div");
  var titleEl = document.createElement("div");
  titleEl.className = "card-title";
  titleEl.textContent = b.title || "";
  var authorEl = document.createElement("div");
  authorEl.className = "card-author";
  authorEl.textContent = b.author || "";
  titleBox.appendChild(titleEl);
  titleBox.appendChild(authorEl);

  var stats = document.createElement("div");
  stats.className = "card-stats";
  [
    ["Baca ", Number(b.views) || 0],
    ["Bab ", totalBab],
    ["Sub ", Number(b.subs) || 0],
    ["Kom ", b.comments ? b.comments.length : 0]
  ].forEach(function(pair) {
    var span = document.createElement("span");
    span.textContent = pair[0] + pair[1];
    stats.appendChild(span);
  });

  body.appendChild(titleBox);
  body.appendChild(stats);
  card.appendChild(coverWrap);
  card.appendChild(body);
  return card;
}

function drawBooks() {
  var searchEl = document.getElementById("searchInput");
  var q = searchEl ? searchEl.value.toLowerCase() : "";
  var gridEl = document.getElementById("booksGrid");
  if (!gridEl) return;
  var categoryNames = getCategoryNames();
  var shelfBooks = books.filter(function(b) {
    if (isNewsCategoryName(b.category)) return false;
    if (typeof ugcIsBlocked === "function" && ugcIsBlocked(b.authorUid)) return false;
    return true;
  });

  var list = shelfBooks.filter(function(b) {
    return (selCat === "Semua" || (b.category || "").toLowerCase() === selCat.toLowerCase()) &&
           ((b.title || "").toLowerCase().indexOf(q) !== -1 || (b.author || "").toLowerCase().indexOf(q) !== -1);
  });

  gridEl.innerHTML = "";
  if (selCat !== "Semua" && !list.length) {
    var emptyMsg = document.createElement("p");
    emptyMsg.style.cssText = "font-size:13px;color:#64748b;padding:16px 0;";
    emptyMsg.appendChild(document.createTextNode("Belum ada tulisan di kategori "));
    var strong = document.createElement("strong");
    strong.textContent = selCat;
    emptyMsg.appendChild(strong);
    emptyMsg.appendChild(document.createTextNode(". Jadilah yang pertama menulis!"));
    gridEl.appendChild(emptyMsg);
  } else {
    list.forEach(function(b) { gridEl.appendChild(buildBookCard(b)); });
  }

  var catShelvesEl = document.getElementById("categoryShelves");
  if (!catShelvesEl) return;
  catShelvesEl.innerHTML = "";

  if (selCat === "Semua" && !q) {
    categoryNames.forEach(function(kat) {
      var bukuKategori = shelfBooks.filter(function(b) {
        return (b.category || "").toLowerCase() === kat.toLowerCase();
      });

      var sectionTitle = document.createElement("div");
      sectionTitle.className = "section-title";
      sectionTitle.style.cssText = "cursor:pointer;justify-content:space-between;";
      var nameSpan = document.createElement("span");
      nameSpan.textContent = kat;
      var countSpan = document.createElement("span");
      countSpan.style.cssText = "font-size:12px;color:#d97706;font-weight:700;";
      countSpan.textContent = "Lihat Semua (" + bukuKategori.length + ") →";
      sectionTitle.appendChild(nameSpan);
      sectionTitle.appendChild(countSpan);
      sectionTitle.addEventListener("click", function() { pickCat(kat); });
      catShelvesEl.appendChild(sectionTitle);

      var grid = document.createElement("div");
      grid.className = "grid";
      if (bukuKategori.length) {
        bukuKategori.forEach(function(b) { grid.appendChild(buildBookCard(b)); });
      } else {
        var p = document.createElement("p");
        p.style.cssText = "font-size:12px;color:#64748b;padding:8px 0;";
        p.textContent = "Belum ada tulisan di kategori " + kat + ".";
        grid.appendChild(p);
      }
      catShelvesEl.appendChild(grid);
    });
  }
}

function showView(v) {
  // PENGAMAN DASHBOARD ADMIN: semua view bernama admin* khusus Main Admin
  if (typeof v === "string" && v.indexOf("admin") === 0 && !isMainAdmin(currentUser)) {
    alert("Maaf, halaman ini khusus administrator.");
    v = "home";
  }

  var sections = document.querySelectorAll("section[id]");
  Array.prototype.forEach.call(sections, function(el) {
    el.classList.add("hidden");
  });

  const target = document.getElementById(v + "View");
  if (target) {
    target.classList.remove("hidden");
  }
  if (v === "detail" && typeof syncBookActionButtons === "function") syncBookActionButtons();
  if (v === "ebook") {
    if (typeof refreshEbookAccess === "function") refreshEbookAccess(false);
    if (typeof renderMyEbookShelf === "function") renderMyEbookShelf();
  }

  // Detail, Reader, Berita, dan Halaman tetap menandai Beranda di navigasi bawah
  let activeMenu = v;
  if (["detail", "reader", "news", "newsDetail", "page"].indexOf(v) !== -1) {
    activeMenu = "home";
  } else if (v.indexOf("admin") === 0) {
    activeMenu = "admin";
  }

  document.querySelectorAll("#bottomNav button").forEach(function(btn) {
    btn.classList.toggle("active", btn.dataset.view === activeMenu);
  });

  window.scrollTo(0, 0);

  if (typeof onViewShown === "function") onViewShown(v);
  if (typeof onCommunityViewShown === "function") onCommunityViewShown(v);
  if (typeof onReadingViewShown === "function") onReadingViewShown(v);
  bkRecordViewHistory(v);
}

function bkCanUseHistory() {
  return typeof window !== "undefined" && window.history
    && typeof window.history.pushState === "function"
    && typeof window.history.replaceState === "function";
}

function bkHistoryStateForView(view) {
  var state = { bkView: view };
  if ((view === "detail" || view === "reader") && typeof curBook !== "undefined" && curBook && curBook.docId) {
    state.bkBookId = curBook.docId;
    if (view === "reader") state.bkChapter = curChapIdx;
  }
  return state;
}

function bkSameHistoryState(a, b) {
  if (!a || !b) return false;
  return a.bkView === b.bkView
    && (a.bkBookId || "") === (b.bkBookId || "")
    && (a.bkChapter == null ? -1 : a.bkChapter) === (b.bkChapter == null ? -1 : b.bkChapter);
}

function bkRecordViewHistory(view) {
  if (!bkCanUseHistory() || bkNavRestoring) return;
  var state = bkHistoryStateForView(view);
  try {
    if (bkSameHistoryState(window.history.state, state)) {
      window.history.replaceState(state, "");
    } else {
      window.history.pushState(state, "");
    }
  } catch (e) {
    console.warn("Riwayat navigasi tidak dapat diperbarui:", e);
  }
}

function bkHandlePopState(ev) {
  var state = (ev && ev.state) || { bkView: "home" };
  var view = state.bkView || "home";
  bkNavRestoring = true;
  try {
    if (view === "detail" || view === "reader") {
      var bookId = state.bkBookId || "";
      var book = bookId && typeof books !== "undefined"
        ? books.find(function(b) { return b.docId === bookId; })
        : null;
      if (!book) {
        showView("home");
      } else {
        openDetail(bookId, { skipViewCount: true });
        if (view === "reader") openReader(Number(state.bkChapter) || 0);
      }
    } else {
      showView(view);
    }
  } finally {
    bkNavRestoring = false;
  }
}

function bkInitHistory() {
  if (!bkCanUseHistory()) return;
  window.addEventListener("popstate", bkHandlePopState);
  try {
    if (!window.history.state || !window.history.state.bkView) {
      window.history.replaceState({ bkView: "home" }, "");
    }
  } catch (e) {
    console.warn("Riwayat navigasi awal tidak dapat disiapkan:", e);
  }
}
function renderChapterList() {
  var listEl = document.getElementById("chapterList");
  if (!listEl || !curBook) return;
  var chaps = getBookChapters(curBook);
  document.getElementById("dChaps").textContent = chaps.length;

  // Tombol Edit Bab hanya untuk pemilik sah novel atau Main Admin
  var isOwner = canManageBook(curBook, currentUser);

  listEl.innerHTML = "";
  chaps.forEach(function(ch, idx) {
    var row = document.createElement("div");
    row.style.cssText = "display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;cursor:pointer;";
    row.addEventListener("click", function() { openReader(idx); });

    var titleSpan = document.createElement("span");
    titleSpan.style.cssText = "font-size:13px;font-weight:700;color:#1e293b;";
    titleSpan.textContent = (idx + 1) + ". " + (ch.title || ("Bab " + (idx + 1)));

    var right = document.createElement("div");
    right.style.cssText = "display:flex;align-items:center;";

    if (isOwner) {
      var editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.textContent = "Edit";
      editBtn.style.cssText = "font-size:11px;font-weight:700;padding:4px 10px;border-radius:6px;border:1px solid #d97706;background:#fef3c7;color:#b45309;cursor:pointer;margin-right:8px;";
      editBtn.addEventListener("click", function(ev) {
        ev.stopPropagation();
        openEditChapter(idx);
      });
      right.appendChild(editBtn);
    }

    var readSpan = document.createElement("span");
    readSpan.style.cssText = "font-size:11px;font-weight:700;color:#d97706;";
    readSpan.textContent = "Baca →";
    right.appendChild(readSpan);

    row.appendChild(titleSpan);
    row.appendChild(right);
    listEl.appendChild(row);
  });
}
// NAVIGASI BAWAH BABKITA
function bottomNavigate(v) {
  showView(v);
}
function openDetail(docId, opts) {
  curBook = books.find(function(b) { return b.docId === docId; });
  if (!curBook) return;
  if (typeof ugcIsBlocked === "function" && ugcIsBlocked(curBook.authorUid)) {
    alert("Novel ini berasal dari pengguna yang telah Anda blokir. Buka blokir melalui Saya → Pengaturan untuk melihatnya kembali.");
    showView("home");
    return;
  }
  opts = opts || {};

  syncBookActionButtons();

  if (!opts.skipViewCount && !bkNavRestoring) {
    var newViews = (curBook.views || 0) + 1;
    db.collection("books").doc(docId).update({
      views: firebase.firestore.FieldValue.increment(1)
    }).catch(function(err) {
      console.warn("Gagal memperbarui jumlah pembaca:", firestoreErrorMessage(err));
    });
    curBook.views = newViews;
    document.getElementById("dViews").textContent = newViews;
  } else {
    document.getElementById("dViews").textContent = curBook.views || 0;
  }

  var coverEl = document.getElementById("dCover");
  var coverFallback = document.getElementById("dCoverFallback");
  function showDetailCoverFallback() {
    coverEl.onerror = null;
    coverEl.removeAttribute("src");
    coverEl.style.display = "none";
    if (coverFallback) {
      coverFallback.innerHTML = "";
      var fbTitle = document.createElement("span");
      fbTitle.className = "detail-cover-fallback-title";
      fbTitle.textContent = curBook.title || "BabKita";
      var fbAuthor = document.createElement("span");
      fbAuthor.className = "detail-cover-fallback-author";
      fbAuthor.textContent = curBook.author || "";
      coverFallback.appendChild(fbTitle);
      coverFallback.appendChild(fbAuthor);
      coverFallback.style.display = "flex";
    }
  }
  if (coverFallback) coverFallback.style.display = "none";
  var coverSrc = safeImageSrc(curBook.cover);
  if (coverSrc) {
    coverEl.onerror = showDetailCoverFallback;
    coverEl.src = coverSrc;
    coverEl.style.display = "block";
  } else {
    showDetailCoverFallback();
  }
  document.getElementById("dCat").textContent = curBook.category || "";
  document.getElementById("dTitle").textContent = curBook.title || "";
  document.getElementById("dAuthor").textContent = curBook.author || "";
  document.getElementById("dSubs").textContent = curBook.subs || 0;
  document.getElementById("dComms").textContent = (curBook.comments || []).length;
  document.getElementById("dExcerpt").textContent = curBook.excerpt || "";
  var detailDonationBtn = document.getElementById("detailDonationBtn");
  if (detailDonationBtn) {
    detailDonationBtn.style.display = curBook.donationEnabled === true ? "inline-block" : "none";
  }
  renderNovelShareBar();
  if (typeof ugcRenderNovelSafetyActions === "function") ugcRenderNovelSafetyActions();
  renderChapterList();
  if (!bkNavRestoring && typeof recordBookOpened === "function") recordBookOpened(curBook);
  showView("detail");
}

function novelShareUrl(book) {
  if (!book || !book.docId) return "";
  return babkitaShareBase() + "/?id=" + encodeURIComponent(book.docId);
}

function renderNovelShareBar() {
  var bar = document.getElementById("novelShareBar");
  if (!bar || !curBook || !curBook.docId) return;
  var title = curBook.title || "Cerita di BabKita";
  var text = 'Baca "' + title + '" di BabKita' + (curBook.author ? " karya " + curBook.author : "") + ":";
  renderShareBar(bar, {
    url: novelShareUrl(curBook),
    text: text,
    title: title,
    label: "Bagikan:"
  });
}
function openReader(idx) {
  if (!curBook) return;
  var chaps = getBookChapters(curBook);
  curChapIdx = (typeof idx === "number" && idx >= 0 && idx < chaps.length) ? idx : 0;
  var activeChap = chaps[curChapIdx];
  document.getElementById("rCat").textContent = (curBook.category || "") + " • " + (curBook.title || "");
  document.getElementById("rTitle").textContent = activeChap.title || "";
  document.getElementById("rContent").innerHTML = sanitizeHtml(activeChap.content || "");
var readerDonation = document.getElementById("readerDonation");
if (readerDonation) {
  readerDonation.style.display = curBook.donationEnabled === true ? "block" : "none";
}
  var prevBtn = document.getElementById("prevChapBtn");
  var nextBtn = document.getElementById("nextChapBtn");
  if (prevBtn) prevBtn.style.visibility = curChapIdx > 0 ? "visible" : "hidden";
  if (nextBtn) nextBtn.style.visibility = curChapIdx < chaps.length - 1 ? "visible" : "hidden";
  drawComs();
  if (!bkNavRestoring && typeof recordChapterRead === "function") recordChapterRead(curBook, curChapIdx, activeChap, chaps);
  showView("reader");
}

function changeChap(step) { openReader(curChapIdx + step); }
function resizeFont(d) { fSize = Math.min(24, Math.max(14, fSize + d)); document.getElementById("rContent").style.fontSize = fSize + "px"; }

function openDonation() {
  if (!curBook || curBook.donationEnabled !== true) {
    alert("Novel ini belum mengaktifkan donasi.");
    return;
  }

  document.getElementById("donationBookTitle").textContent =
    curBook.title;

  document.getElementById("donationAuthor").textContent =
    "Penulis: " + curBook.author;

  document.getElementById("donationAmount").value = "";
  document.getElementById("donationSenderName").value = "";
  document.getElementById("donationProof").value = "";

  updateDonationBreakdown();
  showDonationStep("donationStepAmount");

  openModal("donationModal");
}

function selectDonationAmount(amount) {
  document.getElementById("donationAmount").value = amount;
  updateDonationBreakdown();
}

function updateDonationBreakdown() {
  var amount = Number(
    document.getElementById("donationAmount").value
  );

  var breakdown = document.getElementById("donationBreakdown");

  if (!breakdown) return;

  if (!Number.isFinite(amount) || amount <= 0) {
    breakdown.textContent =
      "Pilih nominal donasi untuk melihat pembagiannya.";
    return;
  }

  var authorAmount = Math.round(amount * 0.7);
  var babkitaAmount = amount - authorAmount;

  breakdown.innerHTML =
    "Dari donasi <strong>Rp" +
    amount.toLocaleString("id-ID") +
    "</strong>:<br>" +
    "Penulis menerima <strong>Rp" +
    authorAmount.toLocaleString("id-ID") +
    "</strong><br>" +
    "BabKita menerima <strong>Rp" +
    babkitaAmount.toLocaleString("id-ID") +
    "</strong>";
}


function continueDonation() {
  var amount = Number(
    document.getElementById("donationAmount").value
  );

  if (!Number.isFinite(amount) || amount < 5000) {
    alert("Minimal donasi adalah Rp5.000.");
    return;
  }

  if (!Number.isInteger(amount)) {
    alert("Nominal donasi harus berupa angka bulat.");
    return;
  }

  document.getElementById("donationPaymentAmount").textContent =
    "Rp" + amount.toLocaleString("id-ID");

  showDonationStep("donationStepPayment");
}

function showDonationStep(stepId) {
  var steps = [
    "donationStepAmount",
    "donationStepPayment",
    "donationStepBank"
  ];

  steps.forEach(function(id) {
    var element = document.getElementById(id);
    if (element) {
      element.style.display =
        id === stepId ? "block" : "none";
    }
  });
}

function backToDonationAmount() {
  showDonationStep("donationStepAmount");
}

function showBankTransfer() {
  var amount = Number(
    document.getElementById("donationAmount").value
  );

  if (!Number.isInteger(amount) || amount < 5000) {
    alert("Nominal donasi tidak valid.");
    return;
  }

  document.getElementById("donationBankAmount").textContent =
    "Rp" + amount.toLocaleString("id-ID");

  showDonationStep("donationStepBank");
}

function backToPaymentMethod() {
  showDonationStep("donationStepPayment");
}

function copyDonationAccount() {
  var account = "0006201500368015";

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(account)
      .then(function() {
        alert("Nomor rekening BTN berhasil disalin.");
      })
      .catch(function() {
        alert("Salin nomor rekening secara manual: " + account);
      });
  } else {
    alert("Salin nomor rekening: " + account);
  }
}

async function submitBankDonation() {
  var sender = document.getElementById("donationSenderName").value.trim();
  var proof = document.getElementById("donationProof").files[0];
  var amount = Number(
    document.getElementById("donationAmount").value
  );

  if (!sender) {
    alert("Silakan isi nama pengirim transfer.");
    return;
  }

  if (!proof) {
    alert("Silakan unggah bukti transfer.");
    return;
  }

  var allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowedTypes.includes(proof.type)) {
    alert("Bukti transfer harus berupa JPG, PNG, atau WebP.");
    return;
  }

  if (proof.size > 2 * 1024 * 1024) {
    alert("Ukuran bukti transfer maksimal 2 MB.");
    return;
  }

  if (!Number.isInteger(amount) || amount < 5000) {
    alert("Nominal donasi tidak valid.");
    return;
  }

  var user = auth.currentUser;

  if (!user) {
    alert("Silakan login terlebih dahulu.");
    return;
  }

  try {
    var idToken = await user.getIdToken();

    var base64 = await new Promise(function(resolve, reject) {
      var reader = new FileReader();

      reader.onload = function() {
        resolve(String(reader.result).split(",")[1]);
      };

      reader.onerror = function() {
        reject(new Error("Gagal membaca bukti transfer."));
      };

      reader.readAsDataURL(proof);
    });

    var response = await fetch(
      "https://babkita-share.kanalsatu2009.workers.dev/donation-upload",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + idToken
        },
        body: JSON.stringify({
          fileName: proof.name,
          mimeType: proof.type,
          base64: base64,
          sender: sender,
          amount: amount
        })
      }
    );

    var result = await response.json();

   if (!response.ok || !result.success) {
  throw new Error(
    result.message +
    "\nStatus: " + (result.firebaseStatus || response.status) +
    "\nDetail: " + (result.firebaseError || "Tidak tersedia")
  );
} 

    alert(
      "Bukti transfer berhasil disimpan di Google Drive.\n\n" +
      "Terima kasih telah mendukung penulis BabKita."
    );

  } catch (error) {
    console.error("Upload donasi:", error);
    alert(
      "Bukti transfer belum berhasil dikirim.\n\n" +
      (error.message || "Silakan coba kembali.")
    );
  }
}


function toggleSub() {
  if (!currentUser) {
    alert("Silakan login dengan Google terlebih dahulu untuk Subscribe.");
    openModal("authModal");
    return;
  }
  if (!curBook) return;
  var docId = curBook.docId;
  var newSubs = (curBook.subs || 0) + 1;

  db.collection("books").doc(docId).update({
    subs: firebase.firestore.FieldValue.increment(1)
  }).then(function() {
    if (curBook && curBook.docId === docId) {
      curBook.subs = newSubs;
      document.getElementById("dSubs").textContent = newSubs;
    }
    document.getElementById("subBtn").textContent = "Subscribed ✓";
  }).catch(function(err) {
    alert("Gagal berlangganan: " + firestoreErrorMessage(err));
  });
}

function drawComs() {
  var listEl = document.getElementById("commList");
  if (!listEl || !curBook) return;
  var coms = curBook.comments || [];
  listEl.innerHTML = "";
  var visibleComs = [];
  coms.forEach(function(comment, idx) {
    if (typeof ugcIsBlocked === "function" && comment && ugcIsBlocked(comment.authorUid)) return;
    visibleComs.push({ comment: comment, index: idx });
  });
  if (!visibleComs.length) {
    var p = document.createElement("p");
    p.style.cssText = "font-size:12px;color:#64748b;";
    p.textContent = coms.length
      ? "Semua komentar berasal dari pengguna yang Anda blokir."
      : "Belum ada komentar.";
    listEl.appendChild(p);
    return;
  }
  visibleComs.forEach(function(entry) {
    var comment = entry.comment || {};
    var item = document.createElement("div");
    item.style.cssText = "background:#fffbeb;padding:10px;border-radius:10px;font-size:13px;";
    var userEl = document.createElement("strong");
    userEl.textContent = comment.user || "Pembaca";
    item.appendChild(userEl);
    item.appendChild(document.createTextNode(": " + (comment.text || "")));
    if (typeof ugcAppendNovelCommentActions === "function") {
      ugcAppendNovelCommentActions(item, curBook, comment, entry.index);
    }
    listEl.appendChild(item);
  });
}

function postComment() {
  if (!currentUser) {
    alert("Silakan login dengan Google terlebih dahulu untuk memberikan komentar.");
    openModal("authModal");
    return;
  }
  var inputEl = document.getElementById("commInput");
  if (!inputEl || !inputEl.value.trim() || !curBook) return;

  var text = inputEl.value.trim();
  if (text.length > 1000) {
    alert("Komentar maksimal 1000 karakter.");
    return;
  }
  var docId = curBook.docId;
  var namaKomentator = userDisplayName(currentUser);
  var ref = db.collection("books").doc(docId);

  db.runTransaction(function(tx) {
    return tx.get(ref).then(function(snap) {
      var data = snap.data() || {};
      var coms = data.comments || [];
      var updated = [{ user: namaKomentator, authorUid: currentUser.uid, text: text, createdAt: Date.now() }].concat(coms);
      tx.update(ref, { comments: updated });
      return updated;
    });
  }).then(function(updatedComs) {
    inputEl.value = "";
    if (curBook && curBook.docId === docId) {
      curBook.comments = updatedComs;
      document.getElementById("dComms").textContent = updatedComs.length;
      drawComs();
    }
  }).catch(function(err) {
    alert("Gagal mengirim komentar: " + firestoreErrorMessage(err));
  });
}

function openModal(id) {
  if (id === "writeModal" && !currentUser) {
    alert("Silakan Masuk dengan Google terlebih dahulu untuk menulis atau menambah bab.");
    var authEl = document.getElementById("authModal");
    if (authEl) authEl.classList.remove("hidden");
    return;
  }
  if (id === "chapModal") {
    if (!currentUser) {
      alert("Silakan Masuk dengan Google terlebih dahulu untuk menulis atau menambah bab.");
      var authEl2 = document.getElementById("authModal");
      if (authEl2) authEl2.classList.remove("hidden");
      return;
    }
    if (!canManageBook(curBook, currentUser)) {
      alert("Hanya penulis novel ini atau Main Admin yang dapat menambah bab.");
      return;
    }
  }
  if ((id === "editCategoryModal" || id === "newsModal" || id === "pageModal" || id === "storeFormModal" || id === "ebookFormModal") && !isMainAdmin(currentUser)) {
    alert("Halaman ini khusus administrator.");
    return;
  }

  var el = document.getElementById(id);
  if (!el) return;

  if (id === "writeModal" && !editingBookId) {
    resetWriteForm();
    var authorInput = document.getElementById("nAuthor");
    if (authorInput && currentUser) authorInput.value = userDisplayName(currentUser);
    var catInput = document.getElementById("nCat");
    if (catInput) fillCategorySelect(catInput, getCategoryNames()[0] || "", null);
  }

  el.classList.remove("hidden");
}

function closeModal(id) {
  var el = document.getElementById(id);
  if (el) el.classList.add("hidden");
  if (id === "writeModal") resetWriteForm();
  if (id === "editCategoryModal" && typeof editingCategoryId !== "undefined") editingCategoryId = null;
  if (id === "newsModal" && typeof editingNewsId !== "undefined") editingNewsId = null;
  if (id === "pageModal" && typeof editingPageId !== "undefined") editingPageId = null;
  if (id === "storeFormModal" && typeof editingStoreProductId !== "undefined") editingStoreProductId = null;
  if (id === "ebookFormModal" && typeof editingEbookId !== "undefined") editingEbookId = null;
  if (id === "ebookReaderModal" && typeof resetEbookReaderFrame === "function") resetEbookReaderFrame();
}

var editingBookId = null;

function resetWriteForm() {
  editingBookId = null;
  var form = document.querySelector("#writeModal form");
  if (form) form.reset();

  var titleInput = document.getElementById("nTitle");
  var authorInput = document.getElementById("nAuthor");
  var contentInput = document.getElementById("nContent");
  var fileInput = document.getElementById("nCoverFile");
  var donateInput = document.getElementById("nDonationEnabled");
  var submitBtn = document.getElementById("nSubmitBtn");
  var modalTitle = document.getElementById("writeModalTitle");
  var catInput = document.getElementById("nCat");

  if (titleInput) titleInput.value = "";
  if (authorInput) authorInput.value = currentUser ? userDisplayName(currentUser) : "";
  if (contentInput) contentInput.innerHTML = "";
  if (fileInput) fileInput.value = "";
  if (donateInput) donateInput.checked = false;
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = "Terbitkan Sekarang";
  }
  if (modalTitle) modalTitle.textContent = "Terbitkan Buku Baru";
  if (catInput) fillCategorySelect(catInput, getCategoryNames()[0] || "", null);
}

function compressCover(file, cb) {
  var r = new FileReader();
  r.onload = function(evt) {
    var img = new Image();
    img.onload = function() {
      var c = document.createElement("canvas"), maxW = 360, s = maxW / img.width;
      c.width = maxW; c.height = img.height * s;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      cb(c.toDataURL("image/jpeg", 0.72));
    };
    img.src = evt.target.result;
  };
  r.readAsDataURL(file);
}

function startEditBook() {
  if (!currentUser || !curBook) {
    alert("Silakan masuk kembali.");
    return;
  }
  if (!canManageBook(curBook, currentUser)) {
    alert("Anda bukan pemilik novel ini.");
    return;
  }

  editingBookId = curBook.docId;

  openModal("writeModal");

  var modalTitle = document.getElementById("writeModalTitle");
  if (modalTitle) modalTitle.textContent = "Edit Novel";

  document.getElementById("nTitle").value = curBook.title || "";
  fillCategorySelect(document.getElementById("nCat"), curBook.category || "", null);
  document.getElementById("nAuthor").value = curBook.author || "";
  document.getElementById("nDonationEnabled").checked = curBook.donationEnabled === true;
  var chapters = getBookChapters(curBook);
  var bab1 = chapters[0] || {};
  document.getElementById("nContent").innerHTML = sanitizeHtml(bab1.content || "");
  document.getElementById("nCoverFile").value = "";
  document.getElementById("nSubmitBtn").textContent = "Simpan Perubahan";
}
function addNewBook(e) {
  e.preventDefault();
  if (!currentUser) {
    alert("Silakan masuk dengan Google terlebih dahulu.");
    return;
  }

  var btn = document.getElementById("nSubmitBtn");
  var isEditing = !!editingBookId;

  if (isEditing && (!curBook || !canManageBook(curBook, currentUser))) {
    alert("Anda tidak berhak mengedit novel ini.");
    return;
  }

  function restoreBtn() {
    btn.disabled = false;
    btn.textContent = isEditing ? "Simpan Perubahan" : "Terbitkan Sekarang";
  }

  btn.disabled = true;
  btn.textContent = isEditing ? "Menyimpan Perubahan..." : "Menerbitkan...";

  var title = document.getElementById("nTitle").value.trim();
  var cat = document.getElementById("nCat").value;
  var author = document.getElementById("nAuthor").value.trim();
  var editor = document.getElementById("nContent");
  var bab1Html = sanitizeHtml(editor.innerHTML.trim());
  var rawText = editor.innerText.trim();
  var fileInput = document.getElementById("nCoverFile");
  var donationEnabled = document.getElementById("nDonationEnabled").checked;

  if (!title) {
    alert("Judul buku wajib diisi.");
    restoreBtn();
    return;
  }
  if (!cat) {
    alert("Pilih kategori terlebih dahulu.");
    restoreBtn();
    return;
  }
  if (!rawText) {
    alert("Isi cerita Bab 1 belum ditulis.");
    restoreBtn();
    return;
  }

  function save(coverData) {
    var coverFinal = coverData || (isEditing ? curBook.cover : "");

    if (isEditing) {
      var chapters = getBookChapters(curBook).slice();

      chapters[0] = {
        title: chapters[0] ? chapters[0].title : "Bab 1",
        content: bab1Html
      };

      db.collection("books").doc(editingBookId).update({
        title: title,
        author: author,
        category: cat,
        donationEnabled: donationEnabled,
        cover: coverFinal,
        excerpt: rawText.slice(0, 180) + "...",
        content: bab1Html,
        chapterList: chapters
      }).then(function() {
        editingBookId = null;
        closeModal("writeModal");
        btn.disabled = false;
        btn.textContent = "Terbitkan Sekarang";
        alert("Perubahan novel berhasil disimpan!");
      }).catch(function(err) {
        btn.disabled = false;
        btn.textContent = "Simpan Perubahan";
        alert("Gagal mengedit: " + firestoreErrorMessage(err));
      });

    } else {
      db.collection("books").add({
        title: title,
        author: author,
        authorUid: currentUser.uid,
        authorEmail: currentUser.email || "",
        category: cat,
        donationEnabled: donationEnabled,
        views: 1,
        chapters: 1,
        subs: 0,
        cover: coverFinal,
        excerpt: rawText.slice(0, 180) + "...",
        content: bab1Html,
        chapterList: [{
          title: "Bab 1",
          content: bab1Html
        }],
        comments: [],
        createdAt: Date.now()
      }).then(function() {
        closeModal("writeModal");
        btn.disabled = false;
        btn.textContent = "Terbitkan Sekarang";
        alert("Buku berhasil diterbitkan!");
      }).catch(function(err) {
        btn.disabled = false;
        btn.textContent = "Terbitkan Sekarang";
        alert("Gagal: " + firestoreErrorMessage(err));
      });
    }
  }

  var pickedFile =
    fileInput && fileInput.files && fileInput.files.length
      ? fileInput.files.item(0)
      : null;

  if (pickedFile) {
    compressCover(pickedFile, save);
  } else {
    save("");
  }
}

function addChapter(e) {
  e.preventDefault();

  if (!curBook || !currentUser) {
    alert("Silakan masuk kembali.");
    return;
  }

  if (!canManageBook(curBook, currentUser)) {
    alert("Maaf, hanya penulis pemilik novel atau Main Admin yang boleh menambahkan bab.");
    return;
  }

  var btn = e.target.querySelector("button[type='submit']");
  var editor = document.getElementById("cContent");
  var cTitle = document.getElementById("cTitle").value.trim();
  var rawText = editor.innerText.trim();

  if (!cTitle || !rawText) {
    alert("Judul dan isi bab harus diisi.");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Menyimpan...";

  var currentChaps = getBookChapters(curBook).slice();

  currentChaps.push({
    title: cTitle,
    content: sanitizeHtml(editor.innerHTML.trim())
  });

  db.collection("books").doc(curBook.docId).update({
    chapterList: currentChaps,
    chapters: currentChaps.length
  }).then(function() {
    e.target.reset();
    editor.innerHTML = "";
    closeModal("chapModal");
    btn.disabled = false;
    btn.textContent = "Simpan Bab";
    alert("Bab baru berhasil ditambahkan!");
  }).catch(function(err) {
    btn.disabled = false;
    btn.textContent = "Simpan Bab";
    alert("Gagal menyimpan bab: " + firestoreErrorMessage(err));
  });
}
function bagikanBuku() {
  if (!curBook || !curBook.docId) {
    alert("Silakan buka salah satu buku terlebih dahulu sebelum membagikan.");
    return;
  }

  var judul = curBook.title || "Cerita di BabKita";
  var urlShare = novelShareUrl(curBook) || (window.location.origin + "/?id=" + encodeURIComponent(curBook.docId));

  if (navigator.share) {
    navigator.share({
      title: judul,
      text: 'Baca "' + judul + '" di BabKita:',
      url: urlShare
    }).catch(function(err) { console.log(err); });
  } else {
    navigator.clipboard.writeText(urlShare);
    alert("Link cerita berhasil disalin:\n" + urlShare);
  }
}

/* ===== TOOLBAR EDITOR BABKITA ===== */
function editorCommand(editorId, command) {
  var editor = document.getElementById(editorId);
  if (!editor) return;

  editor.focus();
  document.execCommand(command, false, null);
}
/* ===== FUNGSI EDIT BAB NOVEL (KHUSUS PEMILIK) ===== */

// 1. Membuka modal edit bab dan memuat isi teksnya
function openEditChapter(idx) {
  if (!currentUser || !curBook) {
    alert("Silakan masuk dengan akun Google terlebih dahulu.");
    return;
  }

  if (!canManageBook(curBook, currentUser)) {
    alert("Anda bukan pemilik novel ini.");
    return;
  }

  var chaps = getBookChapters(curBook);
  var targetChap = chaps[idx];
  if (!targetChap) return;

  // Isi data bab ke form modal edit
  document.getElementById("editChapIndex").value = idx;
  document.getElementById("editChapTitle").value = targetChap.title || ("Bab " + (idx + 1));
  document.getElementById("editChapContent").innerHTML = sanitizeHtml(targetChap.content || "");

  // Buka modal
  openModal("editChapModal");
}

// 2. Menyimpan hasil editan bab ke Firebase Firestore
function saveEditChapter(e) {
  e.preventDefault();

  if (!currentUser || !curBook) {
    alert("Silakan masuk kembali.");
    return;
  }

  if (!canManageBook(curBook, currentUser)) {
    alert("Anda tidak memiliki hak untuk mengubah bab ini.");
    return;
  }

  var btn = document.getElementById("editChapSubmitBtn");
  var idx = parseInt(document.getElementById("editChapIndex").value, 10);
  var title = document.getElementById("editChapTitle").value.trim();
  var editor = document.getElementById("editChapContent");
  var rawText = editor.innerText.trim();
  var contentHtml = sanitizeHtml(editor.innerHTML.trim());

  if (!title || !rawText) {
    alert("Judul dan isi bab tidak boleh kosong.");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Menyimpan Perubahan...";

  var currentChaps = getBookChapters(curBook).slice();

  // Update data bab pada nomor indeks yang dipilih
  currentChaps[idx] = {
    title: title,
    content: contentHtml
  };

  // Jika yang diedit adalah Bab 1 (index 0), update juga excerpt ringkasan buku
  var updateData = { chapterList: currentChaps };
  if (idx === 0) {
    updateData.excerpt = rawText.slice(0, 180) + "...";
    updateData.content = contentHtml;
  }

  db.collection("books").doc(curBook.docId).update(updateData)
    .then(function() {
      btn.disabled = false;
      btn.textContent = "Perbarui Bab";
      closeModal("editChapModal");
      alert("Bab berhasil diperbarui!");
      renderChapterList(); // Refresh tampilan daftar bab
    })
    .catch(function(err) {
      btn.disabled = false;
      btn.textContent = "Perbarui Bab";
      alert("Gagal mengupdate bab: " + firestoreErrorMessage(err));
    });
}

// ===== AKTIVITAS SAYA =====

function showSayaSection(section) {
  var subPage = document.getElementById("sayaSubPage");
  var panels = ["myBooksPanel", "historyPanel", "ordersPanel", "settingsPanel"];

  if (!subPage) return;

  subPage.style.display = "block";

  panels.forEach(function(id) {
    var panel = document.getElementById(id);
    if (panel) panel.style.display = "none";
  });

  if (section === "novel") {
    document.getElementById("myBooksPanel").style.display = "block";
    renderMyBooks();
  }

  if (section === "riwayat") {
    document.getElementById("historyPanel").style.display = "block";
    if (typeof onProfileHistoryShown === "function") onProfileHistoryShown();
  }

  if (section === "pesanan") {
    var ordersPanel = document.getElementById("ordersPanel");
    if (ordersPanel) ordersPanel.style.display = "block";
    if (typeof loadMyStoreOrders === "function") loadMyStoreOrders();
  }

  if (section === "pengaturan") {
    document.getElementById("settingsPanel").style.display = "block";
    renderAccountSettings();
  }
  subPage.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeSayaSection() {
  var subPage = document.getElementById("sayaSubPage");
  if (subPage) subPage.style.display = "none";
  window.scrollTo(0, 0);
}

// ===== NOVEL YANG SAYA TULIS =====

function renderMyBooks() {
  var container = document.getElementById("myBooksList");
  if (!container) return;

  if (!currentUser) {
    container.innerHTML = "<p>Silakan login terlebih dahulu.</p>";
    return;
  }

  var myBooks = books.filter(function(b) {
    return canManageBook(b, currentUser);
  });

  if (myBooks.length === 0) {
    container.innerHTML =
      "<p style='color:#64748b;padding:15px;background:#f8fafc;border-radius:10px;'>Anda belum menerbitkan novel.</p>";
    return;
  }

  container.innerHTML = "";
  myBooks.forEach(function(b) {
    container.appendChild(buildBookCard(b));
  });
}

function renderAccountSettings() {
  var nameEl = document.getElementById("settingsNama");
  var emailEl = document.getElementById("settingsEmail");
  var avatarEl = document.getElementById("settingsAvatar");

  if (!currentUser) {
    if (nameEl) nameEl.value = "";
    if (emailEl) emailEl.value = "";
    if (avatarEl) avatarEl.textContent = "👤";
    return;
  }

  if (nameEl) {
    nameEl.value = currentUser.displayName || "Pengguna BabKita";
  }

  if (emailEl) {
    emailEl.value = currentUser.email || "";
  }

  if (avatarEl) {
    avatarEl.innerHTML = "";
    var photoSrc = safeImageSrc(currentUser.photoURL);
    if (photoSrc) {
      var img = document.createElement("img");
      img.src = photoSrc;
      img.alt = "Foto profil";
      img.style.cssText = "width:65px;height:65px;border-radius:50%;object-fit:cover;";
      avatarEl.appendChild(img);
    } else {
      avatarEl.textContent = "👤";
    }
  }

  // Always load income for signed-in users (fixed: previously skipped when photoURL existed)
  loadAuthorIncome();
  if (typeof ugcRenderBlockedUsersPanel === "function") ugcRenderBlockedUsersPanel();
}

function loadAuthorIncome() {
  var totalEl = document.getElementById("incomeTotal");
  var authorEl = document.getElementById("incomeAuthor");
  var babkitaEl = document.getElementById("incomeBabkita");
  var historyEl = document.getElementById("incomeHistory");

  if (!currentUser) return;

  if (historyEl) {
    historyEl.textContent = "Memuat riwayat donasi...";
  }

  db.collection("donationTransactions")
    .where("authorUid", "==", currentUser.uid)
    .get()
    .then(function(snapshot) {
      var total = 0;
      var approvedTransactions = [];

      snapshot.forEach(function(doc) {
        var data = doc.data();
        var amount = Number(data.amount) || 0;

        if (data.status === "approved") {
          total += amount;
        }

        approvedTransactions.push(data);
      });

      var authorIncome = Math.round(total * 0.7);
      var babkitaIncome = total - authorIncome;

      function rupiah(value) {
        return "Rp" + value.toLocaleString("id-ID");
      }

      if (totalEl) totalEl.textContent = rupiah(total);
      if (authorEl) authorEl.textContent = rupiah(authorIncome);
      if (babkitaEl) babkitaEl.textContent = rupiah(babkitaIncome);

      if (!historyEl) return;

      historyEl.innerHTML = "";

      if (approvedTransactions.length === 0) {
        historyEl.textContent = "Belum ada riwayat donasi.";
        return;
      }

      approvedTransactions.forEach(function(data) {
        var item = document.createElement("div");
        item.style.cssText =
          "padding:12px 0;border-bottom:1px solid #e2e8f0;";

        var title = document.createElement("div");
        title.style.fontWeight = "700";
        title.textContent = data.bookTitle || "Donasi novel";

        var amount = document.createElement("div");
        amount.textContent = rupiah(Number(data.amount) || 0);

        var status = document.createElement("div");
        status.style.cssText =
          "font-size:12px;margin-top:4px;color:" +
          (data.status === "approved" ? "#15803d" :
           data.status === "pending" ? "#b45309" : "#dc2626");

        status.textContent =
          data.status === "approved" ? "Disetujui" :
          data.status === "pending" ? "Menunggu verifikasi" :
          data.status === "rejected" ? "Ditolak" : "Status tidak diketahui";

        item.appendChild(title);
        item.appendChild(amount);
        item.appendChild(status);

        historyEl.appendChild(item);
      });
    })
    .catch(function(error) {
      console.error("Gagal memuat pendapatan:", error);
      if (historyEl) {
        historyEl.textContent =
          "Pendapatan belum dapat dimuat. Silakan coba lagi.";
      }
    });
}

/* Category management (listener, CRUD, sync) lives in categories.js. */

bkInitHistory();
startApp();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startAuthRedirectResultHandling);
} else {
  startAuthRedirectResultHandling();
}

