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

var cats = [
  "Semua",
  "Novel Romantis",
  "Novel Religi",
  "Novel Sejarah",
  "Novel Rumtang",
  "Novel Remaja",
  "Novel Fantasi",
  "Novel Action",
  "Novel Horor",
  "Cerita Anak",
  "Biografi",
  "Inspirasi",
  "Non-Fiksi",
  "Berita",
  "Pengumuman"
];

var selCat = "Semua", curBook = null, curChapIdx = 0, fSize = 17, currentUser = null, books = [];
var autoOpenedFromUrl = false;
auth.onAuthStateChanged(function(user) {
  currentUser = user;

  // MENU ADMIN HANYA UNTUK ADMIN UTAMA
  var adminNavBtn = document.getElementById("adminNavBtn");

  if (adminNavBtn) {
    if (user && user.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1") {
      adminNavBtn.style.display = "";
    } else {
      adminNavBtn.style.display = "none";
    }
  }

  updateAuthUI();
  renderSayaProfile();
});
function updateAuthUI() {
  var btn = document.getElementById("authBtn");
  var loggedOutBox = document.getElementById("loggedOutBox");
  var loggedInBox = document.getElementById("loggedInBox");
  var modalTitle = document.getElementById("authModalTitle");
  var emailInfo = document.getElementById("userEmailInfo");

  if (currentUser) {
    var displayName = currentUser.displayName || currentUser.email.split("@")[0];
    if (btn) btn.textContent = "Halo, " + displayName;
    if (modalTitle) modalTitle.textContent = "Akun Penulis";
    if (emailInfo) emailInfo.innerHTML = "Masuk sebagai <strong>" + displayName + "</strong><br><span style='font-size:12px;'>" + currentUser.email + "</span>";
    if (loggedOutBox) loggedOutBox.classList.add("hidden");
    if (loggedInBox) loggedInBox.classList.remove("hidden");
  } else {
    if (btn) btn.textContent = "Masuk / Daftar";
    if (modalTitle) modalTitle.textContent = "Masuk ke BabKita";
    if (loggedOutBox) loggedOutBox.classList.remove("hidden");
    if (loggedInBox) loggedInBox.classList.add("hidden");
  }

  // TAMBAHAN INI: Refresh tombol edit jika sedang membuka halaman detail novel
  if (curBook) {
    var editBtn = document.getElementById("editBookBtn");
    if (editBtn) {
     var isMainAdmin = currentUser &&
  currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

if (currentUser &&
    (isMainAdmin || curBook.authorUid === currentUser.uid)) {
  editBtn.classList.remove("hidden");
} else {
  editBtn.classList.add("hidden");
} 
    }
    renderChapterList();
  }
renderSayaProfile();
}

