# Waku Chat B（B 课题）

本仓库实现一个最小可用的加密聊天 Demo，使用 **Waku SDK**（Light Push + Filter）进行消息收发，前端为 Web 页面。

## 目录结构
- `apps/web_demo/`：Web Demo（单页）
- `src/sdk/`：Waku SDK 封装 + 加密逻辑
- `docs/`：设计说明、评估报告、操作步骤
- `scripts/`：辅助脚本

## 快速开始（Windows PowerShell）
```powershell
cd waku-cha-b
npm install
npm run dev
```

浏览器打开终端提示的地址（一般是 http://127.0.0.1:5173）。

## 本地 Waku 节点（可选）
若要使用本地 nwaku 节点：
```powershell
npm run waku:start
```
启动后将输出 **WS multiaddr**，把它填入页面的 **Bootstrap Peers**。如需停止：
```powershell
npm run waku:stop
```

## 使用说明
1) 选择或输入 `Conversation ID`
2) 如使用本地 nwaku，将 **Bootstrap Peers** 填入 WS multiaddr（每行一个）
3) 可选：填写 `Cluster ID` 与 `Shards`（逗号分隔）
4) 点击 **Join Both**
5) User A / B 发送消息并进行撤回或本地删除

## 说明
- 消息使用 AES-GCM 加密。
- “撤回”通过 tombstone 消息同步；“删除”仅对本地生效。
