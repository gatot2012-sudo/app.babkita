/* BabKita account deletion flow (Play Store data deletion compliance).
 * Deletes user-owned Firestore data first (posts, comments, novels, reading
 * history, ebook access), then the Firebase Auth account. Transaction records
 * (storeOrders, donationTransactions) are retained for legal/accounting
 * obligations and disclosed on /delete-account/.
 */

var ACCOUNT_DELETE_PENDING_KEY = "babkita_account_delete_pending";
var accountDeletionInProgress = false;
var ACCOUNT_DELETE_BATCH_SIZE = 400;

function accountDeletionStatus(text) {
  var el = document.getElementById("deleteAccountStatus");
  if (!el) return;
  if (!text) {
    el.style.display = "none";
    el.textContent = "";
    return;
  }
  el.style.display = "block";
  el.textContent = text;
}

function accountDeletionSetBusy(busy) {
  accountDeletionInProgress = !!busy;
  var btn = document.getElementById("deleteAccountBtn");
  if (btn) {
    btn.disabled = !!busy;
    btn.textContent = busy ? "Menghapus akun..." : "Hapus Akun";
  }
}

function accountDeletionAuthError(err) {
  var code = err && err.code ? err.code : "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") {
    return "Verifikasi dibatalkan. Akun Anda tidak dihapus.";
  }
  if (code === "auth/network-request-failed") {
    return "Koneksi internet terputus. Silakan coba lagi.";
  }
  if (code === "auth/requires-recent-login") {
    return "Sesi login terlalu lama. Silakan masuk ulang lalu coba hapus akun kembali.";
  }
  if (code === "auth/too-many-requests") {
    return "Terlalu banyak percobaan. Silakan tunggu beberapa saat lalu coba lagi.";
  }
  return "Gagal menghapus akun: " + (err && err.message ? err.message : "Terjadi kesalahan.");
}

function accountDeletionReauthGoogle(user) {
  var provider = new firebase.auth.GoogleAuthProvider();
  return user.reauthenticateWithPopup(provider).then(function() {
    return { redirecting: false };
  }).catch(function(err) {
    var code = err && err.code ? err.code : "";
    if (code === "auth/popup-blocked"
        || code === "auth/operation-not-supported-in-this-environment"
        || code === "auth/web-storage-unsupported"
        || code === "auth/unsupported-persistence-type") {
      try { window.sessionStorage.setItem(ACCOUNT_DELETE_PENDING_KEY, user.uid); } catch (e) {}
      return user.reauthenticateWithRedirect(provider).then(function() {
        return { redirecting: true };
      });
    }
    throw err;
  });
}

function accountDeletionIsGoogleUser(user) {
  var providers = (user && user.providerData) || [];
  for (var i = 0; i < providers.length; i++) {
    if (providers[i] && providers[i].providerId === "google.com") return true;
  }
  return false;
}

/* Ensure the session is recent enough for Firebase Auth user.delete().
 * Google users are re-authenticated up-front only when the login is older
 * than 4 minutes (or when auth_time is unavailable). */
function accountDeletionEnsureRecentLogin(user) {
  if (!accountDeletionIsGoogleUser(user)) return Promise.resolve({ redirecting: false });
  return user.getIdTokenResult().then(function(result) {
    var claims = (result && result.claims) || {};
    var authTimeMs = claims.auth_time ? Number(claims.auth_time) * 1000 : 0;
    if (authTimeMs && (Date.now() - authTimeMs) < 4 * 60 * 1000) {
      return { redirecting: false };
    }
    return accountDeletionReauthGoogle(user);
  }).catch(function() {
    return accountDeletionReauthGoogle(user);
  });
}

function accountDeletionDeleteQuery(query) {
  return query.limit(ACCOUNT_DELETE_BATCH_SIZE).get().then(function(snap) {
    if (!snap || snap.empty) return;
    var batch = db.batch();
    snap.docs.forEach(function(doc) { batch.delete(doc.ref); });
    return batch.commit().then(function() {
      return accountDeletionDeleteQuery(query);
    });
  });
}