// MENAMPILKAN PROFIL PENGGUNA DI MENU SAYA
function renderSayaProfile() {
  var nama = document.getElementById("sayaNama");
  var email = document.getElementById("sayaEmail");
  var status = document.getElementById("sayaStatus");
  var avatar = document.getElementById("sayaAvatar");
  var loginBtn = document.getElementById("sayaLoginBtn");

  if (currentUser) {
    var displayName = currentUser.displayName ||
      currentUser.email.split("@")[0];

    if (nama) nama.textContent = displayName;
    if (email) email.textContent = currentUser.email || "";
    if (status) status.textContent = "✓ Akun sudah terhubung";

    if (loginBtn) loginBtn.classList.add("hidden");

    if (avatar) {
      avatar.innerHTML = "";

      if (currentUser.photoURL) {
        var foto = document.createElement("img");
        foto.src = currentUser.photoURL;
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

function loginWithGoogle() {
  var provider = new firebase.auth.GoogleAuthProvider();
  auth.signInWithPopup(provider)
    .then(function(result) {
      closeModal("authModal");
      var nama = result.user.displayName || result.user.email;
      alert("Selamat datang, " + nama + "!");
    })
    .catch(function(err) {
      alert("Gagal masuk dengan Google: " + err.message);
    });
}

function logoutGoogle() {
  auth.signOut().then(function() {
    closeModal("authModal");
    alert("Anda telah keluar dari akun.");
  });
}

function renderCategories() {
  document.getElementById("catList").innerHTML = cats.map(function(c) {
    return '<button class="cat-pill ' + (selCat === c ? 'active' : '') + '" onclick="pickCat(\'' + c + '\')">' + c + '</button>';
  }).join("");
}

function getBookChapters(b) {
  if (b.chapterList && b.chapterList.length) return b.chapterList;
  return [{ title: "Bab 1", content: b.content || "<p>Belum ada isi cerita.</p>" }];
}
function startApp() {
  updateAuthUI();
  renderCategories();
  document.getElementById("statusMsg").textContent = "Menghubungkan ke server BabKita...";
  db.collection("books").orderBy("createdAt", "desc").onSnapshot(function(snap) {
    books = [];
    snap.forEach(function(doc) {
      var d = doc.data();
      d.docId = doc.id;
      if (!d.comments) d.comments = [];
      books.push(d);
    });
    document.getElementById("statusMsg").textContent = books.length ? ("Menampilkan " + books.length + " buku") : "Belum ada buku. Klik + Menulis untuk mulai menerbitkan!";
    drawBooks();
// UPDATE TOTAL NOVEL DI DASHBOARD ADMIN
var totalNovelEl = document.getElementById("adminTotalBooks");

if (totalNovelEl) {
  totalNovelEl.textContent = books.length;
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
  }, function(err) {
    document.getElementById("statusMsg").textContent = "Error database: " + err.message;
  });
}

function pickCat(c) {
  selCat = c;
  var titleEl = document.getElementById("shelfTitle");
  if (c === "Semua") {
    titleEl.innerHTML = "Buku Terbaru";
  } else {
    titleEl.innerHTML = c + ' <button onclick="pickCat(\'Semua\')" style="margin-left:auto;font-size:11px;padding:4px 10px;border-radius:99px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;">← Semua Kategori</button>';
  }
  renderCategories();
  drawBooks();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function buildBookCard(b) {
  var totalBab = b.chapterList ? b.chapterList.length : (b.chapters || 1);
  return '<div class="card" onclick="openDetail(\'' + b.docId + '\')">' +
    '<div class="card-cover" style="background:linear-gradient(160deg,#1e293b,#0f172a);position:relative;">' +
      (b.cover ? '<img src="' + b.cover + '" style="width:100%;height:100%;object-fit:cover;" />' : '<div style="position:absolute;inset:0;padding:10px;display:flex;flex-direction:column;justify-content:space-between;color:#fff;"><div style="margin-top:22px;font-size:12px;font-weight:bold;">' + b.title + '</div><div style="font-size:10px;color:#fcd34d;">' + b.author + '</div></div>') +
      '<span class="badge-cat">' + b.category + '</span>' +
    '</div>' +
    '<div class="card-body">' +
      '<div><div class="card-title">' + b.title + '</div><div class="card-author">' + b.author + '</div></div>' +
      '<div class="card-stats"><span>Baca ' + (b.views || 0) + '</span><span>Bab ' + totalBab + '</span><span>Sub ' + (b.subs || 0) + '</span><span>Kom ' + (b.comments ? b.comments.length : 0) + '</span></div>' +
    '</div></div>';
}

function drawBooks() {
  var q = document.getElementById("searchInput").value.toLowerCase();
  var gridEl = document.getElementById("booksGrid");
  var list = books.filter(function(b) {
    return (selCat === "Semua" || (b.category || "").toLowerCase() === selCat.toLowerCase()) &&
           ((b.title || "").toLowerCase().indexOf(q) !== -1 || (b.author || "").toLowerCase().indexOf(q) !== -1);
  });

  if (selCat !== "Semua" && !list.length) {
    gridEl.innerHTML = '<p style="font-size:13px;color:#64748b;padding:16px 0;">Belum ada tulisan di kategori <strong>' + selCat + '</strong>. Jadilah yang pertama menulis!</p>';
  } else {
    gridEl.innerHTML = list.map(buildBookCard).join("");
  }

  var catShelvesEl = document.getElementById("categoryShelves");
  if (catShelvesEl) {
    if (selCat === "Semua" && !q) {
      var semuaKategori = cats.slice(1);
      catShelvesEl.innerHTML = semuaKategori.map(function(kat) {
        var bukuKategori = books.filter(function(b) {
          return (b.category || "").toLowerCase() === kat.toLowerCase();
        });

        var isiRak = bukuKategori.length
          ? bukuKategori.map(buildBookCard).join("")
          : '<p style="font-size:12px;color:#64748b;padding:8px 0;">Belum ada tulisan di kategori ' + kat + '.</p>';

        return '<div class="section-title" onclick="pickCat(\'' + kat + '\')" style="cursor:pointer;justify-content:space-between;">' +
                 '<span>' + kat + '</span>' +
                 '<span style="font-size:12px;color:#d97706;font-weight:700;">Lihat Semua (' + bukuKategori.length + ') →</span>' +
               '</div>' +
               '<div class="grid">' + isiRak + '</div>';
      }).join("");
    } else {
      catShelvesEl.innerHTML = "";
    }
  }
}

function showView(v) {
    // PENGAMAN DASHBOARD ADMIN
  if ((v === "admin" || v === "adminKategori") &&
  
    (!currentUser ||
     currentUser.uid !== "gB05pcFDETPHtgFM4mQ0ndkAhiy1")
  ) {
    alert("Maaf, halaman ini khusus administrator.");
    v = "home";
  }
  const views = [
    "homeView",
    "detailView",
    "readerView",
    "timelineView",
    "bacaanView",
    "ebookView",
    "sayaView",
    "adminView",
    "adminKategori"
  ];

  views.forEach(function(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add("hidden");
  });

  const target = document.getElementById(v + "View");
  if (target) {
    target.classList.remove("hidden");
  }
// UPDATE TOTAL NOVEL DASHBOARD ADMIN
if (v === "admin") {
  var totalNovelEl = document.getElementById("adminTotalBooks");

  if (totalNovelEl) {
    totalNovelEl.textContent = books.length;
  }
}
  // Detail dan Reader tetap menandai Beranda
  const activeMenu = ["detail", "reader"].includes(v) ? "home" : v;

  document.querySelectorAll("#bottomNav button").forEach(function(btn) {
    btn.classList.toggle("active", btn.dataset.view === activeMenu);
  });

  window.scrollTo(0, 0);
// TAMPILKAN DAFTAR KATEGORI
if (v === "adminKategori") {
  renderAdminCategories();
}
}
function renderChapterList() {
  var listEl = document.getElementById("chapterList");
  if (!listEl || !curBook) return;
  var chaps = getBookChapters(curBook);
  document.getElementById("dChaps").textContent = chaps.length;

  // Cek apakah pengunjung adalah pemilik novel ini
var isMainAdmin = currentUser &&
  currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

var isOwner = currentUser &&
  (isMainAdmin || curBook.authorUid === currentUser.uid);
console.log("PEMERIKSAAN TOMBOL EDIT BAB:");
console.log("Email:", currentUser && currentUser.email);
console.log("isOwner:", isOwner);
  listEl.innerHTML = chaps.map(function(ch, idx) {
    // Tombol Edit Bab hanya dibuat jika pengunjung adalah pemilik sah novel
    var btnEditBab = isOwner
      ? '<button onclick="event.stopPropagation(); openEditChapter(' + idx + ');" style="font-size:11px;font-weight:700;padding:4px 10px;border-radius:6px;border:1px solid #d97706;background:#fef3c7;color:#b45309;cursor:pointer;margin-right:8px;">✏️ Edit</button>'
      : '';

    return '<div onclick="openReader(' + idx + ')" style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;cursor:pointer;">' +
      '<span style="font-size:13px;font-weight:700;color:#1e293b;">' + (idx + 1) + '. ' + ch.title + '</span>' +
      '<div style="display:flex;align-items:center;">' +
        btnEditBab +
        '<span style="font-size:11px;font-weight:700;color:#d97706;">Baca →</span>' +
      '</div>' +
    '</div>';
  }).join("");
}
// NAVIGASI BAWAH BABKITA
function bottomNavigate(v) {
  showView(v);
}
function openDetail(docId) {
  curBook = books.find(function(b) { return b.docId === docId; });
  if (!curBook) return;
console.log("PEMERIKSAAN ADMIN:");
console.log("Email:", currentUser && currentUser.email);
console.log("UID:", currentUser && currentUser.uid);
console.log("UID Novel:", curBook.authorUid);
  
  var editBtn = document.getElementById("editBookBtn");

if (editBtn) {
  var isMainAdmin = currentUser &&
    currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

  if (currentUser &&
      (isMainAdmin || curBook.authorUid === currentUser.uid)) {
    editBtn.classList.remove("hidden");
  } else {
    editBtn.classList.add("hidden");
  }
}

 
  var newViews = (curBook.views || 0) + 1;
  db.collection("books").doc(docId).update({ views: newViews });
  var coverEl = document.getElementById("dCover");
  if (curBook.cover) { coverEl.src = curBook.cover; coverEl.style.display = "block"; } else { coverEl.style.display = "none"; }
  document.getElementById("dCat").textContent = curBook.category;
  document.getElementById("dTitle").textContent = curBook.title;
  document.getElementById("dAuthor").textContent = curBook.author;
  document.getElementById("dViews").textContent = newViews;
  document.getElementById("dSubs").textContent = curBook.subs || 0;
  document.getElementById("dComms").textContent = (curBook.comments || []).length;
  document.getElementById("dExcerpt").textContent = curBook.excerpt || "";
  var detailDonationBtn = document.getElementById("detailDonationBtn");
if (detailDonationBtn) {
  detailDonationBtn.style.display = curBook.donationEnabled === true ? "inline-block" : "none";
}
  renderChapterList();
  showView("detail");
}
function openReader(idx) {
  if (!curBook) return;
  var chaps = getBookChapters(curBook);
  curChapIdx = (typeof idx === "number" && idx >= 0 && idx < chaps.length) ? idx : 0;
  var activeChap = chaps[curChapIdx];
  document.getElementById("rCat").textContent = curBook.category + " • " + curBook.title;
  document.getElementById("rTitle").textContent = activeChap.title;
  document.getElementById("rContent").innerHTML = activeChap.content;
var readerDonation = document.getElementById("readerDonation");
if (readerDonation) {
  readerDonation.style.display = curBook.donationEnabled === true ? "block" : "none";
}
  var prevBtn = document.getElementById("prevChapBtn");
  var nextBtn = document.getElementById("nextChapBtn");
  if (prevBtn) prevBtn.style.visibility = curChapIdx > 0 ? "visible" : "hidden";
  if (nextBtn) nextBtn.style.visibility = curChapIdx < chaps.length - 1 ? "visible" : "hidden";
  drawComs();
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
  var newSubs = (curBook.subs || 0) + 1;
  db.collection("books").doc(curBook.docId).update({ subs: newSubs });
  document.getElementById("dSubs").textContent = newSubs;
  document.getElementById("subBtn").textContent = "Subscribed ✓";
}

function drawComs() {
  var listEl = document.getElementById("commList");
  if (!listEl || !curBook) return;
  var coms = curBook.comments || [];
  listEl.innerHTML = coms.length ? coms.map(function(c) { return '<div style="background:#fffbeb;padding:10px;border-radius:10px;font-size:13px;"><strong>' + c.user + ':</strong> ' + c.text + '</div>'; }).join("") : '<p style="font-size:12px;color:#64748b;">Belum ada komentar.</p>';
}

function postComment() {
 if (!currentUser) {
    alert("Silakan login dengan Google terlebih dahulu untuk memberikan komentar.");
    openModal("authModal");
    return;
  }
  var i = document.getElementById("commInput");
  if (!i || !i.value.trim() || !curBook) return;
  var namaKomentator = currentUser ? (currentUser.displayName || currentUser.email.split("@")[0]) : "Pembaca";
  var updatedComs = [{ user: namaKomentator, text: i.value.trim() }].concat(curBook.comments || []);
  i.value = "";
  curBook.comments = updatedComs;
  drawComs();
  db.collection("books").doc(curBook.docId).update({ comments: updatedComs });
}

function openModal(id) {
  if ((id === "writeModal" || id === "chapModal") && !currentUser) {
    alert("Silakan Masuk dengan Google terlebih dahulu untuk menulis atau menambah bab.");
    var authEl = document.getElementById("authModal");
    if (authEl) authEl.classList.remove("hidden");
    return;
  }

  var el = document.getElementById(id);
  if (el) {
    el.classList.remove("hidden");
    if (id === "writeModal" && currentUser) {
      var namaPenulis = currentUser.displayName || currentUser.email.split("@")[0];
      document.getElementById("nAuthor").value = namaPenulis;
    }
  }
}

function closeModal(id) {
  var el = document.getElementById(id);
  if (el) el.classList.add("hidden");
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

function formatParagraphs(text) {
  return text.split("\n").map(function(p) { return p.trim() ? "<p style='margin-bottom:14px;'>" + p + "</p>" : ""; }).join("");
}

var editingBookId = null;


function startEditBook() {
  if (!currentUser || !curBook) {
    alert("Silakan masuk kembali.");
    return;
  }
var isMainAdmin =
  currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";
console.log("EMAIL ADMIN:", currentUser.email);
console.log("UID LOGIN:", currentUser.uid);
console.log("STATUS ADMIN:", isMainAdmin);
if (!isMainAdmin && curBook.authorUid !== currentUser.uid) {
  alert("Anda bukan pemilik novel ini.");
  return;
}

  editingBookId = curBook.docId;

  openModal("writeModal");

  document.getElementById("nTitle").value = curBook.title || "";
  document.getElementById("nCat").value = curBook.category || "";
  document.getElementById("nAuthor").value = curBook.author || "";
document.getElementById("nDonationEnabled").checked =
  curBook.donationEnabled === true;
  var chapters = getBookChapters(curBook);
  var bab1 = chapters[0] || {};
  document.getElementById("nContent").innerHTML = bab1.content || "";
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

 
var isMainAdmin =
  currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

if (isEditing && (!curBook ||
    (!isMainAdmin && curBook.authorUid !== currentUser.uid))) {
  alert("Anda tidak berhak mengedit novel ini.");
  return;
}


  btn.disabled = true;
  btn.textContent = isEditing ? "Menyimpan Perubahan..." : "Menerbitkan...";

  var title = document.getElementById("nTitle").value.trim();
  var cat = document.getElementById("nCat").value;
  var author = document.getElementById("nAuthor").value.trim();
  var editor = document.getElementById("nContent");
  var bab1Html = sanitizeEditorHtml(editor.innerHTML.trim());
  var rawText = editor.innerText.trim();
  var fileInput = document.getElementById("nCoverFile");
var donationEnabled = document.getElementById("nDonationEnabled").checked;
  if (!rawText) {
    alert("Isi cerita Bab 1 belum ditulis.");
    btn.disabled = false;
    btn.textContent = isEditing ? "Simpan Perubahan" : "Terbitkan Sekarang";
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
        e.target.reset();
        editor.innerHTML = "";
        closeModal("writeModal");
        btn.disabled = false;
        btn.textContent = "Terbitkan Sekarang";
        alert("Perubahan novel berhasil disimpan!");
      }).catch(function(err) {
        btn.disabled = false;
        btn.textContent = "Simpan Perubahan";
        alert("Gagal mengedit: " + err.message);
      });

    } else {
      db.collection("books").add({
        title: title,
        author: author,
        authorUid: currentUser.uid,
        authorEmail: currentUser.email,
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
        e.target.reset();
        editor.innerHTML = "";
        closeModal("writeModal");
        btn.disabled = false;
        btn.textContent = "Terbitkan Sekarang";
        alert("Buku berhasil diterbitkan!");
      }).catch(function(err) {
        btn.disabled = false;
        btn.textContent = "Terbitkan Sekarang";
        alert("Gagal: " + err.message);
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
function sanitizeEditorHtml(html) {
  var box = document.createElement("div");
  box.innerHTML = html;

  var allowed = [
    "P", "BR", "B", "STRONG", "I", "EM",
    "U", "UL", "OL", "LI", "H2", "H3",
    "BLOCKQUOTE", "DIV"
  ];

  function clean(node) {
    Array.from(node.children).forEach(function(el) {
      if (!allowed.includes(el.tagName)) {
        if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "SVG"].includes(el.tagName)) {
          el.remove();
        } else {
          el.replaceWith(...Array.from(el.childNodes));
        }
        return;
      }

      var align = el.style.textAlign;
      Array.from(el.attributes).forEach(function(attr) {
        el.removeAttribute(attr.name);
      });

      if (["left", "center", "right", "justify"].includes(align)) {
        el.style.textAlign = align;
      }

      clean(el);
    });
  }

  clean(box);
  return box.innerHTML;
}

function addChapter(e) {
  e.preventDefault();

  if (!curBook || !currentUser) {
    alert("Silakan masuk kembali.");
    return;
  }

  if (curBook.authorUid !== currentUser.uid) {
    alert("Maaf, hanya penulis pemilik novel yang boleh menambahkan bab.");
    return;
  }

  var btn = e.target.querySelector("button[type='submit']");
  var editor = document.getElementById("cContent");
  var cTitle = document.getElementById("cTitle").value.trim();
  var cContent = editor.innerHTML.trim();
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
    content: sanitizeEditorHtml(cContent)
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
    alert("Gagal menyimpan bab: " + err.message);
  });
}
function bagikanBuku() {
  if (!curBook || !curBook.docId) {
    alert("Silakan buka salah satu buku terlebih dahulu sebelum membagikan.");
    return;
  }

  var judul = curBook.title || "Cerita di BabKita";
  var urlShare = window.location.origin + "/baca?id=" + curBook.docId;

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

 var isMainAdmin =
  currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

if (!isMainAdmin && curBook.authorUid !== currentUser.uid) {
  alert("Anda bukan pemilik novel ini.");
  return;
}

  var chaps = getBookChapters(curBook);
  var targetChap = chaps[idx];
  if (!targetChap) return;

  // Isi data bab ke form modal edit
  document.getElementById("editChapIndex").value = idx;
  document.getElementById("editChapTitle").value = targetChap.title || ("Bab " + (idx + 1));
  document.getElementById("editChapContent").innerHTML = targetChap.content || "";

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

 var isMainAdmin =
  currentUser.uid === "gB05pcFDETPHtgFM4mQ0ndkAhiy1";

if (!isMainAdmin && curBook.authorUid !== currentUser.uid) {
  alert("Anda tidak memiliki hak untuk mengubah bab ini.");
  return;
}

  var btn = document.getElementById("editChapSubmitBtn");
  var idx = parseInt(document.getElementById("editChapIndex").value, 10);
  var title = document.getElementById("editChapTitle").value.trim();
  var editor = document.getElementById("editChapContent");
  var rawText = editor.innerText.trim();
  var contentHtml = sanitizeEditorHtml(editor.innerHTML.trim());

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
      btn.textContent = "Simpan Perubahan Bab";
      closeModal("editChapModal");
      alert("Bab berhasil diperbarui!");
      renderChapterList(); // Refresh tampilan daftar bab
    })
    .catch(function(err) {
      btn.disabled = false;
      btn.textContent = "Simpan Perubahan Bab";
      alert("Gagal mengupdate bab: " + err.message);
    });
}

// ===== AKTIVITAS SAYA =====

function showSayaSection(section) {
  var subPage = document.getElementById("sayaSubPage");
  var panels = ["myBooksPanel", "historyPanel", "settingsPanel"];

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
    return b.authorUid === currentUser.uid;
  });

  if (myBooks.length === 0) {
    container.innerHTML =
      "<p style='color:#64748b;padding:15px;background:#f8fafc;border-radius:10px;'>Anda belum menerbitkan novel.</p>";
    return;
  }

  container.innerHTML = myBooks.map(function(b) {
    return buildBookCard(b);
  }).join("");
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
    if (currentUser.photoURL) {
      avatarEl.innerHTML =
        '<img src="' + currentUser.photoURL +
        '" alt="Foto profil" style="width:65px;height:65px;border-radius:50%;object-fit:cover;">';
    } else {
      avatarEl.textContent = "👤";
    loadAuthorIncome();
    }
  }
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

// =====================================
// KELOLA KATEGORI BABKITA
// =====================================


var adminCategories = [];

var defaultAdminCategories = [
  "Novel Romantis",
  "Religi",
  "Sejarah",
  "Rumtang",
  "Remaja",
  "Fantasi",
  "Action",
  "Horor",
  "Cerita Anak",
  "Biografi",
  "Inspirasi",
  "Non-Fiksi",
  "Berita",
  "Pengumuman"
];


function renderAdminCategories() {
  var container = document.getElementById("adminCategoryList");
  if (!container) return;

  container.textContent = "Memuat kategori...";

  db.collection("categories").get()
    .then(function(snapshot) {

      var existingNames = snapshot.docs.map(function(doc) {
        return (doc.data().name || "").toLowerCase();
      });

      var missingCategories = defaultAdminCategories.filter(function(name) {
        return !existingNames.includes(name.toLowerCase());
      });

      if (missingCategories.length > 0) {
        return Promise.all(
          missingCategories.map(function(name) {
            return db.collection("categories").add({
              name: name,
              createdAt: firebase.firestore.FieldValue.serverTimestamp()
            });
          })
        ).then(function() {
          renderAdminCategories();
        });
      }

      adminCategories = snapshot.docs.map(function(doc) {
        return {
          id: doc.id,
          name: doc.data().name
        };
      });

      adminCategories.sort(function(a, b) {
        return a.name.localeCompare(b.name);
      });

      container.innerHTML = "";

      adminCategories.forEach(function(category, index) {
        var item = document.createElement("div");

        item.style.cssText =
          "background:#fff;padding:14px;margin-bottom:8px;" +
          "border:1px solid #e2e8f0;border-radius:10px;";

        item.textContent = (index + 1) + ". " + category.name;

        container.appendChild(item);
      });
    })
    .catch(function(error) {
      console.error("Gagal memuat kategori:", error);
      container.textContent = "Kategori gagal dimuat: " + error.message;
    });
}


function addAdminCategory() {
  var input = document.getElementById("newCategoryName");
  if (!input) return;

  var name = input.value.trim();

  if (!name) {
    alert("Masukkan nama kategori terlebih dahulu.");
    return;
  }

  if (adminCategories.some(function(category) {
    return category.name.toLowerCase() === name.toLowerCase();
  })) {
    alert("Kategori tersebut sudah ada.");
    return;
  }

  db.collection("categories").add({
    name: name,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function() {
    input.value = "";
    renderAdminCategories();
    alert("Kategori berhasil ditambahkan.");
  }).catch(function(error) {
    alert("Gagal menambahkan kategori: " + error.message);
  });
}

startApp();

