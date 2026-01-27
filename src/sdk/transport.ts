type MessageHandler = (message: ChatMessage) => void;

// Transport-level message payload used by the demo (in-memory pub/sub).
export type ChatMessage = {
  id: string;
  conversationId: string;
  sender: string;
  ts: number;
  type: "text" | "tombstone";
  payload: string; // base64 ciphertext or tombstone payload
  iv?: string; // base64
};

// A minimal in-memory pub/sub bus to simulate Waku Relay behavior.
export class InMemoryTransport {
  private static handlers: Map<string, Set<MessageHandler>> = new Map();
  private static keys: Map<string, CryptoKey> = new Map();

  // Retrieve the shared conversation key (simulates key exchange).
  static getKey(conversationId: string): CryptoKey | undefined {
    return this.keys.get(conversationId);
  }

  // Store the shared conversation key.
  static setKey(conversationId: string, key: CryptoKey): void {
    this.keys.set(conversationId, key);
  }

  // Subscribe to a conversation topic; returns an unsubscribe function.
  static subscribe(conversationId: string, handler: MessageHandler): () => void {
    if (!this.handlers.has(conversationId)) {
      this.handlers.set(conversationId, new Set());
    }
    this.handlers.get(conversationId)!.add(handler);
    return () => this.handlers.get(conversationId)!.delete(handler);
  }

  // Publish a message to all subscribers of a conversation.
  static publish(conversationId: string, message: ChatMessage): void {
    const set = this.handlers.get(conversationId);
    if (!set) return;
    for (const handler of set) handler(message);
  }
}
