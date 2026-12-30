# Skill 使用紀錄

Orca 右側面板，顯示 Claude Code、Codex、agy 的 session 用過哪些 skill。

- **Session:** 目前工作區的 agent，以及過去用過 skill 的 session。可搜尋 skill、標題、專案 (空白分隔代表都要符合)，依 agent 或觸發方式篩選，依最近使用、skill 數或標題排序
- **統計:** 每個 skill 的次數、對話數、最後使用時間。可搜尋、依 agent 篩選，用選單或欄位標題排序；按兩下某個 skill 會列出用過它的 session

資料來自各 agent 留在本機的紀錄檔，所以安裝前的 session 也查得到。只讀取、不修改紀錄檔，也不連網。快取只存 skill 名稱、時間、session 標題與專案路徑，不存對話內容。

## 觸發方式

| 標示 | 意思 |
|---|---|
| 手動 | 你用 `/skill` 之類的方式指定 |
| agent | Claude 自己呼叫 Skill 工具 |
| 推測 | Codex 或 agy 讀取了某個 `SKILL.md`。這兩者沒有明確紀錄，所以可能漏算，也可能把單純查看檔案算進去 |

Codex 與 agy 在同一回合重複讀取同一個 skill 只算一次；該回合已手動指定的也不再算推測。

## 紀錄檔位置

| Agent | 位置 |
|---|---|
| Claude Code | `~/.claude/projects` |
| Codex | `~/.codex/sessions`、`~/.codex/archived_sessions` (含 `.zst`) |
| agy | `~/.gemini/antigravity-cli/brain`、`%APPDATA%/orca/agy-sessions/*/brain` |

不含 WSL、SSH 主機與雲端 session。

## 開發

| 檔案 | 職責 |
|---|---|
| `src/sources/` | 每個 agent 一個檔案: 紀錄檔在哪、如何解析 |
| `src/scan.ts` | 只讀有變動的檔案與新增的部分 |
| `src/cache.ts` | 掃描結果存進 plugin storage。**改了解析規則要把 `VERSION` 加一** |
| `src/summarize.ts` | 彙整成 session 與統計 |
| `src/query.ts` | 面板的搜尋、篩選、排序 |
| `src/worker.ts`、`src/panel.tsx` | worker 與面板，契約在 `src/protocol.ts` |

存檔後 Orca 會自動重新載入，不需要建置。
