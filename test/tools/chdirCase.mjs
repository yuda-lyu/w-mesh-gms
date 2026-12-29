//測試共用: 於子行程執行, 呼叫之後或呼叫途中改變工作目錄(process.chdir), 供驗證相對路徑一律依呼叫當下之工作目錄解析
//  於子行程執行之原因: 工作目錄屬整個行程, 於測試行程內改變會影響其他案之相對路徑
//
//用法: node test/tools/chdirCase.mjs <案名> <資料夾a> <資料夾b>
//  writeAfter: 於a以'./out.csv'呼叫writeGms, 呼叫後立即改至b
//  writeInside: 同上, 於funProcLayers內改至b
//  read: 於a以相對路徑呼叫readGms(a內須有xyz.txt、top.txt、bot.txt、mat.txt), 讀完第一檔後改至b
//結果以一行JSON印出: { ok, message, nNodes }
import fs from 'fs'
import path from 'path'
import wmg from '../../src/WMeshGms.mjs'


let [name, fdA, fdB] = process.argv.slice(2)
fdA = path.resolve(fdA)
fdB = path.resolve(fdB)

let mnes = { cols: [{ id: 'A', x: 1, y: 2, z: 3, layers: [{ depthStart: 0, depthEnd: 1 }] }] }

let cases = {
    writeAfter: async () => {
        let pm = wmg.writeGms(mnes, './out.csv')
        process.chdir(fdB)
        await pm
    },
    writeInside: async () => {
        await wmg.writeGms(mnes, './out.csv', {
            funProcLayers: async (rs) => {
                process.chdir(fdB)
                return rs
            },
        })
    },
    read: async () => {
        let orig = fs.readFileSync
        fs.readFileSync = function(...args) {
            let c = orig.apply(this, args)
            process.chdir(fdB)
            return c
        }
        try {
            return await wmg.readGms('xyz.txt', './top.txt', 'bot.txt', './mat.txt')
        }
        finally {
            fs.readFileSync = orig
        }
    },
}

process.chdir(fdA)
let r = { ok: true, message: '', nNodes: 0 }
try {
    let res = await cases[name]()
    r.nNodes = res ? res.nodes.length : 0
}
catch (err) {
    r = { ok: false, message: err.message, nNodes: 0 }
}
console.log(JSON.stringify(r))
