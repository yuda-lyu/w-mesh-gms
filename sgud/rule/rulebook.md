# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

規則以規則為單位(不以缺陷站點為單位);每條附盤點指令(於套件根以 Grep 工具執行,模式為正規式)、站點全集與其判準、對應測試.程式為單一檔 `src/WMeshGms.mjs`;測試為 `test/unit-read.test.mjs`、`test/unit-write.test.mjs`,夾具與工具見 `test/fixtures/gms/`、`test/tools/`.

## 0. 依據與共通約定

- 跨套件規格:輸入參數之檢測機制(下稱 IN)之 K4(檢測之值即使用之值)、K8(標記不得當 0)、K9/V20(錯誤訊息不回顯值與路徑)、V17(全部檢測先於副作用)、V19(訊息格式 `invalid <名稱>: must be <種類描述>`)、§5.1(回傳 Promise 者以 reject 回報,值為 `Error`)、§7.2(N2 有效數字用 `isenum`,整數用 `iseint`,不得用 `cdbl`、`cint`、`isnum`).
- **U2 之確認(GMS 非作用格是否允許空白或記號)**:以 `_mesh/` 真實樣本(使用端提供之一組樣本;`_mesh/` 不入版控,不隨包)逐列分類(2026-12-06 實測,工具為只讀之串流掃描):top、bot、mat 三檔各 3,943,100 列,各數值欄 100% 為有效整數或小數(無空白、`-`、`NP`、缺欄、空白行、Infinity);非作用格以 Active 欄表示(top 與 bot 各 3,195,341 格為 0、747,759 格為 1),其 top、bot 仍為有效數值.故 **GMS 之缺值並無空白或記號之合法表示,一律拒絕,不依格式語意保留**.xyz 檔 1 列 6 欄皆有效數字(原點 311500.0,2722500.0,-20.0;格距 100,100,1).
- **三檔之一致性(同批只讀掃描,三檔依行號逐列對照)**:3,943,100 列中,同行之 id 三檔皆相同、k/i/j 三檔皆相同、top 與 bot 之 Active 皆相同(各 0 列不同);id 嚴格遞增(無重複 id)、(i,j,k) 無重複(各 0 列);i、j、k 皆小於 4096.另見 top 小於 bot 者 38,845 列(約 1%;本套件不檢 top 與 bot 之大小關係).故 R-MG-11(重複 id 或 (i,j,k)、top/bot 與 mat 之 i/j/k 不一致、top 與 bot 之 Active 不一致、空檔、離群索引)之收嚴對此真實樣本無影響(同批掃描 + 新碼全量重跑之雜湊相同,見 §3 R-MG-10).
- 失敗通道:`readGms`、`writeGms` 為 async,輸入無效或檔案無法讀寫皆 reject `Error`(不同步拋);全部檢測先於寫檔(任何檔案開啟之前).訊息只含參數名、檔案行號、陣列索引、欄名與種類,不含值與路徑;檔案系統錯誤以固定詞彙加 `code`:`can not read <參數名> (<code>)`、`can not write fpOut (<code>)`.
- 主控裁示(2026-12-06,第三輪修正 gm916b;原則 1 預設拒絕、3 衝突收嚴、8 收緊可直接做、14 不做舊版相容):①top 或 bot 缺 mat 之 id 之列拒絕(沿用前一輪);②`opt.funProcLayers` 給了而非函數拒絕;③矛盾或失控之輸入拒絕(R-MG-11,只報行號與欄名,不回顯值);④孔底列沿用最末層之 SoilID、HGUID、HorizonID 維持,只記載(§4);⑤writeGms 原子寫入(R-MG-12);⑥範例路徑去識別(`_mesh/` 內樣本檔名含使用端名稱者不改名,只回報主控).
- 主控裁示(2026-12-28,第五輪修正):①稀疏陣列之空格視為無效元素(R-MG-08);②輸入與路徑於進入函數時取定(R-MG-13、R-MG-04);③無法清除之暫存檔列於 `err.leftovers`(R-MG-12);④`funProcLayers` 所收之深度為高程取負號,以現況改文件(R-MG-07);⑤整數超出範圍之訊息指出範圍(R-MG-01、R-MG-05);⑥孔號之孤立代理碼元拒絕(R-MG-06);⑦缺漏孔號用本次呼叫之流水號,同名而位置不同者拒絕(R-MG-14);⑧`readGms` 之同步占用只寫入文件(§4);⑨`MAX_CELLS` 維持 2^24、top 與 bot 多出之列維持不採用亦不報錯(R-MG-11、§4).
- 本套件為純 Node(`fs`),測試以夾具(真實樣本之切片)為準,不依賴 `_mesh/`.

## 1. 讀入(readGms)

### R-MG-01 讀入之數值欄不得靜默為 0

