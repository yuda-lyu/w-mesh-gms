//以真實樣本(_mesh/下之xyz、top、bot、mat四檔, 唯讀)全量執行readGms, 逐筆雜湊節點與元素(不組出整份JSON), 並記錄筆數、時間與峰值記憶體.
//用途: 修改讀入邏輯前後之對拍(規則帳本R-MG-10): 對修前版與現行版各跑一次, 比對輸出之nodesSha256、elesSha256.
//用法: node --max-old-space-size=10240 test/tools/hashRealRead.mjs --src <WMeshGms.mjs之路徑> --dir <樣本資料夾> --prefix <樣本檔名前綴> --out <輸出json路徑>
//  四檔為<dir>/<prefix>_xyz.txt、_top.txt、_bot.txt、_mat.txt; 全量讀入約需4~8GB記憶體與2~4分鐘, 須以背景方式執行(全域設定8.5).
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { pathToFileURL } from 'url'


function getArg(name) {
    let i = process.argv.indexOf(`--${name}`)
    if (i < 0 || i + 1 >= process.argv.length) {
        throw new Error(`missing --${name}`)
    }
    return process.argv[i + 1]
}


let src = getArg('src')
let dir = getArg('dir')
let prefix = getArg('prefix')
let out = getArg('out')

let mod = await import(pathToFileURL(path.resolve(src)).href)
let wmg = mod.default

let t0 = Date.now()
let peak = 0
let timer = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss)
}, 200)

let r = await wmg.readGms(`${dir}/${prefix}_xyz.txt`, `${dir}/${prefix}_top.txt`, `${dir}/${prefix}_bot.txt`, `${dir}/${prefix}_mat.txt`)
let t1 = Date.now()

let hn = crypto.createHash('sha256')
for (let n of r.nodes) {
    hn.update(JSON.stringify(n) + '\n')
}
let he = crypto.createHash('sha256')
for (let e of r.eles) {
    he.update(JSON.stringify(e) + '\n')
}
clearInterval(timer)
peak = Math.max(peak, process.memoryUsage().rss)

let res = {
    src,
    keys: Object.keys(r),
    nNodes: r.nodes.length,
    nEles: r.eles.length,
    nodesSha256: hn.digest('hex'),
    elesSha256: he.digest('hex'),
    readMs: t1 - t0,
    peakRssMB: Math.round(peak / 1048576),
}
fs.writeFileSync(out, JSON.stringify(res, null, 2) + '\n', 'utf8')
console.log(res)
