import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import ts from 'typescript'

// Resolve the extensionless imports that Vite normally handles. The hook is
// registered before importing launcher modules because i18n.ts statically
// imports the Indonesian catalog.
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('./locales/') || specifier === './i18n' ? specifier + '.ts' : specifier, context)
  },
})
const { allowsNative, renderDimensions, segmentedTitleControls, advancedGroups, runtimeHighlights } = await import('../src/controls.ts')
const { getLanguage, LAUNCHER_LANGUAGES, setLanguage, systemLocale, t } = await import('../src/i18n.ts')
const { backendText } = await import('../src/backend-text.ts')
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
globalThis.document = { documentElement: {} }

// Nyxie ships English + Indonesian only. Every launcher string the Nyxie
// merge emits (Live FP16 field, bin\mfg MFG path, ours-only backend
// messages) has an id.ts entry as of 5.0.2; keep this allowlist empty and
// add a translation whenever a new ours-only string appears.
const ID_ALLOWLIST = new Set([])

test('supported languages are auto, English and Indonesian only', () => {
  assert.deepEqual(LAUNCHER_LANGUAGES.map(([code]) => code), ['auto', 'en', 'id'])
})

test('system locale maps Indonesian tags to id and everything else to en', async () => {
  for (const [tag, expected] of [
    ['id-ID', 'id'], ['id', 'id'], ['ID_id', 'id'],
    ['en-US', 'en'], ['en', 'en'], ['de-DE', 'en'], ['xx', 'en'], ['?', 'en'],
  ]) assert.equal(systemLocale([tag]), expected, tag)
  assert.equal(systemLocale(['?', 'id-ID']), 'id')
  assert.equal(systemLocale(['de-DE', 'id-ID']), 'id')
  assert.equal(systemLocale(['en-US', 'de-DE']), 'en')

  assert.equal(await setLanguage('auto', 'id-ID'), 'auto')
  assert.deepEqual(document.documentElement, { lang: 'id', dir: 'ltr' })
  assert.equal(getLanguage(), 'id')
  assert.notEqual(t('Play'), 'Play')

  assert.equal(await setLanguage('id', 'en-US'), 'id')
  assert.deepEqual(document.documentElement, { lang: 'id', dir: 'ltr' })

  await setLanguage('en', 'id-ID')
  assert.deepEqual(document.documentElement, { lang: 'en', dir: 'ltr' })
  assert.equal(t('Play'), 'Play')

  // Unknown preferences fall back to auto/system detection.
  assert.equal(await setLanguage('fr', 'de-DE'), 'auto')
  assert.equal(getLanguage(), 'en')

  // Serial guard: the last overlapping request wins.
  const [first] = await Promise.all([setLanguage('en', null), setLanguage('id', null)])
  assert.equal(first, null)
  assert.equal(getLanguage(), 'id')
  assert.equal(t('toString'), 'toString')
})

test('argument substitution has no RTL isolates', async () => {
  await setLanguage('id', null)
  const text = t('Missing: {0}', 'abc.ini')
  assert.ok(text.includes('abc.ini'))
  assert.ok(!text.includes('\u2068') && !text.includes('\u2069'))
  assert.equal(t('Missing: {0}'), 'Hilang: {0}')
})

test('Game Default labels only the upscaler and preserves the saved off value', () => {
  const button = key => segmentedTitleControls[key].find(option => option.value === 'off')
  assert.equal(button('upscaler').label, 'Game Default (TAAU)')
  assert.equal(button('reflex').label, 'Off')
  assert.equal(renderDimensions('series-s', 'default', 'native', button('upscaler').value, true), '')
})

test('Series S native mode matches supported DLSS output sizes', () => {
  for (const mode of ['dlss', 'default']) {
    for (const size of ['default', '1280x720', '1280x800', '1664x936', '1680x1050', '1920x1080', '1920x1200', '2560x1440']) assert.ok(allowsNative('series-s', size, mode, true))
    for (const size of ['2560x1600', '3840x2160', '3840x2400', 'unknown']) assert.ok(!allowsNative('series-s', size, mode, true))
  }
  for (const mode of ['fsr', 'xess', 'off']) assert.ok(!allowsNative('series-s', '1280x720', mode, true))
  assert.ok(!allowsNative('series-s', '1280x720', 'default', false))
  assert.ok(allowsNative('series-x', '3840x2160', 'dlss', true))
})

test('DLSS preview follows the output resolution on both profiles', () => {
  for (const profile of ['series-s', 'series-x']) {
    for (const [mode, size] of Object.entries({
      native: '1920×1080', 'ultra quality': '1472×832', quality: '1280×720',
      balanced: '1120×624', performance: '960×544', 'ultra performance': '640×368', default: '960×544',
    })) assert.equal(renderDimensions(profile, '1920x1080', mode, 'dlss', true), size)
  }
  assert.equal(renderDimensions('series-s', '3440x1440', 'balanced', 'dlss', true), '2000×832')
  assert.equal(renderDimensions('series-s', '2560x1440', 'balanced', 'dlss', true), '1488×832')
  assert.equal(renderDimensions('series-s', 'default', 'native', 'default', true), '1920×1080')
  assert.equal(renderDimensions('series-s', '2560x1440', 'quality', 'dlss', true), '1712×960')
  assert.equal(renderDimensions('series-s', '3840x2160', 'native', 'dlss', true), '2560×1440')
  assert.equal(renderDimensions('series-x', 'default', 'native', 'dlss', true), '3840×2160')
  assert.equal(renderDimensions('series-s', 'default', 'performance', 'fsr', true), '960×544')
  assert.equal(renderDimensions('series-s', 'default', 'performance', 'off', true), '')
})

