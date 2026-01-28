"use strict";
(() => {
  // src/sdk/transport.ts
  var InMemoryTransport = class {
    static {
      this.handlers = /* @__PURE__ */ new Map();
    }
    static {
      this.keys = /* @__PURE__ */ new Map();
    }
    // Retrieve the shared conversation key (simulates key exchange).
    static getKey(conversationId) {
      return this.keys.get(conversationId);
    }
    // Store the shared conversation key.
    static setKey(conversationId, key) {
      this.keys.set(conversationId, key);
    }
    // Subscribe to a conversation topic; returns an unsubscribe function.
    static subscribe(conversationId, handler) {
      if (!this.handlers.has(conversationId)) {
        this.handlers.set(conversationId, /* @__PURE__ */ new Set());
      }
      this.handlers.get(conversationId).add(handler);
      return () => this.handlers.get(conversationId).delete(handler);
    }
    // Publish a message to all subscribers of a conversation.
    static publish(conversationId, message) {
      const set = this.handlers.get(conversationId);
      if (!set) return;
      for (const handler of set) handler(message);
    }
  };

  // src/sdk/crypto.ts
  async function generateKey() {
    return crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, true, ["encrypt", "decrypt"]);
  }
  async function encryptText(key, text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(text);
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
    return { iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
  }
  async function decryptText(key, ivB64, dataB64) {
    const iv = fromBase64(ivB64);
    const data = fromBase64(dataB64);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    return new TextDecoder().decode(plain);
  }
  function toBase64(bytes) {
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary);
  }
  function fromBase64(b64) {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  // src/sdk/index.ts
  var InMemoryChatSDK = class {
    constructor(id) {
      this.subscriptions = [];
      this.id = id;
    }
    async join(conversationId) {
      let key = InMemoryTransport.getKey(conversationId);
      if (!key) {
        key = await generateKey();
        InMemoryTransport.setKey(conversationId, key);
      }
    }
    leave() {
      for (const unsub of this.subscriptions) unsub();
      this.subscriptions = [];
    }
    async sendMessage(conversationId, text) {
      const key = InMemoryTransport.getKey(conversationId);
      if (!key) throw new Error("No conversation key");
      const { iv, data } = await encryptText(key, text);
      const msg = {
        id: crypto.randomUUID(),
        conversationId,
        sender: this.id,
        ts: Date.now(),
        type: "text",
        payload: data,
        iv
      };
      InMemoryTransport.publish(conversationId, msg);
      return msg.id;
    }
    async revokeMessage(conversationId, targetId) {
      const msg = {
        id: crypto.randomUUID(),
        conversationId,
        sender: this.id,
        ts: Date.now(),
        type: "tombstone",
        payload: JSON.stringify({ targetId, senderId: this.id })
      };
      InMemoryTransport.publish(conversationId, msg);
      return msg.id;
    }
    subscribe(conversationId, handler) {
      const unsub = InMemoryTransport.subscribe(conversationId, async (msg) => {
        if (msg.type === "tombstone") {
          const payload = JSON.parse(msg.payload);
          handler({
            id: payload.targetId,
            sender: payload.senderId ?? msg.sender,
            ts: msg.ts,
            text: "<revoked>",
            revoked: true
          });
          return;
        }
        const key = InMemoryTransport.getKey(conversationId);
        if (!key || !msg.iv) return;
        const text = await decryptText(key, msg.iv, msg.payload);
        handler({ id: msg.id, sender: msg.sender, ts: msg.ts, text });
      });
      this.subscriptions.push(unsub);
    }
  };

  // src/demo/web.ts
  var convInput = document.getElementById("convId");
  var joinAllBtn = document.getElementById("joinAll");
  var sdkA = new InMemoryChatSDK("UserA");
  var sdkB = new InMemoryChatSDK("UserB");
  var logA = document.getElementById("logA");
  var logB = document.getElementById("logB");
  var noticeA = document.getElementById("noticeA");
  var noticeB = document.getElementById("noticeB");
  function render(log, store, msg, currentUser, notice) {
    const existing = store.get(msg.id);
    if (msg.revoked) {
      if (existing && existing.sender !== msg.sender) {
        notice.textContent = "Revoke denied: only the original sender can revoke.";
        return;
      }
      const next = existing ?? { ...msg };
      next.revoked = true;
      next.text = "";
      store.set(msg.id, next);
    } else {
      store.set(msg.id, msg);
    }
    notice.textContent = "";
    redraw(log, store, currentUser, notice);
  }
  function redraw(log, store, currentUser, notice) {
    log.innerHTML = "";
    for (const msg of store.values()) {
      if (msg.deleted) continue;
      const div = document.createElement("div");
      div.className = msg.revoked ? "msg revoke" : "msg";
      const canRevoke = msg.sender === currentUser && !msg.revoked;
      div.innerHTML = `
      <div class="text">${msg.sender}: ${msg.text}</div>
      <div class="revoked-tag">[revoked]</div>
      <div class="id">${msg.id}</div>
      <div class="actions">
        <button data-id="${msg.id}" data-action="delete" style="text-decoration:none;">Delete</button>
        <button data-id="${msg.id}" data-action="revoke" ${canRevoke ? "" : "disabled"} style="text-decoration:none;">Revoke</button>
      </div>
    `;
      log.appendChild(div);
    }
    log.scrollTop = log.scrollHeight;
  }
  function attachHandlers(log, store, sdk, currentUser, convId, notice) {
    log.addEventListener("click", (ev) => {
      const target = ev.target;
      if (target.tagName !== "BUTTON") return;
      const id = target.getAttribute("data-id");
      const action = target.getAttribute("data-action");
      if (!id || !action) return;
      const msg = store.get(id);
      if (!msg) return;
      if (action === "delete") {
        msg.deleted = true;
        redraw(log, store, currentUser, notice);
        return;
      }
      if (action === "revoke") {
        if (msg.sender !== currentUser) {
          notice.textContent = "Revoke denied: only the original sender can revoke.";
          return;
        }
        const ok = confirm(`Revoke message ${id}?`);
        if (!ok) return;
        void sdk.revokeMessage(convId(), id);
      }
    });
  }
  async function joinBoth() {
    const convId = convInput.value.trim();
    await sdkA.join(convId);
    await sdkB.join(convId);
    const storeA = /* @__PURE__ */ new Map();
    const storeB = /* @__PURE__ */ new Map();
    attachHandlers(logA, storeA, sdkA, "UserA", () => convId, noticeA);
    attachHandlers(logB, storeB, sdkB, "UserB", () => convId, noticeB);
    sdkA.subscribe(convId, (m) => render(logA, storeA, m, "UserA", noticeA));
    sdkB.subscribe(convId, (m) => render(logB, storeB, m, "UserB", noticeB));
  }
  joinAllBtn.addEventListener("click", () => void joinBoth());
  document.getElementById("sendA").addEventListener("click", async () => {
    const convId = convInput.value.trim();
    const msgInput = document.getElementById("msgA");
    if (!msgInput.value) return;
    await sdkA.sendMessage(convId, msgInput.value);
    msgInput.value = "";
  });
  document.getElementById("sendB").addEventListener("click", async () => {
    const convId = convInput.value.trim();
    const msgInput = document.getElementById("msgB");
    if (!msgInput.value) return;
    await sdkB.sendMessage(convId, msgInput.value);
    msgInput.value = "";
  });
})();
//# sourceMappingURL=app.js.map
