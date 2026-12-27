/* BabKita Community page: CMS information board + lightweight reader/author forum.
 * Collections: `communityPosts` and `communityPosts/{postId}/comments`.
 * Badges are derived from Firestore data (`books` author UID / MAIN_ADMIN_UID), never stored on posts.
 */

var COMMUNITY_CATEGORIES = ["Diskusi Buku", "Rekomendasi Bacaan", "Sapa Penulis", "Tanya Jawab"];
var COMMUNITY_PAGE_SIZE = 10;
var COMMUNITY_MAX_POST_LENGTH = 3000;
var COMMUNITY_MAX_COMMENT_LENGTH = 1000;
var COMMUNITY_NEWS_PREVIEW_LIMIT = 10;

var communityPosts = [];
var communityLastDoc = null;
var communityHasMore = false;
var communityPostsLoaded = false;
var communityLoading = false;
var communityListError = null;
var communitySubmittingPost = false;
var communityCommentsState = {};
var communitySubmittingComment = {};
var communityDeletingComment = {};
var communityDeletingPost = {};
var communityNewsExpanded = false;
var communityProfileModalReady = false;
var communityCommentCounts = {};
var communityCleanupInFlight = {};
var communityCleanupRetry = {};
var communityCleanupListenersBound = false;
var communityResumeTimer = null;
var communityResumeInFlight = null;
var COMMUNITY_CLEANUP_BATCH_SIZE = 400;
var COMMUNITY_SHARE_MAX_LENGTH = 3000;
var COMMUNITY_PIN_COLLECTION = "communityMeta";
var COMMUNITY_PIN_DOC_ID = "pinnedPost";
var communityBookCache = {};
var communityBookLoading = {};
var communityPinnedPostId = null;
var communityPinnedPost = null;
var communityPinnedLoading = false;
var communityPinning = false;
var communityPendingShareBookId = "";
var communityShareBookId = "";
var communitySubmittingShare = false;

/* ===== Helpers ===== */

function communityTimestampMs(value) {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value.toDate === "function") {
    try { return value.toDate().getTime(); } catch (e) { return 0; }
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") {
    var d = new Date(value);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }
  return 0;
}

function communityCommentCount(postId) {
  var value = communityCommentCounts[postId];
  return (typeof value === "number" && value >= 0) ? value : null;
}

/* Comment counts are always derived from real comment documents, never from a
 * mutable field on the post. Uses the Firestore aggregation query when the
 * loaded SDK supports it, otherwise falls back to reading the comment docs
 * client-side (the compat SDK build used here has no Query.count()). */
function communityFetchCommentCount(postId) {
  var query = db.collection("communityPosts").doc(postId).collection("comments");
  if (typeof query.count === "function") {
    return query.count().get().then(function(snap) {
      return Math.max(0, Number(snap.data().count) || 0);
    });
  }
  return query.get().then(function(snap) {
    if (typeof snap.size === "number") return Math.max(0, snap.size);
    return Math.max(0, (snap.docs || []).length);
  });
}

function communityRefreshCommentCount(postId) {
  return communityFetchCommentCount(postId).then(function(count) {
    communityCommentCounts[postId] = count;
    if (communityPostsLoaded || communityLoading) renderCommunityPosts();
    return count;
  }).catch(function() {
    return null;
  });
}

function communityLoadCommentCounts(posts) {
  var list = posts || [];
  var tasks = list.map(function(post) {
    return Promise.resolve().then(function() {
      return communityFetchCommentCount(post.postId);
    }).then(function(count) {
      communityCommentCounts[post.postId] = count;
    }).catch(function() {
      // Count is best-effort; the post stays readable even if counting
      // fails/is temporarily denied/offline.
    });
  });
  return Promise.all(tasks);
}

