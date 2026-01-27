import { InMemoryChatSDK, MessageView } from "../sdk/index.js";

const convInput = document.getElementById("convId") as HTMLInputElement;
const joinAllBtn = document.getElementById("joinAll") as HTMLButtonElement;

const sdkA = new InMemoryChatSDK("UserA");
const sdkB = new InMemoryChatSDK("UserB");

const logA = document.getElementById("logA") as HTMLDivElement;
const logB = document.getElementById("logB") as HTMLDivElement;

function render(log: HTMLDivElement, msg: MessageView) {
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

(document.getElementById("revokeBtnA") as HTMLButtonElement).addEventListener("click", async () => {
  const convId = convInput.value.trim();
  const input = document.getElementById("revokeA") as HTMLInputElement;
  if (!input.value) return;
  await sdkA.revokeMessage(convId, input.value.trim());
  input.value = "";
});

(document.getElementById("revokeBtnB") as HTMLButtonElement).addEventListener("click", async () => {
  const convId = convInput.value.trim();
  const input = document.getElementById("revokeB") as HTMLInputElement;
  if (!input.value) return;
  await sdkB.revokeMessage(convId, input.value.trim());
  input.value = "";
});
