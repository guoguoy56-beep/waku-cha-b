# 评估报告（课题 B）

## 1. 环境
- 平台：Windows + Node.js
- 依赖：@waku/sdk
- 启动方式：`npm run dev`
- 可选：`npm run waku:start`（本地 nwaku）

## 2. 演示流程
1) 打开页面，填写 conversationId（默认 demo-room）
2) 如使用本地 nwaku，填入 Bootstrap Peers（WS multiaddr）
3) 可选填写 Cluster ID 与 Shards
4) 点击 Join Both
5) User A 发送消息 -> User B 收到
6) User B 发送消息 -> User A 收到
7) User A 撤回自己的消息 -> 两端显示 [revoked]
8) 任意一端点击 Delete -> 仅本端隐藏

## 3. 结果
- 单聊/群聊：同一 conversationId 多端可收发
- 撤回：仅原发送者可撤回
- 本地删除：仅影响当前页面

## 4. 已知限制
- 未实现 Store 历史消息拉取
- 未实现 ACK / 去重 / 可靠投递
- 需要可用的 Waku 节点（默认 bootstrap 或本地 nwaku）
