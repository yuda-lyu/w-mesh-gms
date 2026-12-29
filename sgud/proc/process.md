# 處理要點

本檔記業務端之特化要求與其處理流程;要求「每次改某項前先重跑某檢查」者,寫明專案內工具之執行指令.

## 1. 改讀寫行為前:先跑特性測試

改 `src/WMeshGms.mjs` 之讀入或寫出邏輯前後,先跑 `npm test`:`unit-read`、`unit-write` 之 characterization 組釘住 1.0.82 對真實樣本切片與真實孔位數據之輸出(golden 在 `test/fixtures/gms/*.expected.json`).合法輸入之輸出若非刻意改變,不得重產 golden;刻意改變輸出格式者先取得使用者裁示,於 README〈Breaking changes〉列明.

## 2. 重產夾具(需 `_mesh/` 真實樣本)

`_mesh/` 不入版控、不隨包(樣本 130~160MB/檔).夾具為自其切出之區塊:

```
node test/tools/extractSample.mjs --dir ./_mesh --prefix <樣本檔名前綴> --out ./test/fixtures/gms --k 1-3 --i 219-224 --j 13-24
```

輸出之各列為原檔位元組(含 CRLF);夾具夾以 `.gitattributes` 之 `test/fixtures/** -text` 防止版控換行轉換.重產夾具後須重新確認 characterization 組仍為合法輸入(夾具內容改變時 golden 須隨之由修前版對新夾具重產).

## 3. 驗證 golden 之來源

```
node test/tools/genGolden.mjs --src <修前版 WMeshGms.mjs> --out ./tmp/golden-check
```

再將 `./tmp/golden-check/*.expected.json` 與 `test/fixtures/gms/*.expected.json` 逐位比對(2026-12-06 實測:以 1.0.82 之 src 重產,兩檔位元組完全相同;以現行 src 重產亦相同).

## 4. 以真實樣本核實格式假設

要判斷「GMS 是否允許某種缺值寫法」之類之格式問題,以 `_mesh/` 樣本逐列分類欄位值,不憑推論(2026-12-06 之 U2 即如此:3,943,100 列各欄 100% 有效數字,非作用格以 Active=0 表示).

## 5. 改讀入之檢查、格網或合併邏輯後:真實樣本全量對拍

切片夾具只有 216 列,擋不住「對真實樣本之整體行為變了」(如新增之矛盾檢查誤擋合法資料、稠密格網上限過小).改讀入之檢查、格網展開或節點與元素之合併邏輯後,於開發端(需 `_mesh/`)以 `test/tools/hashRealRead.mjs` 對修前版與現行版各全量讀入一次(約 2~4 分鐘、4~8GB,須背景執行並明給 `timeout`),比對輸出之 `nNodes`、`nEles`、`nodesSha256`、`elesSha256`:

```
node --max-old-space-size=10240 test/tools/hashRealRead.mjs --src <WMeshGms.mjs> --dir ./_mesh --prefix <樣本檔名前綴> --out ./tmp/<案名>/full.json
```

另以只讀串流掃描三檔核對新增之檢查對真實樣本觸發 0 次(見規則帳本 §0).四者(節點、元素之雜湊與兩次筆數)任一不同,先查是否為刻意之行為改變並依 README〈Breaking changes〉列明;不得以調整對拍之範圍使其相同.

## 6. 改 src 後之變異檢查與逐項改回

改 `src/WMeshGms.mjs` 之檢查或轉換邏輯後,以主控提供之變異檢查工具(`mutcheck`,對 src 逐處植入機械變異並跑全套,基準為 HEAD)對本套件根跑一次,存活列逐項判為「補案」(新增測試並重跑)或「等價」(附可重跑之證據).工具會就地改寫 src 並於結束還原:執行期間不得編輯任何檔案,結束後以 `git status` 確認工作樹與執行前相同.已知等價類:xyz 之 bottomleft_z 與 size_z 讀入後不進輸出(規則帳本 §4);以 `Grep "vxyz\.(z|sz)\b" src/WMeshGms.mjs` 須 0 筆為證;`parseCol`、`parseMnes` 內 `get` 之預設值 `null`、`[]`(x、y、z、layers、depthStart、depthEnd、cols 共 7 處)改為 `undefined` 者,判定(`isenum`、`isarr1`)與訊息皆不變.

另逐項把本輪之修正改回(於 `./tmp/<案名>/` 之鏡像根,`src` 為現行版改回一項、`test` 為現行測試),每項須至少一案轉紅.全綠者為測試缺口:2026-12-30 之 29 項中有 1 項(寫入前之檢查改用當下之工作目錄)全綠,補案後轉紅.
