const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const Database = require("better-sqlite3");

const app = express();
const port = Number(process.env.PORT) || 3000;
const dataDirectory = process.env.DATA_DIRECTORY || path.join(__dirname, "data");
fs.mkdirSync(dataDirectory, { recursive: true });

const db = new Database(path.join(dataDirectory, "shorts-hub.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'manager', 'coadmin', 'admin')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    channel TEXT NOT NULL,
    url TEXT NOT NULL,
    youtube_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
`);

// Anciennes bases : la contrainte de rôle n'acceptait que member et admin.
if (!db.prepare("SELECT sql FROM sqlite_master WHERE name = 'users'").get().sql.includes("coadmin")) {
  db.pragma("foreign_keys = OFF");
  db.exec(`
    BEGIN;
    CREATE TABLE users_new (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'manager', 'coadmin', 'admin')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO users_new SELECT id, username, password_hash, role, status, created_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    COMMIT;
  `);
  db.pragma("foreign_keys = ON");
}

const adminUsername = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD || "admin123";
if (!db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()) {
  db.prepare(
    "INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'admin', 'approved')",
  ).run(adminUsername, hashPassword(adminPassword));
}
db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
if (!db.prepare("PRAGMA table_info(videos)").all().some((column) => column.name === "platform")) {
  db.exec("ALTER TABLE videos ADD COLUMN platform TEXT NOT NULL DEFAULT 'youtube'");
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS videos_platform_id ON videos(platform, youtube_id)");

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.set({
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-src https://www.youtube-nocookie.com https://www.tiktok.com; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
  });
  next();
});
app.use(express.json({ limit: "16kb" }));

const SESSION_COOKIE = "shorts_hub_session";
const SESSION_DURATION = 7 * 24 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyPassword(password, storedHash) {
  const [saltHex, hashHex] = storedHash.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
  };
}

function setSession(res, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_DURATION;
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
    crypto.createHash("sha256").update(token).digest("hex"),
    userId,
    expiresAt,
  );
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_DURATION });
}

function readCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

function authenticate(req, res, next) {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (!token) {
    res.status(401).json({ error: "Connecte-toi pour continuer." });
    return;
  }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const user = db
    .prepare(
      `SELECT users.id, users.username, users.role, users.status
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    )
    .get(tokenHash, Date.now());
  if (!user) {
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(401).json({ error: "Ta session a expiré. Reconnecte-toi." });
    return;
  }
  req.user = user;
  next();
}

const ROLE_RANK = { member: 0, manager: 1, coadmin: 2, admin: 3 };
const ASSIGNABLE_ROLES = ["member", "manager", "coadmin"];
const rankOf = (user) => ROLE_RANK[user.role] ?? 0;

function requireApproved(req, res, next) {
  if (req.user.status !== "approved" && rankOf(req.user) < 1) {
    res.status(403).json({ error: "Ton compte attend encore la validation d’un administrateur." });
    return;
  }
  next();
}

// Gérant, co-admin et admin accèdent au panneau (valider les membres, gérer les vidéos).
function requireAdmin(req, res, next) {
  if (rankOf(req.user) < 1) {
    res.status(403).json({ error: "Accès réservé à l’administration." });
    return;
  }
  next();
}

// Seuls les co-admins et l'admin changent les statuts ou suppriment des comptes.
function requireRoleManager(req, res, next) {
  if (rankOf(req.user) < 2) {
    res.status(403).json({ error: "Seuls l’admin et les co-admins peuvent gérer les statuts." });
    return;
  }
  next();
}

function requireSameOrigin(req, res, next) {
  const origin = req.get("origin");
  if (origin && origin !== `${req.protocol}://${req.get("host")}`) {
    res.status(403).json({ error: "Origine de la requête non autorisée." });
    return;
  }
  next();
}

