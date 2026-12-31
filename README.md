# w-mesh-gms
A tool for GMS data.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-mesh-gms.svg?style=flat)](https://npmjs.org/package/w-mesh-gms) 
[![license](https://img.shields.io/npm/l/w-mesh-gms.svg?style=flat)](https://npmjs.org/package/w-mesh-gms) 
[![npm download](https://img.shields.io/npm/dt/w-mesh-gms.svg)](https://npmjs.org/package/w-mesh-gms) 
[![npm download](https://img.shields.io/npm/dm/w-mesh-gms.svg)](https://npmjs.org/package/w-mesh-gms) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-mesh-gms.svg)](https://www.jsdelivr.com/package/npm/w-mesh-gms)

## 定位

讀取GMS網格ASCII檔與輸出GMS鑽孔分層檔之工具

## 何時用 / 不適用

- 適用:讀取 GMS 匯出之三維網格(xyz、top、bot、mat 四個 ASCII 檔)為節點與元素陣列
- 適用:把各鑽孔之分層資料寫成 GMS 格式之逗號分欄文字檔(`name,X,Y,Z,SoilID,HGUID,HorizonID`)
- 適用:網格檔有無效欄值、缺列或檔間矛盾時要拒收而非靜默補值(`readGms`;欄值與矛盾之錯誤附檔案行號)
- 不適用:輸出 Tecplot 或 VTK 網格檔,請用 w-mesh-tecplot、w-mesh-vtk
- 不適用:把網格寫回 GMS 網格檔(本套件對網格只讀不寫,寫出者為鑽孔分層)

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WMeshGms.readGms | fpXyz, fpTop, fpBot, fpMat | 讀取GMS的ASCII檔 |
| WMeshGms.writeGms | mnes, fpOut, [opt], [opt.funProcLayers] | 輸出數據至GMS檔案 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-mesh-gms
```

#### Example for read:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-mesh-gms/blob/master/g-read.mjs)]
```alias
import fs from 'fs'
import _ from 'lodash-es'
import wmg from './src/WMeshGms.mjs'


function ttc(name, nodes, eles) {

    //head
    let head = `TITLE = "Mesh" VARIABLES = "X", "Y", "Z", "M"`

    //c
    let c = head + '\n'

    //h
    let h = `ZONE T="${name}",N=${_.size(nodes)}, E=${_.size(eles)}, F=fepoint, ET=brick`
    c += h + '\n'

    _.each(nodes, (node) => {
        let vs = [
            node.x,
            node.y,
            node.z,
            node.mat,
            // v1,
            // v2,
            // v3,
        ]
        let t = _.join(vs, ' ')
        c += t + '\n'
    })

    _.each(eles, (ele) => {
        let vs = ele.nodes
        let t = _.join(vs, ' ')
        c += t + '\n'
    })

    return c
}

let fpXyz = './_mesh/sample_xyz.txt'
let fpTop = './_mesh/sample_top.txt'
let fpBot = './_mesh/sample_bot.txt'
let fpMat = './_mesh/sample_mat.txt'
let fpOut = './_mesh/cv2tecplot.dat'
let name = 'cv2tecplot'

console.log('reading...')
wmg.readGms(fpXyz, fpTop, fpBot, fpMat)
    .then((r) => {

        console.log('converting...')
        let tc = ttc(name, r.nodes, r.eles)

        console.log('writing...')
        fs.writeFileSync(fpOut, tc, 'utf8')

        console.log('finish.')
    })
    .catch((err) => {
        console.log(err)
    })
```

#### Example for write:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-mesh-gms/blob/master/g-write.mjs)]
```alias
尚待開發
```

## 用法


讀取一個 2×2 之小網格,並寫出一支鑽孔(樣本檔由範例自行建立):

```js
import fs from 'fs'
import wmg from 'w-mesh-gms'

async function test() {

    //準備GMS之四個ASCII檔(第一行為標題列)
    fs.mkdirSync('./demo', { recursive: true })
    let cells = [[1, 1], [2, 1], [1, 2], [2, 2]] //(i, j), k皆為1
    let table = (head, tail) => head + '\n' + cells.map(([i, j], n) => `${n + 1},${n + 1},1,${i},${j},${tail}`).join('\n') + '\n'
    fs.writeFileSync('./demo/xyz.txt', 'x,y,z,sx,sy,sz\n0,0,0,10,10,5\n')
    fs.writeFileSync('./demo/top.txt', table('no,id,k,i,j,f,Active', '5,1')) //頂部高程5
    fs.writeFileSync('./demo/bot.txt', table('no,id,k,i,j,f,Active', '0,1')) //底部高程0
    fs.writeFileSync('./demo/mat.txt', table('no,id,k,i,j,f', '3')) //材料編號3

    //readGms
    let r = await wmg.readGms('./demo/xyz.txt', './demo/top.txt', './demo/bot.txt', './demo/mat.txt')
    console.log('nodes', r.nodes.length, 'eles', r.eles.length)

    //writeGms, 每支鑽孔之分層由上而下
    let cols = [
        { id: 'BH-1', x: 100, y: 200, z: 30, layers: [{ depthStart: 0, depthEnd: 5, mat: 1, type: 1 }, { depthStart: 5, depthEnd: 12, mat: 2, type: 2 }] },
    ]
    await wmg.writeGms({ name: 'demo', cols }, './demo/borehole.txt')
    console.log(fs.readFileSync('./demo/borehole.txt', 'utf8'))

}
test()
    .catch((err) => {
        console.log(err)
    })
```

`readGms` 之注意事項:

- 雖回傳 Promise,讀檔與解析於呼叫當下同步完成;大檔會占用執行緒直到讀完,其間同一執行緒之其他工作皆無法進行.服務中請放到工作執行緒(`worker_threads`)或子行程執行.
- mat 檔之每個 `id`,top 與 bot 檔皆須有一列;top、bot 檔內多出之列(`id` 不在 mat 檔者)不採用,也不報錯.
- `id`、`k`、`i`、`j` 與材料編號須為 -9007199254740991 至 9007199254740991 之整數;mat 檔之 `i`、`j`、`k` 所張成之格數至多 16777216.

`writeGms` 之注意事項:

- 各層之 `depthStart`、`depthEnd` 為由孔口起算之深度(朝下為正),寫出之 `Z` 欄為高程,即 `z - depthStart` 與 `z - depthEnd`.
- `mat`、`type` 可省略(寫出 0),有給者須為 -9007199254740991 至 9007199254740991 之整數.
- 孔號 `id` 可省略,寫出該孔於本次呼叫全部孔之流水號(由 0 起算).同一次呼叫內孔號相同之孔,其 `x`、`y`、`z` 須相同,否則以錯誤回報.
- 各組之 `name` 不寫入檔案,可省略.
- 輸入於呼叫當下全部讀完,其後改動傳入之物件或工作目錄,皆不影響輸出.
- 寫入失敗時 `fpOut` 維持原狀,暫存檔會清除;無法清除之暫存檔列於錯誤物件之 `err.leftovers`(`[{ fp, error }]`).

以 `opt.funProcLayers` 於寫出前處理各孔之分層.**傳入之 `depthStart`、`depthEnd` 為高程取負號,不是由孔口起算之深度**,回傳時須用同一定義:由孔口起算之深度 `d`,其值為 `d - z`;反之,高程為 `-depthStart`,由孔口起算之深度為 `depthStart + z`.下例於孔口起算深度 5 處分層,其下改為材料 9:

```js
import fs from 'fs'
import wmg from 'w-mesh-gms'

async function test() {

    let z = 30 //孔口高程
    let cols = [
        { id: 'BH-1', x: 100, y: 200, z, layers: [{ depthStart: 0, depthEnd: 12, mat: 3, type: 1 }] },
    ]

    let funProcLayers = (layers) => {
        let v = layers[0]
        console.log(v.depthStart, v.depthEnd) //-30 -18, 即高程30與18
        let d = 5 - z //孔口起算深度5之值為-25, 即高程25
        return [
            { ...v, depthEnd: d },
            { ...v, depthStart: d, SoilID: 9, HGUID: 9 },
        ]
    }

    fs.mkdirSync('./demo', { recursive: true })
    await wmg.writeGms({ cols }, './demo/borehole2.txt', { funProcLayers })
    console.log(fs.readFileSync('./demo/borehole2.txt', 'utf8'))
    //name,X,Y,Z,SoilID,HGUID,HorizonID
    //BH-1,100,200,30,3,3,1
    //BH-1,100,200,25,9,9,1
    //BH-1,100,200,18,9,9,1

}
test()
    .catch((err) => {
        console.log(err)
    })
```

## Breaking changes

Changes after 1.0.100:

1. **`writeGms`: a folder that appears at `fpOut` between the check and the write is reported as `can not write fpOut (EISDIR)`**, the same message as for a folder that is there from the start (before: `invalid fpOut: must be a file or not exist`). The folder is kept and no temporary file is left. What to change: only code that compares the message text.


Changes after 1.0.99 (all in `writeGms` unless noted; each item gives the behavior before, the behavior now, and what to change in your code). For valid input that is not listed here, the output is the same as before.

1. **An empty slot of an array is rejected at its own index.** This covers `mnes`, `cols` and `layers`; the result of `funProcLayers` was already checked this way. Before, an empty slot (`[a, , b]`, or an array made longer by its `length`) was skipped, so a borehole or a layer was missing from the file and the call still resolved. Now, for example, `invalid mnes[0].cols[0].layers[1].depthStart: must be a valid number`. An array with a single invalid element is reported at that element as well (before: `must be a non-empty array`). What to change: remove empty slots before the call, for example with `arr.filter(() => true)`.
2. **The input is read completely when the function is called.** Before, `mnes` was read step by step while the call was running, and a relative path was resolved at the time of the write, so a change made after the call (or inside `funProcLayers`) could end up in the file, or move the file to another folder. Now the data, `opt.funProcLayers` and the absolute form of `fpOut` are taken before the function returns; `readGms` also resolves its four paths at the call. What to change: code that completed `mnes` after the call must complete it before the call.
3. **A borehole without an `id` gets a running number over all boreholes of the call** (starting at 0). Before, it got its index within its own `cols`, so the first borehole of every element of `mnes` was written as `0`. With a single element of `mnes` nothing changes. What to change: give an `id` to each borehole if the names matter.
4. **The same `id` at another position is rejected.** Before, two boreholes of one call with the same `id` and a different `x`, `y` or `z` were both written, and the rows could no longer be told apart. Now the later one is reported, for example `invalid mnes[0].cols[2].id: must be unique unless x, y, z are the same`. Running numbers count too: a missing `id` that becomes `1` collides with a given `'1'` at another position. Boreholes with the same `id` and the same `x`, `y`, `z` are written as before. What to change: use a different `id` for each position.
5. **An `id` with a lone surrogate (half of a UTF-16 pair) is rejected** (`invalid mnes[0].cols[0].id: must be a well-formed string without lone surrogates`), also as `name` in the result of `funProcLayers`. Before, it was written as U+FFFD, so different ids could become the same. What to change: do not cut a string in the middle of a pair; `id.toWellFormed()` gives the text that was written before.
6. **An integer out of range is reported with the range**: `must be an integer from -9007199254740991 to 9007199254740991` (before: `must be an integer`), also in `readGms`. The accepted values are the same. What to change: only code that compares the message text.
7. **A temporary file that can not be removed after a failed write is listed in `err.leftovers`** (`[{ fp, error }]`; the message still holds no path). Before, it was left without any sign. What to change: nothing; you may remove the listed files.
8. **The writer never creates a folder.** Before, a parent folder that was removed between the check and the write was created again; now the call rejects with `can not write fpOut (ENOENT)`.


Changes since 1.0.82 (defect fixes: bad data used to be accepted silently and reported as success; code that relied on that may need a change). Both functions reject with an `Error` whose message contains only the parameter name, the line number or index and the expected kind, never the offending value or a path (for example `invalid fpTop line 5 column f: must be a valid number`, `invalid mnes[0].cols[2].layers[1].depthStart: must be a valid number`).

`readGms`

1. **Invalid values are rejected instead of being read as 0.** An empty or blank field, `-`, `NP`, any other text, `Infinity`, an out-of-range number such as `1e400`, `0x10` and a row with too few columns now reject. The real GMS sample files used by the tests (3.9 million rows per file) contain none of them: a cell that is not active is written with `Active` 0 and still has numeric top and bottom values. Integer columns (`id`, `k`, `i`, `j`, and the material number of the mat file) also reject decimals such as `1.5` (before: rounded to 2). The accepted number spellings are those of `isenum` of [wsemi](https://github.com/yuda-lyu/wsemi): decimal numbers with an optional sign and exponent.
2. **`Active` must be 0 or 1** (before: any text was read as 0 and any integer was accepted, while the cell test adds up the eight corner flags and compares the sum with 8).
3. **The top and bot files must have a row for every `id` of the mat file** (before: a missing row gave a cell with top 0, bottom 0 and inactive). Rows of top or bot whose `id` is not in the mat file are still ignored (not an error).
4. **The xyz file must have a data row with six valid numbers** (before: a missing row or column gave zeros for the origin and the cell size).
5. **File path arguments are checked** (before: a number was used as a file descriptor, and Node error messages with the path were passed on). An unreadable file is reported as `can not read fpTop (ENOENT)`.
6. **Contradictory data is rejected instead of being merged silently** (the message holds the line and the column names only, never the values): a duplicate `id` in the same file (`invalid fpMat line 6 column id: must be unique`, the same for fpTop and fpBot; `11`, `11.0` and `+11` are the same id), a duplicate `(i, j, k)` in the mat file, the `(i, j, k)` of a top or bot row that differs from the mat row of the same `id` (`invalid fpTop line 3 columns i, j, k: must equal those of fpMat for the same id`), and an `Active` of the top row that differs from the bot row of the same `id` (reported at the row of the top file). Before, the later row overwrote the earlier one, the `i, j, k` of top and bot and the `Active` of top were not used at all, so a contradiction between the three files was neither found nor reported. The real GMS sample files used by the tests contain none of these (the three files agree row by row).
7. **A file without a data row is rejected** (`invalid fpMat: must have a data row`, the same for fpTop and fpBot). Before, an empty or header-only mat file gave an empty mesh and was reported as success, which hid a truncated file.
8. **A runaway index is rejected**: the dense grid spanned by the minimum and maximum of `i`, `j`, `k` of the mat file may have at most 16,777,216 cells (`invalid fpMat: i, j, k must span at most 16777216 cells`). Before, a single outlier such as `9007199254740991` made the loop and the memory grow until the process died. The real sample (3,943,100 cells) is about a quarter of the limit.

`writeGms`

9. **Invalid numbers are rejected.** `x`, `y`, `z`, `depthStart` and `depthEnd` accept numbers and numeric strings only if they are valid finite numbers. `Infinity`, `'Infinity'`, `'0x10'`, `'1e400'`, `NaN`, empty text and the like reject (before: `Infinity` was written as `1.7976931348623157e+308`, `'0x10'` as 16), and so does a layer where `z - depthStart` or `z - depthEnd` overflows.
10. **`mat` and `type` of a layer** may be omitted (0 as before); when given they must be integers (before: `null`, `''`, `'abc'`, `1.5` and the like were written into the file as they were). Numeric strings are written as numbers.
11. **A borehole `id` that would break the comma separated row is rejected**: a comma, a double quote or a control character (newline, tab and so on). An `id` of another type than text or number (`NaN`, `Infinity`, boolean, object) is rejected as well (before: silently replaced by the index of the column). A missing `id` (`undefined`, `null`, `''`) still falls back to the index (after 1.0.99: to a running number, see item 3 above).
12. **The result of `opt.funProcLayers` must be a non-empty array of valid layers** (objects with `name`, `X`, `Y`, `depthStart`, `depthEnd`, `SoilID`, `HGUID`, `HorizonID`, checked like the input). Before, a function that forgot to `return` (or returned an empty or non-array value) made the borehole vanish from the file and `writeGms` still resolved, and a missing field was written as the text `undefined` or `NaN`. Nothing is written (and an existing `fpOut` stays as it was) when any check fails, because the whole input is checked before the file is written.
13. **`opt.funProcLayers` that is given but is not a function is rejected** (`invalid opt.funProcLayers: must be a function`; `''`, `0`, `false`, `{}` and the like included). Before, it was ignored silently and the layers were written unprocessed, so a mistyped option (for example a function name instead of the function) changed what is written without any sign. `undefined` and `null` still mean "not given". `opt` is read with `getOptReader` of wsemi: it must be a plain object (or omitted, `null` is treated as `{}`), and anything else (an array, a string, a number, an unreadable proxy) is rejected with `invalid opt: must be a readable object` (before: treated as no option). `opt.debug` and `opt.funLog` are removed together with the warning they controlled.
14. **The output file is replaced as a whole** (before: `fs.writeFileSync` straight into `fpOut`, so a failure in the middle, for example a full disk, left a half written file). The content is written to a temporary file next to `fpOut` (named `<fpOut name>.<id>.tmp`) and then renamed over `fpOut`; on any failure `fpOut` stays as it was (the old content, or not there) and the temporary file is removed (after 1.0.99: one that can not be removed is listed in `err.leftovers`, see item 7 above). All checks of the input still finish before any file is opened. Other effects: the parent folder of `fpOut` must exist (not created, as before: `can not write fpOut (ENOENT)`); an existing folder as `fpOut` is reported as `can not write fpOut (EISDIR)`; a link (symbolic link, junction) or a special item as `fpOut` is not written through and not replaced (`invalid fpOut: must be a file or not exist`).
15. **`fpOut` is checked** (before: a number was used as a file descriptor) and a write failure is reported as `can not write fpOut (ENOENT)` without the path. An error code outside the allow list of wsemi `getDiagBriefErr`, or no code at all, is reported as `UNKNOWN`. On Windows, a file name that ends with a dot or a space, or a reserved name without an extension such as `nul` or `con`, is rejected (`invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space`); before, a file was written that most other programs could not open or delete.
16. Error messages were rewritten in the format above (before: for example `col.x[abc] is not a number`, which echoed the value).

Unchanged on purpose: for valid input, what `readGms` returns and what `writeGms` writes are byte for byte the same as 1.0.82 (after 1.0.99: except the names of boreholes without an `id` when `mnes` has more than one element, see item 3 above). This includes the last row of each borehole (the `n+1`th row, which repeats the depth end of the last layer): its `SoilID`, `HGUID` and `HorizonID` are those of the last layer, which differs from the example in the format comment of the source (there the `HorizonID` of that row is 0).

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-mesh-gms/global.html).