function communityFormatTime(value) {
  var ms = communityTimestampMs(value);
  if (!ms) return "Baru saja";
  var date = new Date(ms);
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function communityNovelCountForUid(uid) {
  if (!uid || typeof books === "undefined" || !books || !books.length) return 0;
  var count = 0;
  for (var i = 0; i < books.length; i++) {
    var b = books[i] || {};
    if (isNewsCategoryName(b.category)) continue;
    if (b.authorUid && b.authorUid === uid) count++;
  }
  return count;
}

function communityIsAuthorUid(uid) {
  return communityNovelCountForUid(uid) > 0;
}

function communityIsAdminUid(uid) {
  return !!(uid && typeof isMainAdmin === "function" && isMainAdmin({ uid: uid }));
}

function communityInitials(name) {
  var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

function communityAvatarElement(photo, name, extraClass) {
  var wrap = document.createElement("div");
  wrap.className = "community-avatar" + (extraClass ? " " + extraClass : "");
  var src = (typeof safeImageSrc === "function") ? safeImageSrc(photo) : "";
  if (src) {
    var img = document.createElement("img");
    img.src = src;
    img.alt = "Foto profil " + (name || "pengguna");
    img.loading = "lazy";
    img.addEventListener("error", function() {
      wrap.innerHTML = "";
      wrap.textContent = communityInitials(name);
    });
    wrap.appendChild(img);
  } else {
    wrap.textContent = communityInitials(name);
  }
  return wrap;
}

function communityBuildBadge(text, kind) {
  var span = document.createElement("span");
  span.className = "community-badge " + kind;
  span.textContent = text;
  return span;
}

function communityBuildBadgeList(uid) {
  var badges = document.createElement("span");
  badges.className = "community-badges";
  if (communityIsAdminUid(uid)) {
    badges.appendChild(communityBuildBadge("Admin", "is-admin"));
  }
  if (communityIsAuthorUid(uid)) {
    badges.appendChild(communityBuildBadge("Penulis", "is-author"));
  }
  return badges;
}

function communityInfoTypeLabel(type) {
  if (type === "pengumuman") return "Pengumuman";
  if (type === "promosi") return "Promosi";
  return "Berita";
}

/* ===== CMS information board ===== */

function renderCommunityNewsBoard() {
  var container = document.getElementById("communityNewsBoard");
  if (!container) return;
  container.innerHTML = "";

  var loaded = (typeof publicNewsLoaded !== "undefined") ? publicNewsLoaded : true;
  var error = (typeof publicNewsError !== "undefined") ? publicNewsError : null;

  if (!loaded) {
    var loading = document.createElement("p");
    loading.className = "community-state";
    loading.textContent = "Memuat berita dan pengumuman...";
    container.appendChild(loading);
    return;
  }

  var items = [];
  if (typeof getCombinedPublicNews === "function") items = getCombinedPublicNews();
  else if (typeof publicNews !== "undefined") items = publicNews.slice();
  items = items.filter(function(item) {
    if (!item) return false;
    return !item.status || item.status === "published";
  });

  if (error && !items.length) {
    var err = document.createElement("p");
    err.className = "community-state is-error";
    err.textContent = "Berita dan pengumuman belum dapat dimuat: " + error;
    container.appendChild(err);
    return;
  }

  if (!items.length) {
    var empty = document.createElement("p");
    empty.className = "community-state";
    empty.textContent = "Belum ada informasi yang dipublikasikan.";
    container.appendChild(empty);
    return;
  }

  if (error) {
    var warn = document.createElement("p");
    warn.className = "community-state is-warn";
    warn.textContent = "Sebagian data CMS belum dapat dimuat (" + error + ").";
    container.appendChild(warn);
  }

  var list = document.createElement("div");
  list.className = "community-info-list";
  var visible = communityNewsExpanded ? items : items.slice(0, COMMUNITY_NEWS_PREVIEW_LIMIT);

  visible.forEach(function(item) {
    list.appendChild(buildCommunityInfoCard(item));
  });
  container.appendChild(list);

  if (items.length > COMMUNITY_NEWS_PREVIEW_LIMIT) {
    var moreWrap = document.createElement("div");
    moreWrap.className = "community-more-wrap";
    var moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn btn-outline";
    moreBtn.textContent = communityNewsExpanded
      ? "Tampilkan Lebih Sedikit"
      : "Lihat Semua (" + items.length + ")";
    moreBtn.addEventListener("click", function() {
      communityNewsExpanded = !communityNewsExpanded;
      renderCommunityNewsBoard();
    });
    moreWrap.appendChild(moreBtn);
    container.appendChild(moreWrap);
  }
}

function buildCommunityInfoCard(item) {
  var card = document.createElement("div");
  card.className = "community-info-card";
  card.setAttribute("role", "button");
  card.setAttribute("tabindex", "0");
  card.setAttribute("data-news-id", item.docId || "");

  var src = (typeof safeImageSrc === "function") ? safeImageSrc(item.coverUrl) : "";
  if (src) {
    var thumb = document.createElement("div");
    thumb.className = "community-info-thumb";
    var img = document.createElement("img");
    img.src = src;
    img.alt = item.title || "Gambar informasi";
    img.loading = "lazy";
    img.addEventListener("error", function() {
      if (thumb.parentNode) thumb.parentNode.removeChild(thumb);
    });
    thumb.appendChild(img);
    card.appendChild(thumb);
  }

  var body = document.createElement("div");
  body.className = "community-info-body";

  var type = item.type === "pengumuman" || item.type === "promosi" ? item.type : "berita";
  var badge = document.createElement("span");
  badge.className = "community-info-badge is-" + type;
  badge.textContent = communityInfoTypeLabel(type);
  body.appendChild(badge);

  var title = document.createElement("h3");
  title.className = "community-info-title";
  title.textContent = item.title || "(Tanpa judul)";
  body.appendChild(title);

  var summaryText = "";
  if (typeof newsPlainSummary === "function") {
    summaryText = newsPlainSummary(item, 150);
  } else if (item.summary) {
    summaryText = String(item.summary).slice(0, 150);
  }
  if (summaryText) {
    var summary = document.createElement("p");
    summary.className = "community-info-summary";
    summary.textContent = summaryText;
    body.appendChild(summary);
  }

  var meta = document.createElement("div");
  meta.className = "community-info-meta";
  var dateText = (typeof newsDateNumber === "function" && typeof formatDateTime === "function")
    ? formatDateTime(newsDateNumber(item))
    : communityFormatTime(item.publishedAt || item.createdAt);
  meta.textContent = dateText + (item.authorName ? " · " + item.authorName : "");
  body.appendChild(meta);

  var readMore = document.createElement("span");
  readMore.className = "community-info-more";
  readMore.textContent = "Baca selengkapnya →";
  body.appendChild(readMore);

  card.appendChild(body);

  function openIt() {
    if (item.docId && typeof openNewsDetail === "function") openNewsDetail(item.docId);
  }
  card.addEventListener("click", openIt);
  card.addEventListener("keydown", function(e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openIt();
    }
  });
  return card;
}

/* ===== Login prompt ===== */

function openCommunityLoginModal() {
  if (typeof openModal === "function") openModal("communityLoginModal");
  else {
    var modal = document.getElementById("communityLoginModal");
    if (modal) modal.classList.remove("hidden");
  }
}

function communityLoginWithGoogle() {
  if (typeof closeModal === "function") closeModal("communityLoginModal");
  else {
    var modal = document.getElementById("communityLoginModal");
    if (modal) modal.classList.add("hidden");
  }
  if (typeof loginWithGoogle === "function") loginWithGoogle();
}

function refreshCommunityAuthUI() {
  var textarea = document.getElementById("communityPostContent");
  var hint = document.getElementById("communityComposerHint");
  var submitBtn = document.getElementById("communityPostSubmitBtn");
  var loggedIn = !!(typeof currentUser !== "undefined" && currentUser);

  communityBindCleanupListeners();
  if (loggedIn) {
    // Resume any unfinished soft-delete cleanup after login / device switch.
    communityScheduleResumeCleanup(150);
  } else {
    communityCancelCleanupTimers();
  }

  if (textarea) {
    textarea.placeholder = loggedIn
      ? "Tulis topik diskusi Anda di sini..."
      : "Masuk dengan Google untuk membuat topik diskusi...";
  }
  if (hint) {
    hint.textContent = loggedIn
      ? "Posting sebagai " + userDisplayName(currentUser) + "."
      : "Masuk dengan Google untuk bergabung dalam diskusi.";
  }
  if (submitBtn && !communitySubmittingPost) {
    submitBtn.textContent = loggedIn ? "Kirim Diskusi" : "Masuk untuk Menulis";
  }
  if (loggedIn) {
    var modal = document.getElementById("communityLoginModal");
    if (modal) modal.classList.add("hidden");
  }
  if (loggedIn && communityPendingShareBookId) {
    var pendingShareBookId = communityPendingShareBookId;
    communityPendingShareBookId = "";
    setTimeout(function() { openCommunityShareModal(pendingShareBookId); }, 0);
  }
  if (communityPostsLoaded || communityLoading) renderCommunityPosts();
}

/* ===== Forum posts: loading and rendering ===== */

function communityLoadPosts(reset) {
  if (communityLoading) return;
  if (reset) {
    communityLastDoc = null;
    communityHasMore = false;
    communityListError = null;
    communityPostsLoaded = false;
  }
  communityLoading = true;
  renderCommunityPosts();

  // Only active posts are publicly readable; `deleting` posts are excluded by
  // both the query and the security rules.
  var ref = db.collection("communityPosts")
    .where("status", "==", "active")
    .orderBy("createdAt", "desc")
    .limit(COMMUNITY_PAGE_SIZE);
  if (!reset && communityLastDoc) ref = ref.startAfter(communityLastDoc);

  ref.get().then(function(snap) {
    var docs = snap.docs || [];
    var added = [];
    if (reset) communityPosts = [];
    docs.forEach(function(doc) {
      var data = doc.data() || {};
      if (data.status && data.status !== "active") return;
      data.postId = doc.id;
      communityPosts.push(data);
      added.push(data);
    });
    if (docs.length) communityLastDoc = docs[docs.length - 1];
    communityHasMore = docs.length >= COMMUNITY_PAGE_SIZE;
    communityListError = null;
    // Resolve real comment counts from comment documents before showing list.
    return communityLoadCommentCounts(added).then(function() {
      communityLoading = false;
      communityPostsLoaded = true;
      renderCommunityPosts();
    });
  }).catch(function(err) {
    communityLoading = false;
    communityPostsLoaded = true;
    communityListError = firestoreErrorMessage(err);
    renderCommunityPosts();
  });
}

function communityGetCommentState(postId) {
  if (!communityCommentsState[postId]) {
    communityCommentsState[postId] = {
      open: false,
      loaded: false,
      loading: false,
      error: null,
      items: []
    };
  }
  return communityCommentsState[postId];
}

function communityFindPost(postId) {
  for (var i = 0; i < communityPosts.length; i++) {
    if (communityPosts[i].postId === postId) return communityPosts[i];
  }
  if (communityPinnedPost && communityPinnedPost.postId === postId) return communityPinnedPost;
  return null;
}

function renderCommunityPosts() {
  var container = document.getElementById("communityPostList");
  var loadMoreWrap = document.getElementById("communityLoadMoreWrap");
  if (!container) return;
  container.innerHTML = "";
  if (loadMoreWrap) loadMoreWrap.innerHTML = "";
  renderCommunityPinnedPost();

  if (!communityPostsLoaded && communityLoading) {
    var loading = document.createElement("p");
    loading.className = "community-state";
    loading.textContent = "Memuat diskusi komunitas...";
    container.appendChild(loading);
    return;
  }

  if (communityListError && !communityPosts.length) {
    var errBox = document.createElement("div");
    errBox.className = "community-state is-error";
    errBox.textContent = "Diskusi belum dapat dimuat: " + communityListError;
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn-outline";
    retry.style.marginTop = "10px";
    retry.textContent = "Coba Lagi";
    retry.addEventListener("click", function() { communityLoadPosts(true); });
    errBox.appendChild(retry);
    container.appendChild(errBox);
    return;
  }

  if (communityListError) {
    var warn = document.createElement("div");
    warn.className = "community-state is-warn";
    warn.textContent = "Sebagian diskusi belum dapat dimuat: " + communityListError;
    container.appendChild(warn);
  }

  var visiblePosts = communityPosts.filter(function(post) {
    return typeof ugcIsBlocked !== "function" || !ugcIsBlocked(post.authorUid);
  });
  var pinnedId = (communityPinnedPost && communityPinnedPost.postId) ? communityPinnedPost.postId : null;
  var listPosts = visiblePosts.filter(function(post) {
    return !pinnedId || post.postId !== pinnedId;
  });

  if (!listPosts.length && !visiblePosts.length) {
    var empty = document.createElement("p");
    empty.className = "community-state";
    empty.textContent = communityPosts.length
      ? "Semua diskusi yang termuat berasal dari pengguna yang Anda blokir. Buka blokir melalui Saya → Pengaturan atau muat lebih banyak diskusi."
      : "Belum ada diskusi. Jadilah pembuka diskusi pertama di komunitas BabKita.";
    container.appendChild(empty);
  } else {
    listPosts.forEach(function(post) {
      container.appendChild(buildCommunityPostCard(post));
    });
  }

  if (loadMoreWrap && communityHasMore) {
    var moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "btn btn-outline";
    moreBtn.disabled = communityLoading;
    moreBtn.textContent = communityLoading ? "Memuat..." : "Muat Lebih Banyak";
    moreBtn.addEventListener("click", function() {
      if (!communityLoading) communityLoadPosts(false);
    });
    loadMoreWrap.appendChild(moreBtn);
  }
}

function buildCommunityPostCard(post, opts) {
  opts = opts || {};
  var isPinned = opts.pinned === true;
  var card = document.createElement("article");
  card.className = "community-post-card" + (isPinned ? " is-pinned" : "");
  card.setAttribute("data-post-id", post.postId || "");

  var head = document.createElement("div");
  head.className = "community-post-head";

  var authorBtn = document.createElement("button");
  authorBtn.type = "button";
  authorBtn.className = "community-author-btn";
  authorBtn.title = "Lihat profil anggota";
  authorBtn.appendChild(communityAvatarElement(post.authorPhoto, post.authorName, ""));
  authorBtn.addEventListener("click", function() {
    openCommunityProfile({
      uid: post.authorUid,
      name: post.authorName,
      photo: post.authorPhoto
    });
  });

  var metaBox = document.createElement("div");
  metaBox.className = "community-post-meta";

  var nameRow = document.createElement("div");
  nameRow.className = "community-name-row";
  var nameEl = document.createElement("span");
  nameEl.className = "community-name";
  nameEl.textContent = post.authorName || "Pengguna BabKita";
  nameRow.appendChild(nameEl);
  nameRow.appendChild(communityBuildBadgeList(post.authorUid));

  var subRow = document.createElement("div");
  subRow.className = "community-post-sub";
  var catBadge = document.createElement("span");
  catBadge.className = "community-category";
  catBadge.textContent = post.category || "Diskusi Buku";
  var timeEl = document.createElement("span");
  timeEl.className = "community-time";
  timeEl.textContent = communityFormatTime(post.createdAt);
  if (isPinned) {
    var pinBadge = document.createElement("span");
    pinBadge.className = "community-pin-badge";
    pinBadge.textContent = "Disematkan";
    subRow.appendChild(pinBadge);
  }
  subRow.appendChild(catBadge);
  subRow.appendChild(timeEl);

  metaBox.appendChild(nameRow);
  metaBox.appendChild(subRow);

  head.appendChild(authorBtn);
  head.appendChild(metaBox);
  card.appendChild(head);

  var contentEl = document.createElement("div");
  contentEl.className = "community-post-content";
  contentEl.textContent = String(post.content || "");
  card.appendChild(contentEl);

  if (post.sharedBookId) {
    card.appendChild(communityBuildSharedBookAttachment(post.sharedBookId));
  }

  var footer = document.createElement("div");
  footer.className = "community-post-footer";

  var count = communityCommentCount(post.postId);
  var commentBtn = document.createElement("button");
  commentBtn.type = "button";
  commentBtn.className = "community-comment-toggle";
  commentBtn.textContent = (typeof count === "number" && count > 0) ? (count + " Komentar") : "Komentar";
  commentBtn.addEventListener("click", function() {
    toggleCommunityComments(post.postId);
  });
  footer.appendChild(commentBtn);

  var canDelete = false;
  if (typeof currentUser !== "undefined" && currentUser) {
    canDelete = currentUser.uid === post.authorUid || isMainAdmin(currentUser);
  }
  if (canDelete) {
    var deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "community-delete-btn";
    deleteBtn.textContent = "Hapus";
    deleteBtn.addEventListener("click", function() {
      communityDeletePost(post.postId);
    });
    footer.appendChild(deleteBtn);
  }
  if (communityCanPinPosts()) {
    var pinHere = !!(communityPinnedPost && communityPinnedPost.postId === post.postId);
    var pinBtn = document.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "community-pin-btn";
    pinBtn.disabled = communityPinning;
    pinBtn.textContent = pinHere ? "Lepas Sematan" : "Sematkan";
    pinBtn.addEventListener("click", function() {
      communityTogglePin(post.postId);
    });
    footer.appendChild(pinBtn);
  }
  if (typeof ugcAppendCommunityPostActions === "function") {
    ugcAppendCommunityPostActions(footer, post);
  }
  card.appendChild(footer);

  var state = communityGetCommentState(post.postId);
  if (state.open) {
    var panel = document.createElement("div");
    panel.className = "community-comments";
    buildCommunityCommentPanel(post, panel);
    card.appendChild(panel);
  }

  return card;
}

/* ===== Comments ===== */

function toggleCommunityComments(postId) {
  var state = communityGetCommentState(postId);
  state.open = !state.open;
  if (state.open && !state.loaded && !state.loading) {
    communityLoadComments(postId);
    return;
  }
  renderCommunityPosts();
}

function communityLoadComments(postId) {
  var state = communityGetCommentState(postId);
  if (state.loading) return;
  state.loading = true;
  state.error = null;
  renderCommunityPosts();

  db.collection("communityPosts").doc(postId).collection("comments")
    .orderBy("createdAt", "asc")
    .get()
    .then(function(snap) {
      state.items = snap.docs.map(function(doc) {
        var data = doc.data() || {};
        data.commentId = doc.id;
        data.postId = postId;
        return data;
      });
      communityCommentCounts[postId] = state.items.length;
      state.loaded = true;
      state.loading = false;
      state.error = null;
      renderCommunityPosts();
    })
    .catch(function(err) {
      state.loading = false;
      state.loaded = true;
      state.error = firestoreErrorMessage(err);
      renderCommunityPosts();
    });
}

function buildCommunityCommentPanel(post, panel) {
  var state = communityGetCommentState(post.postId);

  if (state.loading && !state.items.length) {
    var loading = document.createElement("p");
    loading.className = "community-comment-state";
    loading.textContent = "Memuat komentar...";
    panel.appendChild(loading);
    return;
  }

  if (state.error) {
    var err = document.createElement("div");
    err.className = "community-comment-state is-error";
    err.textContent = "Komentar belum dapat dimuat: " + state.error;
    panel.appendChild(err);
  }

  if (!state.items.length) {
    var empty = document.createElement("p");
    empty.className = "community-comment-state";
    empty.textContent = "Belum ada komentar.";
    panel.appendChild(empty);
  } else {
    var visibleComments = state.items.filter(function(comment) {
      return typeof ugcIsBlocked !== "function" || !ugcIsBlocked(comment.authorUid);
    });
    if (visibleComments.length < state.items.length) {
      var hiddenNote = document.createElement("p");
      hiddenNote.className = "community-comment-state";
      hiddenNote.textContent = (state.items.length - visibleComments.length) + " komentar dari pengguna yang Anda blokir disembunyikan.";
      panel.appendChild(hiddenNote);
    }
    visibleComments.forEach(function(comment) {
      panel.appendChild(buildCommunityCommentRow(post, comment));
    });
  }

  if (!state.loaded && !state.loading) return;

  var composer = document.createElement("div");
  composer.className = "community-comment-composer";

  if (typeof currentUser === "undefined" || !currentUser) {
    var prompt = document.createElement("button");
    prompt.type = "button";
    prompt.className = "btn btn-outline community-login-prompt";
    prompt.textContent = "Masuk dengan Google untuk ikut berkomentar";
    prompt.addEventListener("click", openCommunityLoginModal);
    composer.appendChild(prompt);
  } else {
    var inputId = "communityCommentInput-" + post.postId;
    var textarea = document.createElement("textarea");
    textarea.id = inputId;
    textarea.className = "community-comment-input";
    textarea.maxLength = COMMUNITY_MAX_COMMENT_LENGTH;
    textarea.placeholder = "Tulis komentar Anda...";
    var submitting = !!communitySubmittingComment[post.postId];
    textarea.disabled = submitting;
    composer.appendChild(textarea);

    var row = document.createElement("div");
    row.className = "community-comment-actions";
    var hint = document.createElement("span");
    hint.className = "community-char-hint";
    hint.textContent = "Maks " + COMMUNITY_MAX_COMMENT_LENGTH + " karakter";
    row.appendChild(hint);

    var sendBtn = document.createElement("button");
    sendBtn.type = "button";
    sendBtn.className = "btn btn-amber";
    sendBtn.disabled = submitting;
    sendBtn.textContent = submitting ? "Mengirim..." : "Kirim Komentar";
    sendBtn.addEventListener("click", function() {
      submitCommunityComment(post.postId);
    });
    row.appendChild(sendBtn);
    composer.appendChild(row);
  }
  panel.appendChild(composer);
}

function buildCommunityCommentRow(post, comment) {
  var row = document.createElement("div");
  row.className = "community-comment-row";

  row.appendChild(communityAvatarElement(comment.authorPhoto, comment.authorName, "sm"));

  var body = document.createElement("div");
  body.className = "community-comment-body";

  var top = document.createElement("div");
  top.className = "community-comment-top";

  var authorBtn = document.createElement("button");
  authorBtn.type = "button";
  authorBtn.className = "community-author-btn community-author-btn-inline";
  var name = document.createElement("span");
  name.className = "community-name";
  name.textContent = comment.authorName || "Pengguna BabKita";
  authorBtn.appendChild(name);
  authorBtn.addEventListener("click", function() {
    openCommunityProfile({
      uid: comment.authorUid,
      name: comment.authorName,
      photo: comment.authorPhoto
    });
  });
  top.appendChild(authorBtn);
  top.appendChild(communityBuildBadgeList(comment.authorUid));

  var time = document.createElement("span");
  time.className = "community-time";
  time.textContent = communityFormatTime(comment.createdAt);
  top.appendChild(time);

  var commentActions = document.createElement("div");
  commentActions.className = "community-comment-actions";
  if (typeof currentUser !== "undefined" && currentUser &&
      (currentUser.uid === comment.authorUid || isMainAdmin(currentUser))) {
    var del = document.createElement("button");
    del.type = "button";
    del.className = "community-delete-btn community-delete-comment";
    del.textContent = "Hapus";
    del.addEventListener("click", function() {
      communityDeleteComment(post.postId, comment.commentId);
    });
    commentActions.appendChild(del);
  }
  if (typeof ugcAppendCommunityCommentActions === "function") {
    ugcAppendCommunityCommentActions(commentActions, post, comment);
  }
  if (commentActions.childNodes.length) {
    top.appendChild(commentActions);
  }

  var textEl = document.createElement("div");
  textEl.className = "community-comment-text";
  textEl.textContent = String(comment.content || "");

  body.appendChild(top);
  body.appendChild(textEl);
  row.appendChild(body);
  return row;
}

function submitCommunityComment(postId) {
  if (typeof currentUser === "undefined" || !currentUser) {
    openCommunityLoginModal();
    return;
  }
  if (communitySubmittingComment[postId]) return;
  var inputId = "communityCommentInput-" + postId;
  var textarea = document.getElementById(inputId);
  if (!textarea) return;
  var text = textarea.value.trim();
  if (!text) {
    alert("Komentar tidak boleh kosong.");
    textarea.focus();
    return;
  }
  if (text.length > COMMUNITY_MAX_COMMENT_LENGTH) {
    alert("Komentar maksimal " + COMMUNITY_MAX_COMMENT_LENGTH + " karakter.");
    return;
  }

  var postRef = db.collection("communityPosts").doc(postId);
  var commentRef = postRef.collection("comments").doc();
  var user = currentUser;
  var payload = {
    authorUid: user.uid,
    authorName: userDisplayName(user),
    authorPhoto: user.photoURL || "",
    content: text,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  };

  communitySubmittingComment[postId] = true;
  renderCommunityPosts();

  // Client creates only the comment document. The displayed comment count is
  // obtained from the actual comment documents via count(), so no client can
  // manipulate a stored counter.
  commentRef.set(payload).then(function() {
    communitySubmittingComment[postId] = false;
    var state = communityGetCommentState(postId);
    state.open = true;
    state.loaded = true;
    state.loading = false;
    state.error = null;
    state.items = state.items || [];
    state.items.push({
      commentId: commentRef.id,
      postId: postId,
      authorUid: payload.authorUid,
      authorName: payload.authorName,
      authorPhoto: payload.authorPhoto,
      content: payload.content,
      createdAt: Date.now()
    });
    communityCommentCounts[postId] = state.items.length;
    renderCommunityPosts();
    // Confirm against the real server-side comment documents.
    communityRefreshCommentCount(postId);
  }).catch(function(err) {
    communitySubmittingComment[postId] = false;
    renderCommunityPosts();
    alert("Gagal mengirim komentar: " + firestoreErrorMessage(err));
  });
}

function communityDeleteComment(postId, commentId) {
  if (typeof currentUser === "undefined" || !currentUser) {
    openCommunityLoginModal();
    return;
  }
  var state = communityGetCommentState(postId);
  var comment = (state.items || []).find(function(c) { return c.commentId === commentId; });
  if (!comment) return;
  if (currentUser.uid !== comment.authorUid && !isMainAdmin(currentUser)) {
    alert("Anda hanya dapat menghapus komentar milik sendiri.");
    return;
  }

  askConfirm({
    title: "Hapus Komentar",
    message: "Hapus komentar ini? Tindakan ini tidak dapat dibatalkan.",
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    if (communityDeletingComment[commentId]) return;
    communityDeletingComment[commentId] = true;
    var postRef = db.collection("communityPosts").doc(postId);
    var commentRef = postRef.collection("comments").doc(commentId);
    commentRef.delete().then(function() {
      communityDeletingComment[commentId] = false;
      var state = communityGetCommentState(postId);
      state.items = (state.items || []).filter(function(c) { return c.commentId !== commentId; });
      communityCommentCounts[postId] = state.items.length;
      renderCommunityPosts();
      communityRefreshCommentCount(postId);
    }).catch(function(err) {
      communityDeletingComment[commentId] = false;
      alert("Gagal menghapus komentar: " + firestoreErrorMessage(err));
    });
  });
}

/* ===== Create and delete posts ===== */

function communityUpdatePostCounter() {
  var contentEl = document.getElementById("communityPostContent");
  var counter = document.getElementById("communityPostCounter");
  if (!contentEl || !counter) return;
  counter.textContent = contentEl.value.length + " / " + COMMUNITY_MAX_POST_LENGTH;
}

function submitCommunityPost(event) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  if (typeof currentUser === "undefined" || !currentUser) {
    openCommunityLoginModal();
    return;
  }
  if (communitySubmittingPost) return;

  var contentEl = document.getElementById("communityPostContent");
  var categoryEl = document.getElementById("communityPostCategory");
  var submitBtn = document.getElementById("communityPostSubmitBtn");
  var content = contentEl ? contentEl.value.trim() : "";
  var category = categoryEl ? categoryEl.value : COMMUNITY_CATEGORIES[0];

  if (COMMUNITY_CATEGORIES.indexOf(category) === -1) {
    alert("Pilih kategori diskusi yang tersedia.");
    return;
  }
  if (!content) {
    alert("Isi diskusi tidak boleh kosong.");
    if (contentEl) contentEl.focus();
    return;
  }
  if (content.length > COMMUNITY_MAX_POST_LENGTH) {
    alert("Isi diskusi maksimal " + COMMUNITY_MAX_POST_LENGTH + " karakter.");
    return;
  }

  communitySubmittingPost = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Mengirim...";
  }

  var user = currentUser;
  var ref = db.collection("communityPosts").doc();
  var payload = {
    postId: ref.id,
    authorUid: user.uid,
    authorName: userDisplayName(user),
    authorPhoto: user.photoURL || "",
    category: category,
    content: content,
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    status: "active"
  };

  ref.set(payload).then(function() {
    communityCommentCounts[ref.id] = 0;
    communitySubmittingPost = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim Diskusi";
    }
    if (contentEl) contentEl.value = "";
    communityUpdatePostCounter();
    communityLoadPosts(true);
  }).catch(function(err) {
    communitySubmittingPost = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim Diskusi";
    }
    alert("Gagal mengirim diskusi: " + firestoreErrorMessage(err));
  });
}

