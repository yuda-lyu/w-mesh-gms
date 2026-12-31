import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import wmg from '../src/WMeshGms.mjs'
import { mustReject, readFix, rowsBHD02, rowsBHD03, toCol, getWriteCases } from './tools/gmsSample.mjs'


//writeGms之測試. 輸入取自src內寫入格式註解所載之兩孔真實孔位數據(BH-D02、BH-D03), 見test/tools/gmsSample.mjs.
//寫出格式(依註解): 標題列 name,X,Y,Z,SoilID,HGUID,HorizonID; 每孔n層輸出n+1列(前n列為各層起始深度之高程, 第n+1列為最末層之結束深度之高程),
//  各組mnes之孔列後接一空白行.
let dirTmp = './test/_tmp/unit-write'
let golden = JSON.parse(readFix('write.expected.json'))
let head = 'name,X,Y,Z,SoilID,HGUID,HorizonID\n'

let seq = 0


function fpNew() {
    seq++
    return `${dirTmp}/out${seq}.csv`
}


//判斷路徑p是否為fp本身, 或其暫存檔(wsemi fsWriteTextAtomic於同資料夾建立「檔名.識別.tmp」); 以解析後之絕對路徑比對
function isTargetOrTmp(fp) {
    let t = path.resolve(fp)
    return (p) => {
        if (typeof p !== 'string') {
            return false
        }
        let a = path.resolve(p)
        return a === t || (a.startsWith(t + '.') && a.endsWith('.tmp'))
    }
}


async function writeRead(mnes, opt) {
    let fp = fpNew()
    let res = await wmg.writeGms(mnes, fp, opt)
    return { res, text: fs.readFileSync(fp, 'utf8'), fp }
}


//單孔之mnes(取BH-D02), 可就col與layers逐點改寫
function base(fun) {
    let col = toCol('BH-D02', 309253.1208, 2797847.883, rowsBHD02)
    if (fun) {
        fun(col)
    }
    return { name: 'sample', cols: [col] }
}


//預期失敗, 並確認fpOut既有內容未被動(先於任何副作用, V17)
async function mustRejectNoWrite(mnes, opt, msg, secrets = []) {
    let fp = fpNew()
    fs.writeFileSync(fp, 'keep', 'utf8')
    await mustReject(() => wmg.writeGms(mnes, fp, opt), msg, secrets)
    assert.strictEqual(fs.readFileSync(fp, 'utf8'), 'keep')
}


//獨立解析寫出之文字: 回傳各孔(以name分群)之列[ name, X, Y, Z, SoilID, HGUID, HorizonID ]
function parseOut(text) {
    let ls = text.split('\n')
    assert.strictEqual(ls[0] + '\n', head)
    let r = []
    for (let l of ls.slice(1)) {
        if (l === '') {
            continue
        }
        let v = l.split(',')
        assert.strictEqual(v.length, 7)
        r.push(v)
    }
    return r
}


