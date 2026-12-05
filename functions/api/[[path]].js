const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });

const readCookie = (request, name) => {
  const raw = request.headers.get("Cookie") || "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
};
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const fromB64url = value => {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
};
async function sign(payload, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}
async function isAdmin(request, env) {
  if (!env.ADMIN_CODE) return false;
  const token = readCookie(request, "ahp_session");
  const [payload, signature] = token.split(".");
  if (!payload || !signature || signature !== await sign(payload, env.ADMIN_CODE)) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    return Number(data.exp) > Date.now();
  } catch { return false; }
}
function parseObjectKey(value) {
  try { return JSON.parse(value || "{}"); } catch { return {}; }
}
async function prontoRequest(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || "GetPronto request failed (" + response.status + ")");
  return data.data || data;
}
async function handle(request, env) {
  if (!env.DB) return json({ error: "Database binding DB is missing." }, 500);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") return new Response(null, { status: 204 });

  if (method === "GET" && path === "images") {
    const result = await env.DB.prepare(
      "SELECT i.id, i.number, i.name, i.description, i.date, i.collection, i.object_key, " +
      "(SELECT COUNT(*) FROM likes l WHERE l.image_id = i.id) AS likes " +
      "FROM images i WHERE i.hidden = 0 ORDER BY i.number DESC"
    ).all();
    const images = (result.results || []).map(row => {
      const file = parseObjectKey(row.object_key);
      return { id: row.id, number: row.number, name: row.name, description: row.description || "",
        date: row.date || "", collection: row.collection || "Uncategorized", likes: row.likes || 0,
        key: file.id || String(row.id), url: file.url || "", thumb: file.thumb || file.url || "" };
    });
    const collectionResult = await env.DB.prepare(
      "SELECT DISTINCT collection FROM images WHERE hidden = 0 AND collection <> '' ORDER BY collection"
    ).all();
    return json({ images, collections: (collectionResult.results || []).map(x => x.collection) });
  }

  if (method === "POST" && path === "visit") {
    await env.DB.prepare("UPDATE stats SET value = value + 1 WHERE key = 'visits'").run();
    const row = await env.DB.prepare("SELECT value FROM stats WHERE key = 'visits'").first();
    return json({ visits: row?.value || 0 });
  }

  if (method === "POST" && path === "like") {
    const body = await request.json().catch(() => ({}));
    const id = Number(body.id), device = String(body.device || "").slice(0, 160);
    if (!Number.isInteger(id) || id < 1 || !device) return json({ error: "Invalid like request." }, 400);
    await env.DB.prepare("INSERT OR IGNORE INTO likes (image_id, device_id) VALUES (?, ?)").bind(id, device).run();
    const row = await env.DB.prepare("SELECT COUNT(*) AS likes FROM likes WHERE image_id = ?").bind(id).first();
    return json({ likes: row?.likes || 0 });
  }

  if (method === "POST" && path === "login") {
    const body = await request.json().catch(() => ({}));
    if (!env.ADMIN_CODE || String(body.code || "") !== env.ADMIN_CODE) return json({ error: "Access denied." }, 401);
    const payload = b64url(new TextEncoder().encode(JSON.stringify({ exp: Date.now() + 86400000 })));
    const signature = await sign(payload, env.ADMIN_CODE);
    const cookie = "ahp_session=" + encodeURIComponent(payload + "." + signature) + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400";
    return json({ ok: true }, 200, { "Set-Cookie": cookie });
  }

  if (method === "POST" && path === "logout") {
    return json({ ok: true }, 200, { "Set-Cookie": "ahp_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0" });
  }

  if (method === "GET" && path === "admin") {
    if (!(await isAdmin(request, env))) return json({ error: "Unauthorized." }, 401);
    const [counts, visits, records] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS images, (SELECT COUNT(*) FROM likes) AS likes FROM images").first(),
      env.DB.prepare("SELECT value FROM stats WHERE key = 'visits'").first(),
      env.DB.prepare("SELECT i.id, i.number, i.name, i.collection, i.hidden, (SELECT COUNT(*) FROM likes l WHERE l.image_id = i.id) AS likes FROM images i ORDER BY i.number DESC").all()
    ]);
    return json({ images: counts?.images || 0, likes: counts?.likes || 0, visits: visits?.value || 0, records: records.results || [] });
  }

  if (method === "POST" && path === "upload") {
    if (!(await isAdmin(request, env))) return json({ error: "Unauthorized." }, 401);
    if (!env.GETPRONTO_API_KEY) return json({ error: "GetPronto API key is not configured." }, 500);
    const form = await request.formData();
    const file = form.get("file");
    const collection = String(form.get("collection") || "Uncategorized").trim().slice(0, 100) || "Uncategorized";
    if (!(file instanceof File)) return json({ error: "Choose an image first." }, 400);
    if (!file.type.startsWith("image/")) return json({ error: "Only image files are allowed." }, 400);
    if (file.size > 10 * 1024 * 1024) return json({ error: "Each image must be 10 MB or smaller." }, 413);

    const headers = { Authorization: "ApiKey " + env.GETPRONTO_API_KEY, "Content-Type": "application/json" };
    const presign = await prontoRequest("https://api.getpronto.io/v1/upload/presign", {
      method: "POST", headers, body: JSON.stringify({ filename: file.name, mimetype: file.type, size: file.size })
    });
    if (!presign.uploadUrl || !presign.pendingUploadId) throw new Error("GetPronto did not return an upload URL.");
    const uploaded = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
    if (!uploaded.ok) throw new Error("Could not upload image to storage (" + uploaded.status + ").");
    const confirmed = await prontoRequest("https://api.getpronto.io/v1/upload/confirm", {
      method: "POST", headers, body: JSON.stringify({ pendingUploadId: presign.pendingUploadId })
    });
    const remoteFile = confirmed.file || confirmed;
    if (!remoteFile.id || !(remoteFile.rawUrl || remoteFile.secureUrl)) throw new Error("GetPronto confirmation did not return image details.");

    const last = await env.DB.prepare("SELECT COALESCE(MAX(number), 0) AS n FROM images").first();
    const number = Number(last?.n || 0) + 1;
    const name = file.name.replace(/\.[^.]+$/, "").slice(0, 180) || "Untitled";
    const objectKey = JSON.stringify({ id: remoteFile.id, url: remoteFile.rawUrl || remoteFile.secureUrl,
      thumb: remoteFile.secureThumbnailUrl || remoteFile.rawUrl || remoteFile.secureUrl });
    const inserted = await env.DB.prepare(
      "INSERT INTO images (number, name, description, date, collection, object_key) VALUES (?, ?, '', '', ?, ?)"
    ).bind(number, name, collection, objectKey).run();
    return json({ ok: true, id: inserted.meta?.last_row_id, number, name });
  }

  const deleteMatch = path.match(/^image\/(\d+)$/);
  if (method === "DELETE" && deleteMatch) {
    if (!(await isAdmin(request, env))) return json({ error: "Unauthorized." }, 401);
    if (!env.GETPRONTO_API_KEY) return json({ error: "GetPronto API key is not configured." }, 500);
    const id = Number(deleteMatch[1]);
    const row = await env.DB.prepare("SELECT object_key FROM images WHERE id = ?").bind(id).first();
    if (!row) return json({ error: "Image not found." }, 404);
    const file = parseObjectKey(row.object_key);
    if (file.id) await prontoRequest("https://api.getpronto.io/v1/files/" + encodeURIComponent(file.id), {
      method: "DELETE", headers: { Authorization: "ApiKey " + env.GETPRONTO_API_KEY }
    });
    await env.DB.prepare("DELETE FROM images WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  return json({ error: "Not found." }, 404);
}
export async function onRequest({ request, env }) {
  try { return await handle(request, env); }
  catch (error) { return json({ error: error?.message || "Unexpected server error." }, 500); }
}
