import { Protocols, createDecoder, createEncoder, createLightNode, type LightNode } from "@waku/sdk";
import { decryptText, encryptText, generateKey } from "./crypto.js";

export type WakuConfig = {
  bootstrapPeers?: string[];
  clusterId?: number;
  shards?: number[];
  pubsubTopic?: string;
  numShardsInCluster?: number;
  numPeersToUse?: number;
  filterMultiaddrs?: boolean;
};

type ChatEnvelope = {
  id: string;
  conversationId: string;
  sender: string;
  ts: number;
  type: "text" | "tombstone";
  payload: string;
  iv?: string;
};

type ConversationRuntime = {
  contentTopic: string;
  pubsubTopic: string;
  encoder: ReturnType<typeof createEncoder>;
  decoder: ReturnType<typeof createDecoder>;
  subscription?: { unsubscribe: (contentTopics: string[]) => Promise<void> };
  handlers: Set<(msg: { id: string; sender: string; ts: number; text: string; revoked?: boolean }) => void>;
};

const DEFAULT_PUBSUB_TOPIC = "/waku/2/default-waku/proto";
const WAIT_PEER_TIMEOUT_MS = 5000;
const sharedKeys = new Map<string, CryptoKey>();
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function buildContentTopic(conversationId: string): string {
  return `/waku-cha-b/1/${conversationId}/json`;
}

function getSharedKey(conversationId: string): Promise<CryptoKey> {
  const existing = sharedKeys.get(conversationId);
  if (existing) return Promise.resolve(existing);
  return generateKey().then((key) => {
    sharedKeys.set(conversationId, key);
    return key;
  });
}

async function waitWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(label)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

export class WakuChatSDK {
  readonly id: string;
  private node?: LightNode;
  private conversations: Map<string, ConversationRuntime> = new Map();

  constructor(id: string) {
    this.id = id;
  }

  // Join initializes the Waku node and prepares a content topic for this conversation.
  async join(conversationId: string, config?: WakuConfig): Promise<void> {
    const conv = this.ensureConversation(conversationId, config);
    await this.ensureNode(config, conv.contentTopic);
    await getSharedKey(conversationId);
  }

  // Clean up all subscriptions and stop the Waku node.
  async leave(): Promise<void> {
    for (const conv of this.conversations.values()) {
      if (conv.subscription) {
        await conv.subscription.unsubscribe([conv.contentTopic]);
      }
    }
    this.conversations.clear();
    if (this.node) {
      await this.node.stop();
      this.node = undefined;
    }
  }

  // Send an encrypted message over Waku Light Push.
  async sendMessage(conversationId: string, text: string): Promise<string> {
    const conv = this.ensureConversation(conversationId);
    if (!this.node) throw new Error("Waku node is not ready");
    const encoderToUse = this.ensureEncoder(conv);
    const key = await getSharedKey(conversationId);
    const { iv, data } = await encryptText(key, text);
    const msg: ChatEnvelope = {
      id: crypto.randomUUID(),
      conversationId,
      sender: this.id,
      ts: Date.now(),
      type: "text",
      payload: data,
      iv,
    };
    await this.node.lightPush.send(encoderToUse, {
      payload: encoder.encode(JSON.stringify(msg)),
    });
    return msg.id;
  }

  // Publish a tombstone message so other peers can revoke the target message.
  async revokeMessage(conversationId: string, targetId: string): Promise<string> {
    const conv = this.ensureConversation(conversationId);
    if (!this.node) throw new Error("Waku node is not ready");
    const encoderToUse = this.ensureEncoder(conv);
    const msg: ChatEnvelope = {
      id: crypto.randomUUID(),
      conversationId,
      sender: this.id,
      ts: Date.now(),
      type: "tombstone",
      payload: JSON.stringify({ targetId, senderId: this.id }),
    };
    await this.node.lightPush.send(encoderToUse, {
      payload: encoder.encode(JSON.stringify(msg)),
    });
    return msg.id;
  }

