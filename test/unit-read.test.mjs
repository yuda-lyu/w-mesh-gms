import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import wmg from '../src/WMeshGms.mjs'
import { mustReject, fixPath, readFix } from './tools/gmsSample.mjs'


//readGms之測試. 夾具為自使用端提供之真實樣本(各檔約3.9M列)切出之區塊(k=1~3, i=219~224, j=13-24, 各檔216列), 切法見test/tools/extractSample.mjs.
//
//GMS格式之非作用格(U2, 以真實樣本核實): 樣本之top、bot、mat三檔各3,943,100列, 各數值欄全為有效數字(無空白、'-'、'NP'、缺欄),
//  非作用格以Active欄為0表示(747,759格為1、3,195,341格為0), 其top、bot仍為有效數值. 故空白、記號字串與缺欄皆非合法之缺值表示, 一律拒絕.
let dirTmp = './test/_tmp/unit-read'
let golden = JSON.parse(readFix('read.expected.json'))

let textXyz = readFix('xyz.txt')
let textTop = readFix('top.txt')
let textBot = readFix('bot.txt')
let textMat = readFix('mat.txt')


function put(name, text) {
    let fp = `${dirTmp}/${name}.txt`
    fs.writeFileSync(fp, text, 'utf8')
    return fp
}


//以夾具為底, 可覆寫其中數檔之內容後讀入; ov為{ xyz, top, bot, mat }(各為整檔文字)
async function readWith(ov = {}) {
    let fpXyz = ov.xyz === undefined ? fixPath('xyz.txt') : put('xyz', ov.xyz)
    let fpTop = ov.top === undefined ? fixPath('top.txt') : put('top', ov.top)
    let fpBot = ov.bot === undefined ? fixPath('bot.txt') : put('bot', ov.bot)
    let fpMat = ov.mat === undefined ? fixPath('mat.txt') : put('mat', ov.mat)
    return wmg.readGms(fpXyz, fpTop, fpBot, fpMat)
}


//把第lineNo行(1起算, 標題為第1行)之第col欄(0起算)改為token, 保留行尾之'\r'
function setField(text, lineNo, col, token) {
    let lines = text.split('\n')
    let line = lines[lineNo - 1]
    let cr = line.endsWith('\r') ? '\r' : ''
    let fs_ = line.replace(/\r$/, '').split(',')
    fs_[col] = col === 0 ? token : ' ' + token
    lines[lineNo - 1] = fs_.join(',') + cr
    return lines.join('\n')
}


//把第lineNo行只留前n欄
function cutFields(text, lineNo, n) {
    let lines = text.split('\n')
    let line = lines[lineNo - 1]
    let cr = line.endsWith('\r') ? '\r' : ''
    lines[lineNo - 1] = line.replace(/\r$/, '').split(',').slice(0, n).join(',') + cr
    return lines.join('\n')
}


//刪除第lineNo行
function dropLine(text, lineNo) {
    let lines = text.split('\n')
    lines.splice(lineNo - 1, 1)
    return lines.join('\n')
}


//逐字比對golden(以JSON正規化, 排除物件鍵序以外之差異不存在, 鍵序亦須同)
function sameAsGolden(r, label) {
    assert.ok(JSON.stringify(r) === JSON.stringify(golden), `${label}: result differs from golden`)
}


//獨立之解析(測試內自寫, 不經被測碼): 回傳各檔之數據列(欄值皆trim後之字串)
function rowsOf(text) {
    let ss = text.split('\n').map((s) => s.trim()).filter((s) => s !== '')
    return ss.slice(1).map((s) => s.split(',').map((t) => t.trim()))
}


