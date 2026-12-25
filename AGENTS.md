# Hong Kong Mahjong (`hongkong-mahjong`) 專案規範

本專案為**麻將類遊戲家族第四款**（香港／廣東 13 張麻將），對齊首款母版 `taiwan-mahjong`，遵循：
- [webapp-kit 共用規範](../webapp-kit/AGENTS.md)
- [麻將類遊戲共通規範](../webapp-kit/docs/MAHJONG-GAME-SPEC.md)
- [麻將類共享知識庫](../webapp-kit/docs/KNOWLEDGE-MAHJONG.md)

## 專案定位與專屬設定
- 專案路徑：`C:\projects\webApp\hongkong-mahjong`（獨立 Git 儲存庫，預設分支 `main`）
- 公開網址：`https://peterkuo.github.io/hongkong-mahjong/`
- 定位：純休閒免費娛樂（零真錢、零儲值、零賭博導流），純虛擬 2^番 籌碼計分。
- 視覺與裝置：桌機 `1280×800` 單頁雙欄；手機 `390×844` 滿版牌桌搭底部 4 輕分頁（`牌桌 / 記牌 / 紀錄 / 評估`），13～14 張手牌自動雙排（7+7）寬敞好點、兩段式點選防誤觸（高亮四家牌河同牌），0px 水平溢出；100% 純內嵌 SVG 麻將牌面（附角落數字／英文索引開關），零外部圖片／CDN。
- 專屬核心特色：
  - `hkmj-core.js`：完整香港／廣東 13 張麻將規則引擎（144 有花／136 無花、起糊 0／1／3 番、封頂 8／10／13 番、全銃制／半銃制、花牌計起糊開關、包自摸十二落抬／大三元／大四喜／清一色、截胡／一炮多響、流局連莊、完整番型互斥表、8 題做牌／何切／十三么／防守題庫、`HONGKONG-MAHJONG-RECORD v1`）
  - `hkmj-ai.js`：嚴格視野隔離、13 張 Pareto 向聽＋十三么向聽、進張數、預計番數估算、起糊番數感知、2-ply 聽牌寬度搜尋、現物／筋牌／壁牌＋清混一色／雙龍包牌警報、L1–L6 AI
- 專案例外：`offline.html` 保留 R042 `moreAppsLink`（`https://peterkuo.github.io/webApps/`）與意見許願箱連結（`https://peterkuo.github.io/webApps/feedback/?app=hongkong-mahjong...`），僅於使用者主動點擊另開分頁時連線；`p2p-net.js` 僅於連網版載入。

## 常用指令
```powershell
# 建置離線單檔與預覽
node tools/prepare-preview.mjs
node tools/preview.mjs

# 靜態檢查與全部 6 道品質驗收
node ..\webapp-kit\tools\stability-lint.mjs hongkong-mahjong
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 32
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs

# 發布（確認授權後）
node ../webapp-kit/tools/publish-app.mjs hongkong-mahjong --publish
```