function communityCanCleanupPostData(data) {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  if (!user || !data) return false;
  return data.authorUid === user.uid || isMainAdmin(user);
}

/* Remove every comment of a `deleting` post in batches of 400, then delete the
 * post document. Safe to retry: already-deleted comments are skipped and the
 * post is only removed after the comments subcollection is empty. */
function communityCleanupDeletingPost(postId, uid) {
  var postRef = db.collection("communityPosts").doc(postId);
  var commentsRef = postRef.collection("comments");

  function deletePage() {
    return commentsRef.limit(COMMUNITY_CLEANUP_BATCH_SIZE).get().then(function(snap) {
      var user = (typeof currentUser !== "undefined") ? currentUser : null;
      if (!user || user.uid !== uid) return { stopped: "auth-changed" };
      if (snap.empty) {
        return postRef.get().then(function(postSnap) {
          if (!postSnap.exists) return { done: true };
          var data = postSnap.data() || {};
          if (data.status !== "deleting") return { done: true, skipped: "not-deleting" };
          if (!communityCanCleanupPostData(data)) return { stopped: "forbidden" };
          return postRef.delete().then(function() {
            return { done: true, deletedPost: true };
          });
        });
      }
      var batch = db.batch();
      snap.docs.forEach(function(doc) { batch.delete(doc.ref); });
      return batch.commit().then(function() {
        return deletePage();
      });
    });
  }

  return postRef.get().then(function(snap) {
    var user = (typeof currentUser !== "undefined") ? currentUser : null;
    if (!user || user.uid !== uid) return { stopped: "auth-changed" };
    if (!snap.exists) return { done: true };
    var data = snap.data() || {};
    if (data.status !== "deleting") {
      return communityCanCleanupPostData(data)
        ? { done: true, skipped: "not-deleting" }
        : { stopped: "forbidden" };
    }
    if (!communityCanCleanupPostData(data)) return { stopped: "forbidden" };
    return deletePage();
  });
}

