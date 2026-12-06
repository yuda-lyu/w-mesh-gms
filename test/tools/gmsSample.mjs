//測試共用: GMS讀寫特性測試之輸入夾具
//
//讀: test/fixtures/gms/內為自使用端提供之真實樣本切出之區塊(切法見extractSample.mjs), 位元組原樣(含CRLF).
//寫: 以src/WMeshGms.mjs內寫入格式註解所載之兩孔真實孔位數據(BH-D02、BH-D03之孔口高程與各樣本之高程、SoilID、HorizonID)為準,
//    孔口高程z、各層起訖深度depthStart/depthEnd(朝下為正)由高程反推, 使writeGms還原後之高程與註解一致.
//    註: 孔底列(最末一列)之SoilID、HGUID、HorizonID沿用最末層, 而註解之孔位數據於孔底列另有其值(如BH-D02孔底列之HorizonID為0, 寫出為1);
//    此為1.0.82起之寫出語意, 主控已裁示維持(2026-12-06, 合法輸入之輸出與1.0.82逐位相同), 見規則帳本R-MG-10.
import assert from 'assert'
import fs from 'fs'


let fixDir = './test/fixtures/gms'


//預期失敗: fun()須reject(或拋錯)為Error, 訊息逐字等於msg, 且訊息不含secrets內任何字串(不回顯輸入值, K9)
async function mustReject(fun, msg, secrets = []) {
    let err = null
    try {
        await fun()
    }
    catch (e) {
        err = e
    }
    assert.ok(err instanceof Error, 'must reject with an Error')
    assert.strictEqual(err.message, msg)
    for (let s of secrets) {
        assert.ok(!err.message.includes(s), 'message must not echo the input')
    }
}


function fixPath(name) {
    return `${fixDir}/${name}`
}


function readFix(name) {
    return fs.readFileSync(fixPath(name), 'utf8')
}


//高程列[z, SoilID, HGUID, HorizonID], 最末列為孔底(只取其高程作為最末層之結束深度)
let rowsBHD02 = [
    [8.65, 1, 1, 27],
    [8.43, 2, 2, 26],
    [8.03, 6, 6, 25],
    [3.45, 4, 4, 24],
    [3.1, 6, 6, 22],
    [2.35, 4, 4, 20],
    [1.65, 6, 6, 19],
    [-0.45, 4, 4, 18],
    [-1.35, 6, 6, 17],
    [-2.05, 4, 4, 14],
    [-2.7, 6, 6, 12],
    [-4.15, 4, 4, 11],
    [-5.0, 6, 6, 9],
    [-7.05, 7, 7, 7],
    [-8.65, 8, 8, 5],
    [-9.15, 7, 7, 2],
    [-9.85, 8, 8, 1],
    [-21.35, 8, 8, 0],
]

let rowsBHD03 = [
    [9.01, 1, 1, 27],
    [8.91, 2, 2, 26],
    [8.79, 6, 6, 25],
    [6.46, 4, 4, 24],
    [6.01, 6, 6, 22],
    [3.01, 6, 6, 0],
    [-0.99, 6, 6, 0],
    [-2.49, 6, 6, 0],
    [-4.19, 7, 7, 7],
    [-6.04, 8, 8, 5],
    [-21.99, 8, 8, 0],
]


function d4(v) {
    return Number(v.toFixed(4))
}


//高程列轉為writeGms之col(layers之mat取SoilID、type取HorizonID)
function toCol(id, x, y, rows) {
    let z = rows[0][0]
    let layers = []
    for (let i = 0; i < rows.length - 1; i++) {
        layers.push({
            depthStart: d4(z - rows[i][0]),
            depthEnd: d4(z - rows[i + 1][0]),
            mat: rows[i][1],
            type: rows[i][3],
        })
    }
    let col = { x, y, z, layers }
    if (id !== undefined) {
        col.id = id
    }
    return col
}


//同質合併: 相鄰且SoilID、HorizonID皆同之層合為一層(起訖深度依朝下為正)
function mergeSame(rs) {
    let r = []
    for (let v of rs) {
        let p = r[r.length - 1]
        if (p && p.SoilID === v.SoilID && p.HorizonID === v.HorizonID) {
            p.depthEnd = v.depthEnd
        }
        else {
            r.push({ ...v })
        }
    }
    return r
}


async function mergeSameAsync(rs) {
    await new Promise((resolve) => setImmediate(resolve))
    return mergeSame(rs)
}


//寫出案例: key -> { mnes, opt }
function getWriteCases() {
    let c02 = () => toCol('BH-D02', 309253.1208, 2797847.883, rowsBHD02)
    let c03 = () => toCol('BH-D03', 309275.1323, 2797812.463, rowsBHD03)
    return {
        //單一物件、兩孔
        single: { mnes: { name: 'sample', cols: [c02(), c03()] }, opt: {} },
        //陣列、兩組(各一孔), 第二組之孔號為數字、座標為數字字串
        multi: {
            mnes: [
                { name: 'a', cols: [c02()] },
                { name: 'b', cols: [{ ...c03(), id: 3, x: '309275.1323', y: ' 2797812.463 ' }] },
            ],
            opt: {},
        },
        //孔號缺漏者以其於cols之索引代替
        noid: { mnes: { name: 'sample', cols: [toCol(undefined, 1.5, 2.5, rowsBHD03), toCol('', 3.5, 4.5, rowsBHD03)] }, opt: {} },
        //外部處理分層(同步): 同質合併
        merge: { mnes: { name: 'sample', cols: [c02(), c03()] }, opt: { funProcLayers: mergeSame } },
        //外部處理分層(非同步)
        mergeAsync: { mnes: { name: 'sample', cols: [c02(), c03()] }, opt: { funProcLayers: mergeSameAsync } },
    }
}


export { mustReject, fixDir, fixPath, readFix, rowsBHD02, rowsBHD03, toCol, mergeSame, mergeSameAsync, getWriteCases }
