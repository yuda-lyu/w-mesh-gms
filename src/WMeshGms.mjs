import fs from 'fs'
import path from 'path'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import each from 'lodash-es/each.js'
import size from 'lodash-es/size.js'
import join from 'lodash-es/join.js'
import iseobj from 'wsemi/src/iseobj.mjs'
import isarr1 from 'wsemi/src/isarr1.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import ispm from 'wsemi/src/ispm.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import getDiagBriefErr from 'wsemi/src/getDiagBriefErr.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'


//GMS之ASCII檔(xyz、top、bot、mat)之欄位定義, 欄位名依檔案標題列, 各欄皆為必要欄且須為有效數字(真實樣本之全部數據列皆如此, 非作用格以Active欄為0表示, 無空白或記號字串之缺值表示)
let nameColsXyz = ['bottomleft_x', 'bottomleft_y', 'bottomleft_z', 'size_x', 'size_y', 'size_z']


//稠密格網(mat之i、j、k各自由最小至最大所張成之格數)之上限: 2^24格, 約為真實樣本3,943,100格之4.3倍(讀該樣本已需約7.5GB記憶體, 故此上限於實務上不會擋下合法輸入); 超過者視為離群或失控之索引, 於配置格網之前拒絕
let MAX_CELLS = 16777216


//寫入孔號(name)不得含: 逗號(分欄)、雙引號、控制字元(含換行與tab), 否則會使以逗號分欄之列錯欄(本檔寫出時不加引號)
function hasBadName(s) {
    return Array.from(s).some((ch) => {
        let c = ch.codePointAt(0)
        return c === 44 || c === 34 || c < 32 || c === 127 //逗號,雙引號,0x00~0x1f,0x7f
    })
}


//檔案系統錯誤之代碼, 取wsemi getDiagBriefErr之白名單(單一定義, 不另寫等價實作), 無代碼或不在白名單者為UNKNOWN
function getErrCode(err) {
    return getDiagBriefErr(err).errCode || 'UNKNOWN'
}


function chkFp(fp, name) {
    let msg = chkPath(fp, name)
    if (msg !== '') {
        throw new Error(msg)
    }
}


//轉為絕對路徑: 於進入函數時取一次, 其後工作目錄改變亦不影響; act為'read'或'write', 工作目錄取不到者以固定詞彙與錯誤碼回報, 不帶路徑
//path.resolve會去除結尾之分隔字元與'.', 使'out.csv/'變成檔案'out.csv', 故最末段為空、'.'、'..'者(資料夾之寫法)補回分隔字元, 仍由讀寫端照資料夾處理
function toFpAbs(fp, name, act) {
    try {
        let r = path.resolve(fp)
        return /^\.{0,2}_$/.test(path.basename(`${fp}_`)) ? r + path.sep : r
    }
    catch (err) {
        throw new Error(`can not ${act} ${name} (${getErrCode(err)})`)
    }
}


//寫入前檢查fpOut(已為絕對路徑): 上層須為既存之資料夾(不自動建立, 同1.0.82), fpOut不得為既存之資料夾; 失敗以固定詞彙與錯誤碼回報, 不帶路徑
function chkFpOut(fpAbs) {
    let code = ''
    try {
        if (!fs.statSync(path.dirname(fpAbs)).isDirectory()) {
            code = 'ENOTDIR'
        }
    }
    catch (err) {
        code = getErrCode(err)
    }
    if (code === '') {
        try {
            if (fs.lstatSync(fpAbs).isDirectory()) {
                code = 'EISDIR'
            }
        }
        catch (err) {
            //fpOut不存在或無法查詢者, 交由寫入端判定
        }
    }
    if (code !== '') {
        throw new Error(`can not write fpOut (${code})`)
    }
}


//讀取檔案文字, 失敗時以固定詞彙與錯誤碼回報, 不帶路徑
function readText(fp, name) {
    try {
        return fs.readFileSync(fp, 'utf8')
    }
    catch (err) {
        throw new Error(`can not read ${name} (${getErrCode(err)})`)
    }
}


//逐行走訪數據列: 第一個非空白行為標題列(不採用), 其後各非空白行依逗號分欄, 呼叫fun(vs, line), vs為各欄原字串, line為檔案內行號(1起算, 含空白行)
//fun回傳false時停止
function eachRow(c, fun) {
    let ls = c.split('\n')
    let hasHead = false
    for (let n = 0; n < ls.length; n++) {
        let s = ls[n].trim()
        if (s === '') {
            continue
        }
        if (!hasHead) {
            hasHead = true
            continue
        }
        if (fun(s.split(','), n + 1) === false) {
            break
        }
    }
}


//非整數之說明: 為有效數字而超出可精確表示之整數範圍者, 另指出允許範圍(只說須為整數, 使用者看不出錯在何處)
function getMsgInt(v) {
    let n = Number.MAX_SAFE_INTEGER
    if (isenum(v) && Math.abs(Number(v)) > n) {
        return `must be an integer from ${-n} to ${n}`
    }
    return 'must be an integer'
}


//取第col欄之整數, 無效即拋錯(不帶值)
function getInt(vs, col, name, line, colName) {
    if (!iseint(vs[col])) {
        throw new Error(`invalid ${name} line ${line} column ${colName}: ${getMsgInt(vs[col])}`)
    }
    return Number(vs[col])
}