function communityScheduleCleanupRetry(postId) {
  var info = communityCleanupRetry[postId] || { attempts: 0, timer: null };
  if (info.timer) return;
  info.attempts = (info.attempts || 0) + 1;
  var delay = Math.min(30000, 1000 * Math.pow(2, Math.min(info.attempts - 1, 5)));
  info.timer = setTimeout(function() {
    info.timer = null;
    communityRunCleanupForPost(postId);
  }, delay);
  communityCleanupRetry[postId] = info;
}

function communityRunCleanupForPost(postId) {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  if (!user) return;
  if (communityCleanupInFlight[postId]) return;
  var uid = user.uid;
  communityCleanupInFlight[postId] = true;
  communityCleanupDeletingPost(postId, uid).then(function(result) {
    delete communityCleanupInFlight[postId];
    if (result && result.done) {
      var info = communityCleanupRetry[postId];
      if (info && info.timer) clearTimeout(info.timer);
      delete communityCleanupRetry[postId];
      communityPosts = communityPosts.filter(function(p) { return p.postId !== postId; });
      delete communityCommentsState[postId];
      delete communityCommentCounts[postId];
      if (communityPostsLoaded || communityLoading) renderCommunityPosts();
      return;
    }
    if (result && result.stopped) return;
    var nowUser = (typeof currentUser !== "undefined") ? currentUser : null;
    if (nowUser && nowUser.uid === uid) communityScheduleCleanupRetry(postId);
  }).catch(function(err) {
    delete communityCleanupInFlight[postId];
    console.warn("Pembersihan postingan tertunda:", firestoreErrorMessage(err));
    var nowUser = (typeof currentUser !== "undefined") ? currentUser : null;
    if (nowUser && nowUser.uid === uid) communityScheduleCleanupRetry(postId);
  });
}

