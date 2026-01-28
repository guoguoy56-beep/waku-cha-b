import { InMemoryChatSDK, MessageView, WakuChatSDK, type WakuConfig } from "../sdk/index.js";

type MessageState = MessageView & { deleted?: boolean };
type Store = Map<string, MessageState>;

type ChatSDK = {
  join(conversationId: string, config?: WakuConfig): Promise<void> | void;
  subscribe(conversationId: string, handler: (msg: MessageView) => void): Promise<void> | void;
  sendMessage(conversationId: string, text: string): Promise<string>;
  revokeMessage(conversationId: string, targetId: string): Promise<string>;
};

const wakuA = new WakuChatSDK("UserA");
const wakuB = new WakuChatSDK("UserB");
const wakuC = new WakuChatSDK("UserC");
const memoryA = new InMemoryChatSDK("UserA");
const memoryB = new InMemoryChatSDK("UserB");
const memoryC = new InMemoryChatSDK("UserC");

let sdkA: ChatSDK = wakuA;
let sdkB: ChatSDK = wakuB;
let sdkC: ChatSDK = wakuC;
let lastWakuError: string | undefined;

const BOOTSTRAP_KEY = "wakuBootstrapPeers";
const DEFAULT_BOOTSTRAP_PEERS = [
  "/ip4/127.0.0.1/tcp/60000/ws/p2p/16Uiu2HAmF6oAsd23RMAnZb3NJgxXrExxBTPMdEoih232iAZkviU2",
  "/ip4/127.0.0.1/tcp/60001/ws/p2p/16Uiu2HAm5aZU47YkiUoARqivbCXwuFPzFFXXiURAorySqAQbL6EQ",
];

function parsePeers(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function readBootstrapPeers(): string[] {
  const stored = localStorage.getItem(BOOTSTRAP_KEY);
  if (stored) return parsePeers(stored);
  return DEFAULT_BOOTSTRAP_PEERS;
}

function saveBootstrapPeers(peers: string[]): void {
  if (peers.length === 0) return;
  localStorage.setItem(BOOTSTRAP_KEY, peers.join("\n"));
}

function setNotice(
  notice: HTMLDivElement,
  text: string,
  tone: "error" | "info" | "success" | ""
): void {
  notice.textContent = text;
  if (tone) {
    notice.dataset.tone = tone;
  } else {
    delete notice.dataset.tone;
  }
}

function attachClearOnInput(input: HTMLInputElement, notice: HTMLDivElement): void {
  input.addEventListener("input", () => setNotice(notice, "", ""));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type WakuAttempt = { ok: boolean; error?: string };

async function tryJoinWithRetry(
  convId: string,
  includeC: boolean,
  config?: WakuConfig,
  retries = 3,
  delayMs = 1500
): Promise<WakuAttempt> {
  let lastError: string | undefined;
  for (let i = 0; i < retries; i++) {
    const result = await tryJoinWaku(convId, includeC, config);
    if (result.ok) return result;
    lastError = result.error;
    if (i < retries - 1) await sleep(delayMs);
  }
  return { ok: false, error: lastError };
}

function ensureCrypto(notices: HTMLDivElement[]): boolean {
  if (!window.isSecureContext || !crypto?.subtle) {
    for (const notice of notices) {
      setNotice(
        notice,
        "当前页面不是安全上下文，浏览器禁用 WebCrypto。请用 http://127.0.0.1:5173 打开页面。",
        "error"
      );
    }
    return false;
  }
  return true;
}

function formatWakuError(error?: string): string {
  return error ? ` (原因: ${error})` : "";
}

function render(
  log: HTMLDivElement,
  store: Store,
  msg: MessageView,
  currentUser: string,
  notice: HTMLDivElement
) {
  const existing = store.get(msg.id);
  if (msg.revoked) {
    if (existing && existing.sender !== msg.sender) {
      setNotice(notice, "Revoke denied: only the original sender can revoke.", "error");
      return;
    }
    const next = existing ?? { ...msg };
    next.revoked = true;
    next.text = ""; // hide original content
    store.set(msg.id, next);
  } else {
    store.set(msg.id, msg);
  }
  setNotice(notice, "", "");
  redraw(log, store, currentUser, notice);
}

function redraw(log: HTMLDivElement, store: Store, currentUser: string, notice: HTMLDivElement) {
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

function attachHandlers(
  log: HTMLDivElement,
  store: Store,
  sdk: () => ChatSDK,
  currentUser: string,
  convId: () => string,
  notice: HTMLDivElement
) {
  log.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;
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
        setNotice(notice, "Revoke denied: only the original sender can revoke.", "error");
        return;
      }
      const ok = confirm(`Revoke message ${id}?`);
      if (!ok) return;
      void sdk().revokeMessage(convId(), id);
    }
  });
}

