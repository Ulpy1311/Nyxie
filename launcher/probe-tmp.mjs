import { readFileSync } from 'node:fs'
import ts from 'typescript'

const ROOT = 'C:\\Users\\Nyxie\\Documents\\Codingan\\Contributor CNF\\Repo Gw\\launcher'
const read = f => readFileSync(ROOT + '\\' + f, 'utf8')

const idText = read('src/locales/id.ts')
const idKeys = new Set([...idText.matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map(m => JSON.parse('"' + m[1] + '"')))

// import actual catalog via ts? parse values too for token check: use JSON-ish eval of object literal
const objText = idText.slice(idText.indexOf('{'), idText.lastIndexOf('}') + 1)
const catalog = (0, eval)('(' + objText.replace(/,\s*$/, '') + ')')
console.log('id keys:', idKeys.size, 'catalog entries:', Object.keys(catalog).length)

const required = new Set()
function scanFile(file) {
  const root = ts.createSourceFile(file + '.ts', read('src/' + file + '.ts'), ts.ScriptTarget.Latest, true)
  function scan(node) {
    if (ts.isStringLiteralLike(node)) {
      const p = node.parent
      const call = ts.isCallExpression(p) && ['t', 'tx', 'backendText'].includes(p.expression.getText()) && p.arguments[0] === node
      const field = ts.isPropertyAssignment(p) && p.initializer === node &&
        (/^(label|shortLabel|help|description|placeholder|title|offHint|tagline)$/.test(p.name.getText()) ||
          ['TITLE_CASE', 'friendlyDescriptions'].includes(p.parent.parent.name?.getText()))
      if (call || field || (file === 'backend-text' && ts.isArrayLiteralExpression(p))) required.add(node.text)
    }
    ts.forEachChild(node, scan)
  }
  scan(root)
}
for (const f of ['main', 'controls', 'palette', 'backend-text']) scanFile(f)

let settingsKeys = []
try {
  const s = readFileSync(ROOT + '\\..\\crates\\larp-game\\src\\settings.rs', 'utf8')
  for (const m of s.matchAll(/(?:label: |untested\("[^"]+", )"([^"]+)"/g)) settingsKeys.push(m[1])
} catch (e) { console.log('settings.rs read fail', e.message) }
let runtimeDetails = []
try {
  const s = read('src-tauri/src/runtimes.rs')
  for (const m of s.matchAll(/detail: "([^"]+)"/g)) runtimeDetails.push(m[1])
} catch (e) { console.log('runtimes read fail', e.message) }

const brands = /^(?:Xbox|PlayStation|DLSS|XeSS|FSR|RCAS|CAS|NVIDIA Reflex|Nyxie|HDR10|Series [XS]|USB|LS|RS|[A-Z]|MB|GB|MiB|GiB|nyxie\.exe)$/
const filt = arr => [...arr].filter(k => /[a-z]/i.test(k) && !brands.test(k))
const req = filt(required)
console.log('frontend required:', req.length)
const missing = req.filter(k => !Object.hasOwn(catalog, k) || !catalog[k].trim())
console.log('frontend missing:', missing.length)
for (const k of missing) console.log('MISS:', JSON.stringify(k))
const missSettings = filt(settingsKeys).filter(k => !Object.hasOwn(catalog, k))
console.log('settings labels:', filt(settingsKeys).length, 'missing:', missSettings.length)
for (const k of missSettings) console.log('S-MISS:', JSON.stringify(k))
const missRuntime = filt(runtimeDetails).filter(k => !Object.hasOwn(catalog, k))
console.log('runtime details:', filt(runtimeDetails).length, 'missing:', missRuntime.length)
for (const k of missRuntime) console.log('R-MISS:', JSON.stringify(k))

const tokens = text => (text.match(/\{\d+\}|<\/?[a-z]+>/gi) ?? []).sort()
let tokBad = 0
for (const [s, v] of Object.entries(catalog)) {
  if (JSON.stringify(tokens(v)) !== JSON.stringify(tokens(s))) { tokBad++; if (tokBad <= 15) console.log('TOK:', JSON.stringify(s), '=>', JSON.stringify(v)) }
}
console.log('token mismatches:', tokBad)