//取第col欄之有效數字, 無效即拋錯(不帶值)
function getNum(vs, col, name, line, colName) {
    if (!isenum(vs[col])) {
        throw new Error(`invalid ${name} line ${line} column ${colName}: must be a valid number`)
    }
    return Number(vs[col])
}


//取第col欄之作用旗標, 只收0或1
function getActive(vs, col, name, line, colName) {
    let b = iseint(vs[col])
    let n = b ? Number(vs[col]) : NaN
    if (n !== 0 && n !== 1) {
        throw new Error(`invalid ${name} line ${line} column ${colName}: must be one of 0, 1`)
    }
    return n
}


//檢查各數據列之欄數
function chkNumCols(vs, nCol, name, line) {
    if (size(vs) < nCol) {
        throw new Error(`invalid ${name} line ${line}: must have at least ${nCol} columns`)
    }
}


//檢查id於同檔內不重複(以轉換後之整數比對, '11'、'11.0'、'+11'為同一id), 重複者於其後之列拒絕, 不讓後一列靜默覆寫前一列
function chkUniqueId(kp, id, name, line) {
    if (Object.prototype.hasOwnProperty.call(kp, id)) {
        throw new Error(`invalid ${name} line ${line} column id: must be unique`)
    }
}


//檢查檔案至少有一列數據(截斷或空之檔不可當成合法之空網格而回報成功)
function chkHasRow(kp, name) {
    if (size(kp) === 0) {
        throw new Error(`invalid ${name}: must have a data row`)
    }
}


function readXyz(fp, name) {
    // bottomleft_x, bottomleft_y, bottomleft_z, size_x, size_y, size_z
    // 311500.0, 2722500.0, -20.0, 100, 100, 1
    let c = readText(fp, name)
    let kp = null
    eachRow(c, (vs, line) => {
        chkNumCols(vs, 6, name, line)
        let ns = map(nameColsXyz, (colName, col) => {
            return getNum(vs, col, name, line, colName)
        })
        kp = {
            blx: ns[0],
            bly: ns[1],
            z: ns[2],
            sx: ns[3],
            sy: ns[4],
            sz: ns[5],
        }
        return false //只採用第一列
    })
    if (kp === null) {
        throw new Error(`invalid ${name}: must have a data row`)
    }
    return kp
}


function readMat(fp, name) {
    // no, "id", "k", "i", "j", "f"
    // 1, 1, 1, 1, 1, 1
    // 2, 2, 1, 1, 2, 1
    // 3, 3, 1, 1, 3, 1
    let c = readText(fp, name)
    let kp = {}
    let ss = new Set() //已出現之(i, j, k)
    eachRow(c, (v, line) => {
        chkNumCols(v, 6, name, line)
        let id = getInt(v, 1, name, line, 'id')
        let k = getInt(v, 2, name, line, 'k')
        let i = getInt(v, 3, name, line, 'i')
        let j = getInt(v, 4, name, line, 'j')
        let mat = getInt(v, 5, name, line, 'f')
        chkUniqueId(kp, id, name, line)
        let key = `${i}-${j}-${k}`
        if (ss.has(key)) {
            throw new Error(`invalid ${name} line ${line} columns i, j, k: must be unique`)
        }
        ss.add(key)
        kp[id] = { id, i, j, k, mat, line }
    })
    chkHasRow(kp, name)
    return kp
}


function readTopBot(fp, name, key) {
    // no, "id", "k", "i", "j", "f", "Active"
    // 1, 1, 1, 1, 1, 29.0, 0
    // 2, 2, 1, 1, 2, 29.0, 0
    // 3, 3, 1, 1, 3, 29.0, 0
    let c = readText(fp, name)
    let kp = {}
    eachRow(c, (v, line) => {
        chkNumCols(v, 7, name, line)
        let id = getInt(v, 1, name, line, 'id')
        let k = getInt(v, 2, name, line, 'k')
        let i = getInt(v, 3, name, line, 'i')
        let j = getInt(v, 4, name, line, 'j')
        let value = getNum(v, 5, name, line, 'f')
        let active = getActive(v, 6, name, line, 'Active')
        chkUniqueId(kp, id, name, line)
        kp[id] = {
            id,
            i,
            j,
            k,
            [key]: value,
            active,
            line,
        }
    })
    chkHasRow(kp, name)
    return kp
}