async function tryJoinWaku(convId: string, includeC: boolean, config?: WakuConfig): Promise<WakuAttempt> {
  try {
    if (includeC) {
      await Promise.all([
        wakuA.join(convId, config),
        wakuB.join(convId, config),
        wakuC.join(convId, config),
      ]);
      await Promise.all([
        wakuA.subscribe(convId, () => {}),
        wakuB.subscribe(convId, () => {}),
        wakuC.subscribe(convId, () => {}),
      ]);
      return { ok: true };
    }
    await Promise.all([wakuA.join(convId, config), wakuB.join(convId, config)]);
    await Promise.all([wakuA.subscribe(convId, () => {}), wakuB.subscribe(convId, () => {})]);
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lastWakuError = message;
    console.warn("Waku join failed:", message);
    return { ok: false, error: message };
  }
}

async function setupSingle

() {
  const convInput = document.getElementById("convId") as HTMLInputElement | null;
  const joinAllBtn = document.getElementById("joinAll") as HTMLButtonElement | null;
  const goGroupBtn = document.getElementById("goGroup") as HTMLButtonElement | null;
  const logA = document.getElementById("logA") as HTMLDivElement | null;
  const logB = document.getElementById("logB") as HTMLDivElement | null;
  const noticeA = document.getElementById("noticeA") as HTMLDivElement | null;
  const noticeB = document.getElementById("noticeB") as HTMLDivElement | null;
  const sendA = document.getElementById("sendA") as HTMLButtonElement | null;
  const sendB = document.getElementById("sendB") as HTMLButtonElement | null;
  const msgA = document.getElementById("msgA") as HTMLInputElement | null;
  const msgB = document.getElementById("msgB") as HTMLInputElement | null;

  if (!convInput || !joinAllBtn || !logA || !logB || !noticeA || !noticeB || !sendA || !sendB || !msgA || !msgB) {
    return;
  }

  const convEl = convInput;
  const logElA = logA;
  const logElB = logB;
  const noticeElA = noticeA;
  const noticeElB = noticeB;
  const sendElA = sendA;
  const sendElB = sendB;
  const msgElA = msgA;
  const msgElB = msgB;

  attachClearOnInput(msgElA, noticeElA);
  attachClearOnInput(msgElB, noticeElB);

  goGroupBtn?.addEventListener("click", () => {
    window.location.href = "group.html";
  });

  async function joinBoth() {
    const convId = convEl.value.trim();
    if (!convId) {
      setNotice(noticeElA, "Please enter a conversation id.", "error");
      setNotice(noticeElB, "Please enter a conversation id.", "error");
      return;
    }

    if (!ensureCrypto([noticeElA, noticeElB])) return;

    const savedPeers = readBootstrapPeers();
    setNotice(noticeElA, "Connecting to Waku...", "info");
    setNotice(noticeElB, "Connecting to Waku...", "info");
    const wakuResult = await tryJoinWithRetry(
      convId,
      false,
      savedPeers.length ? { bootstrapPeers: savedPeers } : undefined
    );

    if (!wakuResult.ok) {
      const input = prompt(
        "Waku unavailable. Paste bootstrap peers (one per line) or leave blank to use in-memory demo.",
        savedPeers.join("\n")
      );
      const peers = input ? parsePeers(input) : [];
      if (peers.length > 0) {
        saveBootstrapPeers(peers);
        setNotice(noticeElA, "Connecting to Waku...", "info");
        setNotice(noticeElB, "Connecting to Waku...", "info");
        const retryResult = await tryJoinWithRetry(convId, false, { bootstrapPeers: peers });
        if (retryResult.ok) {
          sdkA = wakuA;
          sdkB = wakuB;
          setNotice(noticeElA, "Waku connected.", "success");
          setNotice(noticeElB, "Waku connected.", "success");
        } else {
          sdkA = memoryA;
          sdkB = memoryB;
          setNotice(noticeElA, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
          setNotice(noticeElB, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
          await Promise.all([memoryA.join(convId), memoryB.join(convId)]);
        }
      } else {
        sdkA = memoryA;
        sdkB = memoryB;
        setNotice(noticeElA, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
        setNotice(noticeElB, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
        await Promise.all([memoryA.join(convId), memoryB.join(convId)]);
      }
    } else {
      sdkA = wakuA;
      sdkB = wakuB;
      setNotice(noticeElA, "Waku connected.", "success");
      setNotice(noticeElB, "Waku connected.", "success");
    }

    const storeA: Store = new Map();
    const storeB: Store = new Map();

    attachHandlers(logElA, storeA, () => sdkA, "UserA", () => convId, noticeElA);
    attachHandlers(logElB, storeB, () => sdkB, "UserB", () => convId, noticeElB);

    await Promise.all([
      sdkA.subscribe(convId, (m) => render(logElA, storeA, m, "UserA", noticeElA)),
      sdkB.subscribe(convId, (m) => render(logElB, storeB, m, "UserB", noticeElB)),
    ]);
  }

  joinAllBtn.addEventListener("click", () => void joinBoth());

  sendElA.addEventListener("click", async () => {
    const convId = convEl.value.trim();
    if (!msgElA.value) return;
    await sdkA.sendMessage(convId, msgElA.value);
    msgElA.value = "";
  });

  sendElB.addEventListener("click", async () => {
    const convId = convEl.value.trim();
    if (!msgElB.value) return;
    await sdkB.sendMessage(convId, msgElB.value);
    msgElB.value = "";
  });
}

async function setupGroup() {
  const groupConvInput = document.getElementById("groupConvId") as HTMLInputElement | null;
  const joinGroupBtn = document.getElementById("joinGroup") as HTMLButtonElement | null;
  const backBtn = document.getElementById("backSingle") as HTMLButtonElement | null;

  const logGA = document.getElementById("logGA") as HTMLDivElement | null;
  const logGB = document.getElementById("logGB") as HTMLDivElement | null;
  const logGC = document.getElementById("logGC") as HTMLDivElement | null;
  const noticeGA = document.getElementById("noticeGA") as HTMLDivElement | null;
  const noticeGB = document.getElementById("noticeGB") as HTMLDivElement | null;
  const noticeGC = document.getElementById("noticeGC") as HTMLDivElement | null;
  const sendGA = document.getElementById("sendGA") as HTMLButtonElement | null;
  const sendGB = document.getElementById("sendGB") as HTMLButtonElement | null;
  const sendGC = document.getElementById("sendGC") as HTMLButtonElement | null;
  const msgGA = document.getElementById("msgGA") as HTMLInputElement | null;
  const msgGB = document.getElementById("msgGB") as HTMLInputElement | null;
  const msgGC = document.getElementById("msgGC") as HTMLInputElement | null;

  if (
    !groupConvInput ||
    !joinGroupBtn ||
    !backBtn ||
    !logGA ||
    !logGB ||
    !logGC ||
    !noticeGA ||
    !noticeGB ||
    !noticeGC ||
    !sendGA ||
    !sendGB ||
    !sendGC ||
    !msgGA ||
    !msgGB ||
    !msgGC
  ) {
    return;
  }

  const groupConvEl = groupConvInput;
  const logElGA = logGA;
  const logElGB = logGB;
  const logElGC = logGC;
  const noticeElGA = noticeGA;
  const noticeElGB = noticeGB;
  const noticeElGC = noticeGC;
  const sendElGA = sendGA;
  const sendElGB = sendGB;
  const sendElGC = sendGC;
  const msgElGA = msgGA;
  const msgElGB = msgGB;
  const msgElGC = msgGC;

  attachClearOnInput(msgElGA, noticeElGA);
  attachClearOnInput(msgElGB, noticeElGB);
  attachClearOnInput(msgElGC, noticeElGC);

  backBtn.addEventListener("click", () => {
    window.location.href = "index.html";
  });

  async function joinGroup() {
    const convId = groupConvEl.value.trim();
    if (!convId) {
      setNotice(noticeElGA, "Please enter a conversation id.", "error");
      setNotice(noticeElGB, "Please enter a conversation id.", "error");
      setNotice(noticeElGC, "Please enter a conversation id.", "error");
      return;
    }

    if (!ensureCrypto([noticeElGA, noticeElGB, noticeElGC])) return;

    const savedPeers = readBootstrapPeers();
    setNotice(noticeElGA, "Connecting to Waku...", "info");
    setNotice(noticeElGB, "Connecting to Waku...", "info");
    setNotice(noticeElGC, "Connecting to Waku...", "info");
    const wakuResult = await tryJoinWithRetry(
      convId,
      true,
      savedPeers.length ? { bootstrapPeers: savedPeers } : undefined
    );

    if (!wakuResult.ok) {
      const input = prompt(
        "Waku unavailable. Paste bootstrap peers (one per line) or leave blank to use in-memory demo.",
        savedPeers.join("\n")
      );
      const peers = input ? parsePeers(input) : [];
      if (peers.length > 0) {
        saveBootstrapPeers(peers);
        setNotice(noticeElGA, "Connecting to Waku...", "info");
        setNotice(noticeElGB, "Connecting to Waku...", "info");
        setNotice(noticeElGC, "Connecting to Waku...", "info");
        const retryResult = await tryJoinWithRetry(convId, true, { bootstrapPeers: peers });
        if (retryResult.ok) {
          sdkA = wakuA;
          sdkB = wakuB;
          sdkC = wakuC;
          setNotice(noticeElGA, "Waku connected.", "success");
          setNotice(noticeElGB, "Waku connected.", "success");
          setNotice(noticeElGC, "Waku connected.", "success");
        } else {
          sdkA = memoryA;
          sdkB = memoryB;
          sdkC = memoryC;
          setNotice(noticeElGA, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
          setNotice(noticeElGB, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
          setNotice(noticeElGC, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
          await Promise.all([memoryA.join(convId), memoryB.join(convId), memoryC.join(convId)]);
        }
      } else {
        sdkA = memoryA;
        sdkB = memoryB;
        sdkC = memoryC;
        setNotice(noticeElGA, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
        setNotice(noticeElGB, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
        setNotice(noticeElGC, `Waku unavailable. Fallback to in-memory demo.${formatWakuError(lastWakuError)}`, "info");
        await Promise.all([memoryA.join(convId), memoryB.join(convId), memoryC.join(convId)]);
      }
    } else {
      sdkA = wakuA;
      sdkB = wakuB;
      sdkC = wakuC;
      setNotice(noticeElGA, "Waku connected.", "success");
      setNotice(noticeElGB, "Waku connected.", "success");
      setNotice(noticeElGC, "Waku connected.", "success");
    }

    const storeA: Store = new Map();
    const storeB: Store = new Map();
    const storeC: Store = new Map();

    attachHandlers(logElGA, storeA, () => sdkA, "UserA", () => convId, noticeElGA);
    attachHandlers(logElGB, storeB, () => sdkB, "UserB", () => convId, noticeElGB);
    attachHandlers(logElGC, storeC, () => sdkC, "UserC", () => convId, noticeElGC);

    await Promise.all([
      sdkA.subscribe(convId, (m) => render(logElGA, storeA, m, "UserA", noticeElGA)),
      sdkB.subscribe(convId, (m) => render(logElGB, storeB, m, "UserB", noticeElGB)),
      sdkC.subscribe(convId, (m) => render(logElGC, storeC, m, "UserC", noticeElGC)),
    ]);
  }

  joinGroupBtn.addEventListener("click", () => void joinGroup());

  sendElGA.addEventListener("click", async () => {
    const convId = groupConvEl.value.trim();
    if (!msgElGA.value) return;
    await sdkA.sendMessage(convId, msgElGA.value);
    msgElGA.value = "";
  });

  sendElGB.addEventListener("click", async () => {
    const convId = groupConvEl.value.trim();
    if (!msgElGB.value) return;
    await sdkB.sendMessage(convId, msgElGB.value);
    msgElGB.value = "";
  });

  sendElGC.addEventListener("click", async () => {
    const convId = groupConvEl.value.trim();
    if (!msgElGC.value) return;
    await sdkC.sendMessage(convId, msgElGC.value);
    msgElGC.value = "";
  });
}

void setupSingle();
void setupGroup();