function accountDeletionCleanupPost(postRef) {
  return postRef.collection("comments").limit(ACCOUNT_DELETE_BATCH_SIZE).get().then(function(snap) {
    if (!snap || snap.empty) {
      return postRef.delete();
    }
    var batch = db.batch();
    snap.docs.forEach(function(doc) { batch.delete(doc.ref); });
    return batch.commit().then(function() {
      return accountDeletionCleanupPost(postRef);
    });
  });
}

function accountDeletionDeletePosts(uid) {
  return db.collection("communityPosts").where("authorUid", "==", uid).get().then(function(snap) {
    var chain = Promise.resolve();
    snap.docs.forEach(function(doc) {
      chain = chain.then(function() {
        var postRef = doc.ref;
        return postRef.get().then(function(current) {
          if (!current.exists) return;
          var data = current.data() || {};
          if (data.status === "active") {
            return postRef.update({ status: "deleting" }).then(function() {
              return accountDeletionCleanupPost(postRef);
            });
          }
          if (data.status === "deleting") {
            return accountDeletionCleanupPost(postRef);
          }
          // Legacy/inactive post that cannot be updated under the rules:
          // try deleting it directly (rules allow owner only when deleting).
          return postRef.delete();
        });
      });
    });
    return chain;
  });
}

function accountDeletionDeleteComments(uid) {
  // Comments on other users' posts (collection group query; requires the
  // matching collection group rule and index in production).
  return accountDeletionDeleteQuery(
    db.collectionGroup("comments").where("authorUid", "==", uid)
  );
}

function accountDeletionDeleteBooks(uid) {
  return accountDeletionDeleteQuery(
    db.collection("books").where("authorUid", "==", uid)
  );
}

function accountDeletionDeleteEbookAccess(uid) {
  return accountDeletionDeleteQuery(
    db.collection("ebookAccess").where("userUid", "==", uid)
  );
}

function accountDeletionDeleteReadingHistory(uid) {
  return accountDeletionDeleteQuery(
    db.collection("users").doc(uid).collection("readingHistory")
  );
}

function accountDeletionCleanupLocal(uid) {
  try {
    if (typeof readingLocalRead === "function" && typeof readingLocalWrite === "function") {
      var local = readingLocalRead();
      var changed = false;
      Object.keys(local).forEach(function(key) {
        var rec = local[key];
        if (rec && rec._syncOwner === uid) {
          delete local[key];
          changed = true;
        }
      });
      if (changed) readingLocalWrite(local);
    }
  } catch (e) {}
  if (typeof readingHistoryCache !== "undefined") {
    readingHistoryCache = {};
  }
  try { window.sessionStorage.removeItem(ACCOUNT_DELETE_PENDING_KEY); } catch (e) {}
  if (typeof ugcClearBlockedForContext === "function") {
    ugcClearBlockedForContext(uid);
  }
  if (typeof communityCancelCleanupTimers === "function") {
    communityCancelCleanupTimers();
  }
}

function accountDeletionFinishUi() {
  accountDeletionSetBusy(false);
  accountDeletionStatus("");
  if (typeof closeModal === "function") {
    closeModal("authModal");
  }
  if (typeof showView === "function") {
    showView("home");
  }
  alert("Akun BabKita Anda telah dihapus. Terima kasih telah menjadi bagian dari BabKita.");
}