/**
 * 讀取GMS的ASCII檔
 *
 * 各檔之第一個非空白行為標題列(不採用)，其後各非空白行依逗號分欄，各數值欄之前後空白不影響，欄數多於所需者多出之欄不採用。
 * xyz檔只採用標題後第一列(bottomleft_x, bottomleft_y, bottomleft_z, size_x, size_y, size_z，共6欄)；
 * top、bot檔各列為no, id, k, i, j, f, Active(共7欄，f為頂或底之高程，Active只收0或1)；mat檔各列為no, id, k, i, j, f(共6欄，f為材料編號)；
 * id、k、i、j、f(mat)、Active須為整數(id、k、i、j、f(mat)之允許範圍為-9007199254740991至9007199254740991，超出者以錯誤回報)，f(top、bot)與xyz各欄須為有效數字，有效數字之寫法同wsemi之isenum(十進位，可帶正負號與科學記號，轉換後須為有限數)。
 * 非作用格以Active為0表示(其top、bot仍為有效數值)，空白、'-'、'NP'、缺欄、'Infinity'、'0x10'等皆非合法之缺值表示，不會被當成0，而是以錯誤回報。
 * top、bot檔須對mat檔之每個id皆有一列(mat檔之格子於top或bot缺列時以錯誤回報，不補0)；top、bot內多出之id(mat沒有者)不採用，也不是錯誤。
 * 各檔(xyz、top、bot、mat)皆須至少有一列數據，只有標題列或為空者以錯誤回報(不回傳空網格)。
 * 矛盾或失控之輸入以錯誤回報(不擇一採用、不靜默覆寫)：同檔內id重複(以轉換後之整數比對，'11'與'11.0'為同一id)、mat內(i, j, k)重複、top或bot與mat之同id其i、j、k不同、top與bot之同id其Active不同、mat之i、j、k各自由最小至最大所張成之格數超過16777216(2^24，約為真實樣本3,943,100格之4.3倍)；
 * 檢查順序為檔案內容(依xyz、top、bot、mat之序，同檔依列序)、mat之索引範圍、逐id之核對(缺列、位置、Active)，同時有多處矛盾時只回報先檢出之一處。
 * 錯誤訊息只含參數名、檔案內行號與欄名(行號含空白行)，不含檔案內之值與路徑，格式如: invalid fpTop line 5 column f: must be a valid number。
 * 四個路徑於呼叫當下即轉為絕對路徑，其後工作目錄改變不影響所讀之檔。
 * 雖回傳Promise，讀檔與解析於呼叫當下同步完成，大檔會占用執行緒直到讀完，其間同一執行緒之其他工作皆無法進行；於服務中使用請放到工作執行緒(worker_threads)或子行程執行。
 *
 * @param {String} fpXyz 輸入xyz檔案位置字串
 * @param {String} fpTop 輸入top檔案位置字串
 * @param {String} fpBot 輸入bot檔案位置字串
 * @param {String} fpMat 輸入mat檔案位置字串
 * @return {Promise} 回傳Promise，resolve回傳{ nodes, eles }(各為物件陣列)，reject回傳Error物件(檔案路徑無效、檔案無法讀取或內容無效時)
 * @example
 *
 * let fpXyz = './_mesh/sample_xyz.txt'
 * let fpTop = './_mesh/sample_top.txt'
 * let fpBot = './_mesh/sample_bot.txt'
 * let fpMat = './_mesh/sample_mat.txt'
 * wmg.readGms(fpXyz, fpTop, fpBot, fpMat)
 *     .then((res) => {
 *         console.log(res)
 *         console.log('finish.')
 *     })
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 */
async function readGms(fpXyz, fpTop, fpBot, fpMat) {

    //check, 先檢查全部路徑再讀檔
    chkFp(fpXyz, 'fpXyz')
    chkFp(fpTop, 'fpTop')
    chkFp(fpBot, 'fpBot')
    chkFp(fpMat, 'fpMat')

    //轉為絕對路徑, 四個路徑於讀第一個檔案之前以同一工作目錄解析
    fpXyz = toFpAbs(fpXyz, 'fpXyz', 'read')
    fpTop = toFpAbs(fpTop, 'fpTop', 'read')
    fpBot = toFpAbs(fpBot, 'fpBot', 'read')
    fpMat = toFpAbs(fpMat, 'fpMat', 'read')

    // console.log('reading...xyz')
    let vxyz = readXyz(fpXyz, 'fpXyz')
    // console.log('vxyz', vxyz)

    // console.log('reading...top')
    let vtop = readTopBot(fpTop, 'fpTop', 'top')
    // console.log('vtop[1]', vtop[1])

    // console.log('reading...bot')
    let vbot = readTopBot(fpBot, 'fpBot', 'bot')
    // console.log('vbot[1]', vbot[1])

    // console.log('reading...mat')
    let vmat = readMat(fpMat, 'fpMat')
    // console.log('vmat[1]', vmat[1])

    //min, max, 以mat之索引張成稠密格網, 格數超過上限者(離群或失控之索引)於配置格網與逐id核對之前拒絕
    let iMin = Infinity
    let iMax = -Infinity
    let jMin = Infinity
    let jMax = -Infinity
    let kMin = Infinity
    let kMax = -Infinity
    each(vmat, (v) => {
        iMin = Math.min(iMin, v.i)
        iMax = Math.max(iMax, v.i)
        jMin = Math.min(jMin, v.j)
        jMax = Math.max(jMax, v.j)
        kMin = Math.min(kMin, v.k)
        kMax = Math.max(kMax, v.k)
    })
    if ((iMax - iMin + 1) * (jMax - jMin + 1) * (kMax - kMin + 1) > MAX_CELLS) {
        throw new Error(`invalid fpMat: i, j, k must span at most ${MAX_CELLS} cells`)
    }

    //mat之每個id, top與bot皆須有對應列(缺列不補0), 且其i、j、k與mat相同、top與bot之Active相同(矛盾者拒絕, 不擇一採用)
    each(vmat, (v, id) => {
        if (!Object.prototype.hasOwnProperty.call(vtop, id)) {
            throw new Error(`invalid fpTop: must have a row for every id of fpMat`)
        }
        if (!Object.prototype.hasOwnProperty.call(vbot, id)) {
            throw new Error(`invalid fpBot: must have a row for every id of fpMat`)
        }
        let t = vtop[id]
        let b = vbot[id]
        if (t.i !== v.i || t.j !== v.j || t.k !== v.k) {
            throw new Error(`invalid fpTop line ${t.line} columns i, j, k: must equal those of fpMat for the same id`)
        }
        if (b.i !== v.i || b.j !== v.j || b.k !== v.k) {
            throw new Error(`invalid fpBot line ${b.line} columns i, j, k: must equal those of fpMat for the same id`)
        }
        if (t.active !== b.active) {
            throw new Error(`invalid fpTop line ${t.line} column Active: must equal that of fpBot for the same id`)
        }
    })

    //merge
    // console.log('merging...')
    let kpEle = {}
    each(vmat, (v, id) => {
        let top = vtop[id].top
        let bot = vbot[id].bot
        let active = vbot[id].active
        let key = `${v.i}-${v.j}-${v.k}`
        kpEle[key] = {
            id: v.id,
            i: v.i,
            j: v.j,
            k: v.k,
            top,
            bot,
            mat: v.mat,
            active,
        }
    })
    // console.log(`kpEle['1-1-1']`, kpEle['1-1-1'])

    //nodes, kpNode
    let nodes = []
    let kpNode = {}
    if (true) {

        let indn = 0
        for (let _k = kMax; _k >= kMin; _k--) {
            for (let i = iMin; i <= iMax; i++) {
                for (let j = jMin; j <= jMax; j++) {

                    let k = kMax - _k + 1
                    let keyOri = `${i}-${j}-${_k}`
                    let keyNew = `${i}-${j}-${k}`

                    let ele = get(kpEle, keyOri, {})

                    //將元素視為左下節點(tecplot的節點才可給參數), 故座標須平移半格, i,j最末端不處理, 因此x,y向長寬會少sx與sy
                    let x = vxyz.blx + (i + 0.5) * vxyz.sx
                    let y = vxyz.bly + (j + 0.5) * vxyz.sy
                    let z = get(ele, 'bot', 0)
                    let mat = get(ele, 'mat', 0)
                    let active = get(ele, 'active', 0)

                    indn++
                    let node = {
                        indn,
                        key: keyNew,
                        x,
                        y,
                        z,
                        mat, //tecplot的節點才可給參數
                        active,
                    }
                    nodes.push(node)
                    kpNode[keyNew] = node

                    //若為最頂部, 則取top出來添加節點
                    if (_k === kMin) {

                        keyNew = `${i}-${j}-${k + 1}`

                        z = get(ele, 'top', 0)

                        indn++
                        let node = {
                            indn,
                            key: keyNew,
                            x,
                            y,
                            z,
                            mat, //tecplot的節點才可給參數
                            active,
                        }
                        nodes.push(node)
                        kpNode[keyNew] = node

                    }

                }
            }
        }

    }
    // console.log('nodes[0]', nodes[0])
    // console.log(`kpNode['1-1-1']`, kpNode['1-1-1'])

    //eles
    let eles = []
    if (true) {

        //將元素視為左下節點, 故座標須平移半格, i,j,k最末端不處理, 因此x,y向元素各-1
        let inde = 0
        for (let _k = kMax; _k >= kMin; _k--) {
            for (let i = iMin; i <= iMax - 1; i++) {
                for (let j = jMin; j <= jMax - 1; j++) {

                    let k = kMax - _k + 1
                    let key000 = `${i}-${j}-${k}`
                    let key100 = `${i + 1}-${j}-${k}`
                    let key110 = `${i + 1}-${j + 1}-${k}`
                    let key010 = `${i}-${j + 1}-${k}`
                    let key001 = `${i}-${j}-${k + 1}`
                    let key101 = `${i + 1}-${j}-${k + 1}`
                    let key111 = `${i + 1}-${j + 1}-${k + 1}`
                    let key011 = `${i}-${j + 1}-${k + 1}`

                    let active000 = get(kpNode, `${key000}.active`, 0)
                    let active100 = get(kpNode, `${key100}.active`, 0)
                    let active110 = get(kpNode, `${key110}.active`, 0)
                    let active010 = get(kpNode, `${key010}.active`, 0)
                    let active001 = get(kpNode, `${key001}.active`, 0)
                    let active101 = get(kpNode, `${key101}.active`, 0)
                    let active111 = get(kpNode, `${key111}.active`, 0)
                    let active011 = get(kpNode, `${key011}.active`, 0)
                    let active = active000 + active100 + active110 + active010 + active001 + active101 + active111 + active011
                    if (active !== 8) {
                        continue
                    }

                    inde++
                    let ele = {
                        inde,
                        // kds: {
                        //     key000,
                        //     key100,
                        //     key110,
                        //     key010,
                        //     key001,
                        //     key101,
                        //     key111,
                        //     key011,
                        // },
                        nodes: [
                            get(kpNode, `${key000}.indn`, 0),
                            get(kpNode, `${key100}.indn`, 0),
                            get(kpNode, `${key110}.indn`, 0),
                            get(kpNode, `${key010}.indn`, 0),
                            get(kpNode, `${key001}.indn`, 0),
                            get(kpNode, `${key101}.indn`, 0),
                            get(kpNode, `${key111}.indn`, 0),
                            get(kpNode, `${key011}.indn`, 0),
                        ],
                        mat: get(kpNode, `${key000}.mat`, 0),
                    }
                    eles.push(ele)

                }
            }
        }

    }
    // console.log('eles[0]', eles[0])

    return {
        nodes,
        eles,
    }
}


