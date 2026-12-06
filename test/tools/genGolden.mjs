//產生特性測試(unit-read、unit-write)用之golden: 以指定之WMeshGms.mjs對夾具讀寫, 寫出read.expected.json與write.expected.json
//
//golden釘住的是1.0.82(修正H5與寫入檢查之前)對真實樣本區塊與真實孔位數據之讀出與寫出結果, 不是現行程式之產物; 非刻意改變合法輸入之輸出,
//不得以現行src重產golden(否則會把輸出之改變凍結為真理). 要驗證golden之來源時, 取修前版src與夾具重產至另一夾後逐位比對:
//  node test/tools/genGolden.mjs --src <修前版之WMeshGms.mjs> --out ./tmp/golden-check
//  (比對: ./tmp/golden-check/read.expected.json 與 ./test/fixtures/gms/read.expected.json、write.expected.json同)
//
//參數(兩者皆須明給, 不設預設值, 以免不帶參數執行時以現行src覆寫已釘住之golden):
//  --src  被測之WMeshGms.mjs路徑
//  --out  輸出夾(不存在時建立; 不要指到 ./test/fixtures/gms, 除非確知要重產golden)
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { fixPath, getWriteCases } from './gmsSample.mjs'


function getArg(name, def) {
    let i = process.argv.indexOf(`--${name}`)
    if (i < 0 || i + 1 >= process.argv.length) {
        return def
    }
    return process.argv[i + 1]
}


async function main() {
    let src = getArg('src', '')
    let out = getArg('out', '')
    if (src === '' || out === '') {
        throw new Error('--src and --out are required')
    }
    let wmg = (await import(pathToFileURL(path.resolve(src)).href)).default
    fs.mkdirSync(out, { recursive: true })

    //read: 每個節點與元素一行
    let r = await wmg.readGms(fixPath('xyz.txt'), fixPath('top.txt'), fixPath('bot.txt'), fixPath('mat.txt'))
    let lines = ['{', ' "nodes": [']
    lines.push(r.nodes.map((v) => '  ' + JSON.stringify(v)).join(',\n'))
    lines.push(' ],', ' "eles": [')
    lines.push(r.eles.map((v) => '  ' + JSON.stringify(v)).join(',\n'))
    lines.push(' ]', '}')
    fs.writeFileSync(path.join(out, 'read.expected.json'), lines.join('\n') + '\n', 'utf8')

    //write: 每個案例一行(換行以JSON跳脫, 不受版控之換行轉換影響)
    let cases = getWriteCases()
    let ks = Object.keys(cases)
    let ws = ['{']
    for (let i = 0; i < ks.length; i++) {
        let fpTmp = path.join(out, `_${ks[i]}.csv`)
        await wmg.writeGms(cases[ks[i]].mnes, fpTmp, cases[ks[i]].opt)
        let text = fs.readFileSync(fpTmp, 'utf8')
        fs.rmSync(fpTmp)
        ws.push(` ${JSON.stringify(ks[i])}: ${JSON.stringify(text)}${i < ks.length - 1 ? ',' : ''}`)
    }
    ws.push('}')
    fs.writeFileSync(path.join(out, 'write.expected.json'), ws.join('\n') + '\n', 'utf8')
    console.log(`written to ${out}: nodes ${r.nodes.length}, eles ${r.eles.length}, write cases ${ks.length}`)
}


main().catch((err) => {
    console.log(err)
    process.exit(1)
})