- 規則:xyz、top、bot、mat 之每個數值欄皆須經 `getNum`(有效數字,`isenum`)、`getInt`(整數,`iseint`)或 `getActive`(0 或 1)取值,取得之數值即使用之值(K4);無效即 throw `invalid <fp> line <n> column <欄名>: must be <a valid number|an integer|one of 0, 1>`,行號為檔案內之實體行號(空白行計入,標題為第 1 行).整數欄之值為有效數字而超出可精確表示之整數範圍者,種類描述為 `an integer from -9007199254740991 to 9007199254740991`(`getMsgInt`,與 R-MG-05 共用;Active 不適用,一律為 `one of 0, 1`).不得用 `cdbl`、`cint`、`isnum`、`sep` 解析數據.
- 站點全集(讀入欄 23 個): xyz 6(bottomleft_x、bottomleft_y、bottomleft_z、size_x、size_y、size_z)、mat 5(id、k、i、j、f)、top 6(id、k、i、j、f、Active)、bot 6(同 top).no 欄(第 0 欄)不採用、不檢.
- 盤點:`Grep "getNum\(|getInt\(|getActive\(" src/WMeshGms.mjs` 於 readXyz、readMat、readTopBot 共 12 個呼叫處(readXyz 之 1 個 `map` 內呼叫涵蓋 6 欄、readMat 5、readTopBot 6;top 與 bot 共用 readTopBot;另有 3 行函數定義);`Grep "cdbl|cint|isnum\(|\bsep\(" src/WMeshGms.mjs` 須 0 筆.
- 判準:已套 = 23/23;未套 = 0;刻意不套 = no 欄.
- 測試:`unit-read` 之 H5 組(fpTop/fpBot/fpMat 逐欄 × 15~22 種無效值〔整數欄含超出安全整數之 `'9007199254740993'`、其負值與 `1e20`,K6,訊息指出範圍〕、xyz 6 欄 × 9 種).

### R-MG-02 缺欄、缺列、缺資料列不得補 0

- 規則:各數據列欄數不足(xyz、mat 6、top/bot 7)即 throw `invalid <fp> line <n>: must have at least <N> columns`(多餘之欄不採用);xyz 無資料列 throw `invalid fpXyz: must have a data row`;mat 之每個 id,top 與 bot 皆須有對應列,否則 throw `invalid fpTop|fpBot: must have a row for every id of fpMat`;xyz、mat、top、bot 無資料列(空檔、僅標題列)皆 throw `invalid <fp>: must have a data row`(2026-12-06 起,mat 不再回空網格,見 R-MG-11).
- 站點:`chkNumCols` 3 處(readXyz、readMat、readTopBot);無資料列檢查 4 處(readXyz 之 1 處 + `chkHasRow` 於 readMat、readTopBot);缺 id 檢查(readGms 之 `hasOwnProperty` 2 處).盤點:`Grep "chkNumCols\(|must have a row|must have a data row|chkHasRow\(" src/WMeshGms.mjs`.
- 判準:已套 = 上列各處.刻意不套:空白行(`trim()` 後為空)略過,不當缺列(與 1.0.82 同);top 或 bot 多出 mat 沒有之 id 不採用亦不報錯(與 1.0.82 同;主控 2026-12-28 裁示維持,README〈用法〉已寫明).
- 測試:`unit-read` 之「missing columns」「top and bot must have a row」「xyz: missing columns or missing data row」「header-only mat」「empty file」.

### R-MG-03 Active 只收 0 或 1

- 規則:`getActive` 以 `iseint` 判定後須為 0 或 1(元素存在判定依八個角點之 active 總和等於 8,其他整數會使判定失真).站點:readTopBot 之 Active(top、bot 共 2 檔).
- 測試:`unit-read` 之 Active 欄(含 `2`、`-1`、`1.5`).

### R-MG-04 路徑參數須經 chkPath 並於進入函數時轉為絕對路徑,檔案系統錯誤不帶路徑