//檢查孔號(name)並回傳其字串, 須為非空字串或有效數字, 且不含hasBadName所列之字元與孤立之代理碼元(寫成UTF-8時會變成U+FFFD, 使不同孔號變成相同)
function chkName(v, name) {
    let s = ''
    if (typeof v === 'string' && v !== '') {
        s = v
    }
    else if (typeof v === 'number' && isenum(v)) {
        s = String(v)
    }
    else {
        throw new Error(`invalid ${name}: must be a non-empty string or a valid number`)
    }
    if (hasBadName(s)) {
        throw new Error(`invalid ${name}: must not contain a comma, a double quote or a control character`)
    }
    if (!s.isWellFormed()) {
        throw new Error(`invalid ${name}: must be a well-formed string without lone surrogates`)
    }
    return s
}


//檢查有效數字並回傳數值(檢測之值即使用之值)
function chkNum(v, name) {
    if (!isenum(v)) {
        throw new Error(`invalid ${name}: must be a valid number`)
    }
    return Number(v)
}


//檢查整數並回傳數值(檢測之值即使用之值)
function chkInt(v, name) {
    if (!iseint(v)) {
        throw new Error(`invalid ${name}: ${getMsgInt(v)}`)
    }
    return Number(v)
}


//檢查並整理外部funProcLayers回傳之各層, 須為非空陣列且各層皆為物件, 其各欄位之要求同寫出時所用
function chkProcLayers(rs, name) {
    if (!Array.isArray(rs) || size(rs) === 0) {
        throw new Error(`invalid ${name}: must be a non-empty array`)
    }
    let r = []
    for (let k = 0; k < rs.length; k++) {
        let v = rs[k]
        let nm = `${name}[${k}]`
        if (v === null || typeof v !== 'object' || Array.isArray(v)) {
            throw new Error(`invalid ${nm}: must be an object`)
        }
        r.push({
            name: chkName(v.name, `${nm}.name`),
            X: chkNum(v.X, `${nm}.X`),
            Y: chkNum(v.Y, `${nm}.Y`),
            depthStart: chkNum(v.depthStart, `${nm}.depthStart`),
            depthEnd: chkNum(v.depthEnd, `${nm}.depthEnd`),
            SoilID: chkInt(v.SoilID, `${nm}.SoilID`),
            HGUID: chkInt(v.HGUID, `${nm}.HGUID`),
            HorizonID: chkInt(v.HorizonID, `${nm}.HorizonID`),
        })
    }
    return r
}


