import fs from 'fs'
import wmg from './src/WMeshGms.mjs'


let fpXyz = './_mesh/sample_xyz.txt'
let fpTop = './_mesh/sample_top.txt'
let fpBot = './_mesh/sample_bot.txt'
let fpMat = './_mesh/sample_mat.txt'
let fpOut = './_mesh/mesh.json'

console.log('reading...')
wmg.readGms(fpXyz, fpTop, fpBot, fpMat)
    .then((r) => {

        console.log('writing...')
        fs.writeFileSync(fpOut, JSON.stringify(r), 'utf8')

        console.log('finish.')
    })
    .catch((err) => {
        console.log(err)
    })

//node --no-warnings --max-old-space-size=120000 g.read.mjs