- 規則:`readGms` 之 fpXyz、fpTop、fpBot、fpMat 與 `writeGms` 之 fpOut 先經 `chkFp`(wsemi `chkPath`:非空字串且不含 NUL;數字不得被當檔案描述子);讀寫失敗以固定詞彙加 `code`(`getErrCode` 取 wsemi `getDiagBriefErr` 之 `errCode`〔其白名單為單一定義,本套件不另寫等價實作〕,無代碼或不在白名單者為 `UNKNOWN`);原生訊息(可含路徑)一律不外露.檢查通過後即以 `toFpAbs` 轉為絕對路徑(第一個 `await` 之前;`readGms` 之四個路徑皆於讀第一個檔案之前轉完),其後之檢查、讀、寫只用該絕對路徑,工作目錄再改變亦不影響;取不到工作目錄者同以 `can not <read|write> <參數名> (<code>)` 回報.`path.resolve` 會去除結尾之分隔字元與 `.`,故最末段為空、`.`、`..` 者(資料夾之寫法,如 `out.csv/`)補回分隔字元,不當成去除結尾後之檔名而寫入.
- 站點全集:`chkFp` 5 處(readGms 4、writeGms 1)、`toFpAbs` 5 處(同上,緊接於 `chkFp` 之後);`readText` 之 `fs.readFileSync` 1 處(讀,由 readXyz、readMat、readTopBot 呼叫);寫為 `fsWriteTextAtomic` 1 處(R-MG-12),寫前之 `chkFpOut` 1 處.盤點:`Grep "chkFp\(|toFpAbs\(|chkFpOut\(|readFileSync|fsWriteTextAtomic\(|writeFileSync|getErrCode\(" src/WMeshGms.mjs`(`writeFileSync` 須 0 筆);`Grep "path\." src/WMeshGms.mjs` 之程式列只可在 `toFpAbs`(2 列)與 `chkFpOut`(1 列)內.
- 測試:`unit-read` 之 file path arguments 組(含以 `fs.readFileSync` 替身驗 `UNKNOWN` 與已知代碼)、`unit-write` 之 fpOut 組(含以 `fs.writeFileSync` 替身攔下暫存檔之寫入,驗 `UNKNOWN` 與已知代碼;替身只攔目標路徑或其暫存檔並於 `finally` 還原);轉絕對路徑:`unit-read` 之「all paths are resolved when the function is called」「a working directory that can not be read is reported by code, for each path」、`unit-write` 之 describe「fpOut is resolved once, when the function is called」(改變工作目錄者於子行程執行,`test/tools/chdirCase.mjs`).

### R-MG-11 矛盾或失控之輸入拒絕,不擇一採用

- 規則(2026-12-06 主控裁示,原則 1 預設拒絕、3 衝突收嚴):`readGms` 對下列輸入一律 reject,訊息只含檔名參數、行號與欄名,**不含檔案內之值**(以不尋常之值植入並斷言不外露):①同檔(mat、top、bot)內 id 重複(以轉換後之整數比對,`'11'`、`'11.0'`、`'+11'` 為同一 id)→ `invalid <fp> line <n> column id: must be unique`(於其後之列);②mat 內 (i,j,k) 重複 → `invalid fpMat line <n> columns i, j, k: must be unique`(k 不同為不同格);③top 或 bot 同 id 之 (i,j,k) 與 mat 不同(i、j、k 各驗,含兩列位置互換)→ `invalid fpTop|fpBot line <n> columns i, j, k: must equal those of fpMat for the same id`;④top 與 bot 同 id 之 Active 不同 → `invalid fpTop line <n> column Active: must equal that of fpBot for the same id`(行號為 top 之行號);⑤各檔無資料列(空檔、僅標題列)→ `invalid <fp>: must have a data row`(R-MG-02);⑥mat 之 i、j、k 各自最小至最大所張成之格數超過 `MAX_CELLS`(2^24 = 16,777,216,約為真實樣本 3,943,100 格之 4.3 倍;主控 2026-12-28 裁示維持此值)→ `invalid fpMat: i, j, k must span at most 16777216 cells`,於配置格網之前拒絕.行號為檔案內之實體行號(空白行計入).
- 檢查順序:檔案內容(xyz、top、bot、mat 之序,同檔依列序)→ mat 之索引範圍 → 逐 id 核對(缺列、位置、Active);先出現者先報.
- 站點:`chkUniqueId` 3 處(readMat、readTopBot 內,top 與 bot 共用)、readMat 之 (i,j,k) 集合 1 處、`chkHasRow` 2 處、readGms 內之範圍上限 1 處與逐 id 核對 5 處(缺 top 列、缺 bot 列、top 位置、bot 位置、Active).盤點:`Grep "must be unique|must equal those|must equal that|must span at most|must have a data row" src/WMeshGms.mjs`(訊息字串須各只出現於程式與其 JSDoc 之說明).
- 判準:已套 = 上列;**真實樣本不被擋**:以 `_mesh/` 全量(3,943,100 列 × 3 檔)讀入,節點 4,021,962、元素 667,786,逐筆 SHA-256 與 1.0.82 相同(nodes `22415d08…3614acd`、eles `43898629…23028c29a`,2026-12-06);只讀掃描亦無任一矛盾(§0).刻意不套:top、bot 內 mat 沒有之 id(多出者)不採用亦不報錯(1.0.82 同,主控 2026-12-28 裁示維持);top 與 bot 之大小關係不檢(真實樣本 top 小於 bot 者約 1%).
- 測試:`unit-read` 之 describe「contradictory or runaway input is rejected (line and column only, no value)」6 案(重複 id 含三種寫法與空白行計數、重複 (i,j,k)、位置不一致、Active 不一致、空檔、範圍上限)、「a cell whose Active is 0 in both top and bot is inactive and gives no element」、「header-only mat」.