describe('unit-read', function() {

    before(function() {
        fs.mkdirSync(dirTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(dirTmp, { recursive: true, force: true })
    })

    //手寫之小區塊(2x2x1格, 不經夾具): 各欄值互異(id、k、i、j、f、xyz之x/y/size皆不同), 期望值依GMS格式語意逐項手算, 與被測碼之寫法無關.
    //  座標: 節點x = bottomleft_x + (i + 0.5) * size_x, y = bottomleft_y + (j + 0.5) * size_y(元素視為左下節點, 平移半格);
    //  節點依(i, j)遞增編號, 每個(i, j)先底節點(取bot, 鍵k=1)後頂節點(取top, 鍵k=2); 元素之八角點依 000,100,110,010,001,101,111,011 排列, 其mat取000節點.
    describe('hand-written 2x2x1 block (independent expected values)', function() {

        let xyz = 'bottomleft_x, bottomleft_y, bottomleft_z, size_x, size_y, size_z\n1000.5, 2000.25, -30, 40, 50, 6\n'
        let mat = 'no, "id", "k", "i", "j", "f"\n1, 11, 2, 3, 5, 7\n2, 12, 2, 3, 6, 8\n3, 13, 2, 4, 5, 9\n4, 14, 2, 4, 6, 7\n'
        let top = 'no, "id", "k", "i", "j", "f", "Active"\n1, 11, 2, 3, 5, 20.5, 1\n2, 12, 2, 3, 6, 21.5, 1\n3, 13, 2, 4, 5, 22.5, 1\n4, 14, 2, 4, 6, 23.5, 1\n'
        let bot = 'no, "id", "k", "i", "j", "f", "Active"\n1, 11, 2, 3, 5, 10.5, 1\n2, 12, 2, 3, 6, 11.5, 1\n3, 13, 2, 4, 5, 12.5, 1\n4, 14, 2, 4, 6, 13.5, 1\n'

        let nd = (indn, key, x, y, z, mat) => ({ indn, key, x, y, z, mat, active: 1 })
        let expected = {
            nodes: [
                nd(1, '3-5-1', 1140.5, 2275.25, 10.5, 7), nd(2, '3-5-2', 1140.5, 2275.25, 20.5, 7),
                nd(3, '3-6-1', 1140.5, 2325.25, 11.5, 8), nd(4, '3-6-2', 1140.5, 2325.25, 21.5, 8),
                nd(5, '4-5-1', 1180.5, 2275.25, 12.5, 9), nd(6, '4-5-2', 1180.5, 2275.25, 22.5, 9),
                nd(7, '4-6-1', 1180.5, 2325.25, 13.5, 7), nd(8, '4-6-2', 1180.5, 2325.25, 23.5, 7),
            ],
            eles: [{ inde: 1, nodes: [1, 5, 7, 3, 2, 6, 8, 4], mat: 7 }],
        }

        it('reads every column from its own position (id, k, i, j, f, x, y, size_x, size_y are all different)', async function() {
            let r = await readWith({ xyz, top, bot, mat })
            assert.deepStrictEqual(r, expected)
        })

        it('uses the converted numbers of numeric spellings (K4), same result as plain numbers', async function() {
            let r = await readWith({
                xyz: xyz.replace('1000.5, 2000.25, -30, 40, 50', '1.0005e3, +2000.25, -30, 4e1, 50.0'),
                top: top.replace('20.5', ' 2.05e1 ').replace('22.5', '+22.5'),
                bot: bot.replace('10.5', '1.05E1'),
                mat: mat.replace('1, 11, 2, 3, 5, 7', '1, 11, 2.0, +3, 5e0, 7'),
            })
            assert.deepStrictEqual(r, expected)
        })

        it('accepts 5. as a number and an integer, and .5 as a number only (same rule as wsemi isenum and iseint)', async function() {
            let r = await readWith({
                xyz: xyz.replace('-30, 40, 50', '-30., 40, 50.'),
                top: top.replace('20.5', '.5'),
                bot: bot.replace('10.5', '10.'),
                mat: mat.replace('1, 11, 2, 3, 5, 7', '1, 11., 2., 3., 5., 7.'),
            })
            let want = JSON.parse(JSON.stringify(expected))
            want.nodes[0].z = 10 //bot之'10.'
            want.nodes[1].z = 0.5 //top之'.5'
            assert.deepStrictEqual(r, want)
            //'.5'不是整數(mat之k、i、j、f與id、top與bot之id、k、i、j、Active)
            await mustReject(() => readWith({ mat: mat.replace('1, 11, 2, 3, 5, 7', '1, 11, 2, 3, 5, .5') }), 'invalid fpMat line 2 column f: must be an integer')
        })

        //[③, 1.0.82之行為為只取bot之Active、不核對top]節點之作用狀態取自Active, top與bot之Active須一致(同id); 兩者皆0之格為非作用格(不是錯誤)
        it('a cell whose Active is 0 in both top and bot is inactive and gives no element', async function() {
            //兩者皆0: 該格之底節點與頂節點皆為非作用, 其八角點之和不為8, 不成元素
            let r = await readWith({ xyz, top: top.replace('20.5, 1', '20.5, 0'), bot: bot.replace('10.5, 1', '10.5, 0'), mat })
            let want = JSON.parse(JSON.stringify(expected))
            want.nodes[0].active = 0
            want.nodes[1].active = 0
            want.eles = []
            assert.deepStrictEqual(r, want)
        })

        //[現行行為, 1.0.82起, 未列入③]top、bot內多出之id(mat沒有者)不採用, 也不是錯誤(只對mat之每個id要求top與bot有列); 主控2026-12-28裁示維持
        it('rows of top or bot whose id is not in mat are ignored (not an error)', async function() {
            let r = await readWith({ xyz, top: top + '5, 99, 2, 9, 9, 1, 1\n', bot: bot + '5, 98, 2, 8, 8, 2, 0\n', mat })
            assert.deepStrictEqual(r, expected)
        })

        //[③]矛盾或失控之輸入一律拒絕, 訊息只含檔名參數、行號與欄名, 不含檔案內之值(以不尋常之值植入並斷言不外露)
        describe('contradictory or runaway input is rejected (line and column only, no value)', function() {

            let secret = ['987654']

            it('a duplicate id in mat, top or bot is rejected at the later row, whatever the spelling of the number', async function() {
                //同id不同寫法('11.0'、'+11')轉換後為同一id(K4); 重複列之其餘欄植入987654以驗不外露
                for (let spell of ['11', '11.0', '+11']) {
                    await mustReject(() => readWith({ xyz, top, bot, mat: mat + `5, ${spell}, 2, 3, 987654, 7\n` }), 'invalid fpMat line 6 column id: must be unique', secret)
                    await mustReject(() => readWith({ xyz, top: top + `5, ${spell}, 2, 3, 5, 987654, 1\n`, bot, mat }), 'invalid fpTop line 6 column id: must be unique', secret)
                    await mustReject(() => readWith({ xyz, top, bot: bot + `5, ${spell}, 2, 3, 5, 987654, 1\n`, mat }), 'invalid fpBot line 6 column id: must be unique', secret)
                }
                //重複之列之行號為其實體行號(空白行計入)
                await mustReject(() => readWith({ xyz, top, bot, mat: mat + '\n\n5, 12, 2, 3, 987654, 7\n' }), 'invalid fpMat line 8 column id: must be unique', secret)
            })

            it('a duplicate (i, j, k) in mat is rejected at the later row (a cell must not silently overwrite another)', async function() {
                //id 15另有top與bot之列(位置同(3,5,2)), 使唯一之矛盾為mat內之(i,j,k)重複; 修前版只留後一格
                let top2 = top + '5, 15, 2, 3, 5, 987654, 1\n'
                let bot2 = bot + '5, 15, 2, 3, 5, 987655, 1\n'
                await mustReject(() => readWith({ xyz, top: top2, bot: bot2, mat: mat + '5, 15, 2, 3, 5, 7\n' }), 'invalid fpMat line 6 columns i, j, k: must be unique', secret)
                //k不同者為不同格, 不是重複(id 15之top、bot、mat三檔皆為k=3, 位置須三檔一致)
                let top3 = top + '5, 15, 3, 3, 5, 24.5, 1\n'
                let bot3 = bot + '5, 15, 3, 3, 5, 14.5, 1\n'
                let r = await readWith({ xyz, top: top3, bot: bot3, mat: mat + '5, 15, 3, 3, 5, 7\n' })
                assert.ok(r.nodes.length > expected.nodes.length, 'a cell of another k is a different cell')
            })

            it('top and bot must hold the same (i, j, k) as mat for the same id, checked for each of i, j, k', async function() {
                //id 12(第3行): top或bot之i、j、k各改為987654
                for (let col of [2, 3, 4]) { //k、i、j
                    let bad = (t) => setField(t, 3, col, '987654')
                    await mustReject(() => readWith({ xyz, top: bad(top), bot, mat }), 'invalid fpTop line 3 columns i, j, k: must equal those of fpMat for the same id', secret)
                    await mustReject(() => readWith({ xyz, top, bot: bad(bot), mat }), 'invalid fpBot line 3 columns i, j, k: must equal those of fpMat for the same id', secret)
                }
                //以置換位置之方式(兩列之i互換, 各自仍為mat內存在之位置)亦為矛盾
                let swap = top.replace('2, 3, 5, 20.5', '2, 4, 5, 20.5').replace('2, 4, 5, 22.5', '2, 3, 5, 22.5')
                await mustReject(() => readWith({ xyz, top: swap, bot, mat }), 'invalid fpTop line 2 columns i, j, k: must equal those of fpMat for the same id')
            })

            it('the Active of top and bot must agree for the same id (reported at the row of fpTop)', async function() {
                //top 0、bot 1, 與top 1、bot 0
                await mustReject(() => readWith({ xyz, top: top.replace('21.5, 1', '21.5, 0'), bot, mat }), 'invalid fpTop line 3 column Active: must equal that of fpBot for the same id')
                await mustReject(() => readWith({ xyz, top, bot: bot.replace('11.5, 1', '11.5, 0'), mat }), 'invalid fpTop line 3 column Active: must equal that of fpBot for the same id')
            })

            it('a file without any data row is rejected (header only, blank only, empty), for each of xyz, top, bot and mat', async function() {
                let head = { xyz: xyz.split('\n')[0], top: top.split('\n')[0], bot: bot.split('\n')[0], mat: mat.split('\n')[0] }
                let name = { xyz: 'fpXyz', top: 'fpTop', bot: 'fpBot', mat: 'fpMat' }
                for (let key of ['xyz', 'top', 'bot', 'mat']) {
                    for (let text of ['', '\r\n  \r\n', head[key], head[key] + '\n', head[key] + '\r\n\r\n   \r\n']) {
                        await mustReject(() => readWith({ xyz, top, bot, mat, [key]: text }), `invalid ${name[key]}: must have a data row`)
                    }
                }
            })

            //上限為2^24格(約為真實樣本3,943,100格之4.3倍); 以mat內兩列(含最小與最大之索引)張成之稠密格網計
            it('an index range that spans more than 16777216 cells is rejected before any grid is built, one cell less is not', async function() {
                //上限邊界: 4096 * 4096 * 1 = 2^24格不拒(其後因top缺id之列而為另一則訊息, 證明已越過上限之檢查, 且不必配置該格網), 4097 * 4096 格拒
                let matA = 'no, "id", "k", "i", "j", "f"\n1, 1, 1, 1, 1, 7\n2, 2, 1, 4096, 4096, 7\n'
                let topA = 'no, "id", "k", "i", "j", "f", "Active"\n1, 1, 1, 1, 1, 2.5, 1\n'
                let botA = 'no, "id", "k", "i", "j", "f", "Active"\n1, 1, 1, 1, 1, 1.5, 1\n'
                await mustReject(() => readWith({ xyz, top: topA, bot: botA, mat: matA }), 'invalid fpTop: must have a row for every id of fpMat')
                await mustReject(() => readWith({ xyz, top: topA, bot: botA, mat: matA.replace('4096, 4096', '4097, 4096') }), 'invalid fpMat: i, j, k must span at most 16777216 cells')
                //三個軸皆計入: 只有j或只有k張大者亦拒; 負索引以最小值計(i自-4096至1共4098格, j為4096格)
                let msg = 'invalid fpMat: i, j, k must span at most 16777216 cells'
                await mustReject(() => readWith({ xyz, top: topA, bot: botA, mat: matA.replace('4096, 4096', '4096, 4097') }), msg)
                await mustReject(() => readWith({ xyz, top: topA, bot: botA, mat: matA.replace('2, 2, 1, 4096, 4096, 7', '2, 2, 16777217, 1, 1, 7') }), msg)
                await mustReject(() => readWith({ xyz, top: topA, bot: botA, mat: matA.replace('1, 1, 1, 1, 1, 7', '1, 1, 1, -4096, 1, 7').replace('4096, 4096', '1, 4096') }), msg)
            })

        })

    })

    describe('characterization: real-sample block, valid input', function() {

        //[釘住現行之正確行為]讀出之結構與數值(golden由修前版對夾具產出)
        it('result equals the golden (structure and values)', async function() {
            let r = await readWith()
            assert.deepStrictEqual(Object.keys(r), ['nodes', 'eles'])
            sameAsGolden(r, 'fixture')
        })

        it('is repeatable (no hidden state between calls)', async function() {
            let r1 = await readWith()
            let r2 = await readWith()
            assert.ok(JSON.stringify(r1) === JSON.stringify(r2), 'two reads differ')
        })

        //[格式語意]依GMS之top、bot、mat、xyz與src內格式註解, 以獨立解析檢查全部節點與元素
        it('nodes and elements follow the format semantics (independent oracle)', async function() {
            let r = await readWith()
            let [blx, bly, , sx, sy] = rowsOf(textXyz)[0].map(Number)

            let cell = {} // `${i}-${j}-${k}` -> { top, bot, mat, active }
            let mats = rowsOf(textMat)
            let tops = {}
            rowsOf(textTop).forEach((v) => {
                tops[v[1]] = { top: Number(v[5]), active: Number(v[6]) }
            })
            let bots = {}
            rowsOf(textBot).forEach((v) => {
                bots[v[1]] = { bot: Number(v[5]), active: Number(v[6]) }
            })
            let is = []
            let js = []
            let ks = []
            mats.forEach((v) => {
                let i = Number(v[3])
                let j = Number(v[4])
                let k = Number(v[2])
                is.push(i)
                js.push(j)
                ks.push(k)
                cell[`${i}-${j}-${k}`] = { top: tops[v[1]].top, bot: bots[v[1]].bot, mat: Number(v[5]), active: bots[v[1]].active }
            })
            let iMin = Math.min(...is)
            let iMax = Math.max(...is)
            let jMin = Math.min(...js)
            let jMax = Math.max(...js)
            let kMin = Math.min(...ks)
            let kMax = Math.max(...ks)
            let nI = iMax - iMin + 1
            let nJ = jMax - jMin + 1
            let nK = kMax - kMin + 1

            //節點數: 每個(i,j)有nK+1層
            assert.strictEqual(r.nodes.length, nI * nJ * (nK + 1))
            assert.strictEqual(nI * nJ * nK, mats.length) //夾具為完整區塊

            let kpNode = {}
            r.nodes.forEach((n, idx) => {
                assert.strictEqual(n.indn, idx + 1)
                let [i, j, kNew] = n.key.split('-').map(Number)
                assert.ok(i >= iMin && i <= iMax && j >= jMin && j <= jMax && kNew >= 1 && kNew <= nK + 1, 'node key out of range')
                assert.strictEqual(n.x, blx + (i + 0.5) * sx)
                assert.strictEqual(n.y, bly + (j + 0.5) * sy)
                let c = kNew <= nK ? cell[`${i}-${j}-${kMax - kNew + 1}`] : cell[`${i}-${j}-${kMin}`]
                let cTop = cell[`${i}-${j}-${kMin}`]
                if (kNew <= nK) {
                    assert.strictEqual(n.z, c.bot)
                    assert.strictEqual(n.mat, c.mat)
                    assert.strictEqual(n.active, c.active)
                }
                else {
                    assert.strictEqual(n.z, cTop.top) //最頂層節點取最上一格之top
                    assert.strictEqual(n.mat, cTop.mat)
                    assert.strictEqual(n.active, cTop.active)
                }
                kpNode[n.key] = n
            })
            assert.strictEqual(Object.keys(kpNode).length, r.nodes.length) //key唯一

            //元素: 八個角點節點皆作用者才成元素; 依kNew、i、j遞增編號
            let exp = []
            for (let kNew = 1; kNew <= nK; kNew++) {
                for (let i = iMin; i <= iMax - 1; i++) {
                    for (let j = jMin; j <= jMax - 1; j++) {
                        let cs = [
                            `${i}-${j}-${kNew}`, `${i + 1}-${j}-${kNew}`, `${i + 1}-${j + 1}-${kNew}`, `${i}-${j + 1}-${kNew}`,
                            `${i}-${j}-${kNew + 1}`, `${i + 1}-${j}-${kNew + 1}`, `${i + 1}-${j + 1}-${kNew + 1}`, `${i}-${j + 1}-${kNew + 1}`,
                        ].map((k) => kpNode[k])
                        if (cs.every((n) => n.active === 1)) {
                            exp.push({ inde: exp.length + 1, nodes: cs.map((n) => n.indn), mat: cs[0].mat })
                        }
                    }
                }
            }
            assert.deepStrictEqual(r.eles, exp)
            assert.ok(exp.length > 0 && exp.length < nI * nJ * nK, 'fixture must mix active and inactive cells')
        })

        //[合法輸入之寬容]換行用LF、檔尾無換行、夾雜空白行、欄間空白不同: 讀出同golden
        it('tolerates LF line ends, blank lines and different spacing (same result)', async function() {
            let lf = (t) => t.replace(/\r\n/g, '\n')
            sameAsGolden(await readWith({ xyz: lf(textXyz), top: lf(textTop), bot: lf(textBot), mat: lf(textMat) }), 'LF')

            //檔尾無換行與多個尾端空白行
            sameAsGolden(await readWith({ top: textTop.replace(/\r?\n$/, ''), mat: textMat + '\r\n\r\n   \r\n' }), 'tail')

            //夾雜空白行(標題後、數據列間、檔尾)
            let ins = (t) => {
                let ls = t.split('\n')
                ls.splice(1, 0, '\r')
                ls.splice(5, 0, '   ')
                return ls.join('\n')
            }
            sameAsGolden(await readWith({ top: ins(textTop), bot: ins(textBot), mat: ins(textMat) }), 'blank lines')

            //欄值前後之空白數不同
            let sp = (t) => t.split('\n').map((s, n) => (n === 0 ? s : s.replace(/, /g, ' ,   ').replace(/^\s*/, '  '))).join('\n')
            sameAsGolden(await readWith({ top: sp(textTop), mat: sp(textMat), xyz: sp(textXyz) }), 'spacing')
        })

        //[合法輸入之寬容]多餘之欄與xyz第二列以後不採用
        it('ignores extra columns and extra xyz rows', async function() {
            let ex = (t) => t.split('\n').map((s, n) => (n === 0 || s.trim() === '' ? s : s.replace(/\r$/, '') + ', 999, tail\r')).join('\n')
            sameAsGolden(await readWith({ top: ex(textTop), bot: ex(textBot), mat: ex(textMat) }), 'extra columns')
            sameAsGolden(await readWith({ xyz: textXyz + '\r\n1, 2, 3, 4, 5, 6\r\n' }), 'extra xyz rows')
        })

        //[合法輸入之寬容]數值之寫法: 科學記號、正負號、整數欄之'1.0'與'+3'
        it('accepts valid numeric spellings', async function() {
            //top之第2列f欄改用等值之不同寫法: 119.44 -> 1.1944E2 、+119.44; 整數欄 1 -> '+1'、'1.0'、'1e0'
            let r0 = await readWith()
            let t1 = setField(setField(textTop, 3, 5, '1.1944e2'), 4, 5, '+119.7973')
            let m1 = setField(setField(setField(textMat, 3, 3, '+219'), 4, 4, '15.0'), 5, 2, '1e0')
            let r1 = await readWith({ top: t1, mat: m1 })
            assert.ok(JSON.stringify(r1) === JSON.stringify(r0), 'equal spellings must give the same result')
        })

        //[格子洞]mat不含之(i,j,k)位置: 該位置節點之z、mat、active為0, 且不成元素; 與獨立算式一致
        it('a missing cell leaves a hole of zero z, zero mat and inactive node', async function() {
            //自三檔同時刪除同一格(id 57660: k=1, i=221, j=20, 位於作用區內, 其角點節點原皆作用)
            let lineOf = (t) => t.split('\n').findIndex((s) => s.startsWith('57660,')) + 1
            assert.ok(lineOf(textMat) > 1 && lineOf(textMat) === lineOf(textTop) && lineOf(textMat) === lineOf(textBot), 'fixture row layout changed')
            let drop = (t) => dropLine(t, lineOf(t))
            let r = await readWith({ top: drop(textTop), bot: drop(textBot), mat: drop(textMat) })
            assert.strictEqual(r.nodes.length, golden.nodes.length)
            let key = '221-20-' + 3 //kNew=3 <-> kOri=1
            let n = r.nodes.find((v) => v.key === key)
            assert.deepStrictEqual({ z: n.z, mat: n.mat, active: n.active }, { z: 0, mat: 0, active: 0 })
            let top = r.nodes.find((v) => v.key === '221-20-4')
            assert.deepStrictEqual({ z: top.z, mat: top.mat, active: top.active }, { z: 0, mat: 0, active: 0 })
            assert.ok(r.eles.length < golden.eles.length, 'elements touching the hole must be dropped')
            for (let e of r.eles) {
                assert.ok(!e.nodes.includes(n.indn) && !e.nodes.includes(top.indn), 'element uses a hole node')
            }
        })

        //[③, 1.0.82回傳空網格]無數據列之檔(含mat)拒絕: 截斷或空之檔不可被當成[合法之空網格]而回報成功
        it('header-only mat is rejected (a truncated or empty file is not a valid empty mesh)', async function() {
            await mustReject(() => readWith({ mat: textMat.split('\n')[0] + '\n' }), 'invalid fpMat: must have a data row')
        })

    })

    describe('H5: invalid values are rejected, never read as 0', function() {

        //各欄之無效值(標籤 -> 值): 空白、記號、非數字、Infinity、溢位、十六進位; 整數欄另加小數
        let badToken = { empty: '', blank: '   ', dash: '-', NP: 'NP', word: 'canary-Zq9', inf: 'Infinity', big: '1e400', hex: '0x10', nan: 'NaN' }
        let badSpelling = { spaced: '1 2', dsign: '--1', plus: '+', dot: '.', expOnly: '1e', fullwidth: '１２３' } //數字之間有空白、重複符號、只有符號或小數點、缺指數、全形數字
        let badAny = { ...badToken, ...badSpelling }
        let badInt = { ...badAny, frac: '1.5', fracNear: '9007199254740990.9', unsafe: '9007199254740993', unsafeNeg: '-9007199254740992', huge: '1e20' } //K6: 超出安全整數之整數不收; fracNear在範圍內而非整數, 轉換後恰為上限, 訊息不可指為超出範圍
        let outs = ['unsafe', 'unsafeNeg', 'huge'] //為整數而超出範圍者, 整數欄之訊息指出範圍

        //[top、bot]欄: [欄位序, 欄名, 種類, 無效值表]
        let colsTb = [
            [1, 'id', 'an integer', badInt],
            [2, 'k', 'an integer', badInt],
            [3, 'i', 'an integer', badInt],
            [4, 'j', 'an integer', badInt],
            [5, 'f', 'a valid number', badAny],
            [6, 'Active', 'one of 0, 1', { ...badInt, two: '2', neg: '-1' }],
        ]
        let colsMat = [
            [1, 'id', 'an integer', badInt],
            [2, 'k', 'an integer', badInt],
            [3, 'i', 'an integer', badInt],
            [4, 'j', 'an integer', badInt],
            [5, 'f', 'an integer', badInt],
        ]

        for (let [fileKey, fpName, cols, nCol] of [['top', 'fpTop', colsTb, 7], ['bot', 'fpBot', colsTb, 7], ['mat', 'fpMat', colsMat, 6]]) {

            for (let [col, name, kind, bads] of cols) {
                it(`${fpName} column ${name}: rejects ${Object.keys(bads).join(', ')}`, async function() {
                    let text = { top: textTop, bot: textBot, mat: textMat }[fileKey]
                    for (let [label, token] of Object.entries(bads)) {
                        let ov = { [fileKey]: setField(text, 5, col, token) }
                        let range = kind === 'an integer' && outs.includes(label) ? ' from -9007199254740991 to 9007199254740991' : ''
                        let msg = `invalid ${fpName} line 5 column ${name}: must be ${kind}${range}`
                        try {
                            await mustReject(() => readWith(ov), msg, token.length >= 3 ? [token] : [])
                        }
                        catch (err) {
                            assert.fail(`bad value [${label}] was not rejected as expected: ${err.message}`)
                        }
                    }
                })
            }

            it(`${fpName}: a row with missing columns is rejected`, async function() {
                let text = { top: textTop, bot: textBot, mat: textMat }[fileKey]
                for (let n of [1, 2, 3, 4, nCol - 1]) { //n=0為空白行, 依現行行為略過
                    let ov = { [fileKey]: cutFields(text, 5, n) }
                    await mustReject(() => readWith(ov), `invalid ${fpName} line 5: must have at least ${nCol} columns`)
                }
            })

            it(`${fpName}: the line number is the physical line (blank lines counted)`, async function() {
                let text = { top: textTop, bot: textBot, mat: textMat }[fileKey]
                let ls = text.split('\n')
                ls.splice(2, 0, '', '  ') //標題後第2行起插入兩個空白行, 原第5行移至第7行
                let ov = { [fileKey]: setField(ls.join('\n'), 7, 2, 'NP') }
                await mustReject(() => readWith(ov), `invalid ${fpName} line 7 column k: must be an integer`, ['NP'])
            })

        }

        it('top and bot must have a row for every id of mat (a missing row is not read as 0)', async function() {
            await mustReject(() => readWith({ top: dropLine(textTop, 7) }), 'invalid fpTop: must have a row for every id of fpMat')
            await mustReject(() => readWith({ bot: dropLine(textBot, 9) }), 'invalid fpBot: must have a row for every id of fpMat')
            //只有標題列(無數據列)者, 於[無數據列]先被拒(③, 見hand-written組)
            await mustReject(() => readWith({ top: textTop.split('\n')[0] + '\n' }), 'invalid fpTop: must have a data row')
        })

        it('xyz: each of the six columns rejects invalid values', async function() {
            let names = ['bottomleft_x', 'bottomleft_y', 'bottomleft_z', 'size_x', 'size_y', 'size_z']
            for (let col = 0; col < 6; col++) {
                for (let [label, token] of Object.entries(badAny)) {
                    let ov = { xyz: setField(textXyz, 2, col, token) }
                    try {
                        await mustReject(() => readWith(ov), `invalid fpXyz line 2 column ${names[col]}: must be a valid number`, token.length >= 3 ? [token] : [])
                    }
                    catch (err) {
                        assert.fail(`xyz column ${names[col]} bad value [${label}] was not rejected as expected: ${err.message}`)
                    }
                }
            }
        })

        it('xyz: missing columns or missing data row are rejected', async function() {
            for (let n of [1, 3, 5]) {
                await mustReject(() => readWith({ xyz: cutFields(textXyz, 2, n) }), 'invalid fpXyz line 2: must have at least 6 columns')
            }
            await mustReject(() => readWith({ xyz: cutFields(textXyz, 2, 0) }), 'invalid fpXyz: must have a data row') //全空之行視為空白行
            await mustReject(() => readWith({ xyz: textXyz.split('\n')[0] + '\n' }), 'invalid fpXyz: must have a data row')
            await mustReject(() => readWith({ xyz: '' }), 'invalid fpXyz: must have a data row')
            await mustReject(() => readWith({ xyz: '\r\n  \r\n' }), 'invalid fpXyz: must have a data row')
        })

        it('the first failing file is reported in order xyz, top, bot, mat', async function() {
            let bad = (t) => setField(t, 3, 5, 'NP')
            await mustReject(() => readWith({ xyz: setField(textXyz, 2, 0, 'NP'), top: bad(textTop) }), 'invalid fpXyz line 2 column bottomleft_x: must be a valid number')
            await mustReject(() => readWith({ top: bad(textTop), bot: bad(textBot), mat: setField(textMat, 3, 5, 'NP') }), 'invalid fpTop line 3 column f: must be a valid number')
            await mustReject(() => readWith({ bot: bad(textBot), mat: setField(textMat, 3, 5, 'NP') }), 'invalid fpBot line 3 column f: must be a valid number')
        })

    })

    describe('file path arguments (V19, K9)', function() {

        it('rejects a non-string, empty or NUL path before reading anything', async function() {
            let a = [fixPath('xyz.txt'), fixPath('top.txt'), fixPath('bot.txt'), fixPath('mat.txt')]
            let names = ['fpXyz', 'fpTop', 'fpBot', 'fpMat']
            for (let idx = 0; idx < 4; idx++) {
                for (let v of [undefined, null, '', 0, 1, 2, true, {}, [], 'a\0b']) {
                    let args = a.slice()
                    args[idx] = v
                    await mustReject(() => wmg.readGms(...args), (v === 'a\0b') ? `invalid ${names[idx]}: must not contain a NUL character` : `invalid ${names[idx]}: must be a non-empty string`)
                }
            }
        })

        it('a file that can not be read is reported by code, without the path', async function() {
            let fpNo = `${dirTmp}/no-such-folder-Zq9/x.txt`
            let a = [fixPath('xyz.txt'), fixPath('top.txt'), fixPath('bot.txt'), fixPath('mat.txt')]
            let names = ['fpXyz', 'fpTop', 'fpBot', 'fpMat']
            for (let idx = 0; idx < 4; idx++) {
                let args = a.slice()
                args[idx] = fpNo
                await mustReject(() => wmg.readGms(...args), `can not read ${names[idx]} (ENOENT)`, ['Zq9', 'no-such-folder'])
            }
        })

        it('another file system error is reported by its own code (a folder given as a file)', async function() {
            let a = [fixPath('xyz.txt'), fixPath('top.txt'), fixPath('bot.txt'), fixPath('mat.txt')]
            let names = ['fpXyz', 'fpTop', 'fpBot', 'fpMat']
            for (let idx = 0; idx < 4; idx++) {
                let args = a.slice()
                args[idx] = dirTmp
                await mustReject(() => wmg.readGms(...args), `can not read ${names[idx]} (EISDIR)`, ['unit-read'])
            }
        })

        //四個路徑於進入函數時即轉為絕對路徑, 其後工作目錄改變(此處於讀完第一檔後)不影響其餘各檔(於子行程執行)
        it('all paths are resolved when the function is called', async function() {
            let fd = `${dirTmp}/resolve`
            fs.mkdirSync(`${fd}/a`, { recursive: true })
            fs.mkdirSync(`${fd}/b`)
            for (let n of ['xyz.txt', 'top.txt', 'bot.txt', 'mat.txt']) {
                fs.copyFileSync(fixPath(n), `${fd}/a/${n}`)
            }
            let r = spawnSync(process.execPath, ['./test/tools/chdirCase.mjs', 'read', `${fd}/a`, `${fd}/b`], { encoding: 'utf8', windowsHide: true })
            assert.deepStrictEqual(JSON.parse(r.stdout), { ok: true, message: '', nNodes: golden.nodes.length })
        })

        //逐一只使一個路徑為相對路徑(絕對路徑不需工作目錄), 訊息須指出該參數
        it('a working directory that can not be read is reported by code, for each path', async function() {
            let abs = ['xyz.txt', 'top.txt', 'bot.txt', 'mat.txt'].map((v) => path.resolve(fixPath(v)))
            for (let [i, name] of ['fpXyz', 'fpTop', 'fpBot', 'fpMat'].entries()) {
                let fps = abs.map((v, k) => (k === i ? 'canary-Zq9.txt' : v))
                let orig = process.cwd
                process.cwd = () => {
                    throw Object.assign(new Error('uv_cwd canary-Zq9'), { code: 'EACCES' }) //與檔案不存在之ENOENT區分
                }
                let p = null
                try {
                    p = wmg.readGms(...fps)
                }
                finally {
                    process.cwd = orig
                }
                await mustReject(() => p, `can not read ${name} (EACCES)`, ['canary-Zq9'])
            }
        })

        //錯誤碼只取wsemi getDiagBriefErr之白名單: 無代碼、代碼不在白名單、非Error之拋出值皆為UNKNOWN; 原生訊息(可含路徑)一律不外露
        it('a read error without a known code is reported as UNKNOWN, a known code as itself, never the native message', async function() {
            let a = [fixPath('xyz.txt'), fixPath('top.txt'), fixPath('bot.txt'), fixPath('mat.txt')]
            let orig = fs.readFileSync
            let cases = [
                [new Error('boom canary-Zq9'), 'UNKNOWN'], //無代碼
                [Object.assign(new Error('boom canary-Zq9'), { code: 'canary-Zq9 not a code' }), 'UNKNOWN'], //代碼不在白名單
                [Object.assign(new Error('boom canary-Zq9'), { code: '' }), 'UNKNOWN'],
                ['canary-Zq9', 'UNKNOWN'], //非Error
                [Object.assign(new Error('boom canary-Zq9'), { code: 'EMFILE' }), 'EMFILE'], //白名單內之系統錯誤碼
            ]
            for (let [thrown, code] of cases) {
                let p = null
                fs.readFileSync = function(fp, ...rest) {
                    if (path.resolve(fp) === path.resolve(a[2])) {
                        throw thrown
                    }
                    return orig.call(this, fp, ...rest)
                }
                try {
                    p = wmg.readGms(...a) //readGms之檢查與讀檔皆於呼叫時同步執行, 還原替身後再等待結果
                }
                finally {
                    fs.readFileSync = orig
                }
                await mustReject(() => p, `can not read fpBot (${code})`, ['canary-Zq9', 'boom'])
            }
        })

    })

})
