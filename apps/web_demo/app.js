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
        payload: JSON.stringify({ targetId })
      };
      InMemoryTransport.publish(conversationId, msg);
      return msg.id;
    }
    subscribe(conversationId, handler) {
      const unsub = InMemoryTransport.subscribe(conversationId, async (msg) => {
        if (msg.type === "tombstone") {
          const payload = JSON.parse(msg.payload);
          handler({ id: payload.targetId, sender: msg.sender, ts: msg.ts, text: "<revoked>", revoked: true });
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
  function render(log, msg) {
    const div = document.createElement("div");
    div.className = msg.revoked ? "msg revoke" : "msg";
    div.innerHTML = `<div>${msg.sender}: ${msg.text}</div><div class="id">${msg.id}</div>`;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }
  async function joinBoth() {
    const convId = convInput.value.trim();
    await sdkA.join(convId);
    await sdkB.join(convId);
    sdkA.subscribe(convId, (m) => render(logA, m));
    sdkB.subscribe(convId, (m) => render(logB, m));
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
  document.getElementById("revokeBtnA").addEventListener("click", async () => {
    const convId = convInput.value.trim();
    const input = document.getElementById("revokeA");
    if (!input.value) return;
    await sdkA.revokeMessage(convId, input.value.trim());
    input.value = "";
  });
  document.getElementById("revokeBtnB").addEventListener("click", async () => {
    const convId = convInput.value.trim();
    const input = document.getElementById("revokeB");
    if (!input.value) return;
    await sdkB.revokeMessage(convId, input.value.trim());
    input.value = "";
  });
})();
//# sourceMappingURL=app.js.map