## 2. 寫出(writeGms)

### R-MG-05 寫入之數值欄須為有效數字或整數,且以轉換值寫出

- 規則:col 之 x、y、z,layer 之 depthStart、depthEnd 經 `chkNum`(`isenum`,轉為 `Number`);layer 之 mat、type 缺鍵(undefined)為 0、有給者經 `chkInt`(`iseint`;超出範圍之訊息同 R-MG-01 之 `getMsgInt`);`z - depthStart` 與 `z - depthEnd` 須仍為有限數(`isenum`),否則 throw `invalid …depthStart|depthEnd: must keep z - depthStart|depthEnd finite`.`Infinity`、`'Infinity'`、`'0x10'`、`'1e400'`、`NaN`、空白一律拒絕(不寫出 1.79e+308).
- 站點全集(寫入欄 9 個): x、y、z、depthStart、depthEnd、mat、type,另有溢位檢查 2 處.盤點:`Grep "chkNum\(|chkInt\(" src/WMeshGms.mjs`(parseCol 內 7 處 + chkProcLayers 內 7 處 + 定義 2);`Grep "must be an integer" src/WMeshGms.mjs` 之程式列只可在 `getMsgInt` 內(2 列).
- 測試:`unit-write` 之 H5 組(x/y/z/depthStart/depthEnd 逐值 17 種〔含 BigInt,K6〕、mat/type 26 種〔含超出範圍 6 種(訊息指出範圍)與 BigInt〕、範圍兩端可寫出 1 案、溢位 2 案).

### R-MG-06 孔號須不破壞 CSV 列

- 規則:孔號(col.id 與 funProcLayers 結果之 name)經 `chkName`:非空字串或有效數字,且不含逗號、雙引號、控制字元(0x00~0x1f、0x7f),亦不含孤立之代理碼元(`String.prototype.isWellFormed`;寫成 UTF-8 時會變成 U+FFFD,使不同孔號變成相同;訊息 `must be a well-formed string without lone surrogates`,成對者如 emoji 原樣寫出).本檔寫出不加引號(維持既有格式),故拒收而不跳脫;連字號、底線、空白、非 ASCII 字元原樣寫出(合法孔號如 `BH-D02`).缺漏(undefined、null、空字串)以流水號代替(R-MG-14);型別非字串或數字(NaN、Infinity、布林、物件)拒絕(1.0.82 靜默改用索引).
- 站點:`chkName` 2 處呼叫(col.id、funProcLayers 結果之 name)+ 1 處定義 + `hasBadName`、`isWellFormed` 各 1 處(皆在 `chkName` 內).盤點:`Grep "chkName\(|hasBadName\(|isWellFormed\(" src/WMeshGms.mjs`.
- 測試:`unit-write` 之 ids 兩案(合法形式原樣、不合法形式拒絕)與「an id with a lone surrogate is rejected, a surrogate pair is written as given」(含 funProcLayers 結果之 name).

### R-MG-07 funProcLayers 之回傳值須驗證,忘記 return 不得使該孔消失

- 規則:`opt.funProcLayers`(函數;給了而非函數即拒絕,見 R-MG-09)之回傳(或其 Promise 之結果)須為非空陣列,各元素為物件且含 name、X、Y、depthStart、depthEnd、SoilID、HGUID、HorizonID,各欄之要求同 R-MG-05、R-MG-06;不符即 throw `invalid mnes[i].cols[k].funProcLayers result[…]: …`.**處置為拒絕,不保留原層**:保留原層會靜默忽略使用端之處理(如同質合併)而輸出未合併之結果,拒絕使錯誤立即現形.其餘輸出(含 `-` 號轉換、浮點運算)與 1.0.82 逐位相同.**傳入與回傳之 depthStart、depthEnd 為高程取負號**(朝下為正,非由孔口起算):由孔口起算之深度 `d` 其值為 `d - z`(主控 2026-12-28 裁示以現況為準,JSDoc 與 README〈用法〉附換算式與可執行範例).
- 站點:writeGms 之 `pmSeries` 回呼內 funProcLayers 呼叫 1 處(`chkProcLayers`).
- 測試:`unit-write` 之 funProcLayers result 組(undefined、null、[]、{}、非陣列、各欄無效、非物件元素、拋錯傳遞);深度之定義:「new layers returned by funProcLayers use the same definition: depth from the top of the borehole minus z」.

### R-MG-08 結構檢查與先檢後寫

