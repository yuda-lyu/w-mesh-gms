# w-mesh-gms
A tool for GMS data.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-mesh-gms.svg?style=flat)](https://npmjs.org/package/w-mesh-gms) 
[![license](https://img.shields.io/npm/l/w-mesh-gms.svg?style=flat)](https://npmjs.org/package/w-mesh-gms) 
[![npm download](https://img.shields.io/npm/dt/w-mesh-gms.svg)](https://npmjs.org/package/w-mesh-gms) 
[![npm download](https://img.shields.io/npm/dm/w-mesh-gms.svg)](https://npmjs.org/package/w-mesh-gms) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-mesh-gms.svg)](https://www.jsdelivr.com/package/npm/w-mesh-gms)

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-mesh-gms/global.html).

## Breaking changes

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
11. **A borehole `id` that would break the comma separated row is rejected**: a comma, a double quote or a control character (newline, tab and so on). An `id` of another type than text or number (`NaN`, `Infinity`, boolean, object) is rejected as well (before: silently replaced by the index of the column). A missing `id` (`undefined`, `null`, `''`) still falls back to the index.
12. **The result of `opt.funProcLayers` must be a non-empty array of valid layers** (objects with `name`, `X`, `Y`, `depthStart`, `depthEnd`, `SoilID`, `HGUID`, `HorizonID`, checked like the input). Before, a function that forgot to `return` (or returned an empty or non-array value) made the borehole vanish from the file and `writeGms` still resolved, and a missing field was written as the text `undefined` or `NaN`. Nothing is written (and an existing `fpOut` stays as it was) when any check fails, because the whole input is checked before the file is written.
13. **`opt.funProcLayers` that is given but is not a function is rejected** (`invalid opt.funProcLayers: must be a function`; `''`, `0`, `false`, `{}` and the like included). Before, it was ignored silently and the layers were written unprocessed, so a mistyped option (for example a function name instead of the function) changed what is written without any sign. `undefined` and `null` still mean "not given". `opt` is read with `getOptReader` of wsemi: it must be a plain object (or omitted, `null` is treated as `{}`), and anything else (an array, a string, a number, an unreadable proxy) is rejected with `invalid opt: must be a readable object` (before: treated as no option). `opt.debug` and `opt.funLog` are removed together with the warning they controlled.
14. **The output file is replaced as a whole** (before: `fs.writeFileSync` straight into `fpOut`, so a failure in the middle, for example a full disk, left a half written file). The content is written to a temporary file next to `fpOut` (named `<fpOut name>.<id>.tmp`) and then renamed over `fpOut`; on any failure `fpOut` stays as it was (the old content, or not there) and the temporary file is removed. All checks of the input still finish before any file is opened. Other effects: the parent folder of `fpOut` must exist (not created, as before: `can not write fpOut (ENOENT)`); an existing folder as `fpOut` is reported as `can not write fpOut (EISDIR)`; a link (symbolic link, junction) or a special item as `fpOut` is not written through and not replaced (`invalid fpOut: must be a file or not exist`).
15. **`fpOut` is checked** (before: a number was used as a file descriptor) and a write failure is reported as `can not write fpOut (ENOENT)` without the path. An error code outside the allow list of wsemi `getDiagBriefErr`, or no code at all, is reported as `UNKNOWN`.
16. Error messages were rewritten in the format above (before: for example `col.x[abc] is not a number`, which echoed the value).

Unchanged on purpose: for valid input, what `readGms` returns and what `writeGms` writes are byte for byte the same as 1.0.82. This includes the last row of each borehole (the `n+1`th row, which repeats the depth end of the last layer): its `SoilID`, `HGUID` and `HorizonID` are those of the last layer, which differs from the example in the format comment of the source (there the `HorizonID` of that row is 0).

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