//讀出一孔並檢查, 回傳其各層(欄位即寫出所用者); 各鍵只讀取一次, seq為該孔於本次呼叫全部孔之流水號(0起算), kpId為本次呼叫已出現之孔號與其座標
function parseCol(col, nameCol, seq, kpId) {

    //id, 不可含逗號(分隔符號)、雙引號、控制字元與孤立之代理碼元, 缺漏時以流水號代替(各組mnes之cols各自由0起算, 以cols之索引代替則各組之孔會同名)
    let id = get(col, 'id', null)
    if (id === null || id === '') {
        id = String(seq)
    }
    else {
        id = chkName(id, `${nameCol}.id`)
    }

    //X
    let X = chkNum(get(col, 'x', null), `${nameCol}.x`)

    //Y
    let Y = chkNum(get(col, 'y', null), `${nameCol}.y`)

    //Z
    let Z = chkNum(get(col, 'z', null), `${nameCol}.z`)

    //輸出檔只以孔號辨識各孔, 不同位置之孔同名者寫出後無從分辨, 故於後出現者拒絕; 座標皆相同者為同一孔分次給入, 照舊寫出
    let p = kpId.get(id)
    if (p !== undefined && (p.X !== X || p.Y !== Y || p.Z !== Z)) {
        throw new Error(`invalid ${nameCol}.id: must be unique unless x, y, z are the same`)
    }
    kpId.set(id, { X, Y, Z })

    //layers, 以索引逐一走訪, 空格視為無效之層
    let layers = get(col, 'layers', [])
    if (!isarr1(layers)) {
        throw new Error(`invalid ${nameCol}.layers: must be a non-empty array`)
    }

    //rs
    let rs = []
    let n = layers.length
    for (let k = 0; k < n; k++) {

        let layer = layers[k]
        let nameLayer = `${nameCol}.layers[${k}]`

        //ds
        let ds = chkNum(get(layer, 'depthStart', null), `${nameLayer}.depthStart`)

        //de
        let de = chkNum(get(layer, 'depthEnd', null), `${nameLayer}.depthEnd`)

        //Z1
        let Z1 = Z - ds //Z朝上為正, Z-depthStart為樣本頂部之高程
        if (!isenum(Z1)) {
            throw new Error(`invalid ${nameLayer}.depthStart: must keep z - depthStart finite`)
        }

        //Z2
        let Z2 = Z - de //Z朝上為正, Z-depthEnd為樣本底部之高程
        if (!isenum(Z2)) {
            throw new Error(`invalid ${nameLayer}.depthEnd: must keep z - depthEnd finite`)
        }

        //mat, type, 缺鍵補0, 有給者須為整數
        let mat = chkInt(get(layer, 'mat', 0), `${nameLayer}.mat`)
        let type = chkInt(get(layer, 'type', 0), `${nameLayer}.type`)

        //SoilID, HGUID, HorizonID
        let SoilID = mat
        let HGUID = mat
        let HorizonID = type

        //push, 起訖深度為高程取負號(朝下為正, 非由孔口起算), 提供給外部funProcLayers處理, 例如使用mergeByDepthStartEnd進行同質合併
        rs.push({ name: id, X, Y, depthStart: -Z1, depthEnd: -Z2, SoilID, HGUID, HorizonID })

    }

    return rs
}