- 規則:`mnes` 須為有鍵之物件或非空陣列,陣列之元素須為有鍵之物件,`cols` 與 `layers` 須為非空陣列;訊息 `invalid mnes: must be a non-empty object or array`、`invalid mnes[i]: must be a non-empty object`、`invalid mnes[i].cols: must be a non-empty array`、`invalid mnes[i].cols[k].layers: must be a non-empty array`.非空陣列以 `isarr1`(只看是否為陣列與長度)判定,不用 `isearr`(長度 1 時會連元素一併判定,使 `[{}]` 報成整個陣列).**陣列一律以索引逐一走訪(`for`),空格視為無效元素而於其索引報錯**;不得以 `each`、`map`、`forEach`、`pmSeries` 走訪輸入之陣列(會略過空格,使孔或層無聲消失).各組之 `name` 不讀取亦不檢查.全部檢查完成後才寫檔(V17,寫法見 R-MG-12):任一失敗不建立檔案、不改動既有 `fpOut`.
- 站點全集(走訪外來陣列 4 處):`parseMnes` 之 mnes 與 cols、`parseCol` 之 layers、`chkProcLayers` 之回傳值.盤點:`Grep "for \(let .+\.length|< n[ik]?;|isarr1\(|isearr|pmSeries\(" src/WMeshGms.mjs`(`isearr` 須 0 筆;`pmSeries` 只走訪 `parseMnes` 所產之清單).
- 測試:`unit-write` 之 structure checks 組(含「an empty slot of an array is rejected at its own index, never skipped」「the name of mnes is neither required nor read」)與「no output is produced」案.

### R-MG-09 opt 之讀取

- 規則(2026-12-06 主控裁示,原則 1 預設拒絕、14 不做舊版相容):`opt` 以 wsemi `getOptReader('w-mesh-gms writeGms', opt)` 讀,`funProcLayers` 以 `rd.strict('funProcLayers', null, isfun, 'a function')` 取值.`funProcLayers` 為 `undefined` 或 `null` 視為未給(預設 `null`,不處理分層);**給了而非函數即拒絕** `invalid opt.funProcLayers: must be a function`(`''`、`0`、`false`、`{}`、字串、數字等皆是;不再視為未給而靜默不處理分層,因該選項決定寫出哪些資料,讀錯會悄悄改變輸出;此為 IN 規格 K3 之例外鍵,先例為同規格所載之 `invalid opt.random: must be a function`).`opt` 須為一般物件(未給或 `null` 為 `{}`),陣列、字串、數字、不可讀之物件(撤銷之 Proxy 等)拒絕 `invalid opt: must be a readable object`(IN V4 之結果,修前視為未給).`opt.debug`、`opt.funLog` 與其警告已移除(無作用之選項不留).檢查先於資料處理(不處理資料、不呼叫該函數).
- 站點:`getOptReader` 1 處 + `rd.strict` 1 處.盤點:`Grep "getOptReader\(|rd\.strict\(|opt\.debug|funLog" src/WMeshGms.mjs`(後兩者僅可出現於註解之說明,不得有程式使用).
- 測試:`unit-write` 之 describe「opt: a funProcLayers that is given but is not a function is rejected」4 案(逐值拒絕且不寫出、先於資料檢查、opt 非一般物件、合法之函數與未給)與 characterization 之「an opt or a funProcLayers that is not given (undefined, null) writes the same as no opt」.

### R-MG-12 輸出檔整檔取代(原子寫入),失敗時既有檔不變

- 規則(2026-12-06 主控裁示,同 w-mesh-vtk 1.0.76):`writeGms` 之輸出一律經 wsemi `fsWriteTextAtomic(fpAbs, ct, { createParent: false, name: 'fpOut' })`(`fpAbs` 為進入時取得之絕對路徑,R-MG-04):先寫入同資料夾之暫存檔(`<檔名>.<識別>.tmp`),完整寫完才改名取代 `fpOut`;任一步失敗,`fpOut` 維持原狀(原內容或不存在)且清除暫存檔;無法清除者(如被其他程式開著)以 `err.leftovers`(wsemi 回傳之 `[{ fp, error }]`)列出,訊息仍不含路徑,已清除者沒有此屬性.全部資料檢查(mnes、cols、layers、funProcLayers 與其結果)先於任何檔案之開啟;`chkFpOut` 於寫前確認上層為既存之資料夾(不自動建立,同 1.0.82:`ENOENT`、`ENOTDIR`)且 `fpOut` 非既存之資料夾(`EISDIR`);上層於該檢查後才消失者,寫入端亦不建立(`createParent: false`),同以 `ENOENT`、`ENOTDIR` 回報,`fpOut` 於該檢查後才成為資料夾者同以 `EISDIR` 回報(三者於寫入前後之訊息相同;wsemi 對此三者以說明字串加 `code` 回報,須依 `code` 判斷);`fpOut` 為連結(符號連結、junction)或特殊項目時由 wsemi 拒絕,回 `invalid fpOut: must be a file or not exist`(參數名由 `opt.name` 給定;wsemi 以說明字串或帶 `code` 之 Error 回報,一律以 `getErrorMessage` 取文字後判斷起首,不以型別判斷);Windows 上檔名以點或半形空白結尾、或為不帶副檔名之保留名者,同一途徑回 `invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space`(wsemi 1.9.128 起);其餘失敗為 `can not write fpOut (<code>)`,code 取自白名單,無則 `UNKNOWN`,不帶路徑.
- 站點:寫檔 1 處(`fsWriteTextAtomic`);`fs.writeFileSync` 於 src 須 0 筆.盤點:`Grep "writeFileSync|fsWriteTextAtomic\(|chkFpOut\(" src/WMeshGms.mjs`.
- 判準:已套 = 1/1.合法輸入之寫出位元組不變(R-MG-10 之 write golden 5 案逐位相同).
- 測試:`unit-write` 之 describe「atomic write: the output is replaced as a whole or not at all」9 案(寫到一半失敗與改名失敗時既有檔不變且無暫存檔、無既有檔時不建立、成功時目錄內只有輸出檔、上層缺失、上層為檔案、既存資料夾、連結、Windows 不接受之檔名)、describe「a temporary file that can not be removed is reported in err.leftovers」2 案、「a parent folder that is gone when the file is written is reported by code, not created again」、「a target that has become a folder when the file is written is reported by code, the folder is kept」;替身於 `finally` 還原,只攔目標路徑或其暫存檔.

