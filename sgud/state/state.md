# 狀態(現況)

本檔記當前各功能之最新狀態(做到哪裡、對應規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證),只記現況,不寫過程(過程見經驗檔).

## 基本

- 套件版本 1.0.82(package.json);wsemi `^1.9.104`(已為最新);本倉庫內無自有套件依賴本套件.
- 程式:`src/WMeshGms.mjs`(單檔);公開函數 `readGms(fpXyz, fpTop, fpBot, fpMat)`、`writeGms(mnes, fpOut, opt)`,簽章與 1.0.82 相同.
- 未發布之修改(未升版、未提交、未發布):第一輪(2026-12-06)H5(讀入拒絕無效值)與附帶發現(寫出之 Infinity 座標、孔號破壞 CSV、訊息回顯值);第二輪(2026-12-06~07,主控裁示六項)矛盾與失控輸入拒絕、`opt.funProcLayers` 嚴格、原子寫入、範例路徑中性化,見 README〈Breaking changes〉16 項與規則帳本 R-MG-09、R-MG-11、R-MG-12.

## 功能現況

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| readGms:讀 xyz、top、bot、mat 並產 nodes、eles | 完成;無效值、缺欄、缺列、無資料列(空檔)、矛盾(重複 id 與 (i,j,k)、top/bot 與 mat 位置不一致、top 與 bot 之 Active 不一致)、離群索引(格數逾 2^24)、無效路徑皆 reject(不帶值與路徑) | R-MG-01~04、11 | `test/unit-read.test.mjs` |
| writeGms:寫 GMS 鑽孔之 CSV 列 | 完成;數值、孔號、mat/type、funProcLayers 回傳值、fpOut 皆檢查,先檢後寫;`opt.funProcLayers` 給了而非函數即拒;整檔取代(原子寫入),失敗時既有檔不變;已配合 wsemi 1.9.128(晚於 1.0.97:連結之拒絕訊息不變,Windows 不接受之檔名拒絕),須與該版 wsemi 同一次升級 | R-MG-05~09、12 | `test/unit-write.test.mjs` |
| 合法輸入之結果不變 | 特性測試(真實樣本切片與真實孔位數據,golden 由 1.0.82 產出);孔底列沿用最末層(主控裁示維持) | R-MG-10 | 兩檔之 characterization 組 |

## 驗證(最近一次:2026-12-07)

- `npm test`(同 `mocha --parallel "test/*.test.mjs" --timeout 180000`):98 案全綠(`unit-read` 50、`unit-write` 48,pending 0);專案根連跑多次無偶發;另於 `npm pack` 解開之目錄(自建 node_modules 複本、無目錄連結、帶解析守門並以探針證明守門生效、以該目錄為工作目錄)連跑 3 次同為 98 案全綠.本輪修前(上一輪成果)以鏡像根跑同批測試:82 綠、16 紅(②③⑤之新增或改寫案).
- golden:以 1.0.82 之 src 與現行 src 各重產 `read.expected.json`、`write.expected.json`,皆與夾具逐位相同(合法輸入之結果不變).
- 真實樣本全量對拍(`test/tools/hashRealRead.mjs`,3,943,100 列 × 3 檔):節點 4,021,962、元素 667,786,逐筆 SHA-256 與 1.0.82 相同;現行讀入約 119 秒、峰值 RSS 約 4.9GB(1.0.82 約 239 秒、7.5GB).只讀掃描三檔:重複 id、重複 (i,j,k)、位置不一致、Active 不一致皆 0.
- eslint(專案設定)對 src、test、`test/tools/`、`g.*.mjs` 0 錯誤.
- 變異檢查(主控之 mutcheck,基準 HEAD,對 src 全部改動行,最終碼與最終測試):killed 262/266、存活 4、逾時 0、無效 0;存活 4 列皆為 xyz 之 `z`(bottomleft_z)與 `sz`(size_z)欄之索引變異,判為等價(該二欄無讀取者,見規則帳本 §4).

## 已知缺口與待辦

- 見規則帳本 §4(標題列不檢、格網缺格、size 不檢、整檔載入記憶體、`MAX_CELLS` 之取值).
- 待裁示(尚未裁示,現行為本輪之處置,可否決):①稠密格網上限 `MAX_CELLS = 2^24`(約為真實樣本 3,943,100 格之 4.3 倍;主控裁示只說離群索引拒絕,未給數值);②top/bot 內 mat 沒有之 id(多出之列)維持不採用亦不報錯(1.0.82 同;建議維持).
- 已裁示(主控 2026-12-06):top/bot 缺 mat 之 id 之列拒絕;`opt.funProcLayers` 給了而非函數拒絕;矛盾與失控輸入拒絕(只報行號與欄名);孔底列沿用最末層維持(只記載);`writeGms` 原子寫入;範例路徑去識別.
- 觀察而未改:標題列不驗;`_mesh/` 內樣本檔名含使用端名稱(`_mesh/` 不入版控、不隨包;2026-12-07 使用者裁示保留原檔名,不改名、不換資料).
- 發布與升版由使用者執行(`./dist`、`docs/` 於發布時產製;`docs/*.html` 內之範例路徑本輪已先行以最小替換中性化).