//讀出mnes之全部孔並檢查, 回傳待寫出之各孔[{ nameCol, rs, isLast }], isLast為該孔是否為該組mne之最末孔; 全程同步, 回傳後不再讀取mnes
//以索引逐一走訪, 空格視為無效元素; 遇第一處無效即停止, 於清單末放入{ err }, 由寫出端輪到該處時才拋出(其前各孔之funProcLayers照常呼叫)
function parseMnes(mnes) {
    let items = []
    let kpId = new Map()
    let seq = 0
    try {
        let ni = mnes.length
        for (let i = 0; i < ni; i++) {
            let mne = mnes[i]
            let nameMne = `mnes[${i}]`

            //check, name不讀取亦不檢查(gms內沒有寫入name之規格)
            if (!iseobj(mne)) {
                throw new Error(`invalid ${nameMne}: must be a non-empty object`)
            }

            //cols
            let cols = get(mne, 'cols', [])
            if (!isarr1(cols)) {
                throw new Error(`invalid ${nameMne}.cols: must be a non-empty array`)
            }

            let nk = cols.length
            for (let k = 0; k < nk; k++) {
                let nameCol = `${nameMne}.cols[${k}]`
                let rs = parseCol(cols[k], nameCol, seq, kpId)
                items.push({ nameCol, rs, isLast: k === nk - 1 })
                seq++
            }
        }
    }
    catch (err) {
        items.push({ err })
    }
    return items
}


//產生一孔之各列字串, n層為n+1列
function toRows(rs) {
    let ls = map(rs, (v) => {
        //各列數據, 起始深度depthStart要再轉朝上為正
        return `${v.name},${v.X},${v.Y},${-v.depthStart},${v.SoilID},${v.HGUID},${v.HorizonID}` + '\n'
    })

    //自動補孔底深度樣本, 結束深度depthEnd要再轉朝上為正
    let v = rs[rs.length - 1]
    ls.push(`${v.name},${v.X},${v.Y},${-v.depthEnd},${v.SoilID},${v.HGUID},${v.HorizonID}` + '\n')

    return join(ls, '')
}