### R-MG-13 輸入於進入函數時同步讀完

- 規則(2026-12-28 主控裁示):`writeGms` 於第一個 `await` 之前讀完全部輸入:`fpOut` 轉絕對路徑、`opt.funProcLayers` 取出、`mnes` 由 `parseMnes` 轉為待寫出之各孔(各鍵只讀取一次,V11);其後(含 `funProcLayers` 內)只用這份,呼叫端改值、刪鍵、補鍵、增減陣列皆不影響輸出.不另存原始輸入之副本:轉換後之各層即為副本.
- 無效之輸入不立即拋出:`parseMnes` 遇第一處無效即停止並於清單末放入 `{ err }`,輪到該處才拋出,使其前各孔之 `funProcLayers` 照常呼叫、先報者不變(與前版之先後相同).
- 站點:`parseMnes` 1 處呼叫、`parseCol` 1 處呼叫;`Grep "get\(" src/WMeshGms.mjs` 中讀取輸入物件者(mne、col、layer)只可在 `parseMnes`、`parseCol` 內;`Grep "await|opt\." src/WMeshGms.mjs` 之程式列中,`await` 皆須在 `parseMnes(mnes)` 之後,且無 `opt.<鍵>` 之直接讀取.
- 成本:以每孔 10 層實測(單一行程上限 1 GB),80 萬層之同步段約 0.26 秒、總時間 0.46 秒、尖峰常駐記憶體 472 MB(前版 0.89 秒、819 MB),不增加時間與記憶體.
- 測試:`unit-write` 之 describe「the input is read when the function is called」10 案.

### R-MG-14 同一次呼叫內之孔號

- 規則(2026-12-28 主控裁示):①缺漏(undefined、null、空字串)之孔號以該孔於本次呼叫全部孔之流水號代替(0 起算,依 mnes 與 cols 之順序,已給孔號者亦計入;單組 mnes 時同該孔於 cols 之索引);②孔號(寫出之字串,流水號亦計入)相同而 x、y、z 任一不同者,於後出現之孔拒絕 `invalid mnes[i].cols[k].id: must be unique unless x, y, z are the same`(不含孔號);三者皆同者照舊寫出.只比對同一次呼叫內之孔.
- 刻意不套:`funProcLayers` 結果之 name、X、Y 不比對(由使用端自行決定寫出之名稱與座標).
- 站點:`parseCol` 內 1 處(`kpId`).盤點:`Grep "kpId|seq" src/WMeshGms.mjs`.
- 測試:`unit-write` 之 describe「borehole ids within one call」4 案.

## 3. 合法輸入之輸出不變(特性測試)

### R-MG-10 合法輸入之讀出結構與寫出位元組與 1.0.82 逐位相同

