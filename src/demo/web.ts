import { InMemoryChatSDK, MessageView } from "../sdk/index.js";

const convInput = document.getElementById("convId") as HTMLInputElement;
const joinAllBtn = document.getElementById("joinAll") as HTMLButtonElement;

const sdkA = new InMemoryChatSDK("UserA");
const sdkB = new InMemoryChatSDK("UserB");

const logA = document.getElementById("logA") as HTMLDivElement;
const logB = document.getElementById("logB") as HTMLDivElement;
const noticeA = document.getElementById("noticeA") as HTMLDivElement;
const noticeB = document.getElementById("noticeB") as HTMLDivElement;

type MessageState = MessageView & { deleted?: boolean };
type Store = Map<string, MessageState>;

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
      notice.textContent = "Revoke denied: only the original sender can revoke.";
      return;
    }
    const next = existing ?? { ...msg };
    next.revoked = true;
    next.text = ""; // hide original content
    store.set(msg.id, next);
  } else {
    store.set(msg.id, msg);
  }
  notice.textContent = "";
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
  sdk: InMemoryChatSDK,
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

  const storeA: Store = new Map();
  const storeB: Store = new Map();

  attachHandlers(logA, storeA, sdkA, "UserA", () => convId, noticeA);
  attachHandlers(logB, storeB, sdkB, "UserB", () => convId, noticeB);

  sdkA.subscribe(convId, (m) => render(logA, storeA, m, "UserA", noticeA));
  sdkB.subscribe(convId, (m) => render(logB, storeB, m, "UserB", noticeB));
}

joinAllBtn.addEventListener("click", () => void joinBoth());

(document.getElementById("sendA") as HTMLButtonElement).addEventListener("click", async () => {
  const convId = convInput.value.trim();
  const msgInput = document.getElementById("msgA") as HTMLInputElement;
  if (!msgInput.value) return;
  await sdkA.sendMessage(convId, msgInput.value);
  msgInput.value = "";
});

(document.getElementById("sendB") as HTMLButtonElement).addEventListener("click", async () => {
  const convId = convInput.value.trim();
  const msgInput = document.getElementById("msgB") as HTMLInputElement;
  if (!msgInput.value) return;
  await sdkB.sendMessage(convId, msgInput.value);
  msgInput.value = "";
});