/**
 * 輸出數據至GMS檔案
 *
 * 全部數據檢查通過後才寫檔(任一孔或任一層無效時，不會建立或改動fpOut)。
 * 輸入於呼叫當下全部讀完：mnes之內容、opt.funProcLayers與由fpOut轉成之絕對路徑皆於函數返回前取得，其後(含於funProcLayers內)改動傳入之物件或工作目錄，皆不影響輸出。
 * 整檔取代：先寫入同資料夾之暫存檔(檔名為「輸出檔名.識別.tmp」，由wsemi fsWriteTextAtomic建立)，完整寫完才取代fpOut，寫入失敗或取代失敗則清除暫存檔；無法清除者列於err.leftovers(陣列，各元素為{ fp, error }，fp為殘留檔之路徑，error為無法清除之原因)，已清除者沒有此屬性。失敗時fpOut維持原狀(原內容或不存在)，不留半份之fpOut。
 * fpOut之上層資料夾須已存在(不自動建立)，fpOut為既存之資料夾時以'can not write fpOut (EISDIR)'回報；fpOut為連結(符號連結、junction)或特殊項目時不經之寫入亦不取代，以'invalid fpOut: must be a file or not exist'回報。
 * Windows上，fpOut之檔名不得以點或半形空白結尾，亦不得為不帶副檔名之保留名(如nul、con)，以'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'回報。
 * 每孔n層輸出n+1列，第n+1列(孔底)之depth取最末層之結束深度，其SoilID、HGUID、HorizonID沿用最末層(與下列舊版格式註解範例之孔底列HorizonID為0不同)。
 * mnes與各組之cols、layers及funProcLayers之回傳值皆以索引逐一檢查，空格(如[a, , b]或刪除元素後所留者)為無效元素，以錯誤回報，不略過。各組之name不寫入檔案，不讀取亦不檢查，可不給。
 * 孔號id須為非空字串或有效數字，且不可含逗號、雙引號與控制字元(含換行與tab)，這些字元會使以逗號分欄之列錯欄(本函數寫出時不加引號)，故拒絕；亦不可含孤立之代理碼元(寫成UTF-8時會變成U+FFFD)，以'invalid mnes[0].cols[0].id: must be a well-formed string without lone surrogates'回報。
 * 孔號缺漏(undefined、null、空字串)時，以該孔於本次呼叫全部孔之流水號代替(由0起算，依mnes與cols之順序，已給孔號者亦計入)。
 * 輸出檔只以孔號辨識各孔，故同一次呼叫內孔號相同(以寫出之字串比對，數字1與'1'相同，流水號亦計入)而x、y、z任一不同者，於後出現之孔以'invalid mnes[0].cols[2].id: must be unique unless x, y, z are the same'回報；三者皆相同者照舊寫出。
 * x、y、z與各層之depthStart、depthEnd須為有效數字(十進位，可帶正負號與科學記號，轉換後須為有限數，'Infinity'、'0x10'、空白與記號字串皆無效)，且z - depthStart與z - depthEnd須仍為有限數。
 * 各層之depthStart、depthEnd為由孔口起算之深度(朝下為正)，寫出之Z欄為高程，即z - depthStart與z - depthEnd。
 * 各層之mat與type缺漏(undefined)時為0，有給者須為整數，允許範圍為-9007199254740991至9007199254740991；寫出之SoilID與HGUID取mat，HorizonID取type。
 * 傳入opt.funProcLayers之各層為{ name, X, Y, depthStart, depthEnd, SoilID, HGUID, HorizonID }，其depthStart、depthEnd為高程取負號(朝下為正)，不是mnes內由孔口起算之深度，回傳時須用同一定義：由孔口起算之深度d，其值為d - z；反之，高程為-depthStart，由孔口起算之深度為depthStart + z。
 * 外部處理分層opt.funProcLayers回傳值須為非空陣列，其各元素須為物件並含name、X、Y、depthStart、depthEnd、SoilID、HGUID、HorizonID(要求同上，數值或數字字串皆可，寫出時以轉換後之數值為準)，
 * 忘記return、回傳空陣列或回傳非陣列者皆拒絕(否則該孔會整個消失且回報成功)。
 * opt須為一般物件(未給或null視為{})；opt.funProcLayers決定寫出哪些資料，給了而非函數即拒絕('invalid opt.funProcLayers: must be a function'，空字串、0、false、{}等亦然)，不視為未給；opt非一般物件(陣列、字串、數字等)或不可讀者拒絕('invalid opt: must be a readable object')；opt.funProcLayers為undefined或null視為未給。
 * 錯誤訊息只含參數名與索引，不含輸入值與路徑，格式如: invalid mnes[0].cols[2].layers[1].depthStart: must be a valid number。
 *
 * @param {Object|Array} mnes 輸入數據物件或陣列，輸入物件須包含cols(各孔之非空陣列，各孔為{ id, x, y, z, layers }，各層為{ depthStart, depthEnd, mat, type })，輸入陣列時則各元素為此種物件
 * @param {String} fpOut 輸入儲存檔案位置字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.funProcLayers=null] 輸入交由外部處理分層函數，每孔呼叫一次，輸入該孔之各層並須回傳各層(非空陣列，可為Promise)，其depthStart、depthEnd為高程取負號，例如可通過mergeByDepthStartEnd進行同質合併，給了而非函數即拒絕，預設null
 * @return {Promise} 回傳Promise，resolve回傳null，reject回傳Error物件(輸入無效或檔案無法寫入時；寫入失敗且暫存檔無法清除者另帶leftovers)
 * @example
 *
 * let name = 'abc'
 * let cols = [...]
 * let fpOut = '{path of file}'
 *
 * console.log('writing...')
 * writeGms({ name, cols }, fpOut)
 *     .then((r) => {
 *         console.log('finish.')
 *     })
 *     .catch((err) => {
 *         console.log(err)
 *     })
 *
 * //funProcLayers: 於孔口起算深度5處分層, 其下改為材料9
 * let z = 30 //孔口高程
 * let col = { id: 'BH-1', x: 100, y: 200, z, layers: [{ depthStart: 0, depthEnd: 12, mat: 3, type: 1 }] }
 * let funProcLayers = (ls) => {
 *     let v = ls[0] //v.depthStart為-30, v.depthEnd為-18
 *     let d = 5 - z //孔口起算深度5, 即高程25, 其值為-25
 *     return [
 *         { ...v, depthEnd: d },
 *         { ...v, depthStart: d, SoilID: 9, HGUID: 9 },
 *     ]
 * }
 * writeGms({ cols: [col] }, fpOut, { funProcLayers })
 * //name,X,Y,Z,SoilID,HGUID,HorizonID
 * //BH-1,100,200,30,3,3,1
 * //BH-1,100,200,25,9,9,1
 * //BH-1,100,200,18,9,9,1
 *
 */
