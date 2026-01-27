# Waku Chat B (Repo Scaffold)

This repo is a **scaffold** for Task B: a minimal encrypted chat layer based on Waku.
It contains a simple in-memory transport demo (Web UI) so you can run and iterate locally.

## Structure
- `apps/web_demo/` Web demo (single page)
- `src/sdk/` Chat SDK (in-memory transport + crypto)
- `docs/` Design doc and evaluation template
- `scripts/` Helper scripts

## Quick Start (Windows PowerShell)
```powershell
cd waku-cha-b
npm install
npm run dev
```

Then open the local URL shown in the terminal.

## Notes
- This scaffold uses **in-memory transport** to simulate Waku flows.
- You can later replace the transport with `@waku/sdk` and `@waku/run`.
