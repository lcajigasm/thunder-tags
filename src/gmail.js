// Cliente mínimo de la API REST de Gmail.

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN_INTERVAL_MS = 30; // ~33 peticiones/s, por debajo del límite de Gmail
const MAX_ATTEMPTS = 9;

export class GmailError extends Error {
  constructor(status, message, reason) {
    super(message || `HTTP ${status}`);
    this.status = status;
    this.reason = reason;
  }
}

export class Gmail {
  /** @param {(force: boolean) => Promise<string>} getToken */
  constructor(getToken) {
    this.getToken = getToken;
    this.nextSlot = 0;
  }

  /**
   * Reparte las peticiones en el tiempo: Gmail admite 250 unidades de cuota
   * por segundo y usuario, y casi todas las llamadas cuestan 5.
   */
  async throttle() {
    const now = Date.now();
    const at = Math.max(now, this.nextSlot);
    this.nextSlot = at + MIN_INTERVAL_MS;
    if (at > now) await sleep(at - now);
  }

  async req(method, path, { query, body } = {}) {
    let url = BASE + path;
    if (query) {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v == null) continue;
        if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
        else p.append(k, v);
      }
      url += "?" + p;
    }
    let force = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.getToken(force);
      force = false;
      await this.throttle();
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        // respuesta no JSON
      }
      if (res.ok) return data;

      const err = data?.error;
      const reason = err?.errors?.[0]?.reason || err?.status || "";
      if (res.status === 401 && attempt < 1) {
        force = true;
        continue;
      }
      const retryable =
        res.status === 429 ||
        res.status >= 500 ||
        (res.status === 403 && /rateLimit/i.test(reason));
      if (retryable && attempt < MAX_ATTEMPTS) {
        // Pausa común a todas las peticiones en curso, no solo a esta.
        const wait = Math.min(60000, 1000 * 2 ** attempt) + Math.random() * 500;
        this.nextSlot = Math.max(this.nextSlot, Date.now() + wait);
        continue;
      }
      throw new GmailError(res.status, err?.message || res.statusText, reason);
    }
  }

  profile() {
    return this.req("GET", "profile");
  }

  async listLabels() {
    return (await this.req("GET", "labels")).labels || [];
  }

  createLabel(name, color) {
    return this.req("POST", "labels", {
      body: {
        name,
        labelListVisibility: "labelShow",
        messageListVisibility: "show",
        ...(color ? { color } : {}),
      },
    });
  }

  /** Sustituye la etiqueta completa (PUT), lo que permite también quitar el color. */
  updateLabel(label) {
    return this.req("PUT", `labels/${encodeURIComponent(label.id)}`, {
      body: {
        id: label.id,
        name: label.name,
        labelListVisibility: label.labelListVisibility || "labelShow",
        messageListVisibility: label.messageListVisibility || "show",
        ...(label.color ? { color: label.color } : {}),
      },
    });
  }

  deleteLabel(id) {
    return this.req("DELETE", `labels/${encodeURIComponent(id)}`);
  }

  /** Ids de los mensajes con una etiqueta, del más reciente al más antiguo. */
  async listMessageIds(labelId, max) {
    const ids = new Set();
    let pageToken;
    let truncated = false;
    do {
      const data = await this.req("GET", "messages", {
        query: { labelIds: labelId, maxResults: 500, pageToken },
      });
      for (const m of data.messages || []) ids.add(m.id);
      pageToken = data.nextPageToken;
      if (pageToken && max > 0 && ids.size >= max) {
        truncated = true;
        break;
      }
    } while (pageToken);
    return { ids, truncated };
  }

  /** Cabecera Message-ID (sin < >) de un mensaje de Gmail. */
  async getMessageId(gid) {
    const find = (data) =>
      (data.payload?.headers || []).find((x) => x.name.toLowerCase() === "message-id");
    let h = find(
      await this.req("GET", `messages/${gid}`, {
        query: { format: "metadata", metadataHeaders: "Message-ID", fields: "payload/headers" },
      })
    );
    // Por si el filtro de cabeceras no casa con cómo la escribió el remitente.
    h ??= find(
      await this.req("GET", `messages/${gid}`, {
        query: { format: "metadata", fields: "payload/headers" },
      })
    );
    return h ? h.value.trim().replace(/^<|>$/g, "") : "";
  }

  /** Ids de las etiquetas que tiene ahora mismo un mensaje de Gmail. */
  async getLabelIds(gid) {
    const data = await this.req("GET", `messages/${gid}`, {
      query: { format: "minimal", fields: "labelIds" },
    });
    return data?.labelIds || [];
  }

  /** Ids de Gmail de los mensajes con ese Message-ID. */
  async findByMessageId(mid) {
    const data = await this.req("GET", "messages", {
      query: { q: `rfc822msgid:${mid}`, maxResults: 20 },
    });
    return (data.messages || []).map((m) => m.id);
  }

  async batchModify(ids, addLabelIds, removeLabelIds) {
    for (let i = 0; i < ids.length; i += 1000) {
      await this.req("POST", "messages/batchModify", {
        body: { ids: ids.slice(i, i + 1000), addLabelIds, removeLabelIds },
      });
    }
  }
}
