import { ChatMessage, InMemoryTransport } from "./transport.js";
import { decryptText, encryptText, generateKey } from "./crypto.js";
export { WakuChatSDK, type WakuConfig } from "./waku.js";

export type MessageView = {
  id: string;
  sender: string;
  ts: number;
  text: string;
  revoked?: boolean;
};

export class InMemoryChatSDK {
  readonly id: string;
  private subscriptions: Array<() => void> = [];

  constructor(id: string) {
    this.id = id;
  }

  async join(conversationId: string): Promise<void> {
    let key = InMemoryTransport.getKey(conversationId);
    if (!key) {
      key = await generateKey();
      InMemoryTransport.setKey(conversationId, key);
    }
  }

  leave(): void {
    for (const unsub of this.subscriptions) unsub();
    this.subscriptions = [];
  }

  async sendMessage(conversationId: string, text: string): Promise<string> {
    const key = InMemoryTransport.getKey(conversationId);
    if (!key) throw new Error("No conversation key");
    const { iv, data } = await encryptText(key, text);
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      conversationId,
      sender: this.id,
      ts: Date.now(),
      type: "text",
      payload: data,
      iv,
    };
    InMemoryTransport.publish(conversationId, msg);
    return msg.id;
  }

  async revokeMessage(conversationId: string, targetId: string): Promise<string> {
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      conversationId,
      sender: this.id,
      ts: Date.now(),
      type: "tombstone",
      payload: JSON.stringify({ targetId, senderId: this.id }),
    };
    InMemoryTransport.publish(conversationId, msg);
    return msg.id;
  }

  subscribe(conversationId: string, handler: (msg: MessageView) => void): void {
    const unsub = InMemoryTransport.subscribe(conversationId, async (msg) => {
      if (msg.type === "tombstone") {
        const payload = JSON.parse(msg.payload);
        handler({
          id: payload.targetId,
          sender: payload.senderId ?? msg.sender,
          ts: msg.ts,
          text: "<revoked>",
          revoked: true,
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
}