function communityCancelCleanupTimers() {
  Object.keys(communityCleanupRetry).forEach(function(postId) {
    var info = communityCleanupRetry[postId];
    if (info && info.timer) clearTimeout(info.timer);
  });
  communityCleanupRetry = {};
  if (communityResumeTimer) {
    clearTimeout(communityResumeTimer);
    communityResumeTimer = null;
  }
}

/* Find posts left in status `deleting` (e.g. after the browser closed or the
 * connection dropped) and finish cleaning them. Runs for the post owner, or
 * for Main Admin across all posts, so recovery works from any device. */
function communityResumeDeletingCleanup() {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  if (!user) {
    communityCancelCleanupTimers();
    return Promise.resolve(0);
  }
  if (communityResumeInFlight) return communityResumeInFlight;
  var query;
  if (isMainAdmin(user)) {
    query = db.collection("communityPosts").where("status", "==", "deleting");
  } else {
    query = db.collection("communityPosts")
      .where("authorUid", "==", user.uid)
      .where("status", "==", "deleting");
  }
  var run = query.get().then(function(snap) {
    snap.docs.forEach(function(doc) {
      communityRunCleanupForPost(doc.id);
    });
    return snap.size;
  }).catch(function(err) {
    console.warn("Gagal memeriksa postingan yang tertunda dihapus:", firestoreErrorMessage(err));
    return 0;
  }).then(function(count) {
    if (communityResumeInFlight === run) communityResumeInFlight = null;
    return count;
  });
  communityResumeInFlight = run;
  return run;
}