- 規則:本批修正不得改變合法輸入之結果(唯一之刻意改變:多組 mnes 且缺孔號者之孔號,R-MG-14).以真實樣本切片(`test/fixtures/gms/`,自 _mesh 之 top、bot、mat 切 k=1~3、i=219~224、j=13~24,各 216 列,位元組原樣含 CRLF;切法 `test/tools/extractSample.mjs`)與真實孔位數據(`writeGms` 格式註解所載之 BH-D02、BH-D03,`test/tools/gmsSample.mjs`)為輸入,golden 由修前版(1.0.82)產出(`read.expected.json` 288 節點、144 元素;`write.expected.json` 5 案),以 `test/tools/genGolden.mjs --src <修前版>` 可重產並逐位比對.不得以現行 src 重產 golden.
- 另以較大之真實區塊(k=1~12 全平面 946,344 格、k=1~50 之 i=1~60 共 786,000 格)對拍修前與現行 `readGms`(逐筆 JSON 雜湊):節點、元素與雜湊皆相同.
- 另有手算之 2×2×1 小區塊(`unit-read` 之 hand-written 組 5 案:id、k、i、j、f、原點 x 與 y、格距 sx 與 sy 各欄之值互異〔id≠k、sx≠sy、blx≠bly〕,期望節點與元素為手寫字面值,與實作無關;第 2 案另驗各欄以科學記號、正號、`.0` 等數字寫法讀入後結果相同;第 3 案驗 `5.` 為數字亦為整數、`.5` 只是數字〔同 wsemi `isenum`／`iseint`,修前版對 mat 之整數欄 `.5` 不拒,修前紅〕;第 4 案驗 top 與 bot 之 Active 皆為 0 之格為非作用格而不成元素〔節點之 active 取自 bot,top 與 bot 之 Active 須相同,R-MG-11〕;第 5 案釘住 1.0.82 之既有行為:top/bot 內多出之 id〔mat 沒有者〕不採用亦不報錯,主控 2026-12-28 裁示維持,見 §4),獨立於 golden.
- **孔底列(第 n+1 列)沿用最末層之 SoilID、HGUID、HorizonID(2026-12-06 主控裁示維持,只記載)**:合法輸出與 1.0.82 逐位相同;`writeGms` 原始碼格式註解之範例孔底列之 HorizonID 為 0,與之不同(例:BH-D02 孔底列之 HorizonID 範例為 0,寫出為 1),GMS 是否要求為 0 未證;測試之期望取自 1.0.82 之輸出(write golden),不取自範例之孔底列;README〈Breaking changes〉末段與 `writeGms` JSDoc 皆已載明.
- 測試:`unit-read` 之 characterization 組與 hand-written 組、`unit-write` 之 characterization 組(現為 129 案[unit-read 52、unit-write 77],下列為 gm916b 當時之 98 案;特性、手算區塊與合法輸入之寬容案於 1.0.82 即綠,其餘為 H5/§2、錯誤碼、數字寫法與 R-MG-09、R-MG-11、R-MG-12 之拒絕或接受案,於修前版紅;gm916b 以上一輪成果為修前版,以鏡像根跑本輪之同批測試:82 綠 16 紅,修後 98 綠).

## 4. 已知限制與刻意不做

- 標題列不檢(第一個非空白行一律略過):缺標題時第一列數據會被當標題略過;1.0.82 同.
- top、bot 內 mat 沒有之 id(多出之列)不採用亦不報錯;1.0.82 同.其餘矛盾(重複 id、重複 (i,j,k)、top/bot 與 mat 之位置、top 與 bot 之 Active)已於 2026-12-06 收嚴為拒絕,見 R-MG-11.多出之列維持現行處置(主控 2026-12-28 裁示),README〈用法〉已寫明(真實樣本三檔之 id 完全一致,見 §0).
- 格網以 mat 之 i、j、k 最小與最大值展開為稠密矩形(節點數 = 三軸範圍之乘積),格數上限為 `MAX_CELLS`(2^24,R-MG-11);上限內之記憶體另受 §4 末條所限(真實樣本 3.9M 格讀入峰值 RSS 約 4.9GB).上限之取值為設計選擇,不是格式之規定;主控 2026-12-28 裁示維持.
- 缺標題列之檔其首列被當標題略過(標題列不檢,見首條);無資料列之檔(空檔、僅空白行、僅標題列)已拒絕(R-MG-02、R-MG-11).
- 孔號(writeGms)只拒逗號、雙引號、0x00~0x1f、0x7f 與孤立之代理碼元;純空白孔號、U+0085、U+2028、U+2029、U+FEFF 不拒(GMS 端之處理未證);1.0.82 同.
- writeGms 之孔底列(第 n+1 列)之 SoilID、HGUID、HorizonID 沿用最末層(1.0.82 同,主控 2026-12-06 裁示維持,見 R-MG-10);原始碼格式註解之範例孔底列之 HorizonID 為 0,與沿用最末層者不同,GMS 是否要求為 0 未證(測試之期望取自 1.0.82 之輸出與註解之第 2 點,不取自範例之孔底列).
- writeGms 之寫入為整檔取代(R-MG-12):暫存檔與 `fpOut` 須在同一資料夾(同一磁碟區),`fpOut` 之上層不自動建立;寫入期間會於 `fpOut` 之資料夾短暫存在 `<檔名>.<識別>.tmp`,該資料夾須有建立檔案之權限(1.0.82 只需 `fpOut` 本身可寫).
- `readGms` 雖回傳 Promise,讀檔與解析於呼叫當下同步完成,大檔會占用執行緒直到讀完(主控 2026-12-28 裁示不改行為,JSDoc 與 README 已寫明請放到工作執行緒或子行程).
- 路徑以 `path.resolve` 依字面解開 `..`(R-MG-04):`<連結>/../out.csv` 之 `..` 為連結所在之資料夾,不是其所指資料夾之上層(POSIX 之前版由作業系統解開者為後者;Windows 前後版相同).
- `fpOut` 之檔名含孤立之代理碼元者不拒(作業系統寫成 U+FFFD 之檔名;前版同).
- writeGms 之 `opt` 為一般物件時才讀(R-MG-09):`opt.funProcLayers` 給了而非函數即拒絕,與 1.0.82 之「視為未給」不同,為 2026-12-06 之主控裁示(不做舊版相容).
- `'-0'` 經 `iseint` 為有效整數,轉換後得 `-0`(JSON 與寫出文字皆為 0).
- 格網缺格(mat 沒有之 (i,j,k) 位置)產生 z、mat、active 皆 0 之節點且不成元素(矩形外框之設計,與 1.0.82 同;與 R-MG-02 之「top/bot 缺 id」不同).
- xyz 之 size_x、size_y 為 0 或負值不檢(為有效數字);bottomleft_z 與 size_z 經檢查為有效數字但不進入輸出(節點之 z 取自 top、bot 檔;盤點:`Grep "vxyz\.(z|sz)\b" src/WMeshGms.mjs` 無命中),故其值之改變不影響結果(變異工具之存活列判為等價,依據即此).
- 讀取一次載入整檔文字與全部列(3.9M 列級之樣本需數 GB 記憶體,與 1.0.82 同量級;2026-12-06 以 `_mesh/` 四檔全量實測[`--max-old-space-size=10240`]:現行讀入約 119 秒、峰值 RSS 約 4.9GB,1.0.82 約 239 秒、約 7.5GB;節點 4,021,962 與元素 667,786 之逐筆 SHA-256 兩者相同.1.0M 節點區塊 RSS 現行約 0.9GB,1.0.82 約 2.2GB).

