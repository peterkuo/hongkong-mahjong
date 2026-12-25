# Hong Kong Mahjong (`hongkong-mahjong`) 專案知識庫

> 最後更新：2026-12-25｜所屬家族：麻將類遊戲第四款（對齊母版 `taiwan-mahjong`）｜跨同類經驗另見 `../webapp-kit/docs/KNOWLEDGE-MAHJONG.md`。

## 🎯 第一層：願景、憲法與真人原話（神聖不可動）

- **專案願景**：打造道地、高可讀、零伺服器、零外連 CDN、純休閒零賭博的免費香港／廣東 13 張麻將 Web App，完整覆蓋起糊／封頂番數、全銃／半銃、包自摸、十三么／九子連環例牌與 257-bit SRA 加密牌牆。
- **憲法依據**：完整條文見 `../webapp-kit/docs/MAHJONG-GAME-SPEC.md`（10 大強制項目＋6 道品質驗收）。
- **關鍵授權原話**：2026-12-25 使用者全權授權自主開工、通過 6 道品質驗收、完成本地 `git commit`，並嘗試 `gh` 建庫推送與啟用 GitHub Pages（若遇速率冷卻則保留本地 commit 並於 `docs/HANDOFF.md` 留一鍵補推指令）。

## 💡 第二層：給人看的技術真相與決策依據

- **2^番 全銃／半銃整數零誤差計分**：設 `basePts` 恆為 4 的倍數（4 / 8 / 16 / 32，預設 `8`），`tableScore = basePts * 2^cappedFan`；全銃制放銃者付 `tableScore`，半銃制放銃者付 `tableScore/2`、其餘兩家各付 `tableScore/4`，自摸每家付 `tableScore/2`（包自摸則由包牌者獨付 `3 * tableScore/2`），保證 100% 整數且絕對零和。
- **起糊番數與 AI 校準洞見**：在香港 `3 番起糊` 且 `2^fan` 計分下，過度加重做牌權重（如無腦追混一色）或過度早棄和，會讓 AI 慢到輸給純牌效 `L3`；實測採用「速度優先＋`L6` 2-ply 聽牌寬度搜尋＋溫和番數引導＋針對 3 副副露大牌警報才棄和」，即可在 128 局 Duplicate 校準下取得 `L6 vs 3×L3: +17.5 pts/hand`（靠低放銃與高番效率反超純狂吃 `L3`！）。
- **德文顯示名稱與目錄驗證**：`tools/directory-names.json` 會阻擋與專案 ID `hongkong-mahjong` 正規化後完全相等的字串，故德文統一使用 `Hongkong-Mahjong (13 Steine)`。

## ⭐ 第三層：核心決策與踩坑解法

1. **清么九／字一色／大四喜門清 `+1` 互斥修正**：原寫法 `if (isMenqing && !isKankanhu && !isNineGates)` 在清么九門清時誤排除了 `menqing`（`10` 而非 `11`）；改為追蹤 `kankanhuCounted` 布林旗標，僅在實際計入坎坎糊或九子連環時才免計門清（被 Gate 1 差分測試攔截修正）。
2. **純一色＋平糊＝8 番**：4 副全順子清一色依香港規則正確疊加 `qingyise (7) + pinghu (1) = 8` 番。
3. **Node `vm` 跨 realm 陣列斷言**：`test-mutation.mjs` 對 `vm.runInNewContext` 回傳的陣列須包 `Array.from(...)` 再呼叫 `assert.deepEqual`，避免 prototype mismatch 假警報。
4. **手機 13～14 張雙排 7+7 手牌**：`390×844` 下 14 張分兩排各 7 張，每張寬 `44px` 綽綽有餘且 0px 水平溢出。

## 📥 第四層：近期收件區（待壓縮）

- 2026-12-25：完成 v001 完整實作與 6 道品質驗收，並將 `createRepository` 速率冷卻狀態記錄於 `docs/HANDOFF.md`。