function parseYouTubeVideoId(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be" || host === "www.youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return /^[\w-]{11}$/.test(id || "") ? id : null;
  }
  if (!["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  const id =
    url.pathname === "/watch"
      ? url.searchParams.get("v")
      : ["shorts", "embed", "live"].includes(segments[0])
        ? segments[1]
        : null;
  return /^[\w-]{11}$/.test(id || "") ? id : null;
}

function parseTikTokVideoId(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (host !== "tiktok.com" && !host.endsWith(".tiktok.com")) return null;
  const match = url.pathname.match(/^\/@[\w.-]+\/video\/(\d{8,25})\/?$/);
  return match ? match[1] : null;
}

app.use("/api", requireSameOrigin);

app.get("/api/me", (req, res) => {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (!token) {
    res.json({ user: null });
    return;
  }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const user = db
    .prepare(
      `SELECT users.id, users.username, users.role, users.status
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    )
    .get(tokenHash, Date.now());
  res.json({ user: user ? publicUser(user) : null });
});

app.post("/api/register", (req, res) => {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  if (password.length > 128) {
    res.status(401).json({ error: "Pseudo ou mot de passe incorrect." });
    return;
  }
  if (!/^[\p{L}\p{N}_.-]{3,24}$/u.test(username)) {
    res.status(400).json({ error: "Choisis un pseudo de 3 à 24 caractères (lettres, chiffres, ., _ ou -)." });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: "Le mot de passe doit contenir entre 8 et 128 caractères." });
    return;
  }
  try {
    const result = db
      .prepare("INSERT INTO users (username, password_hash) VALUES (?, ?)")
      .run(username, hashPassword(password));
    setSession(res, result.lastInsertRowid);
    res.status(201).json({
      user: publicUser({
        id: result.lastInsertRowid,
        username,
        role: "member",
        status: "pending",
      }),
    });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      res.status(409).json({ error: "Ce pseudo est déjà utilisé." });
      return;
    }
    throw error;
  }
});

app.post("/api/login", (req, res) => {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: "Pseudo ou mot de passe incorrect." });
    return;
  }
  setSession(res, user.id);
  res.json({ user: publicUser(user) });
});

app.post("/api/logout", authenticate, (req, res) => {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  db.prepare("DELETE FROM sessions WHERE token_hash = ?")
    .run(crypto.createHash("sha256").update(token).digest("hex"));
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.status(204).end();
});

app.get("/api/videos", authenticate, requireApproved, (req, res) => {
  const all = db
    .prepare("SELECT id, title, channel, url, youtube_id AS youtubeId, platform FROM videos ORDER BY id DESC")
    .all();
  // Alterne les plateformes pour ne pas empiler tous les TikTok en tête du feed.
  const byPlatform = [all.filter((v) => v.platform !== "tiktok"), all.filter((v) => v.platform === "tiktok")];
  const videos = [];
  for (let i = 0; videos.length < all.length; i += 1) {
    for (const list of byPlatform) if (list[i]) videos.push(list[i]);
  }
  res.json({ videos });
});

app.get("/api/admin/users", authenticate, requireAdmin, (req, res) => {
  const users = db
    .prepare(
      `SELECT id, username, role, status, created_at AS createdAt
       FROM users ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC`,
    )
    .all();
  res.json({ users });
});

function findManageableTarget(req, res) {
  const target = db.prepare("SELECT id, username, role, status FROM users WHERE id = ?").get(Number(req.params.id));
  if (!target) {
    res.status(404).json({ error: "Ce membre est introuvable." });
    return null;
  }
  if (target.id === req.user.id || rankOf(target) >= rankOf(req.user)) {
    res.status(403).json({ error: "Tu ne peux pas modifier ce compte." });
    return null;
  }
  return target;
}

function parseAssignableRole(req, res, fallback) {
  const role = req.body?.role === undefined ? fallback : req.body.role;
  if (!ASSIGNABLE_ROLES.includes(role) || ROLE_RANK[role] >= rankOf(req.user)) {
    res.status(403).json({ error: "Tu ne peux pas attribuer ce statut." });
    return null;
  }
  return role;
}

app.patch("/api/admin/users/:id/approve", authenticate, requireAdmin, (req, res) => {
  const target = findManageableTarget(req, res);
  if (!target) return;
  // Un gérant valide des membres simples ; choisir un autre statut demande d'être co-admin ou admin.
  const role = req.body?.role === undefined ? "member" : parseAssignableRole(req, res, "member");
  if (!role) return;
  db.prepare("UPDATE users SET status = 'approved', role = ? WHERE id = ?").run(role, target.id);
  res.json({ success: true });
});

app.patch("/api/admin/users/:id/role", authenticate, requireRoleManager, (req, res) => {
  const target = findManageableTarget(req, res);
  if (!target) return;
  const role = parseAssignableRole(req, res, null);
  if (!role) return;
  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, target.id);
  res.json({ success: true });
});

app.delete("/api/admin/users/:id", authenticate, requireRoleManager, (req, res) => {
  const target = findManageableTarget(req, res);
  if (!target) return;
  db.prepare("DELETE FROM users WHERE id = ?").run(target.id);
  res.status(204).end();
});

app.get("/api/admin/videos", authenticate, requireAdmin, (req, res) => {
  const videos = db
    .prepare(
      `SELECT id, title, channel, url, youtube_id AS youtubeId, platform, created_at AS createdAt
       FROM videos ORDER BY id DESC`,
    )
    .all();
  res.json({ videos });
});

app.post("/api/admin/videos", authenticate, requireAdmin, (req, res) => {
  const title = typeof req.body.title === "string" ? req.body.title.trim() : "";
  const channel = typeof req.body.channel === "string" ? req.body.channel.trim() : "";
  const url = typeof req.body.url === "string" ? req.body.url.trim() : "";
  const tiktokId = parseTikTokVideoId(url);
  const youtubeId = tiktokId || parseYouTubeVideoId(url);
  const platform = tiktokId ? "tiktok" : "youtube";
  if (!title || title.length > 120) {
    res.status(400).json({ error: "Le titre doit contenir entre 1 et 120 caractères." });
    return;
  }
  if (!channel || channel.length > 60) {
    res.status(400).json({ error: "Indique un nom de chaîne de 1 à 60 caractères." });
    return;
  }
  if (!youtubeId) {
    res.status(400).json({ error: "Ajoute un lien YouTube ou TikTok valide." });
    return;
  }
  const result = db
    .prepare("INSERT OR IGNORE INTO videos (title, channel, url, youtube_id, platform) VALUES (?, ?, ?, ?, ?)")
    .run(title, channel, url, youtubeId, platform);
  if (!result.changes) {
    res.status(409).json({ error: "Cette vidéo est déjà dans le feed." });
    return;
  }
  res.status(201).json({
    video: { id: result.lastInsertRowid, title, channel, url, youtubeId, platform },
  });
});

app.delete("/api/admin/videos/:id", authenticate, requireAdmin, (req, res) => {
  const result = db.prepare("DELETE FROM videos WHERE id = ?").run(Number(req.params.id));
  if (!result.changes) {
    res.status(404).json({ error: "Cette vidéo est introuvable." });
    return;
  }
  res.status(204).end();
});

app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error(error);
  res.status(500).json({ error: "Une erreur est survenue. Réessaie dans un instant." });
});


// --- Ajout automatique : un short toutes les 3 minutes ---
const AUTO_INTERVAL_MS = Number(process.env.AUTO_ADD_INTERVAL_MS) || 3 * 60 * 1000;
const autoYouTubeChannels = (process.env.AUTO_YOUTUBE_CHANNELS || "UC8Sgg29FRGBWuwrAeMkOAYA,UC0yaN6lChea3u8DECeD8i4A,UCss9gRxHP91LJTqNhwHkWKw,UCqj2owGRqZlCgKPBPwU7jlg,UCXBa0z4Zj_MnL9ZJrZ60h_Q")
  .split(",").map((value) => value.trim()).filter((value) => /^UC[\w-]{22}$/.test(value));
const DEFAULT_TIKTOK_URLS = [
  "https://www.tiktok.com/@storyenblocs/video/7715124992521948449",
  "https://www.tiktok.com/@ville.de.blocs/video/7716985769067416865",
  "https://www.tiktok.com/@dansmaville.fr2/video/7713600792799825185",
  "https://www.tiktok.com/@cityofmoussa/video/7714987109395795233",
  "https://www.tiktok.com/@prnoms0/video/7716231301765942561",
  "https://www.tiktok.com/@histoire.roblox093/video/7713693809833479457",
].join(",");
const autoTikTokUrls = (process.env.AUTO_TIKTOK_URLS || DEFAULT_TIKTOK_URLS)
  .split(",").map((value) => value.trim()).filter((value) => parseTikTokVideoId(value));
const SEED_TARGET = Number(process.env.SEED_TARGET) || 40;
let autoTurn = 0;

function decodeXml(text) {
  return text.replace(/&(amp|lt|gt|quot|#39);/g, (_, code) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[code]);
}

function videoExists(platform, id) {
  return Boolean(db.prepare("SELECT 1 FROM videos WHERE platform = ? AND youtube_id = ?").get(platform, id));
}

function insertAutoVideo(platform, id, title, channel, url) {
  db.prepare("INSERT OR IGNORE INTO videos (title, channel, url, youtube_id, platform) VALUES (?, ?, ?, ?, ?)")
    .run(title.slice(0, 120), channel.slice(0, 60), url, id, platform);
  console.log(`Short ajouté automatiquement (${platform}) : ${title}`);
}

let youTubeOffset = 0;

async function addNextYouTubeShort() {
  const start = youTubeOffset++ % autoYouTubeChannels.length;
  const channels = [...autoYouTubeChannels.slice(start), ...autoYouTubeChannels.slice(0, start)];
  for (const channelId of channels) {
    const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) continue;
    const xml = await response.text();
    const channel = decodeXml(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] || "YouTube");
    for (const entry of xml.split("<entry>").slice(1)) {
      const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
      const title = decodeXml(entry.match(/<title>([^<]*)<\/title>/)?.[1] || "");
      if (!id || !title || videoExists("youtube", id)) continue;
      if (!entry.includes(`href="https://www.youtube.com/shorts/${id}"`)) continue; // pas un Short
      insertAutoVideo("youtube", id, title, channel, `https://www.youtube.com/shorts/${id}`);
      return true;
    }
  }
  return false;
}

async function addNextTikTok() {
  for (const url of autoTikTokUrls) {
    const id = parseTikTokVideoId(url);
    if (videoExists("tiktok", id)) continue;
    const response = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) continue;
    const data = await response.json();
    insertAutoVideo("tiktok", id, data.title || "Vidéo TikTok", new URL(url).pathname.split("/")[1].replace(/^@/, "") || "tiktok", url);
    return true;
  }
  return false;
}

