# 设计文档（课题 B）

## 1. 目标
实现一个最小可用的加密聊天 Demo：
- 支持 1:1 与群聊（同一 conversationId 即同一会话）
- 支持撤回（tombstone）与本地删除
- Web Demo 可直接演示发送、撤回、删除流程

## 2. 总体架构
- 前端：纯 Web 页面（TypeScript + esbuild）
- SDK：WakuChatSDK，封装 Waku Light Node 的收发与订阅
- 加密：AES-GCM（WebCrypto）

## 3. Waku 接入方式
- 使用 Waku SDK 的 Light Node
- 发送：Light Push
- 接收：Filter 订阅
- 默认 pubsub topic：`/waku/2/default-waku/proto`
- content topic：`/waku-cha-b/1/<conversationId>/json`

> 说明：如使用本地 nwaku，请将输出的 WS multiaddr 填入 Bootstrap Peers。

## 4. 数据结构
### 4.1 Waku 负载结构（JSON）
```json
{
  "id": "<uuid>",
  "conversationId": "demo-room",
  "sender": "UserA",
  "ts": 1730000000000,
  "type": "text | tombstone",
  "payload": "...",
  "iv": "..."
}
```
- `type=text`：`payload` 为 AES-GCM 密文，`iv` 为随机向量
- `type=tombstone`：`payload` 为 `{ targetId, senderId }`

## 5. 核心流程
### 5.1 join
- 初始化 Light Node
- 等待 LightPush / Filter 可用
- 根据 conversationId 生成 content topic

### 5.2 send
- AES-GCM 加密文本
- 构造 JSON 包并通过 Light Push 发送

### 5.3 subscribe
- 创建 Filter subscription
- 解码 JSON 包并回调 UI

### 5.4 revoke
- 发送 tombstone 消息
- 仅允许原发送者撤回

### 5.5 delete
- 仅本地隐藏消息

## 6. UI 交互
- 两个用户（User A / User B）同屏
- 消息旁提供 Delete / Revoke 按钮
- Revoke 需要确认，并校验发送者

## 7. 风险与后续
- 当前未实现历史消息拉取（Store）
- 未实现 ACK / 去重 / 可靠投递
- 后续可加入：Store 历史、群管理撤回权限、消息状态同步
