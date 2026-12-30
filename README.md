# orca-plugins

自製的 [Orca](https://github.com/stablyai/orca) plugin。

| Plugin | 用途 |
|---|---|
| [skill-usage](plugins/skill-usage/README.md) | 查看每個 session 用過哪些 skill，以及跨 session 統計 |

## 結構

`plugins/` 底下每個資料夾是一個完整獨立的 plugin，有自己的 `orca-plugin.json`。Orca 以單一資料夾載入 plugin，所以不能引用資料夾外的程式。

## 指令

需要 `orca` 在 PATH 上，沒有其他相依套件。

```sh
npm run validate   # 檢查所有 plugin 的 manifest
npm test           # 執行所有 plugin 的測試
npm run check      # 模擬繪製所有面板
```

## 新增 plugin

```sh
orca plugin create plugins/<id> --template worker-panel --name "<顯示名稱>"
orca plugin dev load plugins/<id>
```

`orca plugin create --help` 列出所有範本。會執行程式的 plugin，第一次載入時 Orca 會列出權限，並給出帶 `--approve` 的完整指令。完成後在上方表格加一列。

## 分享給別人

目前只在本機以開發資料夾載入。要讓其他電腦安裝，先把 repo 推上遠端，再於根目錄新增 `orca-catalog.json`，每個 plugin 的內容由 `orca plugin release-entry plugins/<id>` 產生。