function communityRetryPendingCleanupsNow() {
  var user = (typeof currentUser !== "undefined") ? currentUser : null;
  if (!user) return Promise.resolve(0);
  Object.keys(communityCleanupRetry).forEach(function(postId) {
    var info = communityCleanupRetry[postId];
    if (info && info.timer) {
      clearTimeout(info.timer);
      info.timer = null;
    }
  });
  return communityResumeDeletingCleanup();
}

function communityScheduleResumeCleanup(delay) {
  if (communityResumeTimer) return;
  communityResumeTimer = setTimeout(function() {
    communityResumeTimer = null;
    if (typeof currentUser !== "undefined" && currentUser) {
      communityResumeDeletingCleanup();
    }
  }, typeof delay === "number" ? delay : 0);
}

function communityBindCleanupListeners() {
  if (communityCleanupListenersBound) return;
  communityCleanupListenersBound = true;
  window.addEventListener("online", function() {
    communityRetryPendingCleanupsNow();
  });
  document.addEventListener("visibilitychange", function() {
    if (document.hidden) return;
    communityRetryPendingCleanupsNow();
  });
}

function communityDeletePost(postId) {
  if (typeof currentUser === "undefined" || !currentUser) {
    openCommunityLoginModal();
    return;
  }
  var post = communityFindPost(postId);
  if (!post) return;
  if (currentUser.uid !== post.authorUid && !isMainAdmin(currentUser)) {
    alert("Anda hanya dapat menghapus postingan milik sendiri.");
    return;
  }
  if (communityDeletingPost[postId]) return;

  askConfirm({
    title: "Hapus Postingan",
    message: "Hapus postingan ini beserta seluruh komentarnya? Tindakan ini tidak dapat dibatalkan.",
    confirmLabel: "Hapus",
    danger: true
  }).then(function(ok) {
    if (!ok) return;
    communityDeletingPost[postId] = true;
    var postRef = db.collection("communityPosts").doc(postId);
    // Soft-delete first: only status changes to `deleting`. The owning client
    // (or Admin) then removes comments in batches and finally the post.
    db.runTransaction(function(transaction) {
      return transaction.get(postRef).then(function(snap) {
        if (!snap.exists) return { missing: true };
        var data = snap.data() || {};
        if (data.status === "deleting") return { already: true };
        if (data.status && data.status !== "active") {
          throw new Error("Postingan tidak dapat dihapus.");
        }
        transaction.update(postRef, { status: "deleting" });
        return { updated: true };
      });
    }).then(function(result) {
      communityDeletingPost[postId] = false;
      communityPosts = communityPosts.filter(function(p) { return p.postId !== postId; });
      delete communityCommentsState[postId];
      delete communityCommentCounts[postId];
      if (communityPinnedPost && communityPinnedPost.postId === postId) {
        communityPinnedPost = null;
        communityPinnedPostId = null;
        if (isMainAdmin(currentUser)) {
          db.collection(COMMUNITY_PIN_COLLECTION).doc(COMMUNITY_PIN_DOC_ID).delete().catch(function() {});
        }
      }
      renderCommunityPosts();
      if (!result || !result.missing) {
        communityRunCleanupForPost(postId);
      }
    }).catch(function(err) {
      communityDeletingPost[postId] = false;
      renderCommunityPosts();
      alert("Gagal menghapus postingan: " + firestoreErrorMessage(err));
    });
  });
}

/* ===== Author profile modal ===== */

function ensureCommunityProfileModal() {
  if (communityProfileModalReady) return document.getElementById("communityProfileModal");
  var modal = document.getElementById("communityProfileModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "communityProfileModal";
    modal.className = "modal hidden";
    modal.innerHTML =
      '<div class="modal-box community-profile-box">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
          '<h3 style="margin:0;">Profil Anggota</h3>' +
          '<button type="button" id="communityProfileCloseBtn" style="border:none;background:none;font-size:18px;cursor:pointer;">X</button>' +
        '</div>' +
        '<div id="communityProfileContent" style="text-align:center;"></div>' +
      '</div>';
    document.body.appendChild(modal);
  }
  var closeBtn = document.getElementById("communityProfileCloseBtn");
  if (closeBtn && !closeBtn.dataset.bound) {
    closeBtn.dataset.bound = "1";
    closeBtn.addEventListener("click", function() { closeModal("communityProfileModal"); });
  }
  communityProfileModalReady = true;
  return modal;
}