  // Subscribe to new messages from Waku Filter and forward them to the UI handler.
  async subscribe(
    conversationId: string,
    handler: (msg: { id: string; sender: string; ts: number; text: string; revoked?: boolean }) => void
  ): Promise<void> {
    const conv = this.ensureConversation(conversationId);
    conv.handlers.add(handler);
    if (conv.subscription) return;
    if (!this.node) throw new Error("Waku node is not ready");

    const filterAny = (this.node as any).filter as any;
    if (typeof filterAny?.createSubscription === "function") {
      const result = await filterAny.createSubscription({
        contentTopics: [conv.contentTopic],
      });
      if (result?.error) throw new Error(result.error);
      const subscription = result?.subscription ?? result;
      conv.subscription = subscription;
      await subscription.subscribe([conv.decoder], async (wakuMsg: any) => {
        if (!wakuMsg?.payload) return;
        let envelope: ChatEnvelope | null = null;
        try {
          envelope = JSON.parse(decoder.decode(wakuMsg.payload));
        } catch {
          return;
        }
        if (!envelope || envelope.conversationId !== conversationId) return;
        if (envelope.type === "tombstone") {
          const payload = JSON.parse(envelope.payload) as { targetId: string; senderId?: string };
          this.dispatch(conv, {
            id: payload.targetId,
            sender: payload.senderId ?? envelope.sender,
            ts: envelope.ts,
            text: "<revoked>",
            revoked: true,
          });
          return;
        }
        const key = await getSharedKey(conversationId);
        const plain = envelope.iv ? await decryptText(key, envelope.iv, envelope.payload) : "";
        this.dispatch(conv, {
          id: envelope.id,
          sender: envelope.sender,
          ts: envelope.ts,
          text: plain,
        });
      });
      return;
    }

    if (typeof filterAny?.subscribe === "function") {
      const subscription = await filterAny.subscribe([conv.decoder], { contentTopics: [conv.contentTopic] });
      conv.subscription = subscription;
      return;
    }

    throw new Error("Waku filter API not available");
  }

  private dispatch(
    conv: ConversationRuntime,
    msg: { id: string; sender: string; ts: number; text: string; revoked?: boolean }
  ): void {
    for (const cb of conv.handlers) cb(msg);
  }

  private ensureConversation(conversationId: string, config?: WakuConfig): ConversationRuntime {
    const existing = this.conversations.get(conversationId);
    if (existing) return existing;
    const contentTopic = buildContentTopic(conversationId);
    const pubsubTopic = config?.pubsubTopic ?? DEFAULT_PUBSUB_TOPIC;
    const encoder = (createEncoder as any)({
      contentTopic,
      pubsubTopic,
      ephemeral: true,
    });
    if (!(encoder as any).pubsubTopic) {
      (encoder as any).pubsubTopic = pubsubTopic;
    }
    const decoder = (createDecoder as any)(contentTopic);
    const runtime: ConversationRuntime = {
      contentTopic,
      pubsubTopic,
      encoder,
      decoder,
      handlers: new Set(),
    };
    this.conversations.set(conversationId, runtime);
    return runtime;
  }

  private ensureEncoder(conv: ConversationRuntime): ReturnType<typeof createEncoder> {
    const encoderAny = conv.encoder as any;
    if (encoderAny && encoderAny.pubsubTopic) return conv.encoder;
    const fallback = (createEncoder as any)({
      contentTopic: conv.contentTopic,
      pubsubTopic: conv.pubsubTopic,
      ephemeral: true,
    });
    if (!(fallback as any).pubsubTopic) {
      (fallback as any).pubsubTopic = conv.pubsubTopic;
    }
    conv.encoder = fallback;
    return fallback;
  }

  private async ensureNode(config?: WakuConfig, contentTopic?: string): Promise<void> {
    if (this.node) return;
    const bootstrapPeers = (config?.bootstrapPeers ?? []).filter(Boolean);
    const clusterId = config?.clusterId ?? 0;
    const numShardsInCluster = config?.numShardsInCluster ?? 8;
    const numPeersToUse = config?.numPeersToUse ?? 2;
    const filterMultiaddrs = config?.filterMultiaddrs ?? false;
    let networkConfig: { clusterId: number; shards?: number[]; contentTopics?: string[]; numShardsInCluster?: number } | undefined;
    if (config?.shards && config.shards.length > 0) {
      networkConfig = { clusterId, shards: config.shards };
    } else if (contentTopic) {
      networkConfig = { clusterId, contentTopics: [contentTopic], numShardsInCluster };
    } else {
      networkConfig = { clusterId, numShardsInCluster };
    }
    this.node = await createLightNode({
      defaultBootstrap: bootstrapPeers.length === 0,
      bootstrapPeers: bootstrapPeers.length > 0 ? bootstrapPeers : undefined,
      networkConfig,
      numPeersToUse,
      libp2p: {
        filterMultiaddrs,
      },
    });
    await this.node.start();
    await waitWithTimeout(
      this.node.waitForPeers([Protocols.LightPush, Protocols.Filter]),
      WAIT_PEER_TIMEOUT_MS,
      "Waku peers not available"
    );
  }
}

