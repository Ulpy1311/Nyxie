import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const launcherDir = path.resolve(__dirname, '..')
const srcDir = path.join(launcherDir, 'src')

function walkTsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkTsFiles(full, out)
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('id.ts')) out.push(full)
  }
  return out
}

function loadIdDict() {
  const raw = fs.readFileSync(path.join(srcDir, 'locales', 'id.ts'), 'utf8')
  const dict = new Map()
  for (const m of raw.matchAll(/^\s*"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)"/gm)) {
    const key = JSON.parse(`"${m[1]}"`)
    const val = JSON.parse(`"${m[2]}"`)
    dict.set(key, val)
  }
  return dict
}

function placeholders(str) {
  return [...str.matchAll(/\{\d+\}/g)].map(m => m[0]).sort()
}

test('every UI string in React launcher has a valid Indonesian translation', () => {
  const idDict = loadIdDict()
  assert.ok(idDict.size > 1500, `Expected >1500 Indonesian strings, got ${idDict.size}`)

  const required = new Set()
  const files = walkTsFiles(srcDir)

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    for (const m of text.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)+)\1/g)) {
      const str = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      required.add(str)
    }
  }

  const registry = fs.readFileSync(path.join(srcDir, 'data', 'settingsRegistry.ts'), 'utf8')
  for (const m of registry.matchAll(/\b(?:label|desc):\s*(['"])((?:\\.|(?!\1).)+)\1/g)) {
    required.add(m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\'))
  }

  const controls = fs.readFileSync(path.join(srcDir, 'components', 'controls.tsx'), 'utf8')
  for (const m of controls.matchAll(/\b(?:title|detail):\s*(['"])((?:\\.|(?!\1).)+)\1/g)) {
    required.add(m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\'))
  }

  const overlays = fs.readFileSync(path.join(srcDir, 'components', 'Overlays.tsx'), 'utf8')
  for (const m of overlays.matchAll(/(?:title:\s*|'([^']+)'(?=,|\s*\]))(['"]?)([^'"]*)/g)) {
    void m
  }
  for (const m of overlays.matchAll(/title:\s*'([^']+)'/g)) {
    required.add(m[1].replace(/\\\\/g, '\\'))
  }
  for (const m of overlays.matchAll(/^\s+'([^']+)',?\s*$/gm)) {
    required.add(m[1].replace(/\\\\/g, '\\'))
  }

  const missing = [...required].filter(k => k.length > 1 && !idDict.has(k))
  assert.deepEqual(missing, [], `Missing Indonesian keys: ${missing.slice(0, 20).join(', ')}`)

  for (const [k, v] of idDict) {
    assert.ok(v.length > 0, `Empty translation for "${k}"`)
    assert.deepEqual(
      placeholders(v),
      placeholders(k),
      `Placeholder mismatch in "${k}" -> "${v}"`,
    )
  }
})

test('source files avoid em dashes', () => {
  const files = walkTsFiles(srcDir)
  for (const file of files) {
    if (file.endsWith('backend-text.ts')) continue
    const text = fs.readFileSync(file, 'utf8')
    assert.ok(!text.includes('\u2014'), `Found em dash in ${path.relative(launcherDir, file)}`)
  }
})