async function addAutoShort() {
  const order = autoTurn++ % 2 === 0 ? [addNextYouTubeShort, addNextTikTok] : [addNextTikTok, addNextYouTubeShort];
  for (const add of order) {
    try {
      if (await add()) return true;
    } catch (error) {
      console.error("Ajout automatique impossible :", error.message);
    }
  }
  return false;
}

// Remplit le feed d'un coup au démarrage s'il contient peu de vidéos.
async function seedVideos() {
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM videos").get().n;
  if (count() >= SEED_TARGET) return;
  for (const channelId of autoYouTubeChannels) {
    try {
      const response = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) continue;
      const xml = await response.text();
      const channel = decodeXml(xml.match(/<author>\s*<name>([^<]*)<\/name>/)?.[1] || "YouTube");
      for (const entry of xml.split("<entry>").slice(1)) {
        const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
        const title = decodeXml(entry.match(/<title>([^<]*)<\/title>/)?.[1] || "");
        if (!id || !title || videoExists("youtube", id)) continue;
        if (!entry.includes(`href="https://www.youtube.com/shorts/${id}"`)) continue;
        insertAutoVideo("youtube", id, title, channel, `https://www.youtube.com/shorts/${id}`);
      }
    } catch (error) {
      console.error("Import impossible :", error.message);
    }
  }
  for (let i = 0; i < autoTikTokUrls.length; i += 1) {
    try {
      if (!(await addNextTikTok())) break;
    } catch (error) {
      console.error("Import TikTok impossible :", error.message);
    }
  }
}

function startAutoAdd() {
  seedVideos().finally(() => console.log("Import initial terminé"));
  setInterval(addAutoShort, AUTO_INTERVAL_MS).unref?.();
}

if (require.main === module) {
  app.listen(port, () => {
    startAutoAdd();
    console.log(`Joudtube is available at http://localhost:${port}`);
  });
}

module.exports = { app, parseYouTubeVideoId, parseTikTokVideoId };