describe('unit-write', function() {

    before(function() {
        fs.mkdirSync(dirTmp, { recursive: true })
    })

    after(function() {
        fs.rmSync(dirTmp, { recursive: true, force: true })
    })

    describe('characterization: real borehole sample, valid input', function() {

        //[釘住現行之正確行為]寫出之位元組(golden由修前版產出); 回傳null
        for (let key of Object.keys(getWriteCases())) {
            it(`case ${key}: output bytes equal the golden, resolves null`, async function() {
                let c = getWriteCases()[key]
                let { res, text } = await writeRead(c.mnes, c.opt)
                assert.strictEqual(res, null)
                assert.ok(text === golden[key], `${key}: output differs from golden`)
            })
        }

        //[格式語意]以獨立解析核對: 每孔n+1列, 高程、SoilID、HGUID、HorizonID與孔位表一致
        it('rows follow the format (independent oracle)', async function() {
            let c = getWriteCases().single
            let { text } = await writeRead(c.mnes, c.opt)
            let rs = parseOut(text)
            let exp = []
            for (let [name, x, y, rows] of [['BH-D02', 309253.1208, 2797847.883, rowsBHD02], ['BH-D03', 309275.1323, 2797812.463, rowsBHD03]]) {
                rows.forEach((v, i) => {
                    let last = i === rows.length - 1
                    //孔底列沿用最末層之SoilID、HGUID、HorizonID
                    let src = last ? rows[i - 1] : v
                    exp.push([name, x, y, v[0], src[1], src[2], src[3]])
                })
            }
            assert.strictEqual(rs.length, exp.length)
            rs.forEach((v, i) => {
                assert.strictEqual(v[0], exp[i][0])
                assert.strictEqual(Number(v[1]), exp[i][1])
                assert.strictEqual(Number(v[2]), exp[i][2])
                assert.ok(Math.abs(Number(v[3]) - exp[i][3]) < 1e-9, 'Z differs')
                assert.deepStrictEqual(v.slice(4).map(Number), exp[i].slice(4))
            })
            assert.ok(text.endsWith('\n\n'), 'each mnes block is followed by an empty line')
            assert.strictEqual(text.startsWith(head), true)
        })

        it('each mnes of an array gives its own block, in order', async function() {
            let c = getWriteCases().multi
            let { text } = await writeRead(c.mnes, c.opt)
            let parts = text.slice(head.length).split('\n\n')
            assert.strictEqual(parts.length, 3) //兩組 + 最末之空字串
            assert.strictEqual(parts[2], '')
            assert.ok(parts[0].split('\n').every((l) => l.startsWith('BH-D02,')))
            assert.ok(parts[1].split('\n').every((l) => l.startsWith('3,')))
        })

        //[合法輸入]各種孔號寫法原樣輸出(含連字號、底線、空白、非ASCII); 孔號缺漏以cols索引代替
        it('ids: valid forms are written as given, a missing id falls back to the index', async function() {
            for (let id of ['BH-D02', 'bh_2', 'a b', '孔1', '7', 'x.y']) {
                let { text } = await writeRead(base((c) => {
                    c.id = id
                }))
                assert.ok(parseOut(text).every((v) => v[0] === id), `id [${id}] changed`)
            }
            for (let [id, exp] of [[5, '5'], [0, '0'], [1.5, '1.5'], ['  ', '  ']]) {
                let { text } = await writeRead(base((c) => {
                    c.id = id
                }))
                assert.ok(parseOut(text).every((v) => v[0] === exp), `id [${exp}] changed`)
            }
            for (let id of [undefined, null, '']) {
                let m = {
                    name: 'x',
                    cols: [base().cols[0], base((c) => {
                        c.id = id
                    }).cols[0]]
                }
                let { text } = await writeRead(m)
                let ns = parseOut(text).map((v) => v[0])
                assert.strictEqual(ns.length, 36)
                assert.ok(ns.slice(0, 18).every((n) => n === 'BH-D02'))
                assert.ok(ns.slice(18).every((n) => n === '1'), 'missing id must use the col index')
            }
        })

        it('numeric strings are written as numbers; missing mat and type are 0', async function() {
            let { text } = await writeRead(base((c) => {
                c.x = ' 309253.1208 '
                c.y = '2.797847883e6'
                c.z = '8.65'
                c.layers = [{ depthStart: '0', depthEnd: ' 1.5 ' }, { depthStart: 1.5, depthEnd: 3, mat: '4', type: 9 }]
            }))
            let rs = parseOut(text)
            assert.deepStrictEqual(rs, [
                ['BH-D02', '309253.1208', '2797847.883', '8.65', '0', '0', '0'],
                ['BH-D02', '309253.1208', '2797847.883', '7.15', '4', '4', '9'],
                ['BH-D02', '309253.1208', '2797847.883', '5.65', '4', '4', '9'],
            ])
        })

        it('funProcLayers receives the layers of one col and its result is written', async function() {
            let calls = []
            let funProcLayers = (rs) => {
                calls.push(rs)
                return rs.slice(0, 2)
            }
            let { text } = await writeRead(base(), { funProcLayers })
            assert.strictEqual(calls.length, 1)
            assert.strictEqual(calls[0].length, 17)
            //起訖深度先轉為朝下為正(depthStart = -(z - depthStart))再交給外部
            assert.deepStrictEqual(calls[0][0], { name: 'BH-D02', X: 309253.1208, Y: 2797847.883, depthStart: -8.65, depthEnd: -8.43, SoilID: 1, HGUID: 1, HorizonID: 27 })
            assert.deepStrictEqual(parseOut(text).map((v) => v.slice(3)), [['8.65', '1', '1', '27'], ['8.43', '2', '2', '26'], ['8.030000000000001', '2', '2', '26']])
        })

        //depthStart、depthEnd為「高程取負號」(孔口起算深度 - z), 回傳之新分層以同一定義換算: 孔口起算深度d之值為d - z, 寫出之Z為z - d
        it('new layers returned by funProcLayers use the same definition: depth from the top of the borehole minus z', async function() {
            let z = 30
            let layers = [{ depthStart: 0, depthEnd: 5, mat: 1, type: 1 }, { depthStart: 5, depthEnd: 12, mat: 2, type: 2 }]
            let seen = []
            let { text } = await writeRead({ cols: [{ id: 'BH-1', x: 100, y: 200, z, layers }] }, {
                funProcLayers: (rs) => {
                    seen = rs.map((v) => [v.depthStart + z, v.depthEnd + z])
                    return [
                        { ...rs[0], depthStart: 0 - z, depthEnd: 8 - z },
                        { ...rs[1], depthStart: 8 - z, depthEnd: 12 - z },
                    ]
                },
            })
            assert.deepStrictEqual(seen, [[0, 5], [5, 12]])
            assert.deepStrictEqual(parseOut(text).map((v) => v.slice(3, 5)), [['30', '1'], ['22', '2'], ['18', '2']])
        })

        it('funProcLayers is called once per col, in order', async function() {
            let names = []
            await writeRead({ name: 'x', cols: [base().cols[0], toCol('B3', 1, 2, rowsBHD03)] }, {
                funProcLayers: (rs) => {
                    names.push(rs[0].name)
                    return rs
                }
            })
            assert.deepStrictEqual(names, ['BH-D02', 'B3'])
        })

        //[②]未給(opt省略、undefined、null, funProcLayers為undefined或null)者視為未給, 輸出同未給時; 其他鍵(如debug、funLog)已無作用, 給了亦忽略
        it('an opt or a funProcLayers that is not given (undefined, null) writes the same as no opt', async function() {
            let exp = golden.single
            let m = () => getWriteCases().single.mnes
            for (let opt of [undefined, null, {}, { funProcLayers: null }, { funProcLayers: undefined }, { debug: true, funLog: () => {} }]) {
                let { text } = await writeRead(m(), opt)
                assert.ok(text === exp, 'output changed for a not-given funProcLayers')
            }
        })

        it('overwrites an existing output file', async function() {
            let fp = fpNew()
            fs.writeFileSync(fp, 'old content', 'utf8')
            await wmg.writeGms(getWriteCases().single.mnes, fp)
            assert.ok(fs.readFileSync(fp, 'utf8') === golden.single)
        })

    })

    describe('H5: invalid numbers and ids are rejected, not coerced', function() {

        let badNum = {
            undef: undefined,
            nul: null,
            empty: '',
            blank: ' ',
            word: 'canary-Zq9',
            infStr: 'Infinity',
            ninfStr: '-Infinity',
            inf: Infinity,
            ninf: -Infinity,
            nan: NaN,
            hex: '0x10',
            big: '1e400',
            bool: true,
            bigint: 10n, //K6: 不支援BigInt
            obj: {},
            arr: [],
            arr1: [1],
            spaced: '1 2', //數字之間有空白
            dsign: '--1', //重複符號
            plus: '+', //只有符號
            dot: '.', //只有小數點
            expOnly: '1e', //缺指數
            fullwidth: '１２３', //全形數字
            numObj: Object(5), //包裝物件(不是原始數字)
            strObj: Object('5'),
            sym: Symbol('x'), //符號(不可轉為數字, 亦不可拋出TypeError而非預期之訊息)
        }
        let secretOf = (v) => (typeof v === 'string' && v.length >= 3 ? [v] : [])

        for (let key of ['x', 'y', 'z']) {
            it(`col.${key}: rejects every invalid value`, async function() {
                for (let [label, v] of Object.entries(badNum)) {
                    try {
                        await mustRejectNoWrite(base((c) => {
                            c[key] = v
                        }), {}, `invalid mnes[0].cols[0].${key}: must be a valid number`, secretOf(v))
                    }
                    catch (err) {
                        assert.fail(`col.${key} bad value [${label}] was not rejected as expected: ${err.message}`)
                    }
                }
            })
        }

        for (let key of ['depthStart', 'depthEnd']) {
            it(`layer.${key}: rejects every invalid value`, async function() {
                for (let [label, v] of Object.entries(badNum)) {
                    try {
                        await mustRejectNoWrite(base((c) => {
                            c.layers[2][key] = v
                        }), {}, `invalid mnes[0].cols[0].layers[2].${key}: must be a valid number`, secretOf(v))
                    }
                    catch (err) {
                        assert.fail(`layer.${key} bad value [${label}] was not rejected as expected: ${err.message}`)
                    }
                }
            })
        }

        //mat、type: 缺鍵補0(合法), 有給而非整數者拒絕
        for (let key of ['mat', 'type']) {
            it(`layer.${key}: a given non-integer is rejected`, async function() {
                let msgInt = `invalid mnes[0].cols[0].layers[1].${key}: must be an integer`
                let msgRange = `${msgInt} from -9007199254740991 to 9007199254740991` //為整數而超出範圍者, 訊息指出範圍
                let outs = ['huge', 'hugeNeg', 'hugeStr', 'unsafe', 'unsafeNeg', 'unsafeStr']
                let bads = {
                    nul: null,
                    empty: '',
                    blank: ' ',
                    word: 'canary-Zq9',
                    frac: 1.5,
                    fracStr: '1.5',
                    inf: Infinity,
                    nan: NaN,
                    hex: '0x10',
                    bool: true,
                    obj: {},
                    arr: [],
                    comma: '1,2',
                    huge: 1e20,
                    hugeNeg: -1e20,
                    hugeStr: '1e20',
                    unsafe: Number.MAX_SAFE_INTEGER + 1, //K6: 超出安全整數
                    unsafeNeg: Number.MIN_SAFE_INTEGER - 1,
                    unsafeStr: '9007199254740993',
                    fracNear: '9007199254740990.9', //範圍內而非整數, 轉換後恰為上限, 訊息不可指為超出範圍
                    big: '1e400', //非有限數
                    bigint: 10n, //K6: 不支援BigInt
                    spaced: '1 2',
                    dot: '.',
                    numObj: Object(5), //包裝物件
                    sym: Symbol('x'),
                }
                for (let [label, v] of Object.entries(bads)) {
                    try {
                        await mustRejectNoWrite(base((c) => {
                            c.layers[1][key] = v
                        }), {}, outs.includes(label) ? msgRange : msgInt, secretOf(v))
                    }
                    catch (err) {
                        assert.fail(`layer.${key} bad value [${label}] was not rejected as expected: ${err.message}`)
                    }
                }
            })
        }

        it('integers at both ends of the allowed range are accepted', async function() {
            let { text } = await writeRead(base((c) => {
                c.layers[0].mat = 9007199254740991
                c.layers[0].type = '-9007199254740991'
            }))
            assert.deepStrictEqual(parseOut(text)[0].slice(4), ['9007199254740991', '9007199254740991', '-9007199254740991'])
        })

        //合法之數字寫法(同wsemi isenum / iseint): '5.'為數字也為整數, '.5'只是數字
        it('accepts 5. as a number and an integer, and .5 as a number (converted numbers are written)', async function() {
            let { text } = await writeRead(base((c) => {
                c.x = '5.'
                c.y = '.5'
                c.layers[1].mat = '3.'
            }))
            let rs = parseOut(text)
            assert.strictEqual(Number(rs[0][1]), 5)
            assert.strictEqual(Number(rs[0][2]), 0.5)
            assert.strictEqual(rs[1][4], '3') //第2層(索引1)之SoilID取自mat
        })

        it('overflow of z - depth is rejected', async function() {
            await mustRejectNoWrite(base((c) => {
                c.z = 1.7e308
                c.layers[0].depthStart = -1.7e308
            }), {}, 'invalid mnes[0].cols[0].layers[0].depthStart: must keep z - depthStart finite')
            await mustRejectNoWrite(base((c) => {
                c.z = -1.7e308
                c.layers[3].depthEnd = 1.7e308
            }), {}, 'invalid mnes[0].cols[0].layers[3].depthEnd: must keep z - depthEnd finite')
        })

        it('no output is produced when any col is invalid (validation precedes the write)', async function() {
            let m = {
                name: 'x',
                cols: [base().cols[0], base((c) => {
                    c.layers[5].depthEnd = 'NP'
                }).cols[0]]
            }
            await mustRejectNoWrite(m, {}, 'invalid mnes[0].cols[1].layers[5].depthEnd: must be a valid number', ['NP'])
            //第二組mnes內之錯誤亦於寫檔前發現
            await mustRejectNoWrite([base(), base((c) => {
                c.x = '-'
            })], {}, 'invalid mnes[1].cols[0].x: must be a valid number')
        })

        //[§2]孔號含分欄或換行字元會使CSV錯欄, 拒收; 型別無效者亦拒收
        it('ids that would break the CSV row are rejected', async function() {
            let msgChar = 'invalid mnes[0].cols[0].id: must not contain a comma, a double quote or a control character'
            for (let id of ['a,b', ',', 'a\nb', 'a\rb', 'a\r\nb', 'a"b', 'a\tb', 'a\0b', 'a\x7fb', 'a\x1fb']) {
                await mustRejectNoWrite(base((c) => {
                    c.id = id
                }), {}, msgChar)
            }
            let msgType = 'invalid mnes[0].cols[0].id: must be a non-empty string or a valid number'
            for (let id of [NaN, Infinity, -Infinity, true, false, {}, [], ['a'], () => 1]) {
                await mustRejectNoWrite(base((c) => {
                    c.id = id
                }), {}, msgType)
            }
        })

        //孔號含孤立之代理碼元者無法以utf-8寫出(會變成U+FFFD而與所給者不同), 拒收; 成對者(emoji等)原樣寫出
        it('an id with a lone surrogate is rejected, a surrogate pair is written as given', async function() {
            let hi = String.fromCharCode(0xd83d)
            let lo = String.fromCharCode(0xde00)
            let msg = 'must be a well-formed string without lone surrogates'
            for (let id of [hi, lo, `a${hi}b`, `a${lo}`, `${lo}${hi}`]) {
                await mustRejectNoWrite(base((c) => {
                    c.id = id
                }), {}, `invalid mnes[0].cols[0].id: ${msg}`)
                await mustRejectNoWrite(base(), { funProcLayers: (rs) => [{ ...rs[0], name: id }] }, `invalid mnes[0].cols[0].funProcLayers result[0].name: ${msg}`)
            }
            let id = `孔${hi}${lo}`
            let { text } = await writeRead(base((c) => {
                c.id = id
            }))
            assert.strictEqual(parseOut(text)[0][0], id)
        })

        //[§2]'Infinity'座標不再寫出1.79e+308
        it('an infinite coordinate is never written as the largest double', async function() {
            for (let v of [Infinity, '+Infinity', 'Infinity', -Infinity]) {
                let fp = fpNew()
                let err = null
                try {
                    await wmg.writeGms(base((c) => {
                        c.x = v
                    }), fp)
                }
                catch (e) {
                    err = e
                }
                assert.ok(err !== null, 'must be rejected')
                assert.ok(!fs.existsSync(fp), 'must not write a file')
            }
        })

    })

    describe('structure checks (V19)', function() {

        it('rejects invalid mnes, cols and layers', async function() {
            for (let m of [undefined, null, '', 'x', 5, true, [], {}, () => 1]) {
                await mustRejectNoWrite(m, {}, 'invalid mnes: must be a non-empty object or array')
            }
            //陣列之元素須為(有鍵之)物件
            for (let v of [5, {}, '', null, undefined]) {
                await mustRejectNoWrite([v], {}, 'invalid mnes[0]: must be a non-empty object')
            }
            await mustRejectNoWrite([base(), {}], {}, 'invalid mnes[1]: must be a non-empty object')
            await mustRejectNoWrite([base(), null], {}, 'invalid mnes[1]: must be a non-empty object')
            for (let cols of [undefined, null, [], {}, 'x', 5]) {
                await mustRejectNoWrite({ name: 'x', cols }, {}, 'invalid mnes[0].cols: must be a non-empty array')
            }
            for (let v of [{}, '', null, undefined]) {
                await mustRejectNoWrite({ name: 'x', cols: [v] }, {}, 'invalid mnes[0].cols[0].x: must be a valid number')
                await mustRejectNoWrite(base((c) => {
                    c.layers = [v]
                }), {}, 'invalid mnes[0].cols[0].layers[0].depthStart: must be a valid number')
            }
            for (let layers of [undefined, null, [], {}, 'x', 5]) {
                await mustRejectNoWrite(base((c) => {
                    c.layers = layers
                }), {}, 'invalid mnes[0].cols[0].layers: must be a non-empty array')
            }
        })

        //陣列之空格(未給值之索引)為無效元素, 拒絕而非略過(略過則該孔或該層由輸出消失而仍回報成功), 索引為其於陣列內之位置
        it('an empty slot of an array is rejected at its own index, never skipped', async function() {
            let b = base()
            let [col] = b.cols
            let ls = col.layers
            let msgMne = (i) => `invalid mnes[${i}]: must be a non-empty object`
            let msgCol = (k) => `invalid mnes[0].cols[${k}].x: must be a valid number`
            let msgLayer = (k) => `invalid mnes[0].cols[0].layers[${k}].depthStart: must be a valid number`
            let msgRes = (k) => `invalid mnes[0].cols[0].funProcLayers result[${k}]: must be an object`
            let sparse = (n, kp) => Object.assign(new Array(n), kp)

            for (let [m, msg] of [
                [new Array(1), msgMne(0)],
                [new Array(2), msgMne(0)],
                [sparse(2, { 0: b }), msgMne(1)],
                [sparse(3, { 0: b, 2: b }), msgMne(1)],
                [{ cols: new Array(1) }, msgCol(0)],
                [{ cols: new Array(2) }, msgCol(0)],
                [{ cols: sparse(3, { 0: col, 2: col }) }, msgCol(1)],
                [{ cols: [{ ...col, layers: new Array(1) }] }, msgLayer(0)],
                [{ cols: [{ ...col, layers: new Array(2) }] }, msgLayer(0)],
                [{ cols: [{ ...col, layers: sparse(3, { 0: ls[0], 2: ls[2] }) }] }, msgLayer(1)],
            ]) {
                await mustRejectNoWrite(m, {}, msg)
            }
            await mustRejectNoWrite(b, { funProcLayers: () => new Array(2) }, msgRes(0))
            await mustRejectNoWrite(b, { funProcLayers: (rs) => sparse(3, { 0: rs[0], 2: rs[2] }) }, msgRes(1))
        })

        //name不讀、不檢(GMS之格式沒有寫入name之處)
        it('the name of mnes is neither required nor read', async function() {
            let { cols } = getWriteCases().single.mnes
            let names = [{}, { name: undefined }, { name: 5 }, { name: {} }]
            for (let v of names) {
                let { text } = await writeRead({ ...v, cols })
                assert.ok(text === golden.single, 'name must not change the output')
            }
            let m = Object.defineProperty({ cols }, 'name', {
                enumerable: true,
                get() {
                    throw new Error('name was read')
                }
            })
            let { text } = await writeRead(m)
            assert.ok(text === golden.single)
        })

        it('the array form reports the index of the failing mnes', async function() {
            await mustRejectNoWrite([base(), { name: 'x', cols: [] }], {}, 'invalid mnes[1].cols: must be a non-empty array')
        })

        it('rejects an invalid fpOut before any work', async function() {
            let m = base()
            for (let v of [undefined, null, '', 0, 1, 2, true, {}, []]) {
                await mustReject(() => wmg.writeGms(m, v, {}), 'invalid fpOut: must be a non-empty string')
            }
            await mustReject(() => wmg.writeGms(m, 'a\0b', {}), 'invalid fpOut: must not contain a NUL character')
        })

        it('a file that can not be written is reported by code, without the path', async function() {
            let fp = `${dirTmp}/no-such-folder-Zq9/out.csv`
            await mustReject(() => wmg.writeGms(base(), fp), 'can not write fpOut (ENOENT)', ['Zq9', 'no-such-folder'])
        })

        it('another file system error is reported by its own code (a folder given as fpOut)', async function() {
            await mustReject(() => wmg.writeGms(base(), dirTmp), 'can not write fpOut (EISDIR)', ['unit-write'])
        })

        //錯誤碼只取wsemi getDiagBriefErr之白名單: 無代碼、代碼不在白名單、非Error之拋出值皆為UNKNOWN; 原生訊息(可含路徑)一律不外露
        //  (⑤後內容先寫入同資料夾之暫存檔, 故替身針對fpOut之暫存檔拋錯)
        it('a write error without a known code is reported as UNKNOWN, a known code as itself, never the native message', async function() {
            let orig = fs.writeFileSync
            let cases = [
                [new Error('boom canary-Zq9'), 'UNKNOWN'], //無代碼
                [Object.assign(new Error('boom canary-Zq9'), { code: 'canary-Zq9 not a code' }), 'UNKNOWN'], //代碼不在白名單
                [Object.assign(new Error('boom canary-Zq9'), { code: '' }), 'UNKNOWN'],
                ['canary-Zq9', 'UNKNOWN'], //非Error
                [Object.assign(new Error('boom canary-Zq9'), { code: 'ENOSPC' }), 'ENOSPC'], //白名單內之系統錯誤碼
            ]
            for (let [thrown, code] of cases) {
                let fp = fpNew()
                let hit = isTargetOrTmp(fp)
                fs.writeFileSync = function(p, ...rest) {
                    if (hit(p)) {
                        throw thrown
                    }
                    return orig.call(this, p, ...rest)
                }
                try {
                    await mustReject(() => wmg.writeGms(base(), fp), `can not write fpOut (${code})`, ['canary-Zq9', 'boom'])
                }
                finally {
                    fs.writeFileSync = orig
                }
            }
        })

    })

    //[⑤]整檔取代: 內容先寫入同資料夾之暫存檔, 完整寫完才取代fpOut(wsemi fsWriteTextAtomic, 同w-mesh-vtk 1.0.76); 失敗時fpOut維持原狀(原內容或不存在), 不留半份檔案與暫存檔
    describe('atomic write: the output is replaced as a whole or not at all', function() {

        //每案各用一個專屬資料夾, 以便以檔案清單斷言[不留暫存檔]
        let seqFd = 0
        function fdNew() {
            seqFd++
            let fd = `${dirTmp}/atomic${seqFd}`
            fs.mkdirSync(fd)
            return fd
        }

        it('a write that fails half way leaves the existing file as it was, and no temporary file', async function() {
            let fd = fdNew()
            let fp = `${fd}/out.csv`
            fs.writeFileSync(fp, 'keep', 'utf8')
            let orig = fs.writeFileSync
            let hit = isTargetOrTmp(fp)
            fs.writeFileSync = function(p, data, ...rest) {
                if (hit(p)) {
                    orig.call(this, p, String(data).slice(0, 8), ...rest) //模擬寫到一半磁碟已滿: 已落地半份內容後才失敗
                    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
                }
                return orig.call(this, p, data, ...rest)
            }
            try {
                await mustReject(() => wmg.writeGms(base(), fp), 'can not write fpOut (ENOSPC)')
            }
            finally {
                fs.writeFileSync = orig
            }
            assert.strictEqual(fs.readFileSync(fp, 'utf8'), 'keep') //既有檔未被截斷或改寫
            assert.deepStrictEqual(fs.readdirSync(fd), ['out.csv']) //暫存檔已清除
        })

        it('a write that fails half way creates no file when there was none', async function() {
            let fd = fdNew()
            let fp = `${fd}/out.csv`
            let orig = fs.writeFileSync
            let hit = isTargetOrTmp(fp)
            fs.writeFileSync = function(p, data, ...rest) {
                if (hit(p)) {
                    orig.call(this, p, String(data).slice(0, 8), ...rest)
                    throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
                }
                return orig.call(this, p, data, ...rest)
            }
            try {
                await mustReject(() => wmg.writeGms(base(), fp), 'can not write fpOut (ENOSPC)')
            }
            finally {
                fs.writeFileSync = orig
            }
            assert.deepStrictEqual(fs.readdirSync(fd), []) //目標不存在, 亦無半份檔案與暫存檔
        })

        it('a replace that fails (not retried) leaves the existing file as it was, and no temporary file', async function() {
            let fd = fdNew()
            let fp = `${fd}/out.csv`
            fs.writeFileSync(fp, 'keep', 'utf8')
            let orig = fs.renameSync
            fs.renameSync = function(a, b) {
                if (path.resolve(b) === path.resolve(fp)) {
                    throw Object.assign(new Error('cross device canary-Zq9'), { code: 'EXDEV' })
                }
                return orig.call(this, a, b)
            }
            try {
                await mustReject(() => wmg.writeGms(base(), fp), 'can not write fpOut (EXDEV)', ['canary-Zq9'])
            }
            finally {
                fs.renameSync = orig
            }
            assert.strictEqual(fs.readFileSync(fp, 'utf8'), 'keep')
            assert.deepStrictEqual(fs.readdirSync(fd), ['out.csv'])
        })

        it('a successful write, new or over an existing file, leaves exactly the output file', async function() {
            let fd = fdNew()
            let fp = `${fd}/out.csv`
            let c = getWriteCases().single
            await wmg.writeGms(c.mnes, fp, c.opt)
            assert.deepStrictEqual(fs.readdirSync(fd), ['out.csv'])
            assert.ok(fs.readFileSync(fp, 'utf8') === golden.single)
            fs.writeFileSync(fp, 'old content', 'utf8')
            await wmg.writeGms(c.mnes, fp, c.opt)
            assert.deepStrictEqual(fs.readdirSync(fd), ['out.csv'])
            assert.ok(fs.readFileSync(fp, 'utf8') === golden.single)
        })

        it('a missing parent folder is rejected and nothing is created; the data is checked first', async function() {
            let fd = fdNew()
            let fpParent = `${fd}/missing-Zq9`
            await mustReject(() => wmg.writeGms(base(), `${fpParent}/out.csv`), 'can not write fpOut (ENOENT)', ['Zq9'])
            assert.ok(!fs.existsSync(fpParent), 'the parent folder must not be created')
            assert.deepStrictEqual(fs.readdirSync(fd), [])
            //檢測先於任何檔案作業: 資料無效時回報資料之錯, 亦不建立上層資料夾
            await mustReject(() => wmg.writeGms(base((c) => {
                c.x = 'NP'
            }), `${fpParent}/out.csv`), 'invalid mnes[0].cols[0].x: must be a valid number', ['NP'])
            assert.ok(!fs.existsSync(fpParent))
        })

        it('a parent that is a file is rejected by code (ENOTDIR) and nothing is replaced', async function() {
            let fd = fdNew()
            fs.writeFileSync(`${fd}/file.txt`, 'keep', 'utf8')
            await mustReject(() => wmg.writeGms(base(), `${fd}/file.txt/out.csv`), 'can not write fpOut (ENOTDIR)', ['file.txt'])
            assert.strictEqual(fs.readFileSync(`${fd}/file.txt`, 'utf8'), 'keep')
            assert.deepStrictEqual(fs.readdirSync(fd), ['file.txt'])
        })

        it('an existing folder, or a path that is a folder by its spelling, is rejected (EISDIR) and left alone', async function() {
            let fd = fdNew()
            fs.mkdirSync(`${fd}/sub`)
            fs.writeFileSync(`${fd}/sub/x.txt`, 'keep', 'utf8')
            for (let v of [`${fd}/sub`, `${fd}/sub/`, `${fd}/sub/..`, '.', '..']) {
                await mustReject(() => wmg.writeGms(base(), v), 'can not write fpOut (EISDIR)', ['sub'])
            }
            assert.deepStrictEqual(fs.readdirSync(fd), ['sub'])
            assert.deepStrictEqual(fs.readdirSync(`${fd}/sub`), ['x.txt'])
        })

        //連結(此處以junction/符號連結指向資料夾)不經之寫入亦不取代連結本身: 拒絕, 被指向之資料夾與連結皆不動
        it('a link given as fpOut is rejected, not written through', async function() {
            let fd = fdNew()
            fs.mkdirSync(`${fd}/real`)
            let link = `${fd}/link`
            try {
                fs.symlinkSync(path.resolve(`${fd}/real`), link, 'junction')
            }
            catch (err) {
                if (['EPERM', 'EACCES'].includes(err.code)) {
                    this.skip() //本機無建立連結之權限
                }
                throw err
            }
            try {
                await mustReject(() => wmg.writeGms(base(), link), 'invalid fpOut: must be a file or not exist', ['link', 'real'])
                assert.deepStrictEqual(fs.readdirSync(`${fd}/real`), [])
                assert.deepStrictEqual(fs.readdirSync(fd).sort(), ['link', 'real'])
            }
            finally {
                fs.rmdirSync(link) //只移除連結本身, 不動其指向之資料夾
            }
            assert.ok(fs.existsSync(`${fd}/real`))
        })

        //Windows之其他程式會改寫尾端為點或空白之名稱、把保留名當成裝置, 寫出之檔多數程式開不了也刪不掉, 故拒絕, 且不留任何檔案
        it('on Windows, a file name that ends with a dot or a space, or is a reserved name, is rejected and nothing is written', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let fd = fdNew()
            for (let name of ['out-Zq9.', 'out-Zq9 ', 'nul', 'CON']) {
                await mustReject(() => wmg.writeGms(base(), `${fd}/${name}`), 'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space', ['Zq9'])
            }
            assert.deepStrictEqual(fs.readdirSync(fd), [])
        })

    })

    //暫存檔清除失敗(如被其他程式開著)者, 錯誤物件之leftovers列出殘留之檔(wsemi回傳之[{ fp, error }]), 訊息不含路徑; 已清除者沒有leftovers
    describe('a temporary file that can not be removed is reported in err.leftovers', function() {

        //以替身使取代與刪除暫存檔失敗後執行writeGms, 回傳其錯誤
        async function runFail(fp, failUnlink) {
            let origRename = fs.renameSync
            let origUnlink = fs.unlinkSync
            let hit = isTargetOrTmp(fp)
            fs.renameSync = function(a, b) {
                if (hit(b)) {
                    throw Object.assign(new Error('cross device canary-Zq9'), { code: 'EXDEV' })
                }
                return origRename.call(this, a, b)
            }
            fs.unlinkSync = function(p) {
                if (failUnlink && hit(p)) {
                    throw Object.assign(new Error('no permission canary-Zq9'), { code: 'EROFS' }) //不屬占用類, 不重試
                }
                return origUnlink.call(this, p)
            }
            try {
                await wmg.writeGms(base(), fp)
            }
            catch (err) {
                return err
            }
            finally {
                fs.renameSync = origRename
                fs.unlinkSync = origUnlink
            }
            return null
        }

        it('lists the file that is left, the message has no path', async function() {
            let fd = `${dirTmp}/leftovers1`
            fs.mkdirSync(fd)
            let fp = `${fd}/out-Zq9.csv`
            fs.writeFileSync(fp, 'keep', 'utf8')
            let err = await runFail(fp, true)
            assert.ok(err instanceof Error)
            assert.strictEqual(err.message, 'can not write fpOut (EXDEV)')
            let tmps = fs.readdirSync(fd).filter((v) => v !== 'out-Zq9.csv')
            assert.strictEqual(tmps.length, 1)
            assert.strictEqual(err.leftovers.length, 1)
            assert.strictEqual(path.resolve(err.leftovers[0].fp), path.resolve(fd, tmps[0]))
            assert.ok(err.leftovers[0].error, 'the reason is kept')
            assert.strictEqual(fs.readFileSync(fp, 'utf8'), 'keep')
        })

        it('is absent when the temporary file was removed', async function() {
            let fd = `${dirTmp}/leftovers2`
            fs.mkdirSync(fd)
            let err = await runFail(`${fd}/out.csv`, false)
            assert.strictEqual(err.message, 'can not write fpOut (EXDEV)')
            assert.ok(!('leftovers' in err))
            assert.deepStrictEqual(fs.readdirSync(fd), [])
        })

    })

    //fpOut於進入函數時轉為絕對路徑, 檢查與寫入皆用它; 上層資料夾一律不建立
    describe('fpOut is resolved once, when the function is called', function() {

        let seqFd = 0
        function fdNew() {
            seqFd++
            let fd = `${dirTmp}/resolve${seqFd}`
            fs.mkdirSync(fd)
            return fd
        }

        //呼叫之後才改變工作目錄(呼叫後立即, 或於funProcLayers內): 仍寫至呼叫當下之工作目錄, 另一資料夾之同名檔不變(於子行程執行)
        for (let name of ['writeAfter', 'writeInside']) {
            it(`a later change of the working directory does not move the output (${name})`, async function() {
                let fd = fdNew()
                fs.mkdirSync(`${fd}/a`)
                fs.mkdirSync(`${fd}/b`)
                fs.writeFileSync(`${fd}/b/out.csv`, 'keep', 'utf8')
                let r = spawnSync(process.execPath, ['./test/tools/chdirCase.mjs', name, `${fd}/a`, `${fd}/b`], { encoding: 'utf8', windowsHide: true })
                assert.deepStrictEqual(JSON.parse(r.stdout), { ok: true, message: '', nNodes: 0 })
                assert.strictEqual(fs.readFileSync(`${fd}/a/out.csv`, 'utf8'), `${head}A,1,2,3,0,0,0\nA,1,2,2,0,0,0\n\n`)
                assert.strictEqual(fs.readFileSync(`${fd}/b/out.csv`, 'utf8'), 'keep')
            })
        }

        //寫入前對fpOut與其上層之檢查亦依呼叫當下之工作目錄: 改變後之工作目錄內同名者為資料夾, 不使寫出失敗
        it('the check before the write does not look into the later working directory', async function() {
            let fd = fdNew()
            fs.mkdirSync(`${fd}/a`)
            fs.mkdirSync(`${fd}/b/out.csv`, { recursive: true })
            let r = spawnSync(process.execPath, ['./test/tools/chdirCase.mjs', 'writeAfter', `${fd}/a`, `${fd}/b`], { encoding: 'utf8', windowsHide: true })
            assert.deepStrictEqual(JSON.parse(r.stdout), { ok: true, message: '', nNodes: 0 })
            assert.deepStrictEqual(fs.readdirSync(`${fd}/a`), ['out.csv'])
            assert.deepStrictEqual(fs.readdirSync(`${fd}/b/out.csv`), [])
        })

        it('a path that goes through a missing folder and back is written, and no folder is created', async function() {
            let fd = fdNew()
            let calls = 0
            let orig = fs.mkdirSync
            fs.mkdirSync = function(...args) {
                calls++
                return orig.apply(this, args)
            }
            try {
                await wmg.writeGms(getWriteCases().single.mnes, `${fd}/missing/../out.csv`)
            }
            finally {
                fs.mkdirSync = orig
            }
            assert.deepStrictEqual(fs.readdirSync(fd), ['out.csv'])
            assert.ok(fs.readFileSync(`${fd}/out.csv`, 'utf8') === golden.single)
            assert.strictEqual(calls, 0, 'must not try to create a folder')
        })

        it('a parent folder that is gone when the file is written is reported by code, not created again', async function() {
            let fd = fdNew()
            fs.mkdirSync(`${fd}/sub`)
            let fpSub = path.resolve(`${fd}/sub`)
            let orig = fs.statSync
            let n = 0
            fs.statSync = function(p, ...rest) {
                let s = orig.call(this, p, ...rest)
                if (path.resolve(String(p)) === fpSub) {
                    n++
                    if (n === 1) {
                        fs.rmdirSync(fpSub) //第一次查詢之後資料夾被他方移除
                    }
                }
                return s
            }
            try {
                await mustReject(() => wmg.writeGms(base(), `${fd}/sub/out.csv`), 'can not write fpOut (ENOENT)', ['sub'])
            }
            finally {
                fs.statSync = orig
            }
            assert.strictEqual(n, 1) //第二次查詢已不存在(拋錯)
            assert.deepStrictEqual(fs.readdirSync(fd), [])
        })

        it('a target that has become a folder when the file is written is reported by code, the folder is kept', async function() {
            let fd = fdNew()
            let fp = path.resolve(`${fd}/out.csv`)
            let orig = fs.lstatSync
            let n = 0
            fs.lstatSync = function(p, ...rest) {
                if (path.resolve(String(p)) === fp) {
                    n++
                    if (n === 1) {
                        try {
                            return orig.call(this, p, ...rest) //寫入前之檢查: 尚不存在
                        }
                        finally {
                            fs.mkdirSync(fp) //其後由他方建立同名之資料夾
                        }
                    }
                }
                return orig.call(this, p, ...rest)
            }
            try {
                await mustReject(() => wmg.writeGms(base(), fp), 'can not write fpOut (EISDIR)', ['out.csv'])
            }
            finally {
                fs.lstatSync = orig
            }
            assert.ok(n >= 2, String(n)) //寫入端確曾再查詢
            assert.deepStrictEqual(fs.readdirSync(fd), ['out.csv']) //沒有暫存檔
            assert.deepStrictEqual(fs.readdirSync(fp), [])
        })

        //以分隔字元、'.'或'..'結尾者為資料夾之寫法: 不當成去除結尾後之檔名而寫入
        it('a path spelled as a folder is not written as a file', async function() {
            let fd = fdNew()
            for (let v of ['out.csv/', 'out.csv\\', 'out.csv/.', 'out.csv/x/..']) {
                await mustReject(() => wmg.writeGms(base(), `${fd}/${v}`), 'invalid fpOut: must be a file path', ['out.csv'])
            }
            assert.deepStrictEqual(fs.readdirSync(fd), [])
        })

        it('a working directory that can not be read is reported by code', async function() {
            let orig = process.cwd
            process.cwd = () => {
                throw Object.assign(new Error('uv_cwd canary-Zq9'), { code: 'ENOENT' })
            }
            let err = null
            try {
                await wmg.writeGms(base(), 'out-Zq9.csv')
            }
            catch (e) {
                err = e
            }
            finally {
                process.cwd = orig
            }
            assert.strictEqual(err.message, 'can not write fpOut (ENOENT)')
            assert.ok(!fs.existsSync('out-Zq9.csv'))
        })

    })

    //輸入資料於進入函數時同步讀完, 其後呼叫端改動原物件不影響寫出之內容
    describe('the input is read when the function is called', function() {

        let exp = golden.single
        let mk = () => getWriteCases().single.mnes

        let changes = {
            'a changed value': (m) => {
                m.cols[0].id = 'changed'
                m.cols[0].x = 99
                m.cols[1].y = 'NP'
                m.cols[1].z = 99
                m.cols[0].layers[0].depthStart = 99
                m.cols[0].layers[1].depthEnd = 99
                m.cols[1].layers[0].mat = 99
                m.cols[1].layers[1].type = 99
            },
            'a deleted key': (m) => {
                delete m.cols[0].id
                delete m.cols[0].x
                delete m.cols[1].layers
                delete m.cols[0].layers[0].mat
                delete m.cols[0].layers[0].depthEnd
            },
            'a deleted top key': (m) => {
                delete m.cols
            },
            'arrays that grow, shrink or are replaced': (m) => {
                m.cols[0].layers.push({ depthStart: 99, depthEnd: 100 })
                m.cols[1].layers.length = 1
                m.cols[1].layers = [{ depthStart: 0, depthEnd: 1 }]
                m.cols.push({ id: 'new', x: 1, y: 2, z: 3, layers: [{ depthStart: 0, depthEnd: 1 }] })
            },
            'an array that is emptied': (m) => {
                m.cols.length = 0
            },
        }
        for (let label of Object.keys(changes)) {
            it(`${label} right after the call does not change the output`, async function() {
                let m = mk()
                let fp = fpNew()
                let pm = wmg.writeGms(m, fp)
                changes[label](m)
                await pm
                assert.ok(fs.readFileSync(fp, 'utf8') === exp, 'output changed')
            })
        }

        it('a key that was missing at the call and is added later is not used', async function() {
            let col = { x: 1, y: 2, z: 3, layers: [{ depthStart: 0, depthEnd: 1 }] }
            let fp = fpNew()
            let pm = wmg.writeGms({ cols: [col] }, fp)
            col.id = 'late'
            col.layers[0].mat = 7
            col.layers[0].type = 8
            await pm
            assert.strictEqual(fs.readFileSync(fp, 'utf8'), `${head}0,1,2,3,0,0,0\n0,1,2,2,0,0,0\n\n`)
        })

        it('an input that was invalid at the call stays rejected when it is completed later', async function() {
            let cases = [
                [{ cols: [] }, (m) => m.cols.push(mk().cols[0]), 'invalid mnes[0].cols: must be a non-empty array'],
                [{ name: 'x' }, (m) => {
                    m.cols = mk().cols
                }, 'invalid mnes[0].cols: must be a non-empty array'],
                [[mk(), {}], (m) => {
                    m[1].cols = mk().cols
                }, 'invalid mnes[1]: must be a non-empty object'],
                [base((c) => {
                    c.layers = []
                }), (m) => m.cols[0].layers.push({ depthStart: 0, depthEnd: 1 }), 'invalid mnes[0].cols[0].layers: must be a non-empty array'],
                [base((c) => {
                    delete c.x
                }), (m) => {
                    m.cols[0].x = 1
                }, 'invalid mnes[0].cols[0].x: must be a valid number'],
            ]
            for (let [m, complete, msg] of cases) {
                let fp = fpNew()
                await mustReject(() => {
                    let pm = wmg.writeGms(m, fp)
                    complete(m)
                    return pm
                }, msg)
                assert.ok(!fs.existsSync(fp))
            }
        })

        it('changing the original objects inside funProcLayers does not change the output', async function() {
            for (let label of Object.keys(changes)) {
                let m = mk()
                let n = 0
                let { text } = await writeRead(m, {
                    funProcLayers: async (rs) => {
                        n++
                        if (n === 1) {
                            changes[label](m)
                        }
                        return rs
                    },
                })
                assert.strictEqual(n, 2)
                assert.ok(text === exp, `output changed by ${label}`)
            }
        })

        it('opt is read at the call, each key of the input once', async function() {
            let opt = { funProcLayers: (rs) => rs.slice(0, 1) }
            let fp = fpNew()
            let pm = wmg.writeGms(base(), fp, opt)
            opt.funProcLayers = null
            await pm
            assert.strictEqual(parseOut(fs.readFileSync(fp, 'utf8')).length, 2)

            let reads = []
            let spy = (o, pre) => new Proxy(o, {
                get(t, k) {
                    if (typeof k === 'string') {
                        reads.push(`${pre}${k}`)
                    }
                    return t[k]
                }
            })
            let col = { id: 'A', x: 1, y: 2, z: 3, layers: [spy({ depthStart: 0, depthEnd: 1, mat: 1, type: 2, note: 'x' }, 'layer.')], note: 'x' }
            let pm2 = wmg.writeGms({ cols: [spy(col, 'col.')] }, fp)
            let seen = reads.slice()
            await pm2
            assert.deepStrictEqual(reads, seen, 'nothing is read after the call returned')
            assert.deepStrictEqual(seen, ['col.id', 'col.x', 'col.y', 'col.z', 'col.layers', 'layer.depthStart', 'layer.depthEnd', 'layer.mat', 'layer.type'])
        })

        //同時有數處錯誤時之先後: 依孔之順序, 輪到無效之孔之前, 其前各孔之funProcLayers照常呼叫
        it('an invalid later borehole is reported in turn, after funProcLayers of the earlier ones', async function() {
            let m = { cols: [base().cols[0], toCol('B3', 1, 2, rowsBHD03), { id: 'C' }, toCol('D', 1, 2, rowsBHD03)] }
            let names = []
            await mustRejectNoWrite(m, {
                funProcLayers: (rs) => {
                    names.push(rs[0].name)
                    return rs
                },
            }, 'invalid mnes[0].cols[2].x: must be a valid number')
            assert.deepStrictEqual(names, ['BH-D02', 'B3'])
            await mustRejectNoWrite(m, { funProcLayers: () => {} }, 'invalid mnes[0].cols[0].funProcLayers result: must be a non-empty array')
        })

    })

    //同一次呼叫內之孔號: 缺漏者以流水號代替; 同一孔號而位置不同者GMS無從區分, 拒絕
    describe('borehole ids within one call', function() {

        let hole = (id, x, y, z) => ({ id, x, y, z, layers: [{ depthStart: 0, depthEnd: 1 }] })
        let namesOf = (text) => parseOut(text).map((v) => v[0]).filter((v, i) => i % 2 === 0)
        let msg = (i, k) => `invalid mnes[${i}].cols[${k}].id: must be unique unless x, y, z are the same`

        it('a missing id is the running number over all boreholes of the call', async function() {
            let { text } = await writeRead([
                { cols: [hole(undefined, 1, 2, 3), hole('A', 1, 2, 3), hole(null, 4, 5, 6)] },
                { cols: [hole('', 7, 8, 9)] },
                { cols: [hole('B', 1, 1, 1), hole(undefined, 2, 2, 2)] },
            ])
            assert.deepStrictEqual(namesOf(text), ['0', 'A', '2', '3', 'B', '5'])
        })

        it('the same id at another x, y or z is rejected at the later borehole, without the id', async function() {
            let a = hole('canary-Zq9', 1, 2, 3)
            for (let b of [hole('canary-Zq9', 9, 2, 3), hole('canary-Zq9', 1, 9, 3), hole('canary-Zq9', 1, 2, 9)]) {
                await mustRejectNoWrite({ cols: [a, hole('B', 1, 2, 3), b] }, {}, msg(0, 2), ['canary-Zq9'])
                await mustRejectNoWrite([{ cols: [a] }, { cols: [hole('B', 1, 2, 3), b] }], {}, msg(1, 1), ['canary-Zq9'])
            }
            //以寫出之文字比對: 數字5與文字'5'為同一孔號; 缺漏者之流水號亦列入
            await mustRejectNoWrite({ cols: [hole(5, 1, 2, 3), hole('5', 1, 2, 4)] }, {}, msg(0, 1))
            await mustRejectNoWrite({ cols: [hole('1', 1, 2, 3), hole(undefined, 1, 2, 4)] }, {}, msg(0, 1))
            //與每一個已出現之同名孔比對, 不只前一孔
            await mustRejectNoWrite({ cols: [a, a, hole('canary-Zq9', 1, 2, 4)] }, {}, msg(0, 2))
        })

        it('the same id at the same x, y, z is written as given', async function() {
            let { text } = await writeRead([{ cols: [hole('A', 1, 2, 3), hole('A', '1', ' 2 ', 3.0)] }, { cols: [hole('A', 1, 2, 3)] }])
            assert.deepStrictEqual(namesOf(text), ['A', 'A', 'A'])
        })

        it('ids are compared per call only', async function() {
            for (let x of [1, 2]) {
                let { text } = await writeRead({ cols: [hole('A', x, 2, 3)] })
                assert.deepStrictEqual(namesOf(text), ['A'])
            }
        })

    })

    //[②]funProcLayers決定寫出哪些資料, 給了而非函數即拒絕(同dspec之決定資料口徑之opt, 不視為未給而改為不處理分層), 先於任何檔案作業
    describe('opt: a funProcLayers that is given but is not a function is rejected', function() {

        let msgFun = 'invalid opt.funProcLayers: must be a function'
        let msgOpt = 'invalid opt: must be a readable object'

        it('rejects every given value that is not a function, falsy ones included, nothing is written', async function() {
            let bads = {
                str: 'abc',
                canary: 'canary-Zq9',
                num: 5,
                zero: 0,
                nan: NaN,
                empty: '',
                blank: ' ',
                no: false,
                yes: true,
                obj: {},
                arr: [],
                arrFun: [() => []],
                sym: Symbol('x'),
                bigint: 10n,
                numObj: Object(5),
                date: new Date(0),
            }
            for (let [label, v] of Object.entries(bads)) {
                try {
                    await mustRejectNoWrite(base(), { funProcLayers: v }, msgFun, ['canary-Zq9'])
                }
                catch (err) {
                    assert.fail(`funProcLayers [${label}] was not rejected as expected: ${err.message}`)
                }
            }
            //debug不使之改為警告
            await mustRejectNoWrite(base(), { debug: true, funLog: () => {}, funProcLayers: 5 }, msgFun)
        })

        it('is checked before the data (the data is not processed, the function is not called)', async function() {
            await mustRejectNoWrite(base((c) => {
                c.x = 'NP'
            }), { funProcLayers: 5 }, msgFun)
        })

        it('an opt that is not a plain object, or unreadable, is rejected', async function() {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            for (let opt of [[], 'abc', 5, 0, true, () => 1, new Map(), new (class A {})(), proxy]) {
                await mustRejectNoWrite(base(), opt, msgOpt)
            }
            //讀取該鍵時拋錯: 同無效(訊息不含拋出之內容)
            let opt = Object.defineProperty({}, 'funProcLayers', {
                enumerable: true,
                get() {
                    throw new Error('boom canary-Zq9')
                }
            })
            await mustRejectNoWrite(base(), opt, msgFun, ['boom', 'canary-Zq9'])
        })

        it('a function (sync or async) still works; undefined and null are not given', async function() {
            let { text } = await writeRead(base(), { funProcLayers: async (rs) => rs.slice(0, 2) })
            assert.strictEqual(parseOut(text).length, 3)
            for (let opt of [{ funProcLayers: undefined }, { funProcLayers: null }]) {
                let { text } = await writeRead(base(), opt)
                assert.strictEqual(parseOut(text).length, 18)
            }
        })

    })

    describe('funProcLayers result (a forgotten return must not drop the hole)', function() {

        let msgArr = 'invalid mnes[0].cols[0].funProcLayers result: must be a non-empty array'

        it('rejects a result that is not a non-empty array', async function() {
            for (let r of [undefined, null, [], {}, 'x', 5, true]) {
                await mustRejectNoWrite(base(), { funProcLayers: () => r }, msgArr)
                await mustRejectNoWrite(base(), { funProcLayers: async () => r }, msgArr)
            }
        })

        it('a function that forgets to return does not make the hole vanish silently', async function() {
            await mustRejectNoWrite({ name: 'x', cols: [base().cols[0], base().cols[0]] }, { funProcLayers: () => {} }, msgArr)
        })

        it('rejects an element that is not an object, or has an invalid field', async function() {
            //以fun(a)改寫第一層之副本陣列a後回傳
            let mod = (fun) => (rs) => {
                let a = rs.map((v) => ({ ...v }))
                fun(a)
                return a
            }
            let pre = 'invalid mnes[0].cols[0].funProcLayers result'
            let cases = [
                [(rs) => [rs[0], null], `${pre}[1]: must be an object`],
                [(rs) => [rs[0], 5], `${pre}[1]: must be an object`],
                [(rs) => [rs[0], [rs[1]]], `${pre}[1]: must be an object`],
                [mod((a) => {
                    delete a[1].X
                }), `${pre}[1].X: must be a valid number`],
                [mod((a) => {
                    a[1].Y = 'NP'
                }), `${pre}[1].Y: must be a valid number`],
                [mod((a) => {
                    a[2].depthStart = NaN
                }), `${pre}[2].depthStart: must be a valid number`],
                [mod((a) => {
                    a[2].depthEnd = Infinity
                }), `${pre}[2].depthEnd: must be a valid number`],
                [mod((a) => {
                    a[0].SoilID = undefined
                }), `${pre}[0].SoilID: must be an integer`],
                [mod((a) => {
                    a[0].HGUID = 'x'
                }), `${pre}[0].HGUID: must be an integer`],
                [mod((a) => {
                    a[3].HorizonID = 1.5
                }), `${pre}[3].HorizonID: must be an integer`],
                [mod((a) => {
                    a[1].HGUID = '9007199254740992'
                }), `${pre}[1].HGUID: must be an integer from -9007199254740991 to 9007199254740991`],
                [mod((a) => {
                    a[1].name = 'a,b'
                }), `${pre}[1].name: must not contain a comma, a double quote or a control character`],
                [mod((a) => {
                    a[1].name = undefined
                }), `${pre}[1].name: must be a non-empty string or a valid number`],
            ]
            for (let [fun, m] of cases) {
                await mustRejectNoWrite(base(), { funProcLayers: fun }, m)
            }
        })

        it('numeric strings in the result are written as numbers', async function() {
            let { text } = await writeRead(base(), { funProcLayers: (rs) => [{ ...rs[0], X: ' 309253.1208 ', depthStart: '-8.65', SoilID: '1' }] })
            assert.strictEqual(parseOut(text)[0].join(','), 'BH-D02,309253.1208,2797847.883,8.65,1,1,27')
        })

        it('an error thrown by funProcLayers is passed on, nothing is written', async function() {
            await mustRejectNoWrite(base(), {
                funProcLayers: () => {
                    throw new Error('user error')
                }
            }, 'user error')
            await mustRejectNoWrite(base(), {
                funProcLayers: async () => {
                    throw new Error('user error')
                }
            }, 'user error')
        })

    })

})