test('backendText localizes final Nyxie backend strings', async () => {
  await setLanguage('id', null)
  const id = (await import('../src/locales/id.ts')).idID

  assert.ok(backendText('Custom, up to 42 GB.').includes('42'))
  assert.notEqual(backendText('Custom, up to 42 GB.'), 'Custom, up to 42 GB.')

  // Suffix forms produced only by the Nyxie backend: the fixed 16 GB
  // pagefile note and the nvprofile heap DWORD readout. Their templates
  // have id.ts entries (see ID_ALLOWLIST emptiness above), so the
  // Indonesian text is shown with the values substituted.
  const fixed = backendText('Custom, up to 16 GB. Fixed at 16 GB (the Nyxie profile).')
  assert.ok(fixed.includes('Ditetapkan 16 GB (profil Nyxie)'), fixed)
  assert.ok(!fixed.includes('{0}') && !fixed.includes('undefined'), fixed)

  const heap = backendText("The driver's shader heap is raised for nyxie.exe (0x001abc0f) (fewer 0x887A0005 device resets).")
  assert.ok(heap.includes('0x001abc0f'), heap)
  assert.ok(heap.includes('nyxie.exe'), heap)
  assert.ok(!heap.includes('{0}') && !heap.includes('undefined'), heap)
  assert.notEqual(backendText("The driver's shader heap is raised for nyxie.exe (fewer 0x887A0005 device resets)."), "The driver's shader heap is raised for nyxie.exe (fewer 0x887A0005 device resets).")

  const incomplete = backendText('Shader pack incomplete: 3 shipped file(s) missing (first: abc.dxil). Re-extract shader-replace from nyxie-win64.zip.')
  assert.ok(incomplete.includes('3') && incomplete.includes('abc.dxil'), incomplete)
  assert.ok(!incomplete.includes('{0}') && !incomplete.includes('undefined'), incomplete)

  assert.ok(backendText('Clean (123 Nyxie shader files, no foreign shader packs).').includes('123'))
  assert.notEqual(backendText('Clean (123 Nyxie shader files, no foreign shader packs).'), 'Clean (123 Nyxie shader files, no foreign shader packs).')

  const tuned = backendText('Some GPU \u00b7 8 GB VRAM. Nyxie is tuned and tested on NVIDIA only.')
  assert.notEqual(tuned, 'Some GPU \u00b7 8 GB VRAM. Nyxie is tuned and tested on NVIDIA only.')
  assert.ok(tuned.includes('8 GB VRAM'), tuned)

  const internal = backendText('Nyxie stopped on an internal Nyxie error (0x00000065): mips.rs:42 panicked. Update Nyxie to the latest version; if it still happens, report it on GitHub with your logs (Console \u2192 Open Logs Folder).')
  assert.ok(internal.includes('0x00000065') && internal.includes('mips.rs:42'), internal)
  assert.ok(!internal.includes('{0}') && !internal.includes('undefined'), internal)

  assert.equal(backendText('untouched diagnostic 0x1234'), 'untouched diagnostic 0x1234')
  assert.equal(t('Play'), id.Play)

  // English is an early return: backend strings pass through untouched.
  await setLanguage('en', null)
  assert.equal(backendText('Custom, up to 42 GB.'), 'Custom, up to 42 GB.')
  assert.equal(backendText('Custom, up to 16 GB. Fixed at 16 GB (the Nyxie profile).'), 'Custom, up to 16 GB. Fixed at 16 GB (the Nyxie profile).')
})

function requiredMessages() {
  const required = new Set([...advancedGroups, ...Object.values(runtimeHighlights)])
  for (const file of ['main', 'controls', 'palette', 'backend-text']) {
    const root = ts.createSourceFile(file + '.ts', read('../src/' + file + '.ts'), ts.ScriptTarget.Latest, true)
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
  for (const match of read('../../crates/larp-game/src/settings.rs').matchAll(/(?:label: |untested\("[^"]+", )"([^"]+)"/g)) required.add(match[1])
  for (const match of read('../src-tauri/src/runtimes.rs').matchAll(/detail: "([^"]+)"/g)) required.add(match[1])
  const brands = /^(?:Xbox|PlayStation|DLSS|XeSS|FSR|RCAS|CAS|NVIDIA Reflex|Nyxie|HDR10|Series [XS]|USB|LS|RS|[A-Z]|MB|GB|MiB|GiB|nyxie\.exe)$/
  return [...required].filter(key => /[a-z]/i.test(key) && !brands.test(key))
}

test('Indonesian catalog covers launcher controls, messages and runtime descriptions', async () => {
  const required = requiredMessages()
  assert.ok(required.length > 700, `only ${required.length} required strings scanned`)
  const { idID } = await import('../src/locales/id.ts')
  const missing = required.filter(key => !Object.hasOwn(idID, key) || !idID[key].trim())
  assert.deepEqual(missing.filter(key => !ID_ALLOWLIST.has(key)), [])
  const tokens = text => (text.match(/\{\d+\}|<\/?[a-z]+>/gi) ?? []).sort()
  for (const [source, text] of Object.entries(idID)) {
    assert.deepEqual(tokens(text), tokens(source), source)
  }
  await setLanguage('id', null)
  assert.equal(t('Play'), idID.Play)
})
