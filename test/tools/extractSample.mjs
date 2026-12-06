//自GMS之ASCII真實樣本(_mesh/內之xyz、top、bot、mat四檔)切出一個小區塊作為測試夾具
//
//用法(於套件根目錄執行; _mesh/不入版控, 故此工具僅供開發端重產夾具, 測試本身只讀夾具, 不依賴_mesh/):
//  node test/tools/extractSample.mjs --dir ./_mesh --prefix <樣本檔名前綴> --out ./test/fixtures/gms --k 1-3 --i 219-224 --j 13-24
//
//參數:
//  --dir  樣本夾(內含<前綴>_xyz.txt、<前綴>_top.txt、<前綴>_bot.txt、<前綴>_mat.txt)
//  --prefix  樣本檔名之前綴(不含底線)
//  --out  輸出夾(寫出xyz.txt、top.txt、bot.txt、mat.txt)
//  --k, --i, --j  取出之索引範圍, 格式為起-迄(含)
//
//輸出之標題列與各數據列為原檔位元組(含CRLF換行), 不重新格式化.
import fs from 'fs'
import path from 'path'


function getArg(name, def) {
    let i = process.argv.indexOf(`--${name}`)
    if (i < 0 || i + 1 >= process.argv.length) {
        return def
    }
    return process.argv[i + 1]
}


function getRange(name) {
    let s = getArg(name, '')
    let m = /^(\d+)-(\d+)$/.exec(s)
    if (!m) {
        throw new Error(`--${name} must be like 1-3`)
    }
    return [Number(m[1]), Number(m[2])]
}


//逐行串流讀取並保留各行尾端之'\r'
async function eachLine(fp, fun) {
    let rest = ''
    let n = 0
    for await (let chunk of fs.createReadStream(fp, { encoding: 'utf8', highWaterMark: 1 << 20 })) {
        let ss = (rest + chunk).split('\n')
        rest = ss.pop()
        for (let s of ss) {
            n++
            fun(s, n)
        }
    }
    if (rest !== '') {
        n++
        fun(rest, n)
    }
}


async function cut(fpIn, fpOut, rk, ri, rj) {
    let out = []
    await eachLine(fpIn, (s, n) => {
        if (n === 1) {
            out.push(s) //標題列
            return
        }
        let vs = s.split(',')
        let k = Number(vs[2])
        let i = Number(vs[3])
        let j = Number(vs[4])
        if (k >= rk[0] && k <= rk[1] && i >= ri[0] && i <= ri[1] && j >= rj[0] && j <= rj[1]) {
            out.push(s)
        }
    })
    fs.writeFileSync(fpOut, out.join('\n') + '\n', 'utf8')
    return out.length - 1
}


async function main() {
    let dir = getArg('dir', '')
    let out = getArg('out', '')
    let prefix = getArg('prefix', '')
    if (dir === '' || out === '' || prefix === '') {
        throw new Error('--dir, --prefix and --out are required')
    }
    let rk = getRange('k')
    let ri = getRange('i')
    let rj = getRange('j')

    fs.mkdirSync(out, { recursive: true })

    //xyz僅標題與一列, 原樣複製
    fs.copyFileSync(path.join(dir, `${prefix}_xyz.txt`), path.join(out, 'xyz.txt'))

    for (let key of ['top', 'bot', 'mat']) {
        let n = await cut(path.join(dir, `${prefix}_${key}.txt`), path.join(out, `${key}.txt`), rk, ri, rj)
        console.log(`${key}: ${n} rows`)
    }
}


main().catch((err) => {
    console.log(err)
    process.exit(1)
})