async function writeGms(mnes, fpOut, opt = {}) {

    //GMS格式使用: Borehole data
    //http://gmsdocs.aquaveo.com/GMS_User_Manual_10.0_volume4.pdf

    //舊版標題: Name(孔號名稱) X Y Z(分層深度) SoilID(分類編號) HGUID(分類編號) HorizonID
    //新版標題有變更: SoilID->HGUID, HGUID->MaterialID

    //舊版數據格式範例:
    //Name X Y Z SoilID HGUID HorizonID
    //BH-D02 309253.1208 2797847.883 8.65 1 1 27
    //BH-D02 309253.1208 2797847.883 8.43 2 2 26
    //BH-D02 309253.1208 2797847.883 8.03 6 6 25
    //BH-D02 309253.1208 2797847.883 3.45 4 4 24
    //BH-D02 309253.1208 2797847.883 3.1 6 6 22
    //BH-D02 309253.1208 2797847.883 2.35 4 4 20
    //BH-D02 309253.1208 2797847.883 1.65 6 6 19
    //BH-D02 309253.1208 2797847.883 -0.45 4 4 18
    //BH-D02 309253.1208 2797847.883 -1.35 6 6 17
    //BH-D02 309253.1208 2797847.883 -2.05 4 4 14
    //BH-D02 309253.1208 2797847.883 -2.7 6 6 12
    //BH-D02 309253.1208 2797847.883 -4.15 4 4 11
    //BH-D02 309253.1208 2797847.883 -5.0 6 6 9
    //BH-D02 309253.1208 2797847.883 -7.05 7 7 7
    //BH-D02 309253.1208 2797847.883 -8.65 8 8 5
    //BH-D02 309253.1208 2797847.883 -9.15 7 7 2
    //BH-D02 309253.1208 2797847.883 -9.85 8 8 1
    //BH-D02 309253.1208 2797847.883 -21.35 8 8 0
    //BH-D03 309275.1323 2797812.463 9.01 1 1 27
    //BH-D03 309275.1323 2797812.463 8.91 2 2 26
    //BH-D03 309275.1323 2797812.463 8.79 6 6 25
    //BH-D03 309275.1323 2797812.463 6.46 4 4 24
    //BH-D03 309275.1323 2797812.463 6.01 6 6 22
    //BH-D03 309275.1323 2797812.463 3.01 6 6 0
    //BH-D03 309275.1323 2797812.463 -0.99 6 6 0
    //BH-D03 309275.1323 2797812.463 -2.49 6 6 0
    //BH-D03 309275.1323 2797812.463 -4.19 7 7 7
    //BH-D03 309275.1323 2797812.463 -6.04 8 8 5
    //BH-D03 309275.1323 2797812.463 -21.99 8 8 0

    //注意:
    //1.孔號不能有逗號(分欄)、雙引號與控制字元(本檔以逗號分欄寫出且不加引號), 其他字元(含utf8字元與連字號)原樣寫出
    //2.每孔樣本要輸出n+1筆，1~n都輸出起始深度，第n+1筆輸出第n筆的結束深度

    //輸入於呼叫當下(第一個await之前)全部讀完: fpOut轉為絕對路徑, opt取出選項, mnes轉為待寫出之各孔; 其後呼叫端再改動各物件或工作目錄, 皆不影響輸出

    //check
    if (!iseobj(mnes) && !isarr1(mnes)) {
        throw new Error(`invalid mnes: must be a non-empty object or array`)
    }
    if (iseobj(mnes)) {
        mnes = [mnes]
    }
    chkFp(fpOut, 'fpOut')
    let fpAbs = toFpAbs(fpOut, 'fpOut', 'write')

    //funProcLayers, 決定寫出哪些資料之選項(K3之例外鍵): 給了而非函數即拒絕, 不視為未給而改為不處理分層; opt非一般物件亦拒絕; 未給(undefined、null)為null
    let rd = getOptReader('w-mesh-gms writeGms', opt)
    let funProcLayers = rd.strict('funProcLayers', null, isfun, 'a function')

    //items
    let items = parseMnes(mnes)

    //ct, 第一列為標題, 每組mne之最末孔後空一行
    let ct = `name,X,Y,Z,SoilID,HGUID,HorizonID` + '\n'
    await pmSeries(items, async (item) => {

        //無效之輸入, 輪到該處才拋出
        if ('err' in item) {
            throw item.err
        }

        //funProcLayers, 回傳值須為非空陣列(忘記return或回傳空陣列會使該孔整個消失, 故拒絕)
        let rs = item.rs
        if (isfun(funProcLayers)) {
            rs = funProcLayers(rs)
            if (ispm(rs)) {
                rs = await rs
            }
            rs = chkProcLayers(rs, `${item.nameCol}.funProcLayers result`)
        }

        //merge
        ct += toRows(rs)
        if (item.isLast) {
            ct += '\n'
        }

    })

    //fpOut之上層資料夾須已存在(不自動建立), fpOut不得為既存之資料夾; 先於寫入, 不建立任何檔案或資料夾
    chkFpOut(fpAbs)

    //整檔取代: 內容先寫入同資料夾之暫存檔, 完整寫完才取代fpOut, 失敗時fpOut維持原狀(原內容或不存在); 上層資料夾於上列檢查後才消失者, 寫入端亦不建立
    let r = fsWriteTextAtomic(fpAbs, ct, { createParent: false, name: 'fpOut' })
    if (r.error) {
        //fpOut為連結或特殊項目(不經之寫入亦不取代)、Windows不接受之名稱者, 照用wsemi之固定詞彙(不帶輸入值); 上層資料夾不存在或非資料夾, 以及fpOut於檢查後才成為資料夾者, 同chkFpOut以錯誤碼回報
        let msg = getErrorMessage(r.error)
        let code = getErrCode(r.error)
        let b = msg.startsWith('invalid fpOut: ') && code !== 'ENOENT' && code !== 'ENOTDIR' && code !== 'EISDIR'
        let err = new Error(b ? msg : `can not write fpOut (${code})`)

        //暫存檔無法清除者, 列出殘留之檔供呼叫端清除(只在此屬性內帶路徑, 訊息不帶)
        if (r.leftovers) {
            err.leftovers = r.leftovers
        }

        throw err
    }

    return null
}

/**
 * 讀寫GMS的ASCII檔檔
 *
 * @return {Object} 回傳物件，其內有readGms與writeGms函式
 * @example
 *
 * import wmg from 'w-mesh-gms'
 *
 * wmg.readGms
 * wmg.writeGms
 *
 */
let WMeshGms = {
    readGms,
    writeGms,
}


export default WMeshGms