function openCommunityProfile(info) {
  var modal = ensureCommunityProfileModal();
  var content = document.getElementById("communityProfileContent");
  if (!content) return;
  content.innerHTML = "";

  content.appendChild(communityAvatarElement(info.photo, info.name, "lg"));

  var nameEl = document.createElement("h3");
  nameEl.style.fontSize = "18px";
  nameEl.style.margin = "12px 0 6px";
  nameEl.textContent = info.name || "Pengguna BabKita";
  content.appendChild(nameEl);

  var badges = communityBuildBadgeList(info.uid);
  badges.style.justifyContent = "center";
  content.appendChild(badges);

  var role = document.createElement("p");
  role.style.cssText = "font-size:13px;color:#64748b;line-height:1.6;margin:12px 0 0;";
  var novelCount = communityNovelCountForUid(info.uid);
  if (communityIsAdminUid(info.uid)) {
    role.textContent = "Main Admin BabKita" + (novelCount ? " · " + novelCount + " novel terdaftar" : "");
  } else if (novelCount > 0) {
    role.textContent = "Penulis BabKita · " + novelCount + " novel terdaftar";
  } else {
    role.textContent = "Anggota Komunitas BabKita";
  }
  content.appendChild(role);

  if (typeof ugcAppendProfileBlockButton === "function") {
    ugcAppendProfileBlockButton(content, info);
  }

  if (typeof openModal === "function") openModal("communityProfileModal");
  else modal.classList.remove("hidden");
}

/* ===== Shared novel + pinned discussion ===== */

function communityFindBook(bookId) {
  if (!bookId) return null;
  if (typeof books !== "undefined" && books && books.length) {
    for (var i = 0; i < books.length; i++) {
      if (books[i] && books[i].docId === bookId) return books[i];
    }
  }
  var cached = communityBookCache[bookId];
  return (cached && !cached.missing) ? cached : null;
}

function communityBookKnownMissing(bookId) {
  var cached = communityBookCache[bookId];
  return !!(cached && cached.missing);
}

function communityEnsureBook(bookId) {
  if (!bookId) return;
  if (communityFindBook(bookId)) return;
  if (communityBookLoading[bookId] || communityBookCache[bookId]) return;
  communityBookLoading[bookId] = true;
  db.collection("books").doc(bookId).get().then(function(snap) {
    communityBookLoading[bookId] = false;
    if (snap.exists) {
      var data = snap.data() || {};
      data.docId = bookId;
      communityBookCache[bookId] = data;
    } else {
      communityBookCache[bookId] = { docId: bookId, missing: true };
    }
    if (communityPostsLoaded || communityLoading || communityPinnedPost) renderCommunityPosts();
  }).catch(function() {
    communityBookLoading[bookId] = false;
    communityBookCache[bookId] = { docId: bookId, missing: true };
    if (communityPostsLoaded || communityLoading || communityPinnedPost) renderCommunityPosts();
  });
}

function communityBuildSharedBookCard(book, opts) {
  opts = opts || {};
  var card = document.createElement("div");
  card.className = "community-shared-book";

  var cover = document.createElement("div");
  cover.className = "community-shared-book-cover";
  var coverSrc = (typeof safeImageSrc === "function") ? safeImageSrc(book.cover) : "";
  if (coverSrc) {
    var img = document.createElement("img");
    img.src = coverSrc;
    img.alt = "Sampul " + (book.title || "novel");
    img.loading = "lazy";
    img.addEventListener("error", function() {
      cover.innerHTML = "";
      cover.textContent = communityInitials(book.title || "Novel");
    });
    cover.appendChild(img);
  } else {
    cover.textContent = communityInitials(book.title || "Novel");
  }
  card.appendChild(cover);

  var body = document.createElement("div");
  body.className = "community-shared-book-body";

  var kicker = document.createElement("div");
  kicker.className = "community-shared-book-kicker";
  kicker.textContent = "Novel untuk didiskusikan";
  body.appendChild(kicker);

  var title = document.createElement("div");
  title.className = "community-shared-book-title";
  title.textContent = book.title || "(Tanpa judul)";
  body.appendChild(title);

  var metaParts = [];
  if (book.author) metaParts.push("Karya " + book.author);
  if (book.category) metaParts.push(book.category);
  if (metaParts.length) {
    var meta = document.createElement("div");
    meta.className = "community-shared-book-author";
    meta.textContent = metaParts.join(" · ");
    body.appendChild(meta);
  }

  var excerptText = String(book.excerpt || "").replace(/\s+/g, " ").trim();
  if (excerptText) {
    var excerpt = document.createElement("div");
    excerpt.className = "community-shared-book-excerpt";
    excerpt.textContent = excerptText.slice(0, 180);
    body.appendChild(excerpt);
  }

  if (opts.showOpen !== false) {
    var openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "btn btn-outline community-shared-book-open";
    openBtn.textContent = "Baca Novel";
    openBtn.addEventListener("click", function() {
      communityOpenSharedBook(book.docId || "");
    });
    body.appendChild(openBtn);
  }

  card.appendChild(body);
  return card;
}

function communityBuildSharedBookAttachment(bookId) {
  var book = communityFindBook(bookId);
  if (book) return communityBuildSharedBookCard(book, { showOpen: true });
  var placeholder = document.createElement("div");
  placeholder.className = "community-shared-book is-placeholder";
  placeholder.textContent = communityBookKnownMissing(bookId)
    ? "Novel yang dibagikan sudah tidak tersedia."
    : "Memuat novel yang dibagikan...";
  if (!communityBookKnownMissing(bookId)) communityEnsureBook(bookId);
  return placeholder;
}

function communityOpenSharedBook(bookId) {
  if (!bookId) return;
  var book = communityFindBook(bookId);
  if (!book) {
    communityEnsureBook(bookId);
    alert("Novel belum dapat dibuka. Coba lagi sebentar.");
    return;
  }
  var inList = false;
  if (typeof books !== "undefined" && books) {
    for (var i = 0; i < books.length; i++) {
      if (books[i] && books[i].docId === bookId) { inList = true; break; }
    }
  }
  if (inList && typeof openDetail === "function") {
    openDetail(bookId);
    return;
  }
  if (typeof novelShareUrl === "function") {
    window.location.href = novelShareUrl(book);
  } else {
    window.location.href = window.location.pathname + "?id=" + encodeURIComponent(bookId);
  }
}

function communityCanPinPosts() {
  if (typeof currentUser === "undefined" || !currentUser) return false;
  return typeof isMainAdmin === "function" && isMainAdmin(currentUser);
}

function renderCommunityPinnedPost() {
  var section = document.getElementById("communityPinnedSection");
  var container = document.getElementById("communityPinnedPost");
  if (!section || !container) return;
  container.innerHTML = "";
  var post = communityPinnedPost;
  var blocked = !!(post && typeof ugcIsBlocked === "function" && ugcIsBlocked(post.authorUid));
  if (!post || blocked) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");
  container.appendChild(buildCommunityPostCard(post, { pinned: true }));
}

function communityLoadPinnedPost() {
  if (communityPinnedLoading) return;
  communityPinnedLoading = true;
  db.collection(COMMUNITY_PIN_COLLECTION).doc(COMMUNITY_PIN_DOC_ID).get()
    .then(function(snap) {
      if (!snap.exists) {
        communityPinnedPostId = null;
        communityPinnedPost = null;
        return null;
      }
      var postId = String((snap.data() || {}).postId || "");
      if (!postId) {
        communityPinnedPostId = null;
        communityPinnedPost = null;
        return null;
      }
      communityPinnedPostId = postId;
      return db.collection("communityPosts").doc(postId).get().then(function(postSnap) {
        if (!postSnap.exists) {
          communityPinnedPost = null;
          return null;
        }
        var data = postSnap.data() || {};
        if (data.status && data.status !== "active") {
          communityPinnedPost = null;
          return null;
        }
        data.postId = postId;
        communityPinnedPost = data;
        return communityFetchCommentCount(postId).then(function(count) {
          communityCommentCounts[postId] = count;
        }).catch(function() {});
      });
    })
    .catch(function(err) {
      communityPinnedPost = null;
      communityPinnedPostId = null;
      if (typeof console !== "undefined" && console.warn) {
        console.warn("Sematan komunitas belum dapat dimuat:", firestoreErrorMessage(err));
      }
    })
    .then(function() {
      communityPinnedLoading = false;
      if (communityPostsLoaded || communityLoading || communityPinnedPost) {
        renderCommunityPosts();
      } else {
        renderCommunityPinnedPost();
      }
    });
}

