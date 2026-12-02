
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Admin-Code",
};

function response(data, status = 200) {
  const res = json(data, status);
  const headers = new Headers(res.headers);
  Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
  return new Response(res.body, { status, headers });
}

async function isAdmin(request, env) {
  const supplied = request.headers.get("X-Admin-Code") || "";
  const expected = env.ADMIN_CODE || "";
  if (!supplied || !expected) return false;

  const a = new TextEncoder().encode(supplied);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) return false;

  const digestA = await crypto.subtle.digest("SHA-256", a);
  const digestB = await crypto.subtle.digest("SHA-256", b);
  return crypto.subtle.timingSafeEqual
    ? crypto.subtle.timingSafeEqual(digestA, digestB)
    : Array.from(new Uint8Array(digestA)).every(
        (v, i) => v === new Uint8Array(digestB)[i]
      );
}

async function requireAdmin(request, env) {
  return isAdmin(request, env);
}

export async function onRequest({ request, env, params }) {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (!env.DB) return response({ error: "Database not configured" }, 500);

  const path = "/" + (params.path || []).join("/");
  const method = request.method;

  try {
    // Public: list visible images
    if (path === "/images" && method === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT id, number, name, description, date, collection,
        object_key, created_at
        FROM images WHERE hidden = 0
        ORDER BY number DESC`
      ).all();

      return response({ images: results || [] });
    }

    // Public: image details
    const imageMatch = path.match(/^\/images\/(\d+)$/);
    if (imageMatch && method === "GET") {
      const image = await env.DB.prepare(
        `SELECT id, number, name, description, date, collection,
        object_key, created_at
        FROM images WHERE id = ? AND hidden = 0`
      ).bind(Number(imageMatch[1])).first();

      if (!image) return response({ error: "Image not found" }, 404);
      return response({ image });
    }

    // Public: like an image once per device
    const likeMatch = path.match(/^\/images\/(\d+)\/like$/);
    if (likeMatch && method === "POST") {
      const body = await request.json();
      const deviceId = String(body.device_id || "").slice(0, 128);
      const imageId = Number(likeMatch[1]);

      if (!deviceId) return response({ error: "device_id required" }, 400);

      const image = await env.DB.prepare(
        "SELECT id FROM images WHERE id = ? AND hidden = 0"
      ).bind(imageId).first();

      if (!image) return response({ error: "Image not found" }, 404);

      const result = await env.DB.prepare(
        `INSERT OR IGNORE INTO likes (image_id, device_id)
         VALUES (?, ?)`
      ).bind(imageId, deviceId).run();

      const count = await env.DB.prepare(
        "SELECT COUNT(*) AS likes FROM likes WHERE image_id = ?"
      ).bind(imageId).first();

      return response({
        liked: result.meta.changes > 0,
        likes: count.likes,
      });
    }

    // Public: total visits
    if (path === "/stats" && method === "GET") {
      const stats = await env.DB.prepare(
        "SELECT value FROM stats WHERE key = 'visits'"
      ).first();

      return response({ visits: stats?.value || 0 });
    }

    // Admin login check
    if (path === "/admin/login" && method === "POST") {
      if (!(await requireAdmin(request, env))) {
        return response({ error: "Invalid access code" }, 401);
      }
      return response({ success: true });
    }

    // All remaining admin routes require the access code
    if (path.startsWith("/admin/")) {
      if (!(await requireAdmin(request, env))) {
        return response({ error: "Unauthorized" }, 401);
      }

      // Add image metadata after uploading the image to GetPronto
      if (path === "/admin/images" && method === "POST") {
        const body = await request.json();
        if (!body.name || !body.object_key) {
          return response({ error: "name and object_key are required" }, 400);
        }

        const latest = await env.DB.prepare(
          "SELECT MAX(number) AS last_number FROM images"
        ).first();

        const number = Number(body.number) || ((latest?.last_number || 0) + 1);

        const result = await env.DB.prepare(
          `INSERT INTO images
          (number, name, description, date, collection, object_key)
          VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(
          number,
          String(body.name).slice(0, 200),
          String(body.description || "").slice(0, 5000),
          String(body.date || "").slice(0, 30),
          String(body.collection || "Uncategorized").slice(0, 100),
          String(body.object_key).slice(0, 2000)
        ).run();

        return response({ success: true, id: result.meta.last_row_id, number }, 201);
      }

      // Edit image metadata
      const editMatch = path.match(/^\/admin\/images\/(\d+)$/);
      if (editMatch && method === "PATCH") {
        const body = await request.json();
        const id = Number(editMatch[1]);

        await env.DB.prepare(
          `UPDATE images SET
          name = COALESCE(?, name),
          description = COALESCE(?, description),
          date = COALESCE(?, date),
          collection = COALESCE(?, collection),
          hidden = COALESCE(?, hidden)
          WHERE id = ?`
        ).bind(
          body.name ?? null,
          body.description ?? null,
          body.date ?? null,
          body.collection ?? null,
          body.hidden === undefined ? null : (body.hidden ? 1 : 0),
          id
        ).run();

        return response({ success: true });
      }

      // Delete image record
      if (editMatch && method === "DELETE") {
        await env.DB.prepare(
          "DELETE FROM images WHERE id = ?"
        ).bind(Number(editMatch[1])).run();

        return response({ success: true });
      }

      // Admin image list with like counts
      if (path === "/admin/images" && method === "GET") {
        const { results } = await env.DB.prepare(
          `SELECT images.*,
          (SELECT COUNT(*) FROM likes WHERE likes.image_id = images.id) AS likes
          FROM images ORDER BY number DESC`
        ).all();

        return response({ images: results || [] });
      }
    }

    return response({ error: "Not found" }, 404);
  } catch (error) {
    return response({ error: "Server error", detail: error.message }, 500);
  }
}