## 5. 測試與指令

| 範圍 | 檔 | 指令 |
|---|---|---|
| 全部 | `test/unit-read.test.mjs`、`test/unit-write.test.mjs` | `npm test` |
| 夾具重產(開發端,需 `_mesh/`) | `test/tools/extractSample.mjs` | `node test/tools/extractSample.mjs --dir ./_mesh --prefix <樣本檔名前綴> --out ./test/fixtures/gms --k 1-3 --i 219-224 --j 13-24` |
| 真實樣本全量對拍(開發端,需 `_mesh/`;約 2~4 分鐘、4~8GB,須背景執行) | `test/tools/hashRealRead.mjs` | `node --max-old-space-size=10240 test/tools/hashRealRead.mjs --src <WMeshGms.mjs> --dir ./_mesh --prefix <樣本檔名前綴> --out ./tmp/<案名>/full.json`,對修前版與現行版各跑一次,比對 `nodesSha256`、`elesSha256`(工具本身已以「多一節點、少一元素、改一數字」三變異驗過,皆判為不同) |
| golden 來源驗證 | `test/tools/genGolden.mjs` | `node test/tools/genGolden.mjs --src <修前版 WMeshGms.mjs> --out ./tmp/golden-check` 後與 `test/fixtures/gms/*.expected.json` 逐位比對(修前版為本批修正前之提交版,可由 `git show <該提交>:src/WMeshGms.mjs` 取得;`--src`、`--out` 皆須明給) |

## 6. 破壞性變更紀錄

- 晚於 1.0.99:見 README〈Breaking changes〉之〈Changes after 1.0.99〉8 項(陣列空格拒絕、輸入於呼叫當下讀完、缺漏孔號改流水號、同名而位置不同之孔號拒絕、孔號之孤立代理碼元拒絕、整數範圍之訊息、`err.leftovers`、不建立上層資料夾).
- 1.0.82 之後:見 README〈Breaking changes〉之〈Changes since 1.0.82〉16 項與末段(讀入:拒絕無效值、Active 只收 0/1、top/bot 缺列、xyz 缺列、路徑參數檢查、矛盾輸入[重複 id 與 (i,j,k)、top/bot 與 mat 之位置、top 與 bot 之 Active]、無資料列之檔、離群索引之格數上限;寫出:拒絕無效數字與孔號、mat/type 須整數、funProcLayers 給了而非函數即拒絕與 opt 須為一般物件、回傳值驗證、整檔取代之原子寫入、fpOut 檢查、訊息改 V19);末段為「合法輸入之輸出不變」,含孔底列沿用最末層之說明.
