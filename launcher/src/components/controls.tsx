import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useLauncher } from '../store/LauncherContext'
import { Icon, PadBadge } from './Icons'
import type { AutoCenterMode, Definition, LaunchOptions, PromptStyle, SprintMode } from '../types'
import { type LaunchFieldDef } from '../data/settingsRegistry'
import {
  buildHardwarePlan,
  formatResolutionChoiceLabel,
  formatUpscalerModeLabel,
  getRecommendedSettingValue,
} from '../lib/calc'
import {
  effVal,
  formatApplyTiming,
  getFieldCompatibility,
  getOptionCompatibility,
} from '../lib/settingsLogic'
import { pickDirectory, pickSingleFile } from '../lib/tauri'

export interface DropdownOpt {
  v: string
  l: string
  disabled?: boolean
  reason?: string
}

export const Dropdown: React.FC<{
  value: string
  opts: DropdownOpt[]
  onChange: (v: string) => void
  label: string
  disabled?: boolean
}> = ({ value, opts, onChange, label, disabled = false }) => {
  const [open, setOpen] = useState(false)
  const [hl, setHl] = useState(0)
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const curIdx = Math.max(
    0,
    opts.findIndex(o => o.v === value),
  )
  const cur = opts[curIdx]

  const openMenu = () => {
    if (disabled) return
    setHl(curIdx)
    setOpen(true)
  }

  const close = () => {
    setOpen(false)
    setPos(null)
  }

  const commit = (i: number) => {
    const o = opts[i]
    if (!o || o.disabled) return
    close()
    if (o.v !== value) onChange(o.v)
  }

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !listRef.current) return
    const r = btnRef.current.getBoundingClientRect()
    const ph = listRef.current.offsetHeight
    const pw = listRef.current.offsetWidth
    const fitsBelow = window.innerHeight - r.bottom - 10 >= ph
    const top = fitsBelow ? r.bottom + 2 : Math.max(10, r.top - ph - 2)
    const left = Math.max(10, Math.min(r.left, window.innerWidth - pw - 10))
    setPos({ top, left, minWidth: Math.max(r.width, 196) })
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (btnRef.current?.contains(target) || listRef.current?.contains(target)) return
      close()
    }
    const onScroll = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) return
      close()
    }
    const onResize = () => close()
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLElement>('[data-hl="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [hl, open, pos])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (!open) openMenu()
        else setHl(h => (h + 1) % Math.max(1, opts.length))
        break
      case 'ArrowUp':
        e.preventDefault()
        if (!open) openMenu()
        else setHl(h => (h - 1 + opts.length) % Math.max(1, opts.length))
        break
      case 'Home':
        if (open) {
          e.preventDefault()
          setHl(0)
        }
        break
      case 'End':
        if (open) {
          e.preventDefault()
          setHl(Math.max(0, opts.length - 1))
        }
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (open) commit(hl)
        else openMenu()
        break
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
        break
      case 'Tab':
        if (open) close()
        break
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`lyra-dd-btn ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${cur?.l ?? ''}`}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span>{cur?.l ?? value}</span>
        <Icon name="chevronDown" strokeWidth={2} />
      </button>
      {open &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            className="lyra-dd-portal open"
            style={{
              top: pos?.top ?? 0,
              left: pos?.left ?? 0,
              minWidth: pos?.minWidth,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
            {opts.map((o, i) => {
              const sel = o.v === value
              return (
                <button
                  key={o.v}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={sel}
                  data-hl={i === hl}
                  disabled={o.disabled}
                  title={o.reason}
                  className={`lyra-dd-item ${sel ? 'selected' : ''} ${i === hl ? 'hl' : ''}`}
                  onMouseDown={e => e.preventDefault()}
                  onMouseEnter={() => setHl(i)}
                  onClick={e => {
                    e.stopPropagation()
                    commit(i)
                  }}
                >
                  <span>{o.l}</span>
                  {sel && <Icon name="check" strokeWidth={2.2} />}
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </>
  )
}

export const SettingTimingPill: React.FC<{ def: Definition }> = ({ def }) => {
  const { t } = useLauncher()
  const info = formatApplyTiming(def)
  return <span className={`timing-tag ${info.tone}`}>{t(info.label)}</span>
}

export const TitleSettingRow: React.FC<{ def: Definition }> = ({ def }) => {
  const { t, hardware, values, config, setSetting } = useLauncher()
  const current = effVal(values, def.key)
  const modified = current !== 'default'
  const compat = getFieldCompatibility(def.key, { hw: hardware, values, launch: config.launch })
  const plan = buildHardwarePlan(hardware)
  const rec = getRecommendedSettingValue(def.key, plan, config.launch, values)

  const allChoices = ['default', ...def.choices]

  const formatChoiceLabel = (ch: string) => {
    if (def.key === 'resolution') {
      if (ch === 'default') return `${t('Native')} (${plan.nativeRes})`
      return formatResolutionChoiceLabel(ch)
    }
    if (def.key === 'upscaler_mode') {
      return ch === 'default' ? t('Auto') : t(formatUpscalerModeLabel(ch))
    }
    if (def.key === 'upscaler' || def.key === 'frame_generator') {
      if (ch === 'default') return t('Auto')
      if (ch === 'off') return t('Game TAAU')
      if (ch === 'dlss') return 'DLSS'
      if (ch === 'fsr') return 'FSR'
      if (ch === 'xess') return 'Intel XeSS'
    }
    if (def.key === 'frame_generation' || def.key === 'reflex' || def.key === 'anti_lag' || def.key === 'intel_xell' || def.key === 'ray_reconstruction') {
      if (ch === 'default') return t('Default')
      if (ch === 'off') return t('Off')
      if (ch === 'on') return t('On')
      if (ch === 'boost') return t('Boost')
    }
    if (ch === 'default') return t('Default')
    return t(ch)
  }

  const ddOpts: DropdownOpt[] = allChoices.map(ch => {
    const optCompat = getOptionCompatibility(def.key, ch, {
      hw: hardware,
      values,
      launch: config.launch,
    })
    return {
      v: ch,
      l: formatChoiceLabel(ch),
      disabled: optCompat.disabled,
      reason: optCompat.reason ? t(optCompat.reason) : undefined,
    }
  })

  const usePills =
    def.key !== 'resolution' &&
    (allChoices.length <= 7 || def.key === 'upscaler_mode' || def.key === 'frame_generator' || def.key === 'upscaler')

  return (
    <div className={`s-row ${compat.disabled ? 'is-disabled' : ''}`}>
      <div className="s-info">
        <div className="s-label">
          <span>{t(def.label)}</span>
          {modified && <span className="dirty-dot" title={t('Modified from default')} />}
          <SettingTimingPill def={def} />
        </div>
        <div className="s-desc">{t(def.description)}</div>
        {rec && !compat.disabled && (
          <div className="s-rec">
            <span>{t('Recommended: {0}', t(rec.label))}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => setSetting(def.key, rec.value)}
            >
              {t('Apply')}
            </button>
          </div>
        )}
        {compat.reason && <div className="s-note warn">{t(compat.reason)}</div>}
      </div>

      <div className="s-ctrl">
        {modified && (
          <button
            type="button"
            className="undo-btn"
            title={t('Restore default')}
            aria-label={t('Restore default for {0}', t(def.label))}
            onClick={() => setSetting(def.key, 'default')}
          >
            <Icon name="revert" size={12} />
          </button>
        )}

        {usePills ? (
          <div className="seg seg-wrap" role="group" aria-label={t(def.label)}>
            {allChoices.map(ch => {
              const optCompat = getOptionCompatibility(def.key, ch, {
                hw: hardware,
                values,
                launch: config.launch,
              })
              const selected = current === ch
              return (
                <button
                  key={ch}
                  type="button"
                  className={`seg-opt ${selected ? 'active' : ''}`}
                  aria-pressed={selected}
                  disabled={compat.disabled || optCompat.disabled}
                  title={optCompat.reason ? t(optCompat.reason) : undefined}
                  onClick={() => setSetting(def.key, ch)}
                >
                  <span>{formatChoiceLabel(ch)}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <Dropdown
            label={t(def.label)}
            value={current}
            opts={ddOpts}
            disabled={compat.disabled}
            onChange={v => setSetting(def.key, v)}
          />
        )}
      </div>
    </div>
  )
}

export const LaunchSettingRow: React.FC<{ field: LaunchFieldDef }> = ({ field }) => {
  const { t, hardware, values, config, defaultLaunch, setLaunchOption, changePath } = useLauncher()
  const rawVal = config.launch[field.key]
  const defVal = defaultLaunch[field.key]
  const modified = rawVal !== defVal
  const compat = getFieldCompatibility(String(field.key), {
    hw: hardware,
    values,
    launch: config.launch,
  })
  const plan = buildHardwarePlan(hardware)
  const rec = getRecommendedSettingValue(String(field.key), plan, config.launch, values)

  const serializedVal =
    field.valueType === 'boolean'
      ? Boolean(rawVal)
      : rawVal === null || rawVal === undefined
        ? 'auto'
        : String(rawVal)

  const handleChoiceChange = (nextStr: string) => {
    if (field.valueType === 'number') {
      setLaunchOption(field.key, Number(nextStr) as LaunchOptions[typeof field.key])
    } else if (field.valueType === 'nullable_number') {
      setLaunchOption(
        field.key,
        (nextStr === 'auto' ? null : Number(nextStr)) as LaunchOptions[typeof field.key],
      )
    } else {
      setLaunchOption(field.key, nextStr as LaunchOptions[typeof field.key])
    }
  }

  return (
    <div className={`s-row ${compat.disabled ? 'is-disabled' : ''}`}>
      <div className="s-info">
        <div className="s-label">
          <span>{t(field.label)}</span>
          {modified && <span className="dirty-dot" title={t('Modified from default')} />}
          <span className="timing-tag">{field.apply === 'live' ? t('Live') : t('On launch')}</span>
        </div>
        <div className="s-desc">{t(field.desc)}</div>
        {rec && !compat.disabled && (
          <div className="s-rec">
            <span>{t('Recommended: {0}', t(rec.label))}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => handleChoiceChange(rec.value)}
            >
              {t('Apply')}
            </button>
          </div>
        )}
        {compat.reason && <div className="s-note warn">{t(compat.reason)}</div>}
      </div>

      <div className="s-ctrl">
        {modified && (
          <button
            type="button"
            className="undo-btn"
            title={t('Restore default')}
            aria-label={t('Restore default for {0}', t(field.label))}
            onClick={() => setLaunchOption(field.key, defVal)}
          >
            <Icon name="revert" size={12} />
          </button>
        )}

        {field.kind === 'switch' ? (
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(rawVal)}
            aria-label={t(field.label)}
            disabled={compat.disabled}
            className={`sw ${Boolean(rawVal) ? 'on' : ''}`}
            onClick={() => setLaunchOption(field.key, !Boolean(rawVal) as LaunchOptions[typeof field.key])}
          />
        ) : field.kind === 'path' ? (
          <div className="path-inline-ctrl">
            <input
              type="text"
              className="text-input mono"
              readOnly
              value={String(rawVal ?? '')}
              placeholder={t('Auto / built-in')}
              aria-label={t(field.label)}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={compat.disabled}
              onClick={async () => {
                const picked = await pickSingleFile(t(field.label), ['dll'])
                if (picked) await changePath('mfgUnlocker', picked)
              }}
            >
              {t('Browse')}
            </button>
            {Boolean(rawVal) && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => void changePath('mfgUnlocker', '')}
              >
                {t('Clear')}
              </button>
            )}
          </div>
        ) : field.kind === 'choice' && field.choices ? (
          <div className="seg seg-wrap" role="group" aria-label={t(field.label)}>
            {field.choices.map(ch => {
              const selected = String(serializedVal) === ch.value
              return (
                <button
                  key={ch.value}
                  type="button"
                  className={`seg-opt ${selected ? 'active' : ''}`}
                  aria-pressed={selected}
                  disabled={compat.disabled}
                  onClick={() => handleChoiceChange(ch.value)}
                >
                  <span>{t(ch.label)}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <Dropdown
            label={t(field.label)}
            value={String(serializedVal)}
            disabled={compat.disabled}
            opts={(field.choices ?? []).map(ch => ({
              v: ch.value,
              l: t(ch.label),
            }))}
            onChange={handleChoiceChange}
          />
        )}
      </div>
    </div>
  )
}

/* ==========================================================================
   Action-First PC Keybind Map + Controls Settings
   ========================================================================== */

type ContextGroup = 'on_foot' | 'combat' | 'vehicle' | 'menus'
type ConflictBucket = 'movement' | 'foot_actions' | 'aiming' | 'vehicle' | 'aircraft' | 'menus_look'

interface ActionMeta {
  key: string
  context: ContextGroup
  bucket: ConflictBucket
  title: string
  detail: string
  xbox: string
  ps: string
  singleKey?: boolean
}

const CONTEXT_TABS: { id: ContextGroup | 'all'; label: string }[] = [
  { id: 'all', label: 'All contexts' },
  { id: 'on_foot', label: 'On foot & World' },
  { id: 'combat', label: 'Combat & Cover' },
  { id: 'vehicle', label: 'Vehicles & Aircraft' },
  { id: 'menus', label: 'Menus & Minigame Stick' },
]

const ACTION_CATALOG: ActionMeta[] = [
  { key: 'MoveUp', context: 'on_foot', bucket: 'movement', title: 'Move Forward', detail: 'Walk forward or accelerate in keyboard driving mode (W).', xbox: 'LS Up', ps: 'L3 Up' },
  { key: 'MoveDown', context: 'on_foot', bucket: 'movement', title: 'Move Backward', detail: 'Walk back or brake/reverse in keyboard driving mode (S).', xbox: 'LS Down', ps: 'L3 Down' },
  { key: 'MoveLeft', context: 'on_foot', bucket: 'movement', title: 'Move Left / Steer Left', detail: 'Strafe left on foot or steer left in vehicles (A).', xbox: 'LS Left', ps: 'L3 Left' },
  { key: 'MoveRight', context: 'on_foot', bucket: 'movement', title: 'Move Right / Steer Right', detail: 'Strafe right on foot or steer right in vehicles (D).', xbox: 'LS Right', ps: 'L3 Right' },
  { key: 'Sprint', context: 'on_foot', bucket: 'movement', title: 'Sprint / Dash', detail: 'Sprint directly via native action (Shift) in both Xbox Default and Classic layouts.', xbox: 'LS / A Tap', ps: 'L3 / Cross', singleKey: true },
  { key: 'Jump', context: 'on_foot', bucket: 'movement', title: 'Jump / Vault / Climb', detail: 'Jump, climb ledges, or vault directly (Space) without triggering Xbox Classic sprint.', xbox: 'A / X', ps: 'Cross / Square', singleKey: true },
  { key: 'Crouch', context: 'on_foot', bucket: 'movement', title: 'Crouch / Stealth Stance', detail: 'Toggle stealth crouch (Ctrl) independently of Xbox sprint stick click.', xbox: 'B / LS', ps: 'Circle / L3', singleKey: true },
  { key: 'A', context: 'on_foot', bucket: 'movement', title: 'Menu Confirm / Classic Sprint', detail: 'UI confirm (Enter), handbrake fallback, or Classic sprint key.', xbox: 'A', ps: 'Cross' },
  { key: 'X', context: 'on_foot', bucket: 'foot_actions', title: 'Light Melee / Swap / Classic Jump', detail: 'Light melee attack or swap weapon pickup (X).', xbox: 'X', ps: 'Square' },
  { key: 'LS', context: 'on_foot', bucket: 'movement', title: 'Horn / Nitro / Xbox Stick Click', detail: 'Vehicle horn/nitro or raw Left Stick click pass-through.', xbox: 'LS', ps: 'L3' },
  { key: 'Y', context: 'on_foot', bucket: 'foot_actions', title: 'Enter / Exit Vehicle', detail: 'Enter nearby vehicle or mount, or bail out while moving (F).', xbox: 'Y', ps: 'Triangle' },
  { key: 'DpadRight', context: 'on_foot', bucket: 'foot_actions', title: 'Interact / Loot / Context', detail: 'Standard E key for world prompts, pickups, and door switches.', xbox: 'D-Right', ps: 'Right' },
  { key: 'Focus', context: 'on_foot', bucket: 'foot_actions', title: 'Focus / Special Ability', detail: 'Activates character special ability or detective focus (CapsLock / Mouse4).', xbox: 'LS+RS', ps: 'L3+R3' },
  { key: 'View', context: 'on_foot', bucket: 'foot_actions', title: 'Switch Camera Distance', detail: 'Cycles close, medium, far, and first-person camera views (V).', xbox: 'View', ps: 'Touch' },

  { key: 'RT', context: 'combat', bucket: 'aiming', title: 'Fire / Heavy Attack', detail: 'Primary weapon fire and right trigger pressure (Left Click).', xbox: 'RT', ps: 'R2' },
  { key: 'LT', context: 'combat', bucket: 'aiming', title: 'Aim / Target Lock', detail: 'Free-aim ADS and conversation lock-on (Right Click).', xbox: 'LT', ps: 'L2' },
  { key: 'Reload', context: 'combat', bucket: 'foot_actions', title: 'Reload Weapon', detail: 'Dedicated firearm reload trigger (R) without firing cinematic cam or melee.', xbox: 'X / B', ps: 'Square / Circle', singleKey: true },
  { key: 'B', context: 'combat', bucket: 'foot_actions', title: 'Menu Back / Cinematic Camera', detail: 'Back out of menus (Backspace) or toggle cinematic cam.', xbox: 'B', ps: 'Circle' },
  { key: 'RB', context: 'combat', bucket: 'foot_actions', title: 'Take Cover', detail: 'Snap to walls, cars, and low cover (Q / Mouse5).', xbox: 'RB', ps: 'R1' },
  { key: 'LB', context: 'combat', bucket: 'foot_actions', title: 'Weapon & Radio Wheel', detail: 'Hold Tab and sweep mouse to select weapons or stations.', xbox: 'LB', ps: 'L1' },
  { key: 'SwitchShoulder', context: 'combat', bucket: 'aiming', title: 'Swap Aim Shoulder', detail: 'Flips over-the-shoulder aiming camera while holding LT/RMB (X).', xbox: 'X', ps: 'Square', singleKey: true },
  { key: 'QuickThrow', context: 'combat', bucket: 'foot_actions', title: 'Quick Throw Explosive', detail: 'Throws equipped grenade or flare directly (G).', xbox: 'D-Left', ps: 'Left', singleKey: true },
  { key: 'RS', context: 'combat', bucket: 'foot_actions', title: 'Look Behind / Scope Zoom', detail: 'Glance behind while walking or driving (C / Middle Click).', xbox: 'RS', ps: 'R3' },

  { key: 'Handbrake', context: 'vehicle', bucket: 'vehicle', title: 'Handbrake / E-Brake', detail: 'Locks rear wheels for sharp turns and powerslides (Space).', xbox: 'RB', ps: 'R1', singleKey: true },
  { key: 'Headlights', context: 'vehicle', bucket: 'vehicle', title: 'Headlights & High Beam', detail: 'Cycles off, dipped beam, and high beam (H).', xbox: 'D-Right', ps: 'Right', singleKey: true },
  { key: 'VehicleAim', context: 'vehicle', bucket: 'vehicle', title: 'Drive-By Aim Mode', detail: 'Aims personal firearm from vehicle window.', xbox: 'LB', ps: 'L1', singleKey: true },
  { key: 'AircraftYawLeft', context: 'vehicle', bucket: 'aircraft', title: 'Aircraft Yaw Left', detail: 'Applies left rudder yaw in planes and helicopters (Q).', xbox: 'LB', ps: 'L1', singleKey: true },
  { key: 'AircraftYawRight', context: 'vehicle', bucket: 'aircraft', title: 'Aircraft Yaw Right', detail: 'Applies right rudder yaw in planes and helicopters (E).', xbox: 'RB', ps: 'R1', singleKey: true },
  { key: 'Dive', context: 'vehicle', bucket: 'aircraft', title: 'Aircraft Pitch Down / Dive', detail: 'Dives aircraft nose or submerges watercraft.', xbox: 'LS', ps: 'L3', singleKey: true },

  { key: 'Menu', context: 'menus', bucket: 'menus_look', title: 'Pause / Map Menu', detail: 'Opens main pause screen and Vice City map (Esc).', xbox: 'Menu', ps: 'Options' },
  { key: 'DpadUp', context: 'menus', bucket: 'menus_look', title: 'Phone / Menu Up', detail: 'Raises phone interface or steps upward in UI lists.', xbox: 'D-Up', ps: 'Up' },
  { key: 'DpadDown', context: 'menus', bucket: 'menus_look', title: 'Expand Radar / Menu Down', detail: 'Enlarges minimap or steps down in UI lists.', xbox: 'D-Down', ps: 'Down' },
  { key: 'DpadLeft', context: 'menus', bucket: 'menus_look', title: 'Menu Left / Ammo Type', detail: 'Steps left in radial or HUD prompts.', xbox: 'D-Left', ps: 'Left' },
  { key: 'RightStickMouse', context: 'menus', bucket: 'menus_look', title: 'Mouse as Right Stick Hold', detail: 'Hold key (Alt) to drive right analog stick directly with mouse in lockpicking/hotwiring.', xbox: 'RS', ps: 'R3', singleKey: true },
  { key: 'LookUp', context: 'menus', bucket: 'menus_look', title: 'Keyboard Camera Up', detail: 'Digital Right Stick Up fallback (I).', xbox: 'RS Up', ps: 'R3 Up' },
  { key: 'LookDown', context: 'menus', bucket: 'menus_look', title: 'Keyboard Camera Down', detail: 'Digital Right Stick Down fallback (K).', xbox: 'RS Down', ps: 'R3 Down' },
  { key: 'LookLeft', context: 'menus', bucket: 'menus_look', title: 'Keyboard Camera Left', detail: 'Digital Right Stick Left fallback (J).', xbox: 'RS Left', ps: 'R3 Left' },
  { key: 'LookRight', context: 'menus', bucket: 'menus_look', title: 'Keyboard Camera Right', detail: 'Digital Right Stick Right fallback (L).', xbox: 'RS Right', ps: 'R3 Right' },
]

function domEventToBindToken(e: globalThis.KeyboardEvent): string | null {
  if (e.key === 'Shift') return e.location === 1 ? 'LShift' : e.location === 2 ? 'RShift' : 'Shift'
  if (e.key === 'Control') return e.location === 1 ? 'LCtrl' : e.location === 2 ? 'RCtrl' : 'Ctrl'
  if (e.key === 'Alt') return e.location === 1 ? 'LAlt' : e.location === 2 ? 'RAlt' : 'Alt'
  if (e.code.startsWith('Key') && e.code.length === 4) return e.code.slice(3).toUpperCase()
  if (e.code.startsWith('Digit') && e.code.length === 6) return e.code.slice(5)
  if (e.code.startsWith('Numpad') && /^Numpad\d$/.test(e.code)) return `Num${e.code.slice(6)}`
  if (/^F([1-9]|1[0-2])$/.test(e.code)) return e.code

  const map: Record<string, string> = {
    Space: 'Space',
    Tab: 'Tab',
    Enter: 'Enter',
    Backspace: 'Backspace',
    CapsLock: 'CapsLock',
    Escape: 'Esc',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Semicolon: 'Semicolon',
    Equal: 'Equals',
    Comma: 'Comma',
    Minus: 'Minus',
    Period: 'Period',
    Slash: 'Slash',
    Backquote: 'Grave',
    BracketLeft: 'LBracket',
    Backslash: 'Backslash',
    BracketRight: 'RBracket',
    Quote: 'Quote',
  }
  return map[e.code] ?? null
}

function mouseButtonToToken(btn: number): string | null {
  if (btn === 0) return 'Mouse1'
  if (btn === 2) return 'Mouse2'
  if (btn === 1) return 'Mouse3'
  if (btn === 3) return 'Mouse4'
  if (btn === 4) return 'Mouse5'
  return null
}

export const KeybindsSection: React.FC<{ fieldsRenderedBelow?: React.ReactNode }> = ({
  fieldsRenderedBelow,
}) => {
  const {
    t,
    bindings,
    bindingsPath,
    bindingsLoading,
    bindingsError,
    saveBindings,
    resetBindings,
    refreshBindings,
  } = useLauncher()

  const [ctxFilter, setCtxFilter] = useState<ContextGroup | 'all'>('all')
  const [capturing, setCapturing] = useState<{ action: string; slotIndex: number | null; singleKey: boolean } | null>(null)
  const gamepadOnly = bindings?.prompts === 'xbox' || bindings?.prompts === 'playstation'

  useEffect(() => {
    if (gamepadOnly && capturing) setCapturing(null)
  }, [gamepadOnly, capturing])

  const commitToken = useCallback(
    (token: string) => {
      if (!capturing || !bindings) return
      const existing = bindings.keys[capturing.action] ?? []
      let nextList: string[]
      if (capturing.singleKey) {
        nextList = [token]
      } else if (capturing.slotIndex !== null && capturing.slotIndex < existing.length) {
        nextList = existing.map((v, i) => (i === capturing.slotIndex ? token : v))
      } else {
        nextList = existing.some(v => v.toLowerCase() === token.toLowerCase()) ? existing : [...existing, token]
      }
      setCapturing(null)
      void saveBindings({
        ...bindings,
        keys: { ...bindings.keys, [capturing.action]: nextList },
      })
    },
    [bindings, capturing, saveBindings],
  )

  useEffect(() => {
    if (!capturing) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape' && e.shiftKey) {
        commitToken('Esc')
        return
      }
      if (e.key === 'Escape') {
        setCapturing(null)
        return
      }
      const tok = domEventToBindToken(e)
      if (tok) commitToken(tok)
    }
    const onMouse = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const tok = mouseButtonToToken(e.button)
      if (tok) commitToken(tok)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      commitToken(e.deltaY < 0 ? 'WheelUp' : 'WheelDown')
    }
    const onCtx = (e: MouseEvent) => e.preventDefault()

    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onMouse, true)
    window.addEventListener('wheel', onWheel, { passive: false, capture: true })
    window.addEventListener('contextmenu', onCtx, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onMouse, true)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('contextmenu', onCtx, true)
    }
  }, [capturing, commitToken])

  const conflicts = useMemo(() => {
    const out = new Map<string, string[]>()
    if (!bindings) return out
    const byBucket = new Map<string, Map<string, string[]>>()

    for (const meta of ACTION_CATALOG) {
      const bound = bindings.keys[meta.key] ?? []
      let tokMap = byBucket.get(meta.bucket)
      if (!tokMap) {
        tokMap = new Map()
        byBucket.set(meta.bucket, tokMap)
      }
      for (const raw of bound) {
        const norm = raw.toUpperCase()
        const owners = tokMap.get(norm) ?? []
        owners.push(meta.key)
        tokMap.set(norm, owners)
      }
    }

    for (const meta of ACTION_CATALOG) {
      const tokMap = byBucket.get(meta.bucket)
      if (!tokMap) continue
      const bound = bindings.keys[meta.key] ?? []
      const dupTitles: string[] = []
      for (const raw of bound) {
        const owners = tokMap.get(raw.toUpperCase()) ?? []
        for (const other of owners) {
          if (other !== meta.key) {
            const intentionalPair =
              (meta.key === 'Jump' && other === 'A') ||
              (meta.key === 'A' && other === 'Jump') ||
              (meta.key === 'Crouch' && other === 'LS') ||
              (meta.key === 'LS' && other === 'Crouch')
            if (intentionalPair) continue
            const otherMeta = ACTION_CATALOG.find(m => m.key === other)
            if (otherMeta && !dupTitles.includes(otherMeta.title)) dupTitles.push(otherMeta.title)
          }
        }
      }
      if (dupTitles.length) out.set(meta.key, dupTitles)
    }
    return out
  }, [bindings])

  const filteredActions =
    ctxFilter === 'all' ? ACTION_CATALOG : ACTION_CATALOG.filter(a => a.context === ctxFilter)

  if (bindingsLoading && !bindings) {
    return <div className="empty-state">{t('Loading bindings.ini...')}</div>
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="callout-banner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 0 }}>
        <div>
          <strong style={{ color: 'var(--ink)' }}>{t('Action-First PC Controls & Live Prompt Switching')}</strong>
          <div className="mono" style={{ fontSize: '0.70rem', marginTop: 2 }}>{bindingsPath || t('data\\bindings.ini')}</div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refreshBindings()}>
            <Icon name="refresh" size={13} />
            <span>{t('Reload')}</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void resetBindings()}>
            <Icon name="revert" size={13} />
            <span>{t('Reset PC Defaults')}</span>
          </button>
        </div>
      </div>

      {bindingsError && <div className="callout-banner warn">{bindingsError}</div>}

      {bindings && (
        <>
          <div className="section-bar" style={{ marginBottom: 2 }}>
            <span className="section-overline">{t('Mouse, Prompt Glyphs & Mechanics')}</span>
          </div>
          <div className="rows-box">
            <div className="s-row">
              <div className="s-info">
                <div className="s-label"><span>{t('On-screen button prompts')}</span></div>
                <div className="s-desc">{t('Auto switches live between PC keyboard keycaps and your Xbox or PlayStation controller.')}</div>
              </div>
              <div className="s-ctrl">
                <div className="seg">
                  {(
                    [
                      { v: 'auto', l: 'Auto' },
                      { v: 'keys', l: 'PC Keys' },
                      { v: 'xbox', l: 'Xbox' },
                      { v: 'playstation', l: 'PlayStation' },
                    ] as { v: PromptStyle; l: string }[]
                  ).map(opt => (
                    <button
                      key={opt.v}
                      type="button"
                      className={`seg-opt ${bindings.prompts === opt.v ? 'active' : ''}`}
                      aria-pressed={bindings.prompts === opt.v}
                      onClick={() => void saveBindings({ ...bindings, prompts: opt.v })}
                    >
                      {t(opt.l)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="s-row">
              <div className="s-info">
                <div className="s-label"><span>{t('Sprint behavior')}</span></div>
                <div className="s-desc">{t('Tap matches console Classic toggle; Hold sprints while holding the key.')}</div>
              </div>
              <div className="s-ctrl">
                <div className="seg">
                  {(
                    [
                      { v: 'tap', l: 'Tap (Classic)' },
                      { v: 'hold', l: 'Hold LS' },
                      { v: 'holda', l: 'Hold Shift' },
                      { v: 'click', l: 'Click Toggle' },
                    ] as { v: SprintMode; l: string }[]
                  ).map(opt => (
                    <button
                      key={opt.v}
                      type="button"
                      className={`seg-opt ${bindings.sprintMode === opt.v ? 'active' : ''}`}
                      aria-pressed={bindings.sprintMode === opt.v}
                      onClick={() => void saveBindings({ ...bindings, sprintMode: opt.v })}
                    >
                      {t(opt.l)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="s-row">
              <div className="s-info">
                <div className="s-label"><span>{t('Mouse look sensitivity')}</span></div>
                <div className="s-desc">{t('Camera turn responsiveness on foot and in vehicles.')}</div>
              </div>
              <div className="s-ctrl slider-ctrl">
                <input
                  type="range"
                  min={0.02}
                  max={0.5}
                  step={0.005}
                  value={bindings.sensitivity}
                  onChange={e => void saveBindings({ ...bindings, sensitivity: Number(e.target.value) })}
                />
                <span className="slider-val">{bindings.sensitivity.toFixed(3)}</span>
              </div>
            </div>

            <div className="s-row">
              <div className="s-info">
                <div className="s-label"><span>{t('1:1 aim sensitivity (ADS)')}</span></div>
                <div className="s-desc">{t('Raw pixel-ratio aim sensitivity while Native Aim is active.')}</div>
              </div>
              <div className="s-ctrl slider-ctrl">
                <input
                  type="range"
                  min={0.0002}
                  max={0.01}
                  step={0.0001}
                  value={bindings.aimSensitivity}
                  onChange={e => void saveBindings({ ...bindings, aimSensitivity: Number(e.target.value) })}
                />
                <span className="slider-val">{bindings.aimSensitivity.toFixed(4)}</span>
              </div>
            </div>

            <div className="s-row">
              <div className="s-info">
                <div className="s-label"><span>{t('Surgical native PC actions')}</span></div>
                <div className="s-desc">{t('Enables direct Headlights (H), Quick Throw (G), Swap Shoulder (X), and Scroll Wheel Weapon Switch.')}</div>
              </div>
              <div className="s-ctrl">
                <button
                  type="button"
                  role="switch"
                  aria-checked={bindings.nativeActions}
                  aria-label={t('Surgical native PC actions')}
                  className={`sw ${bindings.nativeActions ? 'on' : ''}`}
                  onClick={() => void saveBindings({ ...bindings, nativeActions: !bindings.nativeActions })}
                />
              </div>
            </div>

            <div className="s-row">
              <div className="s-info">
                <div className="s-label"><span>{t('Vehicle camera auto-center')}</span></div>
                <div className="s-desc">{t('Auto holds the camera free for 1.5s after mouse movement (GTA V PC feel).')}</div>
              </div>
              <div className="s-ctrl">
                <div className="seg">
                  {(
                    [
                      { v: 'auto', l: 'Auto (1.5s)' },
                      { v: 'off', l: 'Free Look' },
                      { v: 'on', l: 'Follow' },
                    ] as { v: AutoCenterMode; l: string }[]
                  ).map(opt => (
                    <button
                      key={opt.v}
                      type="button"
                      className={`seg-opt ${bindings.vehicleAutoCenter === opt.v ? 'active' : ''}`}
                      aria-pressed={bindings.vehicleAutoCenter === opt.v}
                      onClick={() => void saveBindings({ ...bindings, vehicleAutoCenter: opt.v })}
                    >
                      {t(opt.l)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className={`kb-toolbar ${gamepadOnly ? 'is-disabled' : ''}`} style={{ marginBottom: 0 }}>
            <span className="section-overline">{t('Key & Mouse Mapping by Gameplay Context')}</span>
            <div className="seg" role="tablist">
              {CONTEXT_TABS.map(ct => (
                <button
                  key={ct.id}
                  type="button"
                  role="tab"
                  disabled={gamepadOnly}
                  aria-selected={ctxFilter === ct.id}
                  className={`seg-opt ${ctxFilter === ct.id ? 'active' : ''}`}
                  onClick={() => setCtxFilter(ct.id)}
                >
                  {t(ct.label)}
                </button>
              ))}
            </div>
          </div>

          {gamepadOnly && (
            <div className="callout-banner warn" role="status" style={{ marginBottom: 0 }}>
              {t('Controller prompt mode ({0}) is active. Keyboard & mouse bindings are disabled below; switch prompts back to Auto or PC Keys to edit.', bindings.prompts === 'xbox' ? 'Xbox' : 'PlayStation')}
            </div>
          )}

          {capturing && !gamepadOnly && (
            <div className="callout-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 0 }} role="status">
              <span>
                {t(
                  'Press any keyboard key, mouse button, or scroll wheel for {0}. Press Esc to cancel (Shift+Esc binds Esc).',
                  t(ACTION_CATALOG.find(a => a.key === capturing.action)?.title ?? capturing.action),
                )}
              </span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCapturing(null)}>
                {t('Cancel')}
              </button>
            </div>
          )}

          <div className={`rows-box ${gamepadOnly ? 'kb-matrix-disabled' : ''}`} aria-disabled={gamepadOnly || undefined}>
            {filteredActions.map(meta => {
              const bound = bindings.keys[meta.key] ?? []
              const actionConflicts = conflicts.get(meta.key) ?? []
              return (
                <div key={meta.key} className={`kb-row ${actionConflicts.length ? 'has-conflict' : ''}`}>
                  <div>
                    <div className="kb-title-row">
                      <span className="kb-title">{t(meta.title)}</span>
                      <PadBadge kind="xbox" text={meta.xbox} />
                      <PadBadge kind="ps" text={meta.ps} />
                      <span className="mono" style={{ fontSize: '0.67rem', color: 'var(--ink-faint)' }}>{meta.key}</span>
                    </div>
                    <div className="kb-detail">{t(meta.detail)}</div>
                    {actionConflicts.length > 0 && (
                      <div className="s-note warn">
                        {t('Shares a key in the same context with: {0}', actionConflicts.join(', '))}
                      </div>
                    )}
                  </div>

                  <div className="kb-slots">
                    {bound.map((tok, slotIdx) => {
                      const isCap = capturing?.action === meta.key && capturing.slotIndex === slotIdx
                      return (
                        <React.Fragment key={`${tok}-${slotIdx}`}>
                          <button
                            type="button"
                            disabled={gamepadOnly}
                            className={`kb-slot-btn ${isCap ? 'is-capturing' : actionConflicts.length ? 'is-conflict' : ''}`}
                            onClick={() =>
                              setCapturing({
                                action: meta.key,
                                slotIndex: slotIdx,
                                singleKey: Boolean(meta.singleKey),
                              })
                            }
                          >
                            {isCap ? t('Press key...') : tok}
                          </button>
                          <button
                            type="button"
                            disabled={gamepadOnly}
                            className="undo-btn"
                            aria-label={t('Unbind {0}', tok)}
                            onClick={() => {
                              const nextList = bound.filter((_, i) => i !== slotIdx)
                              void saveBindings({
                                ...bindings,
                                keys: { ...bindings.keys, [meta.key]: nextList },
                              })
                            }}
                          >
                            <Icon name="revert" size={11} />
                          </button>
                        </React.Fragment>
                      )
                    })}

                    {(!meta.singleKey || bound.length === 0) && (
                      <button
                        type="button"
                        disabled={gamepadOnly}
                        className={`kb-slot-btn is-empty ${capturing?.action === meta.key && capturing.slotIndex === null ? 'is-capturing' : ''}`}
                        onClick={() =>
                          setCapturing({
                            action: meta.key,
                            slotIndex: null,
                            singleKey: Boolean(meta.singleKey),
                          })
                        }
                      >
                        {capturing?.action === meta.key && capturing.slotIndex === null
                          ? t('Press key...')
                          : meta.singleKey
                            ? t('+ Bind')
                            : t('+ Add')}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {fieldsRenderedBelow}
    </div>
  )
}

export const PathSettingRow: React.FC<{
  pathKey: 'gameDir' | 'larpExe' | 'dataDir' | 'cacheDir' | 'bindings' | 'shaderReplace'
  label: string
  desc: string
  ext?: string
}> = ({ pathKey, label, desc, ext }) => {
  const { t, config, pathStates, changePath } = useLauncher()
  const val = config.paths[pathKey]
  const st = pathStates[pathKey]

  return (
    <div className="s-row">
      <div className="s-info">
        <div className="s-label">
          <span>{t(label)}</span>
          <span className={`status-chip ${st.state === 'ok' ? 'ok' : st.state === 'error' || st.state === 'missing' ? 'warn' : ''}`} style={{ height: 19, fontSize: '0.64rem' }}>
            {t(st.detail)}
          </span>
        </div>
        <div className="s-desc">{t(desc)}</div>
      </div>
      <div className="s-ctrl path-inline-ctrl">
        <input
          type="text"
          className="text-input mono"
          value={val}
          readOnly
          title={val}
          placeholder={t('Not selected')}
          aria-label={t(label)}
        />
        <button
          type="button"
          className="btn btn-sm"
          onClick={async () => {
            const picked = ext
              ? await pickSingleFile(t('Select {0}', t(label)), [ext], val)
              : await pickDirectory(t('Select {0}', t(label)), val)
            if (picked) await changePath(pathKey, picked)
          }}
        >
          {t('Browse')}
        </button>
      </div>
    </div>
  )
}