function accountDeletionRun(user) {
  var uid = user.uid;
  accountDeletionStatus("Menghapus riwayat bacaan...");
  return accountDeletionDeleteReadingHistory(uid)
    .then(function() {
      accountDeletionStatus("Menghapus komentar Anda...");
      return accountDeletionDeleteComments(uid);
    })
    .then(function() {
      accountDeletionStatus("Menghapus postingan komunitas Anda...");
      return accountDeletionDeletePosts(uid);
    })
    .then(function() {
      accountDeletionStatus("Menghapus akses e-book Anda...");
      return accountDeletionDeleteEbookAccess(uid);
    })
    .then(function() {
      accountDeletionStatus("Menghapus novel yang Anda terbitkan...");
      return accountDeletionDeleteBooks(uid);
    })
    .then(function() {
      accountDeletionStatus("Menghapus akun login...");
      return user.delete();
    })
    .then(function() {
      accountDeletionCleanupLocal(uid);
      accountDeletionFinishUi();
      return { deleted: true };
    }, function(err) {
      if (err && err.code === "auth/requires-recent-login" && accountDeletionIsGoogleUser(user)) {
        accountDeletionStatus("Memverifikasi ulang akun Google...");
        return accountDeletionReauthGoogle(user).then(function(result) {
          if (result && result.redirecting) return { redirecting: true };
          accountDeletionStatus("Menghapus akun login...");
          return user.delete().then(function() {
            accountDeletionCleanupLocal(uid);
            accountDeletionFinishUi();
            return { deleted: true };
          });
        });
      }
      throw err;
    });
}

function deleteBabKitaAccount() {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  if (!user) {
    alert("Silakan masuk terlebih dahulu untuk menghapus akun.");
    if (typeof openModal === "function") openModal("authModal");
    return;
  }
  if (accountDeletionInProgress) return;

  askConfirm({
    title: "Hapus Akun BabKita",
    message: "Akun BabKita Anda akan dihapus secara permanen.\n\n"
      + "Data yang dihapus: akun Google/login dari aplikasi, riwayat bacaan, "
      + "postingan dan komentar komunitas, akses e-book, serta novel yang Anda terbitkan.\n\n"
      + "Riwayat pesanan Toko Buku dan transaksi donasi tetap disimpan untuk "
      + "kewajiban hukum/akuntansi.\n\n"
      + "Tindakan ini tidak dapat dibatalkan. Lanjutkan?",
    confirmLabel: "Hapus Akun",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    if (accountDeletionInProgress) return;
    accountDeletionSetBusy(true);
    accountDeletionStatus("Memverifikasi akun...");
    return accountDeletionEnsureRecentLogin(user).then(function(result) {
      if (result && result.redirecting) {
        // Page navigates away for Google re-authentication; deletion resumes
        // automatically after returning via accountDeletionHandleRedirectResult().
        return { redirecting: true };
      }
      return accountDeletionRun(user);
    }).then(function(result) {
      if (!result || !result.redirecting) return;
      accountDeletionSetBusy(false);
    }).catch(function(err) {
      accountDeletionSetBusy(false);
      accountDeletionStatus("");
      alert(accountDeletionAuthError(err));
    });
  });
}

/* Handles a redirect-based Google re-authentication result that was started
 * by the account deletion flow. Called once by processAuthRedirectResult()
 * in app.js (the single getRedirectResult() consumer). Returns true when the
 * pending deletion took ownership of the redirect result.
 */
function accountDeletionHandleRedirectResult(result, error) {
  var pendingUid = null;
  try { pendingUid = window.sessionStorage.getItem(ACCOUNT_DELETE_PENDING_KEY); } catch (e) {}
  if (!pendingUid) return false;
  try { window.sessionStorage.removeItem(ACCOUNT_DELETE_PENDING_KEY); } catch (e) {}

  if (error) {
    accountDeletionSetBusy(false);
    accountDeletionStatus("");
    alert(accountDeletionAuthError(error));
    return true;
  }
  if (!result || !result.user || result.user.uid !== pendingUid) {
    accountDeletionSetBusy(false);
    accountDeletionStatus("");
    alert("Verifikasi login dibatalkan. Akun Anda tidak dihapus.");
    return true;
  }
  if (accountDeletionInProgress) return true;

  accountDeletionSetBusy(true);
  accountDeletionStatus("Melanjutkan penghapusan akun...");
  accountDeletionRun(result.user).then(function() {
    return { deleted: true };
  }).catch(function(err) {
    accountDeletionSetBusy(false);
    accountDeletionStatus("");
    alert(accountDeletionAuthError(err));
  });
  return true;
}
