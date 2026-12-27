import fs from 'fs'
import path from 'path'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import each from 'lodash-es/each.js'
import size from 'lodash-es/size.js'
import join from 'lodash-es/join.js'
import iseobj from 'wsemi/src/iseobj.mjs'
import isearr from 'wsemi/src/isearr.mjs'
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


//寫入前檢查fpOut: 上層須為既存之資料夾(不自動建立, 同1.0.82), fpOut不得為既存之資料夾; 失敗以固定詞彙與錯誤碼回報, 不帶路徑
function chkFpOut(fpOut) {
    let fpAbs = path.resolve(fpOut)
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


//取第col欄之整數, 無效即拋錯(不帶值)
function getInt(vs, col, name, line, colName) {
    if (!iseint(vs[col])) {
        throw new Error(`invalid ${name} line ${line} column ${colName}: must be an integer`)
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
 * id、k、i、j、f(mat)、Active須為整數，f(top、bot)與xyz各欄須為有效數字，有效數字之寫法同wsemi之isenum(十進位，可帶正負號與科學記號，轉換後須為有限數)。
 * 非作用格以Active為0表示(其top、bot仍為有效數值)，空白、'-'、'NP'、缺欄、'Infinity'、'0x10'等皆非合法之缺值表示，不會被當成0，而是以錯誤回報。
 * top、bot檔須對mat檔之每個id皆有一列(mat檔之格子於top或bot缺列時以錯誤回報，不補0)；top、bot內多出之id(mat沒有者)不採用，也不是錯誤。
 * 各檔(xyz、top、bot、mat)皆須至少有一列數據，只有標題列或為空者以錯誤回報(不回傳空網格)。
 * 矛盾或失控之輸入以錯誤回報(不擇一採用、不靜默覆寫)：同檔內id重複(以轉換後之整數比對，'11'與'11.0'為同一id)、mat內(i, j, k)重複、top或bot與mat之同id其i、j、k不同、top與bot之同id其Active不同、mat之i、j、k各自由最小至最大所張成之格數超過16777216(2^24，約為真實樣本3,943,100格之4.3倍)；
 * 檢查順序為檔案內容(依xyz、top、bot、mat之序，同檔依列序)、mat之索引範圍、逐id之核對(缺列、位置、Active)，同時有多處矛盾時只回報先檢出之一處。
 * 錯誤訊息只含參數名、檔案內行號與欄名(行號含空白行)，不含檔案內之值與路徑，格式如: invalid fpTop line 5 column f: must be a valid number。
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


//檢查孔號(name)並回傳其字串, 須為非空字串或有效數字, 且不含hasBadName所列之字元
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
        throw new Error(`invalid ${name}: must be an integer`)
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


async function writeParseCols(cols, funProcLayers, nameMne) {

    //rss, 解析cols轉出與生成指定欄位之數據
    let rss = []
    await pmSeries(cols, async(col, k) => {

        let nameCol = `${nameMne}.cols[${k}]`

        //id, 不可含逗號(分隔符號)、雙引號與控制字元, 缺漏時以cols之索引代替
        let id = get(col, 'id', null)
        if (id === null || id === '') {
            id = String(k)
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

        //layers
        let layers = get(col, 'layers', [])
        if (!isearr(layers)) {
            throw new Error(`invalid ${nameCol}.layers: must be a non-empty array`)
        }

        //rs
        let rs = []
        await pmSeries(layers, async (layer, k) => {

            let nameLayer = `${nameCol}.layers[${k}]`

            //ds
            let ds = chkNum(get(layer, 'depthStart', null), `${nameLayer}.depthStart`)

            //de
            let de = chkNum(get(layer, 'depthEnd', null), `${nameLayer}.depthEnd`)

            //Z1
            let Z1 = Z - ds //Z朝上為正, Z-depthStart為往下至樣本頂部深度
            if (!isenum(Z1)) {
                throw new Error(`invalid ${nameLayer}.depthStart: must keep z - depthStart finite`)
            }

            //Z2
            let Z2 = Z - de //Z朝上為正, Z-depthEnd為往下至樣本底部深度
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

            //push, 起訖深度depthStart須先轉為朝下為正, 提供給外部funProcLayers處理, 例如使用mergeByDepthStartEnd進行同質合併
            rs.push({ name: id, X, Y, depthStart: -Z1, depthEnd: -Z2, SoilID, HGUID, HorizonID })

        })
        // console.log('rs', rs)

        //funProcLayers, 回傳值須為非空陣列(忘記return或回傳空陣列會使該孔整個消失, 故拒絕)
        if (isfun(funProcLayers)) {
            rs = funProcLayers(rs)
            if (ispm(rs)) {
                rs = await rs
            }
            rs = chkProcLayers(rs, `${nameCol}.funProcLayers result`)
        }

        //push
        rss.push(rs)

    })

    //ls, 產生gms所需各列字串數據
    let ls = []
    each(rss, (rs) => {
        each(rs, (v, k) => {
            let cc = ''

            //各列數據, 起始深度depthStart要再轉朝上為正
            cc = `${v.name},${v.X},${v.Y},${-v.depthStart},${v.SoilID},${v.HGUID},${v.HorizonID}` + '\n'
            ls.push(cc)

            //自動補孔底深度樣本, 結束度要再轉朝上為正
            if (k === size(rs) - 1) {
                cc = `${v.name},${v.X},${v.Y},${-v.depthEnd},${v.SoilID},${v.HGUID},${v.HorizonID}` + '\n'
                ls.push(cc)
            }

        })
    })

    //c
    let c = join(ls, '')

    return c
}


/**
 * 輸出數據至GMS檔案
 *
 * 全部數據檢查通過後才寫檔(任一孔或任一層無效時，不會建立或改動fpOut)。
 * 整檔取代：先寫入同資料夾之暫存檔(檔名為「輸出檔名.識別.tmp」，由wsemi fsWriteTextAtomic建立)，完整寫完才取代fpOut，寫入失敗或取代失敗則清除暫存檔，fpOut維持原狀(原內容或不存在)，不留半份檔案。
 * fpOut之上層資料夾須已存在(不自動建立)，fpOut為既存之資料夾時以'can not write fpOut (EISDIR)'回報；fpOut為連結(符號連結、junction)或特殊項目時不經之寫入亦不取代，以'invalid fpOut: must be a file or not exist'回報。
 * Windows上，fpOut之檔名不得以點或半形空白結尾，亦不得為不帶副檔名之保留名(如nul、con)，以'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'回報。
 * 每孔n層輸出n+1列，第n+1列(孔底)之depth取最末層之結束深度，其SoilID、HGUID、HorizonID沿用最末層(與下列舊版格式註解範例之孔底列HorizonID為0不同)。
 * 孔號id須為非空字串或有效數字，且不可含逗號、雙引號與控制字元(含換行與tab)，這些字元會使以逗號分欄之列錯欄(本函數寫出時不加引號)，故拒絕；缺漏(undefined、null、空字串)時以該孔於cols之索引代替。
 * x、y、z與各層之depthStart、depthEnd須為有效數字(十進位，可帶正負號與科學記號，轉換後須為有限數，'Infinity'、'0x10'、空白與記號字串皆無效)，且z - depthStart與z - depthEnd須仍為有限數。
 * 各層之mat與type缺漏(undefined)時為0，有給者須為整數；寫出之SoilID與HGUID取mat，HorizonID取type。
 * 外部處理分層opt.funProcLayers回傳值須為非空陣列，其各元素須為物件並含name、X、Y、depthStart、depthEnd、SoilID、HGUID、HorizonID(要求同上，數值或數字字串皆可，寫出時以轉換後之數值為準)，
 * 忘記return、回傳空陣列或回傳非陣列者皆拒絕(否則該孔會整個消失且回報成功)。
 * opt須為一般物件(未給或null視為{})；opt.funProcLayers決定寫出哪些資料，給了而非函數即拒絕('invalid opt.funProcLayers: must be a function'，空字串、0、false、{}等亦然)，不視為未給；opt非一般物件(陣列、字串、數字等)或不可讀者拒絕('invalid opt: must be a readable object')；opt.funProcLayers為undefined或null視為未給。
 * 錯誤訊息只含參數名與索引，不含輸入值與路徑，格式如: invalid mnes[0].cols[2].layers[1].depthStart: must be a valid number。
 *
 * @param {Object|Array} mnes 輸入數據物件或陣列，輸入物件須包含name、cols，輸入陣列時則各元素為物件(name、cols)
 * @param {String} fpOut 輸入儲存檔案位置字串
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.funProcLayers=null] 輸入交由外部處理分層函數，輸入當前layers並須回傳layers(非空陣列，可為Promise)，例如可通過mergeByDepthStartEnd進行同質合併，給了而非函數即拒絕，預設null
 * @return {Promise} 回傳Promise，resolve回傳null，reject回傳Error物件(輸入無效或檔案無法寫入時)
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

    //check
    if (!iseobj(mnes) && !isearr(mnes)) {
        throw new Error(`invalid mnes: must be a non-empty object or array`)
    }
    if (iseobj(mnes)) {
        mnes = [mnes]
    }
    chkFp(fpOut, 'fpOut')

    //funProcLayers, 決定寫出哪些資料之選項(K3之例外鍵): 給了而非函數即拒絕, 不視為未給而改為不處理分層; opt非一般物件亦拒絕; 未給(undefined、null)為null
    let rd = getOptReader('w-mesh-gms writeGms', opt)
    let funProcLayers = rd.strict('funProcLayers', null, isfun, 'a function')

    //head
    let head = `name,X,Y,Z,SoilID,HGUID,HorizonID` + '\n'

    //ct
    let ct = head
    await pmSeries(mnes, async (v, k) => {

        let nameMne = `mnes[${k}]`

        // //name, gms內沒有寫入name之規格
        // let name = get(v, 'name', '')
        // if (!isestr(name)) {
        //     throw new Error(`invalid name`)
        // }

        //check
        if (!iseobj(v)) {
            throw new Error(`invalid ${nameMne}: must be a non-empty object`)
        }

        //cols
        let cols = get(v, 'cols', [])
        if (!isearr(cols)) {
            throw new Error(`invalid ${nameMne}.cols: must be a non-empty array`)
        }

        //writeParseCols
        let c = await writeParseCols(cols, funProcLayers, nameMne)

        //merge
        ct += c + '\n'

    })

    //fpOut之上層資料夾須已存在(不自動建立), fpOut不得為既存之資料夾; 先於寫入, 不建立任何檔案或資料夾
    chkFpOut(fpOut)

    //整檔取代: 內容先寫入同資料夾之暫存檔, 完整寫完才取代fpOut, 失敗時fpOut維持原狀(原內容或不存在)且不留暫存檔
    let r = fsWriteTextAtomic(fpOut, ct)
    if (r.error) {
        //fpOut為連結或特殊項目(不經之寫入亦不取代)、Windows不接受之名稱者: wsemi之固定詞彙(說明字串或帶code之Error, 不帶輸入值), 改以參數名fpOut回報
        let msg = getErrorMessage(r.error)
        if (msg.startsWith('invalid fp: ')) {
            throw new Error(msg.replace('invalid fp: ', 'invalid fpOut: '))
        }
        throw new Error(`can not write fpOut (${getErrCode(r.error)})`)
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
