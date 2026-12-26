/* BabKita Reading History module.
 * Stores one record per novel at users/{uid}/readingHistory/{bookId} for signed-in users,
 * and in localStorage key `babkita_reading_history` for guests.
 * Both the Bacaan page and Profil > Riwayat Bacaan render from the same cache.
 */

var READING_HISTORY_LOCAL_KEY = "babkita_reading_history";

var readingHistoryCache = {};
var readingHistoryContextKey = null;
var readingHistoryUid = null;
var readingHistoryLoading = false;
var readingHistoryError = null;
var readingHistoryMode = "guest"; // guest | user
var readingLastAuthUid = null;
var readingGuestLoaded = false;
var readingPendingActions = [];
var readingDeleteInProgress = {};
var readingWriteQueues = {};

/* ===== Local storage helpers ===== */

function readingLocalRead() {
  try {
    var raw = window.localStorage.getItem(READING_HISTORY_LOCAL_KEY);
    if (!raw) return {};
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    var out = {};
    if (Array.isArray(parsed)) {
      parsed.forEach(function(item) {
        if (!item || !item.bookId) return;
        out[String(item.bookId)] = readingNormalizeRecord(item, String(item.bookId));
      });
    } else {
      Object.keys(parsed).forEach(function(key) {
        if (!parsed[key] || typeof parsed[key] !== "object") return;
        out[String(key)] = readingNormalizeRecord(parsed[key], String(key));
      });
    }
    return out;
  } catch (e) {
    return {};
  }
}

function readingLocalWrite(map) {
  try {
    if (!map || !Object.keys(map).length) {
      window.localStorage.removeItem(READING_HISTORY_LOCAL_KEY);
      return true;
    }
    window.localStorage.setItem(READING_HISTORY_LOCAL_KEY, JSON.stringify(map));
    return true;
  } catch (e) {
    console.warn("Riwayat bacaan lokal tidak dapat disimpan:", e);
    return false;
  }
}

function readingIsLocalRecordForGuest(rec) {
  return !!(rec && !rec._syncOwner);
}

function readingStripLocal(rec) {
  var out = {};
  if (!rec || typeof rec !== "object") return out;
  Object.keys(rec).forEach(function(key) {
    if (key === "_syncOwner") return;
    out[key] = rec[key];
  });
  return out;
}

/* ===== Record helpers ===== */

function readingNumber(value, fallback) {
  var n = Number(value);
  return isFinite(n) && n >= 0 ? n : (fallback || 0);
}

/* Only store real image URLs in Firestore/local history. Legacy books may carry
 * base64 `data:` covers; those are never copied into reading history (the card
 * renders the cover live from the books list instead). */
