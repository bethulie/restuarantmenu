import { getStore } from "@netlify/blobs";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const STATUSES = ["New", "Accepted", "Preparing", "Ready", "Completed", "Cancelled"];
const OPEN_STATUSES = new Set(["New", "Accepted", "Preparing", "Ready"]);
const cleanTable = (value) => {
  const table = String(value ?? "").trim().toUpperCase();
  return /^[A-Z0-9-]{1,6}$/.test(table) ? table : "";
};
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readOrders(store) {
  const { blobs } = await store.list({ prefix: "orders/" });
  const orders = [];
  for (const blob of blobs) {
    const order = await store.get(blob.key, { type: "json" });
    if (order) orders.push(order);
  }
  return orders.sort((a, b) => b.createdAt - a.createdAt);
}

export default async (req) => {
  try {
    const store = getStore({ name: "my-pindi-derby-orders", consistency: "strong" });

    // Public availability check exposes table numbers only, never customer details.
    if (req.method === "GET") {
      const orders = await readOrders(store);
      return json({ busy: orders.filter((o) => o.orderType === "table" && OPEN_STATUSES.has(o.status)).map((o) => o.table) });
    }
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    let body;
    try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }

    if (body.action === "create") {
      const customerName = String(body.customerName ?? "").trim().slice(0, 60);
      const orderType = body.orderType === "table" ? "table" : body.orderType === "collection" ? "collection" : "";
      const table = orderType === "table" ? cleanTable(body.table) : "";
      const items = Array.isArray(body.items) ? body.items.slice(0, 40).map((x) => String(x).slice(0, 160)) : [];
      const total = typeof body.total === "string" ? body.total.slice(0, 80) : "";
      const payment = body.payment === "Pay at counter" ? "Pay at counter (cash or card)" : "";
      if (!customerName || !orderType || (orderType === "table" && !table) || !items.length || !payment) {
        return json({ error: "Please provide your name, order type, items and payment choice." }, 400);
      }
      // Best-effort duplicate-table check. Blobs does not provide a multi-key transaction,
      // so staff should still confirm table availability if two orders arrive together.
      if (orderType === "table") {
        const existing = (await readOrders(store)).find((o) => o.orderType === "table" && o.table === table && OPEN_STATUSES.has(o.status));
        if (existing) return json({ error: `Table ${table} already has an active order. Please ask staff for help.` }, 409);
      }
      const id = crypto.randomUUID();
      const order = {
        id, customerName, orderType, table, items, total, payment,
        status: "New", createdAt: Date.now(), updatedAt: Date.now(),
      };
      await store.setJSON(`orders/${id}`, order);
      const topic = process.env.NTFY_TOPIC;
      if (topic) {
        try {
          await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
            method: "POST", headers: { Title: "New My Pindi Derby order", Tags: "bell" },
            body: `${orderType === "table" ? `Table ${table}` : "Collection"} · ${customerName} · ${total}`,
            signal: AbortSignal.timeout(3500),
          });
        } catch (error) { console.error("Order notification failed", error); }
      }
      return json({ ok: true, orderId: id }, 201);
    }

    // All staff operations require a server-side secret. Never put STAFF_PIN in browser code.
    const staffPin = process.env.STAFF_PIN;
    if (!staffPin) return json({ error: "STAFF_PIN is not configured in Netlify." }, 500);
    if (String(body.pin ?? "") !== staffPin) {
      await delay(700);
      return json({ error: "Wrong staff PIN" }, 401);
    }
    if (body.action === "list") {
      return json({ orders: await readOrders(store) });
    }
    if (body.action === "update") {
      const id = String(body.orderId ?? "");
      const status = String(body.status ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id) || !STATUSES.includes(status)) return json({ error: "Invalid order update" }, 400);
      const key = `orders/${id}`;
      const order = await store.get(key, { type: "json" });
      if (!order) return json({ error: "Order not found" }, 404);
      const updated = { ...order, status, updatedAt: Date.now() };
      await store.setJSON(key, updated);
      return json({ ok: true, order: updated });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error(error);
    return json({ error: "Server error" }, 500);
  }
};

export const config = { path: "/api/orders" };