function communityTogglePin(postId) {
  if (!communityCanPinPosts()) return;
  if (communityPinning) return;
  var pinned = !!(communityPinnedPost && communityPinnedPost.postId === postId);
  communityPinning = true;
  renderCommunityPosts();
  var ref = db.collection(COMMUNITY_PIN_COLLECTION).doc(COMMUNITY_PIN_DOC_ID);
  var action = pinned
    ? ref.delete()
    : ref.set({
        postId: postId,
        pinnedAt: firebase.firestore.FieldValue.serverTimestamp(),
        pinnedByUid: currentUser.uid
      });
  action.then(function() {
    communityPinning = false;
    if (pinned) {
      communityPinnedPostId = null;
      communityPinnedPost = null;
      renderCommunityPosts();
    } else {
      communityLoadPinnedPost();
    }
  }).catch(function(err) {
    communityPinning = false;
    renderCommunityPosts();
    alert("Gagal " + (pinned ? "melepas sematan" : "menyematkan") + " diskusi: " + firestoreErrorMessage(err));
  });
}

/* ===== Share novel to community ===== */

function communityUpdateShareCounter() {
  var textEl = document.getElementById("communityShareText");
  var counter = document.getElementById("communityShareCounter");
  if (!textEl || !counter) return;
  counter.textContent = textEl.value.length + " / " + COMMUNITY_SHARE_MAX_LENGTH;
}

function openCommunityShareModal(bookId) {
  var id = bookId || (typeof curBook !== "undefined" && curBook ? curBook.docId : "");
  if (!id) {
    alert("Silakan buka salah satu novel terlebih dahulu.");
    return;
  }
  var book = communityFindBook(id);
  if (!book && typeof curBook !== "undefined" && curBook && curBook.docId === id) book = curBook;
  if (!book) {
    alert("Data novel belum termuat. Coba lagi sebentar.");
    return;
  }
  if (typeof currentUser === "undefined" || !currentUser) {
    communityPendingShareBookId = id;
    openCommunityLoginModal();
    return;
  }

  communityShareBookId = id;
  var preview = document.getElementById("communityShareBookPreview");
  if (preview) {
    preview.innerHTML = "";
    preview.appendChild(communityBuildSharedBookCard(book, { showOpen: false }));
  }
  var catEl = document.getElementById("communityShareCategory");
  if (catEl) catEl.value = "Diskusi Buku";
  var textEl = document.getElementById("communityShareText");
  if (textEl) {
    textEl.value = 'Ayo diskusikan "' + (book.title || "novel ini") + '"'
      + (book.author ? " karya " + book.author : "") + " di sini!";
  }
  communityUpdateShareCounter();

  var modal = document.getElementById("communityShareModal");
  if (typeof openModal === "function") openModal("communityShareModal");
  else if (modal) modal.classList.remove("hidden");
}

function communitySubmitShare(event) {
  if (event && typeof event.preventDefault === "function") event.preventDefault();
  if (typeof currentUser === "undefined" || !currentUser) {
    openCommunityLoginModal();
    return;
  }
  if (communitySubmittingShare) return;
  var bookId = communityShareBookId;
  var book = communityFindBook(bookId);
  if (!bookId || !book) {
    alert("Novel yang akan dibagikan tidak ditemukan.");
    return;
  }
  var contentEl = document.getElementById("communityShareText");
  var catEl = document.getElementById("communityShareCategory");
  var submitBtn = document.getElementById("communityShareSubmitBtn");
  var content = contentEl ? contentEl.value.trim() : "";
  var category = catEl ? catEl.value : COMMUNITY_CATEGORIES[0];
  if (COMMUNITY_CATEGORIES.indexOf(category) === -1) {
    alert("Pilih kategori diskusi yang tersedia.");
    return;
  }
  if (!content) {
    content = 'Ayo diskusikan "' + (book.title || "novel ini") + '"'
      + (book.author ? " karya " + book.author : "") + " di sini!";
  }
  if (content.length > COMMUNITY_SHARE_MAX_LENGTH) {
    alert("Isi diskusi maksimal " + COMMUNITY_SHARE_MAX_LENGTH + " karakter.");
    return;
  }

  communitySubmittingShare = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Mengirim...";
  }

  var user = currentUser;
  var ref = db.collection("communityPosts").doc();
  var payload = {
    postId: ref.id,
    authorUid: user.uid,
    authorName: userDisplayName(user),
    authorPhoto: user.photoURL || "",
    category: category,
    content: content,
    sharedBookId: bookId,
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
    status: "active"
  };

  ref.set(payload).then(function() {
    communitySubmittingShare = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim ke Komunitas";
    }
    if (typeof closeModal === "function") closeModal("communityShareModal");
    else {
      var modal = document.getElementById("communityShareModal");
      if (modal) modal.classList.add("hidden");
    }
    communityShareBookId = "";
    if (typeof showView === "function") showView("community");
    communityLoadPinnedPost();
    communityLoadPosts(true);
  }).catch(function(err) {
    communitySubmittingShare = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Kirim ke Komunitas";
    }
    alert("Gagal membagikan novel ke komunitas: " + firestoreErrorMessage(err));
  });
}

/* ===== View hooks ===== */

function refreshCommunityAuthorBadges() {
  if (communityPostsLoaded) renderCommunityPosts();
}

function onCommunityViewShown(view) {
  if (view !== "community") return;
  communityBindCleanupListeners();
  if (typeof currentUser !== "undefined" && currentUser) {
    communityRetryPendingCleanupsNow();
  }
  renderCommunityNewsBoard();
  refreshCommunityAuthUI();
  communityLoadPinnedPost();
  if (!communityPostsLoaded && !communityLoading) {
    communityLoadPosts(true);
  } else {
    renderCommunityPosts();
  }
}

/* ===== Init ===== */

function communityInit() {
  communityBindCleanupListeners();
  var textarea = document.getElementById("communityPostContent");
  if (textarea && !textarea.dataset.communityBound) {
    textarea.dataset.communityBound = "1";
    textarea.addEventListener("input", communityUpdatePostCounter);
    textarea.addEventListener("focus", function() {
      if (typeof currentUser === "undefined" || !currentUser) {
        textarea.blur();
        openCommunityLoginModal();
      }
    });
  }
  communityUpdatePostCounter();
  var shareText = document.getElementById("communityShareText");
  if (shareText && !shareText.dataset.communityBound) {
    shareText.dataset.communityBound = "1";
    shareText.addEventListener("input", communityUpdateShareCounter);
  }
  communityUpdateShareCounter();
  refreshCommunityAuthUI();
  renderCommunityNewsBoard();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", communityInit);
} else {
  communityInit();
}
