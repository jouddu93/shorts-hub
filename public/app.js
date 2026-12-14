const views = {
  auth: document.querySelector("#auth-view"),
  pending: document.querySelector("#pending-view"),
  feed: document.querySelector("#feed-view"),
  admin: document.querySelector("#admin-view"),
};
const authForm = document.querySelector("#auth-form");
const authTabs = [...document.querySelectorAll(".auth-tab")];
let authMode = "login";
let currentUser = null;
let toastTimeout;

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (response.status === 204) return null;
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || "Une erreur est survenue.");
  return payload;
}

function showView(name) {
  for (const [viewName, element] of Object.entries(views)) {
    element.hidden = viewName !== name;
  }
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function showFormError(element, message) {
  element.textContent = message;
  element.hidden = false;
}

function hideFormError(element) {
  element.textContent = "";
  element.hidden = true;
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  authTabs.forEach((tab) => {
    const isSelected = tab.id === `${mode}-tab`;
    tab.classList.toggle("is-active", isSelected);
    tab.setAttribute("aria-selected", String(isSelected));
  });
  document.querySelector("#auth-submit").innerHTML = registering
    ? 'Créer mon compte <span aria-hidden="true">↗</span>'
    : 'Se connecter <span aria-hidden="true">↗</span>';
  document.querySelector("#password").autocomplete = registering ? "new-password" : "current-password";
  document.querySelector("#approval-note").hidden = !registering;
  hideFormError(document.querySelector("#auth-error"));
}

const ROLE_LABELS = { member: "Membre", manager: "Gérant", coadmin: "Co-admin", admin: "Admin" };
const ROLE_RANK = { member: 0, manager: 1, coadmin: 2, admin: 3 };
const rankOf = (user) => ROLE_RANK[user?.role] ?? 0;
const isStaff = (user) => rankOf(user) >= 1;

function showForUser(user) {
  currentUser = user;
  if (!user) {
    showView("auth");
    return;
  }
  if (isStaff(user)) {
    showView("admin");
    loadAdmin();
    return;
  }
  if (user.status !== "approved") {
    showView("pending");
    return;
  }
  showView("feed");
  document.querySelector("#feed-username").textContent = user.username;
  document.querySelector("#open-admin").hidden = true;
  loadFeed();
}

function makeVideoCard(video) {
  const card = document.createElement("article");
  card.className = "short-card";
  const frame = document.createElement("iframe");
  const isTikTok = video.platform === "tiktok";
  const id = encodeURIComponent(video.youtubeId);
  // L'iframe n'est chargée (et lancée, sans le son) que lorsque la carte est à l'écran.
  card.dataset.src = isTikTok
    ? `https://www.tiktok.com/player/v1/${id}?autoplay=1&muted=1&loop=1&description=1&music_info=1`
    : `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0&autoplay=1&mute=1&loop=1&playlist=${id}&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
  frame.title = video.title;
  frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  const overlay = document.createElement("div");
  overlay.className = "short-overlay";
  const copy = document.createElement("div");
  copy.className = "short-copy";
  const channel = document.createElement("p");
  channel.className = "short-channel";
  channel.textContent = video.channel.startsWith("@") ? video.channel : `@${video.channel}`;
  const title = document.createElement("h2");
  title.textContent = video.title;
  copy.append(channel, title);
  const link = document.createElement("a");
  link.className = "short-link";
  link.href = video.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.setAttribute("aria-label", isTikTok ? "Ouvrir cette vidéo sur TikTok" : "Ouvrir cette vidéo sur YouTube");
  link.innerHTML = '<span aria-hidden="true">↗</span>';
  overlay.append(copy, link);
  // Calque qui laisse le doigt faire défiler le feed : sans lui, l'iframe capte les gestes.
  const swipe = document.createElement("div");
  swipe.className = "swipe-layer";
  // Un simple appui (pas un glissement) lance la vidéo avec le son, au cas où la lecture auto est bloquée.
  swipe.addEventListener("click", () => {
    const target = frame.contentWindow;
    if (!target || !frame.getAttribute("src")) return;
    const messages = isTikTok
      ? [{ "x-tiktok-player": true, type: "unMute" }, { "x-tiktok-player": true, type: "play" }]
      : [{ event: "command", func: "unMute", args: "" }, { event: "command", func: "playVideo", args: "" }];
    for (const message of messages) target.postMessage(JSON.stringify(message), "*");
  });
  card.append(frame, swipe, overlay);
  return card;
}

const cardObserver = "IntersectionObserver" in window
  ? new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const frame = entry.target.querySelector("iframe");
          const active = entry.isIntersecting && entry.intersectionRatio >= 0.6;
          if (active && !frame.getAttribute("src")) frame.src = entry.target.dataset.src;
          if (!active && frame.getAttribute("src")) frame.removeAttribute("src");
        }
      },
      { root: document.querySelector("#feed-scroller"), threshold: [0, 0.6] },
    )
  : null;

async function loadFeed() {
  const scroller = document.querySelector("#feed-scroller");
  const empty = document.querySelector("#empty-feed");
  try {
    const { videos } = await api("/api/videos");
    cardObserver?.disconnect();
    const cards = videos.map(makeVideoCard);
    scroller.replaceChildren(...cards);
    cards.forEach((card) => cardObserver?.observe(card));
    empty.hidden = videos.length > 0;
    document.querySelector("#video-count").textContent =
      videos.length === 1 ? "01 VIDÉO" : `${String(videos.length).padStart(2, "0")} VIDÉOS`;
  } catch (error) {
    showToast(error.message);
  }
}

function makeMemberRow(member) {
  const row = document.createElement("article");
  row.className = "member-row";
  const avatar = document.createElement("span");
  avatar.className = "member-avatar";
  avatar.textContent = member.username.slice(0, 1).toUpperCase();
  const details = document.createElement("div");
  details.className = "member-details";
  const username = document.createElement("strong");
  username.textContent = member.username;
  const status = document.createElement("span");
  status.className = `status-label ${member.status === "pending" ? "status-pending" : "status-approved"}`;
  status.textContent = member.status === "pending" ? "En attente" : "Validé";
  const roleBadge = document.createElement("span");
  roleBadge.className = `role-badge role-${member.role}`;
  roleBadge.textContent = ROLE_LABELS[member.role] || member.role;
  details.append(username, status, roleBadge);
  const actions = document.createElement("div");
  actions.className = "member-actions";
  const canManage = rankOf(currentUser) >= 2 && rankOf(member) < rankOf(currentUser);
  const canApprove = isStaff(currentUser) && rankOf(member) < rankOf(currentUser);
  let roleSelect = null;
  if (canManage) {
    roleSelect = document.createElement("select");
    roleSelect.className = "role-select";
    roleSelect.setAttribute("aria-label", `Statut de ${member.username}`);
    for (const role of ["member", "manager", "coadmin"]) {
      if (ROLE_RANK[role] >= rankOf(currentUser)) continue;
      roleSelect.append(new Option(ROLE_LABELS[role], role, false, role === member.role));
    }
    if (member.status !== "pending") {
      roleBadge.hidden = true;
      roleSelect.addEventListener("change", async () => {
        try {
          await api(`/api/admin/users/${member.id}/role`, {
            method: "PATCH",
            body: JSON.stringify({ role: roleSelect.value }),
          });
          showToast(`${member.username} est maintenant ${ROLE_LABELS[roleSelect.value]}.`);
          await loadAdmin();
        } catch (error) {
          showToast(error.message);
          await loadAdmin();
        }
      });
    } else {
      roleBadge.hidden = true;
    }
    actions.append(roleSelect);
  }
  if (member.status === "pending" && canApprove) {
    const approveButton = document.createElement("button");
    approveButton.className = "action-button approve-button";
    approveButton.type = "button";
    approveButton.textContent = "Valider";
    approveButton.setAttribute("aria-label", `Valider ${member.username}`);
    approveButton.addEventListener("click", async () => {
      try {
        await api(`/api/admin/users/${member.id}/approve`, {
          method: "PATCH",
          body: JSON.stringify(roleSelect ? { role: roleSelect.value } : {}),
        });
        showToast(`${member.username} peut maintenant accéder aux vidéos.`);
        await loadAdmin();
      } catch (error) {
        showToast(error.message);
      }
    });
    actions.append(approveButton);
  }
  const deleteButton = document.createElement("button");
  deleteButton.className = "action-button delete-button";
  deleteButton.type = "button";
  deleteButton.textContent = "Supprimer";
  deleteButton.setAttribute("aria-label", `Supprimer ${member.username}`);
  deleteButton.addEventListener("click", async () => {
    if (!window.confirm(`Supprimer le compte de ${member.username} ?`)) return;
    try {
      await api(`/api/admin/users/${member.id}`, { method: "DELETE" });
      showToast(`Compte de ${member.username} supprimé.`);
      await loadAdmin();
    } catch (error) {
      showToast(error.message);
    }
  });
  if (canManage) actions.append(deleteButton);
  row.append(avatar, details, actions);
  return row;
}

function makeVideoRow(video) {
  const row = document.createElement("article");
  row.className = "library-row";
  const preview = document.createElement("span");
  preview.className = "video-preview";
  preview.innerHTML = "<span></span>";
  const details = document.createElement("div");
  details.className = "library-details";
  const title = document.createElement("strong");
  title.textContent = video.title;
  const channel = document.createElement("span");
  channel.textContent = video.channel;
  details.append(title, channel);
  const link = document.createElement("a");
  link.className = "external-link";
  link.href = video.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "↗";
  link.setAttribute("aria-label", `Ouvrir ${video.title} sur YouTube`);
  const deleteButton = document.createElement("button");
  deleteButton.className = "action-button delete-button";
  deleteButton.type = "button";
  deleteButton.textContent = "Supprimer";
  deleteButton.addEventListener("click", async () => {
    if (!window.confirm(`Retirer « ${video.title} » du feed ?`)) return;
    try {
      await api(`/api/admin/videos/${video.id}`, { method: "DELETE" });
      showToast("Vidéo retirée du feed.");
      await loadAdmin();
    } catch (error) {
      showToast(error.message);
    }
  });
  row.append(preview, details, link, deleteButton);
  return row;
}

async function loadAdmin() {
  try {
    const [{ users }, { videos }] = await Promise.all([
      api("/api/admin/users"),
      api("/api/admin/videos"),
    ]);
    document.querySelector("#member-list").replaceChildren(...users.map(makeMemberRow));
    document.querySelector("#video-list").replaceChildren(...videos.map(makeVideoRow));
    document.querySelector("#member-count").textContent = users.length;
    document.querySelector("#library-count").textContent = videos.length;
    document.querySelector("#pending-count").textContent = users.filter((user) => user.status === "pending").length;
  } catch (error) {
    showFormError(document.querySelector("#admin-error"), error.message);
  }
}

authTabs.forEach((tab) => tab.addEventListener("click", () => setAuthMode(tab.id === "register-tab" ? "register" : "login")));

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorElement = document.querySelector("#auth-error");
  hideFormError(errorElement);
  const formData = new FormData(authForm);
  const endpoint = authMode === "register" ? "/api/register" : "/api/login";
  const submitButton = document.querySelector("#auth-submit");
  submitButton.disabled = true;
  try {
    const { user } = await api(endpoint, {
      method: "POST",
      body: JSON.stringify({
        username: formData.get("username"),
        password: formData.get("password"),
      }),
    });
    authForm.reset();
    showForUser(user);
  } catch (error) {
    showFormError(errorElement, error.message);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelectorAll(".logout-button").forEach((button) => {
  button.addEventListener("click", async () => {
    try {
      await api("/api/logout", { method: "POST" });
    } catch (error) {
      if (error.message !== "Connecte-toi pour continuer.") showToast(error.message);
    }
    currentUser = null;
    showView("auth");
    setAuthMode("login");
  });
});

document.querySelector("#open-feed").addEventListener("click", () => {
  showView("feed");
  document.querySelector("#feed-username").textContent = currentUser.username;
  document.querySelector("#open-admin").hidden = false;
  loadFeed();
});
document.querySelector("#open-admin").addEventListener("click", () => {
  if (isStaff(currentUser)) {
    showView("admin");
    loadAdmin();
  }
});

document.querySelector("#video-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const errorElement = document.querySelector("#video-error");
  hideFormError(errorElement);
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    await api("/api/admin/videos", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    form.reset();
    showToast("Vidéo ajoutée au feed.");
    await loadAdmin();
  } catch (error) {
    showFormError(errorElement, error.message);
  } finally {
    submitButton.disabled = false;
  }
});

api("/api/me")
  .then(({ user }) => showForUser(user))
  .catch(() => showView("auth"));