function readingCoverUrlForStorage(value) {
  var s = String(value || "").trim();
  if (!/^https?:\/\//i.test(s)) return "";
  return s.slice(0, 2000);
}

function readingNormalizeRecord(raw, bookId) {
  raw = raw || {};
  var id = String(bookId || raw.bookId || "").trim();
  var rec = {
    bookId: id,
    bookTitle: String(raw.bookTitle || "").slice(0, 300),
    bookCover: readingCoverUrlForStorage(raw.bookCover),
    authorName: String(raw.authorName || "").slice(0, 200),
    lastChapterId: String(raw.lastChapterId || "").slice(0, 120),
    lastChapterNumber: Math.max(0, Math.floor(readingNumber(raw.lastChapterNumber, 0))),
    lastChapterTitle: String(raw.lastChapterTitle || "").slice(0, 300),
    lastReadAt: readingNumber(raw.lastReadAt, 0),
    lastOpenedAt: readingNumber(raw.lastOpenedAt, 0),
    progressStatus: raw.progressStatus === "reading" || raw.progressStatus === "finished"
      ? raw.progressStatus
      : "opened"
  };
  if (raw._syncOwner) rec._syncOwner = String(raw._syncOwner);
  return rec;
}

function readingActivityTime(rec) {
  if (!rec) return 0;
  return Math.max(readingNumber(rec.lastReadAt, 0), readingNumber(rec.lastOpenedAt, 0));
}

function readingProgressRank(status) {
  if (status === "finished") return 2;
  if (status === "reading") return 1;
  return 0;
}

function readingProgressSource(a, b) {
  var aRead = readingNumber(a && a.lastReadAt, 0);
  var bRead = readingNumber(b && b.lastReadAt, 0);
  if (aRead > bRead) return a;
  if (bRead > aRead) return b;
  var aRank = readingProgressRank(a && a.progressStatus);
  var bRank = readingProgressRank(b && b.progressStatus);
  if (aRank > bRank) return a;
  if (bRank > aRank) return b;
  var aOpen = readingNumber(a && a.lastOpenedAt, 0);
  var bOpen = readingNumber(b && b.lastOpenedAt, 0);
  return aOpen >= bOpen ? a : b;
}

/* Field-aware merge so concurrent devices never lose progress:
 * newest reading progress (chapter/status/lastReadAt) wins, and lastOpenedAt
 * keeps the latest open time even when the other device only opened the book. */
function readingMergeRecords(a, b) {
  var ra = a ? readingNormalizeRecord(a, a.bookId) : null;
  var rb = b ? readingNormalizeRecord(b, b.bookId) : null;
  if (!ra) return rb;
  if (!rb) return ra;
  var bookId = ra.bookId || rb.bookId;
  var progress = readingProgressSource(ra, rb);
  var meta = readingNumber(rb.lastOpenedAt, 0) >= readingNumber(ra.lastOpenedAt, 0) ? rb : ra;
  var merged = {
    bookId: bookId,
    bookTitle: meta.bookTitle || progress.bookTitle,
    bookCover: meta.bookCover || progress.bookCover,
    authorName: meta.authorName || progress.authorName,
    lastChapterId: progress.lastChapterId,
    lastChapterNumber: readingNumber(progress.lastChapterNumber, 0),
    lastChapterTitle: progress.lastChapterTitle,
    lastReadAt: readingNumber(progress.lastReadAt, 0),
    lastOpenedAt: Math.max(readingNumber(ra.lastOpenedAt, 0), readingNumber(rb.lastOpenedAt, 0)),
    progressStatus: progress.progressStatus
  };
  if (merged.progressStatus === "opened") {
    merged.lastChapterId = "";
    merged.lastChapterNumber = 0;
    merged.lastChapterTitle = "";
    merged.lastReadAt = 0;
  }
  return readingNormalizeRecord(merged, bookId);
}

function readingPickNewerRecord(a, b) {
  return readingMergeRecords(a, b);
}

function readingRecordFromBook(book, existing, patch) {
  var base = existing && typeof existing === "object" ? readingStripLocal(existing) : {};
  var rec = readingNormalizeRecord(base, book.docId);
  rec.bookId = book.docId;
  if (book.title) rec.bookTitle = String(book.title).slice(0, 300);
  if (book.cover) rec.bookCover = String(book.cover);
  if (book.author) rec.authorName = String(book.author).slice(0, 200);
  if (!rec.bookTitle) rec.bookTitle = "Tanpa judul";
  patch = patch || {};
  Object.keys(patch).forEach(function(key) {
    rec[key] = patch[key];
  });
  return readingNormalizeRecord(rec, book.docId);
}

function readingGuestRecords() {
  var local = readingLocalRead();
  var out = {};
  Object.keys(local).forEach(function(key) {
    if (readingIsLocalRecordForGuest(local[key])) {
      out[key] = readingStripLocal(local[key]);
    }
  });
  return out;
}

function readingLocalUpsertOwned(uid, bookId, rec) {
  var local = readingLocalRead();
  var existing = local[bookId];
  if (existing && existing._syncOwner && existing._syncOwner !== uid) {
    // Never overwrite another account's pending local progress.
    return false;
  }
  var stored = readingStripLocal(rec);
  stored._syncOwner = uid;
  local[bookId] = stored;
  return readingLocalWrite(local);
}

function readingLocalRemoveOwned(uid, bookId) {
  var local = readingLocalRead();
  if (local[bookId] && local[bookId]._syncOwner === uid) {
    delete local[bookId];
    readingLocalWrite(local);
  }
}

/* ===== Queue actions while signed-in history is loading ===== */

function readingQueueOrRun(uid, action) {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  var currentUid = user ? user.uid : null;
  if (currentUid && currentUid === uid && (readingHistoryLoading || readingHistoryContextKey !== "user:" + uid)) {
    readingPendingActions.push({ uid: uid, run: action });
    return;
  }
  action();
}

function readingFlushPendingActions() {
  if (!readingPendingActions.length) return;
  var queued = readingPendingActions.slice();
  readingPendingActions = [];
  var currentUid = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : null;
  queued.forEach(function(item) {
    if (item.uid !== currentUid) return;
    try {
      item.run();
    } catch (e) {
      console.warn("Gagal memproses antrean riwayat bacaan:", e);
    }
  });
}

/* ===== Writing progress from the app ===== */

function readingPersistRecord(bookId, rec) {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  rec = readingNormalizeRecord(rec, bookId);

  if (user) {
    var uid = user.uid;
    var contextKey = "user:" + uid;
    readingHistoryCache[bookId] = rec;
    readingHistoryMode = "user";
    readingHistoryUid = uid;
    renderAllReadingHistory();

    var ref = db.collection("users").doc(uid).collection("readingHistory").doc(bookId);
    // Queue writes per signed-in user+book so rapid local actions (open detail
    // then open a chapter) do not race the same transaction base version.
    // Each transaction still re-reads the latest server document so two devices
    // updating the same novel cannot overwrite each other's newest progress.
    var queueKey = uid + ":" + bookId;
    var previous = readingWriteQueues[queueKey] || Promise.resolve();
    var runWrite = function() {
      return db.runTransaction(function(transaction) {
        return transaction.get(ref).then(function(snap) {
          var serverRec = snap.exists ? readingNormalizeRecord(snap.data(), bookId) : null;
          var merged = readingMergeRecords(serverRec, rec);
          var payload = readingStripLocal(merged);
          payload.bookId = bookId;
          transaction.set(ref, payload);
          return merged;
        });
      });
    };
    var writePromise = previous.then(runWrite, runWrite);
    var settled = writePromise.then(function(value) { return value; }, function() { return null; });
    readingWriteQueues[queueKey] = settled;
    settled.then(function() {
      if (readingWriteQueues[queueKey] === settled) delete readingWriteQueues[queueKey];
    });
    writePromise.then(function(finalRec) {
      var saved = readingNormalizeRecord(finalRec || rec, bookId);
      readingLocalRemoveOwned(uid, bookId);
      if (readingHistoryContextKey !== contextKey || readingHistoryUid !== uid) return;
      readingHistoryCache[bookId] = saved;
      renderAllReadingHistory();
    }).catch(function(err) {
      console.warn("Riwayat bacaan gagal disimpan ke Firestore:", firestoreErrorMessage(err));
      var storedLocally = readingLocalUpsertOwned(uid, bookId, rec);
      if (readingHistoryContextKey !== contextKey || readingHistoryUid !== uid) return;
      readingHistoryCache[bookId] = rec;
      readingHistoryError = storedLocally
        ? "Sebagian riwayat bacaan belum tersimpan ke akun (" +
          firestoreErrorMessage(err) + "). Data akan dicoba disinkronkan lagi saat Anda masuk kembali."
        : "Sebagian riwayat bacaan belum tersimpan ke akun (" +
          firestoreErrorMessage(err) + "). Data lokal akun lain tidak ditimpa.";
      renderAllReadingHistory();
    });
    return;
  }

  var local = readingLocalRead();
  var existingLocal = local[bookId];
  var guestStored = !(existingLocal && existingLocal._syncOwner);
  if (guestStored) {
    local[bookId] = readingStripLocal(rec);
    readingLocalWrite(local);
  }
  readingHistoryCache[bookId] = readingStripLocal(rec);
  readingHistoryContextKey = "guest";
  readingHistoryMode = "guest";
  readingHistoryUid = null;
  renderAllReadingHistory();
}

function recordBookOpened(book) {
  if (!book || !book.docId) return;
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  var uid = user ? user.uid : null;
  var bookId = book.docId;
  var snapshot = {
    docId: book.docId,
    title: book.title || "",
    cover: book.cover || "",
    author: book.author || ""
  };
  var openedAt = Date.now();

  readingQueueOrRun(uid, function() {
    var existing = readingHistoryCache[bookId] || null;
    var currentUidNow = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : null;
    if (currentUidNow !== uid) return;
    var rec = readingRecordFromBook(snapshot, existing, {
      lastOpenedAt: openedAt,
      progressStatus: existing && existing.progressStatus ? existing.progressStatus : "opened"
    });
    readingPersistRecord(bookId, rec);
  });
}

function recordChapterRead(book, chapterIndex, chapter, chapters) {
  if (!book || !book.docId) return;
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  var uid = user ? user.uid : null;
  var bookId = book.docId;
  var chaptersList = chapters || (typeof getBookChapters === "function" ? getBookChapters(book) : []);
  var idx = typeof chapterIndex === "number" ? chapterIndex : 0;
  var active = chapter || chaptersList[idx] || {};
  var chapterId = active.chapterId || active.id || ("ch-" + (idx + 1));
  var chapterNumber = idx + 1;
  var chapterTitle = active.title || ("Bab " + chapterNumber);
  var isLast = idx >= Math.max(0, chaptersList.length - 1);
  var snapshot = {
    docId: book.docId,
    title: book.title || "",
    cover: book.cover || "",
    author: book.author || ""
  };
  var readAt = Date.now();

  readingQueueOrRun(uid, function() {
    var existing = readingHistoryCache[bookId] || null;
    var currentUidNow = (typeof currentUser !== "undefined" && currentUser) ? currentUser.uid : null;
    if (currentUidNow !== uid) return;
    var rec = readingRecordFromBook(snapshot, existing, {
      lastChapterId: String(chapterId).slice(0, 120),
      lastChapterNumber: chapterNumber,
      lastChapterTitle: String(chapterTitle).slice(0, 300),
      lastReadAt: readAt,
      lastOpenedAt: (existing && existing.lastOpenedAt) || readAt,
      progressStatus: isLast ? "finished" : "reading"
    });
    readingPersistRecord(bookId, rec);
  });
}

/* ===== Auth change + sync ===== */

function readingSyncAndLoad(user) {
  var uid = user.uid;
  var contextKey = "user:" + uid;
  readingHistoryContextKey = contextKey;
  readingHistoryMode = "user";
  readingHistoryUid = uid;
  readingHistoryLoading = true;
  readingHistoryError = null;
  readingHistoryCache = {};
  renderAllReadingHistory();

  var localAll = readingLocalRead();
  var picked = {};
  var pickedKeys = [];
  Object.keys(localAll).forEach(function(key) {
    var rec = localAll[key];
    if (!rec) return;
    if (!rec._syncOwner || rec._syncOwner === uid) {
      rec._syncOwner = uid;
      picked[key] = rec;
      pickedKeys.push(key);
    }
  });

  if (pickedKeys.length) {
    pickedKeys.forEach(function(key) { localAll[key] = picked[key]; });
    readingLocalWrite(localAll);
  }

  var historyRef = db.collection("users").doc(uid).collection("readingHistory");

  if (!pickedKeys.length) {
    historyRef.get().then(function(snap) {
      if (readingHistoryContextKey !== contextKey) return;
      var remote = {};
      snap.forEach(function(doc) {
        remote[doc.id] = readingNormalizeRecord(doc.data(), doc.id);
      });
      readingHistoryCache = remote;
      readingHistoryLoading = false;
      readingHistoryError = null;
      readingFlushPendingActions();
      renderAllReadingHistory();
    }).catch(function(err) {
      if (readingHistoryContextKey !== contextKey) return;
      readingHistoryLoading = false;
      readingHistoryError = "Riwayat bacaan belum dapat dimuat: " + firestoreErrorMessage(err);
      readingFlushPendingActions();
      renderAllReadingHistory();
    });
    return;
  }

  // Read the collection first, then merge each pending local record with the
  // latest server document inside a document transaction so concurrent updates
  // from another device are not lost. (Web SDK transactions only accept
  // document references, not collection/query reads.)
  historyRef.get().then(function(baseSnap) {
    if (readingHistoryContextKey !== contextKey) return null;
    var baseRemote = {};
    baseSnap.forEach(function(doc) {
      baseRemote[doc.id] = readingNormalizeRecord(doc.data(), doc.id);
    });
    var synced = {};
    var chain = Promise.resolve();
    pickedKeys.forEach(function(key) {
      chain = chain.then(function() {
        var ref = historyRef.doc(key);
        var localRec = readingStripLocal(picked[key]);
        return db.runTransaction(function(transaction) {
          return transaction.get(ref).then(function(docSnap) {
            var serverRec = docSnap.exists ? readingNormalizeRecord(docSnap.data(), key) : null;
            var merged = readingMergeRecords(serverRec, localRec);
            var payload = readingStripLocal(merged);
            payload.bookId = key;
            transaction.set(ref, payload);
            return merged;
          });
        }).then(function(merged) {
          synced[key] = readingNormalizeRecord(merged, key);
        });
      });
    });
    return chain.then(function() {
      var result = {};
      Object.keys(baseRemote).forEach(function(key) { result[key] = baseRemote[key]; });
      pickedKeys.forEach(function(key) {
        if (synced[key]) result[key] = synced[key];
      });
      return result;
    });
  }).then(function(merged) {
    if (!merged || readingHistoryContextKey !== contextKey) return;
    var latestLocal = readingLocalRead();
    var changed = false;
    pickedKeys.forEach(function(key) {
      if (latestLocal[key] && latestLocal[key]._syncOwner === uid) {
        delete latestLocal[key];
        changed = true;
      }
    });
    if (changed) readingLocalWrite(latestLocal);

    readingHistoryCache = merged;
    readingHistoryLoading = false;
    readingHistoryError = null;
    readingFlushPendingActions();
    renderAllReadingHistory();
  }).catch(function(err) {
    if (readingHistoryContextKey !== contextKey) return;
    // Keep local data intact for a retry on the next sign-in.
    var fallback = {};
    pickedKeys.forEach(function(key) {
      fallback[key] = readingStripLocal(picked[key]);
    });
    readingHistoryCache = fallback;
    readingHistoryLoading = false;
    readingHistoryError = "Riwayat bacaan lokal belum tersinkron ke akun (" +
      firestoreErrorMessage(err) + "). Data lokal tetap disimpan dan akan dicoba lagi saat Anda masuk kembali.";
    readingFlushPendingActions();
    renderAllReadingHistory();
  });
}

function readingLoadGuestContext() {
  readingHistoryContextKey = "guest";
  readingHistoryMode = "guest";
  readingHistoryUid = null;
  readingHistoryLoading = false;
  readingHistoryError = null;
  readingHistoryCache = readingGuestRecords();
  readingGuestLoaded = true;
  renderAllReadingHistory();
}

function onAuthUserChanged(user) {
  if (user) {
    if (readingLastAuthUid === user.uid && readingHistoryContextKey === "user:" + user.uid) {
      return;
    }
    readingLastAuthUid = user.uid;
    readingPendingActions = [];
    readingSyncAndLoad(user);
    return;
  }
  readingLastAuthUid = null;
  readingPendingActions = [];
  readingLoadGuestContext();
}

function onReadingViewShown(view) {
  if (view === "bacaan") {
    renderAllReadingHistory();
  }
}

function onProfileHistoryShown() {
  renderAllReadingHistory();
}

/* ===== Rendering ===== */

function readingRelativeTime(ms) {
  var value = Number(ms) || 0;
  if (!value) return "";
  var date = new Date(value);
  if (isNaN(date.getTime())) return "";
  var diff = Date.now() - value;
  if (diff < 0) diff = 0;
  var minute = 60000, hour = 3600000, day = 86400000;
  if (diff < minute) return "Baru saja";
  if (diff < hour) return Math.floor(diff / minute) + " menit lalu";
  if (diff < day) return Math.floor(diff / hour) + " jam lalu";
  if (diff < day * 2) return "Kemarin";
  if (diff < day * 7) return Math.floor(diff / day) + " hari lalu";
  return date.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function readingLastActivityLabel(rec) {
  if (rec.lastReadAt) {
    return "Terakhir dibaca " + readingRelativeTime(rec.lastReadAt);
  }
  if (rec.lastOpenedAt) {
    return "Terakhir dibuka " + readingRelativeTime(rec.lastOpenedAt);
  }
  return "Belum ada riwayat waktu";
}

function readingChapterLabel(rec) {
  if (rec.lastChapterNumber > 0) {
    var num = "Bab " + rec.lastChapterNumber;
    if (rec.lastChapterTitle) {
      var title = String(rec.lastChapterTitle).trim();
      if (title && title.toLowerCase() !== num.toLowerCase()) {
        return num + " · " + title;
      }
      return num;
    }
    return num;
  }
  if (rec.progressStatus === "opened") return "Belum mulai membaca bab";
  return "Bab belum tersedia";
}

function readingSortedRecords() {
  var list = Object.keys(readingHistoryCache).map(function(key) {
    return readingNormalizeRecord(readingHistoryCache[key], key);
  });
  list.sort(function(a, b) {
    var readDiff = readingNumber(b.lastReadAt, 0) - readingNumber(a.lastReadAt, 0);
    if (readDiff !== 0) return readDiff;
    var openDiff = readingNumber(b.lastOpenedAt, 0) - readingNumber(a.lastOpenedAt, 0);
    if (openDiff !== 0) return openDiff;
    return String(a.bookTitle).localeCompare(String(b.bookTitle));
  });
  return list;
}

function readingResolveChapterIndex(book, rec) {
  var chapters = (typeof getBookChapters === "function") ? getBookChapters(book) : [];
  if (!chapters.length) return -1;
  var wantedId = String(rec.lastChapterId || "").trim();
  if (wantedId) {
    for (var i = 0; i < chapters.length; i++) {
      var ch = chapters[i] || {};
      var cid = ch.chapterId || ch.id || ("ch-" + (i + 1));
      if (String(cid) === wantedId) return i;
    }
  }
  var num = Number(rec.lastChapterNumber) || 0;
  if (num >= 1 && num <= chapters.length) return num - 1;
  return -1;
}

function readingContinueFromRecord(bookId) {
  var rec = readingNormalizeRecord(readingHistoryCache[bookId], bookId);
  if (!rec.bookId) return;
  var book = null;
  if (typeof books !== "undefined" && books && books.length) {
    book = books.find(function(b) { return b.docId === rec.bookId; }) || null;
  }
  if (!book) {
    alert("Novel ini sudah tidak tersedia di BabKita. Riwayat dapat Anda hapus dari daftar.");
    return;
  }

  var chapters = getBookChapters(book);
  if (!chapters.length) {
    alert("Novel ini belum memiliki bab. Silakan buka daftar isi novel.");
    if (typeof openDetail === "function") openDetail(book.docId, { skipViewCount: true });
    return;
  }

  var idx = readingResolveChapterIndex(book, rec);
  if (idx < 0) {
    var message = rec.lastChapterNumber > 0
      ? "Bab yang terakhir Anda baca tidak ditemukan lagi di novel ini. Silakan pilih bab dari daftar isi novel."
      : "Bab belum tersedia. Silakan pilih bab dari daftar isi novel.";
    alert(message);
    if (typeof openDetail === "function") openDetail(book.docId, { skipViewCount: true });
    return;
  }

  if (typeof openDetail === "function") openDetail(book.docId, { skipViewCount: true });
  if (typeof openReader === "function") openReader(idx);
}

function readingDeleteRecord(bookId) {
  var rec = readingNormalizeRecord(readingHistoryCache[bookId], bookId);
  if (!rec.bookId) return;
  var title = rec.bookTitle || "novel ini";

  askConfirm({
    title: "Hapus dari Daftar Bacaan",
    message: 'Hapus "' + title + '" dari daftar Bacaan?\n\nNovel aslinya tidak akan dihapus dari BabKita.',
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    if (readingDeleteInProgress[bookId]) return;
    readingDeleteInProgress[bookId] = true;
    readingRemoveRecordFromStore(bookId).then(function() {
      readingDeleteInProgress[bookId] = false;
      delete readingHistoryCache[bookId];
      renderAllReadingHistory();
    }).catch(function(err) {
      readingDeleteInProgress[bookId] = false;
      alert("Gagal menghapus riwayat: " + firestoreErrorMessage(err));
    });
  });
}

function readingRemoveRecordFromStore(bookId) {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  if (user) {
    return db.collection("users").doc(user.uid).collection("readingHistory").doc(bookId).delete()
      .then(function() {
        // Only remove local entries owned by this account; other accounts'
        // pending local records must stay untouched.
        readingLocalRemoveOwned(user.uid, bookId);
      });
  }
  var local = readingLocalRead();
  if (local[bookId] && !local[bookId]._syncOwner) {
    delete local[bookId];
    readingLocalWrite(local);
  }
  return Promise.resolve();
}

function readingResolveCoverSrc(rec) {
  var stored = readingCoverUrlForStorage(rec && rec.bookCover);
  if (stored) return (typeof safeImageSrc === "function") ? safeImageSrc(stored) : stored;
  if (!rec || !rec.bookId || typeof books === "undefined" || !books || !books.length) return "";
  for (var i = 0; i < books.length; i++) {
    var b = books[i] || {};
    if (b.docId !== rec.bookId) continue;
    var live = (typeof safeImageSrc === "function") ? safeImageSrc(b.cover) : "";
    if (live) return live;
  }
  return "";
}

function readingBuildCover(rec) {
  var cover = document.createElement("div");
  cover.className = "reading-cover";
  var src = readingResolveCoverSrc(rec);
  if (src) {
    var img = document.createElement("img");
    img.src = src;
    img.alt = "Cover " + (rec.bookTitle || "novel");
    img.loading = "lazy";
    img.addEventListener("error", function() {
      cover.innerHTML = "";
      var fb = document.createElement("span");
      fb.className = "reading-cover-fallback";
      fb.textContent = (rec.bookTitle || "B").charAt(0).toUpperCase();
      cover.appendChild(fb);
    });
    cover.appendChild(img);
  } else {
    var fallback = document.createElement("span");
    fallback.className = "reading-cover-fallback";
    fallback.textContent = (rec.bookTitle || "B").charAt(0).toUpperCase();
    cover.appendChild(fallback);
  }
  return cover;
}

function readingBuildCard(rec) {
  var card = document.createElement("div");
  card.className = "reading-card";
  card.setAttribute("data-book-id", rec.bookId);

  card.appendChild(readingBuildCover(rec));

  var body = document.createElement("div");
  body.className = "reading-body";

  var title = document.createElement("div");
  title.className = "reading-title";
  title.textContent = rec.bookTitle || "Tanpa judul";

  var author = document.createElement("div");
  author.className = "reading-author";
  author.textContent = rec.authorName ? ("oleh " + rec.authorName) : "Penulis tidak diketahui";

  var chapter = document.createElement("div");
  chapter.className = "reading-progress";
  chapter.textContent = readingChapterLabel(rec);

  var time = document.createElement("div");
  time.className = "reading-time";
  time.textContent = readingLastActivityLabel(rec);

  var actions = document.createElement("div");
  actions.className = "reading-actions";

  var continueBtn = document.createElement("button");
  continueBtn.type = "button";
  continueBtn.className = "btn btn-amber";
  continueBtn.textContent = "Lanjutkan Membaca";
  continueBtn.addEventListener("click", function() {
    readingContinueFromRecord(rec.bookId);
  });

  var deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "btn btn-outline reading-delete-btn";
  deleteBtn.textContent = "Hapus";
  deleteBtn.addEventListener("click", function() {
    readingDeleteRecord(rec.bookId);
  });

  actions.appendChild(continueBtn);
  actions.appendChild(deleteBtn);
  body.appendChild(title);
  body.appendChild(author);
  body.appendChild(chapter);
  body.appendChild(time);
  body.appendChild(actions);
  card.appendChild(body);
  return card;
}

function readingBuildState(message, options) {
  options = options || {};
  var box = document.createElement("div");
  box.className = "reading-state" + (options.error ? " is-error" : "");
  if (options.title) {
    var title = document.createElement("h3");
    title.className = "reading-state-title";
    title.textContent = options.title;
    box.appendChild(title);
  }
  var p = document.createElement("p");
  p.className = "reading-state-text";
  p.textContent = message;
  box.appendChild(p);
  if (options.actionLabel && typeof options.onAction === "function") {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-amber";
    btn.textContent = options.actionLabel;
    btn.addEventListener("click", options.onAction);
    box.appendChild(btn);
  }
  return box;
}

function readingRenderInto(containerId) {
  var container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = "";

  if (readingHistoryLoading && !Object.keys(readingHistoryCache).length) {
    var loading = document.createElement("p");
    loading.className = "reading-loading";
    loading.textContent = "Memuat riwayat bacaan...";
    container.appendChild(loading);
    return;
  }

  var records = readingSortedRecords();

  if (readingHistoryError) {
    var note = document.createElement("div");
    note.className = "reading-note";
    note.textContent = readingHistoryError;
    container.appendChild(note);
  }

  if (!records.length) {
    if (readingHistoryError) return;
    container.appendChild(readingBuildState(
      "Novel yang Anda baca akan tersimpan di sini. Anda bisa melanjutkan membaca kapan saja.",
      {
        title: "Belum Ada Bacaan",
        actionLabel: "Jelajahi Novel di Beranda",
        onAction: function() {
          if (typeof pickCat === "function") pickCat("Semua");
          else if (typeof showView === "function") showView("home");
        }
      }
    ));
    return;
  }

  var list = document.createElement("div");
  list.className = "reading-list";
  records.forEach(function(rec) {
    list.appendChild(readingBuildCard(rec));
  });
  container.appendChild(list);
}

function renderAllReadingHistory() {
  readingRenderInto("bacaanList");
  readingRenderInto("profileReadingHistoryList");
}
