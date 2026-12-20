// Keeps track of which tables have an order in progress.
// Uses Netlify Blobs (built into Netlify, no separate database account needed).
import { getStore } from "@netlify/blobs";

// A table is freed automatically after this long, even if staff forget to mark it complete.
const TTL_MINUTES = 120;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// Table numbers: 1-6 letters, digits or dashes, stored in upper case.
const clean = (t) => {
  t = String(t ?? "").trim().toUpperCase();
  return /^[A-Z0-9-]{1,6}$/.test(t) ? t : null;
};

// Optional push notification to the owner's phone (free, via the ntfy app).
// Only runs if NTFY_TOPIC is set in Netlify. Never blocks or breaks an order if it fails.
async function notify(title, message) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  try {
    await fetch("https://ntfy.sh/" + encodeURIComponent(topic), {
      method: "POST",
      headers: { Title: title, Tags: "white_check_mark" },
      body: message,
      signal: AbortSignal.timeout(4000),
    });
  } catch (err) {
    console.error("notification failed", err);
  }
}

async function activeTables(store) {
  const { blobs } = await store.list();
  const now = Date.now();
  const out = [];
  for (const { key } of blobs) {
    const rec = await store.get(key, { type: "json" });
    if (!rec || now - rec.since > TTL_MINUTES * 60000) {
      await store.delete(key);
      continue;
    }
    out.push({ table: key, since: rec.since, items: rec.items || [], total: rec.total || "", payment: rec.payment || "", ticked: rec.ticked || [] });
  }
  return out.sort((a, b) => a.since - b.since);
}

export default async (req) => {
  try {
    const store = getStore({ name: "tables", consistency: "strong" });

    // Customers: which tables are busy right now?
    if (req.method === "GET") {
      const list = await activeTables(store);
      return json({ busy: list.map((x) => x.table) });
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "bad request" }, 400);
    }

    // Customers: reserve a table when they send an order.
    if (body.action === "claim") {
      const t = clean(body.table);
      if (!t) return json({ error: "invalid table" }, 400);
      const existing = await store.get(t, { type: "json" });
      if (existing && Date.now() - existing.since < TTL_MINUTES * 60000) {
        return json({ error: "busy" }, 409);
      }
      const items = Array.isArray(body.items) ? body.items.slice(0, 40).map((x) => String(x).slice(0, 120)) : [];
      const total = typeof body.total === "string" ? body.total.slice(0, 80) : "";
      const payment = ["Cash", "Card", "Bank transfer"].includes(body.payment) ? body.payment : "";
      await store.setJSON(t, { since: Date.now(), items, total, payment });
      return json({ ok: true });
    }

    // Everything below is staff only.
    const staffPin = process.env.STAFF_PIN;
    if (!staffPin) return json({ error: "STAFF_PIN is not set on the server" }, 500);
    if (String(body.pin ?? "") !== staffPin) {
      await new Promise((r) => setTimeout(r, 600)); // slows down guessing
      return json({ error: "wrong pin" }, 401);
    }

    if (body.action === "list") {
      return json({ tables: await activeTables(store) });
    }
    // Staff tick (or un-tick) one dish as prepared.
    if (body.action === "tick") {
      const t = clean(body.table);
      const idx = Number.isInteger(body.index) ? body.index : -1;
      const rec = t ? await store.get(t, { type: "json" }) : null;
      if (!rec) return json({ error: "no such order" }, 404);
      if (idx < 0 || idx >= (rec.items || []).length) return json({ error: "invalid dish" }, 400);
      const set = new Set(rec.ticked || []);
      if (body.done) set.add(idx);
      else set.delete(idx);
      await store.setJSON(t, { ...rec, ticked: [...set].sort((a, b) => a - b) });
      return json({ ok: true });
    }

    if (body.action === "release") {
      const t = clean(body.table);
      if (!t) return json({ error: "invalid table" }, 400);
      const rec = await store.get(t, { type: "json" });
      await store.delete(t);
      if (rec) await notify("Table " + t + " complete", "Table " + t + " order completed." + (rec.total ? " Total: " + rec.total + "." : "") + (rec.payment ? " Payment: " + rec.payment + "." : ""));
      return json({ ok: true });
    }
    return json({ error: "unknown action" }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: "server error" }, 500);
  }
};

export const config = { path: "/api/tables" };
