# Design Doc (Task B)

## Goal
Build a minimal encrypted chat layer based on Waku concepts, including:
- 1:1 and group chat
- message revoke (tombstone)
- local delete

## Architecture (Current Scaffold)
- SDK: `InMemoryChatSDK`
- Transport: `InMemoryTransport` (in-memory pub/sub)
- Crypto: AES-GCM using WebCrypto
- Demo: Web UI (two users in one page)

## Waku Mapping (Future)
- Transport can be swapped with `@waku/sdk` (Relay or LightPush+Filter)
- pubsub topic = routing
- content topic = app-level message type
- message hash = unique id

## Revoke/Delete
- Revoke: send tombstone with targetId
- Delete: local hide
- Note: in decentralized networks, revoke is a control message; it does not erase remote history

## Security
- AES-GCM for confidentiality + integrity
- Conversation key stored per conversation

## Next Steps
- Replace transport with Waku SDK
- Add persistence / Store nodes (optional)
