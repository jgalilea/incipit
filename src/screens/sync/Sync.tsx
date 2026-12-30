/**
 * Ajustes → «Sincronizar dispositivos» (fase 3, boceto G aprobado con cambios:
 * la interfaz no habla de «cuenta»). Vistas:
 *
 * - sin vincular: activar la sincronización o vincular este dispositivo;
 * - activando → la clave → la oferta de passkey;
 * - vincular (QR con la cámara, código o clave, passkey) → vinculando;
 * - vinculado: estado, QR para otro dispositivo, dispositivos, passkeys, clave,
 *   desvincular y borrar los datos del servidor.
 *
 * Las confirmaciones van en el sitio, sin ventanas emergentes (como en Buscar).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useBooks } from '../../db/hooks'
import { back, navigate } from '../../router'
import * as actions from '../../sync/actions'
import { syncNow } from '../../sync/engine'
import { getSyncLog } from '../../sync/log'
import { getSyncStatus } from '../../sync/state'
import { LINK_CODE_TTL, type AccountInfo, type LinkCode } from '../../sync/protocol'
import { limitResetTime, type SyncState, type SyncStatus } from '../../sync/state'
import { usePendingCount, useSyncState, useSyncStatus } from '../../sync/useSync'
import { turnstileToken } from '../../sync/turnstile'
import { t } from '../../strings'
import { settingsText } from '../../settingsStrings'
import { syncText } from '../../syncStrings'
import { Section } from '../../ui/Section'
import { useToast } from '../../ui/Toast'
import { QrCode } from './QrCode'
import { Scanner } from './Scanner'

type View = 'auto' | 'activating' | 'key' | 'offer' | 'link'

const isIOS = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * La clave en dos líneas fijas (cuatro grupos y tres), también tapada: así al
 * verla u ocultarla la pantalla no salta.
 */
function KeyText({ value, masked = false }: { value: string; masked?: boolean }) {
  const groups = value.split('-')
  const lines = [`${groups.slice(0, 4).join('-')}-`, groups.slice(4).join('-')]
  return (
    <>
      {lines.map((line, i) => (
        <span className="key-line" key={i}>
          {masked ? line.replace(/[^-]/g, '•') : line}
        </span>
      ))}
    </>
  )
}

/** La clave para leerla en voz alta: carácter a carácter, con una pausa entre grupos. */
function spell(key: string): string {
  return key
    .split('-')
    .map((g) => g.split('').join(' '))
    .join(', ')
}

/** Copia la clave (o, sin portapapeles, la deja seleccionada para copiarla a mano). */
async function copyText(text: string, fallback?: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    if (fallback) getSelection()?.selectAllChildren(fallback)
    return false
  }
}

export function Sync({ link = false }: { link?: boolean }) {
  const state = useSyncState()
  const status = useSyncStatus()
  const [view, setView] = useState<View>(link ? 'link' : 'auto')
  const [key, setKey] = useState<string | null>(null)
  const toast = useToast()

  // Se llegó con /vincular#CÓDIGO (el QR leído con la cámara del sistema): se canjea solo.
  const [qrCode] = useState(() => (link ? actions.codeFromQr(location.hash.slice(1)) : null))
  useEffect(() => {
    if (link) history.replaceState(history.state, '', '/ajustes/sincronizar')
  }, [link])

  // Con /vincular en un dispositivo que ya está vinculado no hay nada que canjear: al panel.
  const checked = useRef(false)
  useEffect(() => {
    if (!state || checked.current) return
    checked.current = true
    if (link && state.linked) setView('auto')
  }, [state, link])

  if (!state) return <main className="screen" aria-busy="true" />

  if (view === 'activating') return <Activating onDone={(k) => (setKey(k), setView('key'))} onCancel={() => setView('auto')} />
  if (view === 'key' && key) return <KeyView value={key} onSaved={() => setView(actions.passkeysSupported() ? 'offer' : 'auto')} />
  if (view === 'offer') return <PasskeyOffer onDone={() => setView('auto')} />
  if (view === 'link' && !(link && state.linked && !checked.current))
    return (
      <LinkView
        autoCode={qrCode}
        onBack={() => setView('auto')}
        onDone={() => {
          setView('auto')
          toast({ message: syncText.linkedToast })
        }}
      />
    )
  if (state.linked) return <Panel state={state} status={status} />
  return <Intro state={state} onActivate={() => setView('activating')} onLink={() => setView('link')} />
}

/* ---------------------------------------------------------- sin vincular */

function Intro({ state, onActivate, onLink }: { state: SyncState; onActivate: () => void; onLink: () => void }) {
  const books = useBooks()
  // Se puede llegar aquí desde el final del panel (al descubrir que ya no está vinculado): que se vea el aviso.
  useEffect(() => {
    if (state.lost) scrollTo(0, 0)
  }, [state.lost])
  return (
    <main className="screen sync">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'settings' })}>
          ← {settingsText.title}
        </button>
      </nav>
      <h1 className="page-title">{syncText.title}</h1>
      <p className="lead">{syncText.lead}</p>
      {state.lost && (
        <div className="banner" role="status">
          <b>{syncText.lostTitle}</b>
          {syncText.lostText}
        </div>
      )}
      <Section n={1} title={syncText.start} />
      <button type="button" className="btn btn-solid wide" onClick={onActivate}>
        {syncText.activate}
      </button>
      <p className="note">{syncText.activateHint(books?.length ?? 0)}</p>
      <Section n={2} title={syncText.haveOther} />
      <button type="button" className="btn wide" onClick={onLink}>
        {syncText.linkThis}
      </button>
      <p className="note">{syncText.linkThisHint}</p>
      {isIOS() && !standalone() && <p className="note">{syncText.iosHint}</p>}
      <button type="button" className="link-accent caps" onClick={() => navigate({ name: 'privacy' })}>
        {syncText.whatIsStored}
      </button>
      <SyncDetails />
    </main>
  )
}

/* ------------------------------------------------------------- activar */

function Activating({ onDone, onCancel }: { onDone: (key: string) => void; onCancel: () => void }) {
  const widget = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const status = useSyncStatus()
  const started = useRef(false)

  const run = useCallback(async () => {
    setError('')
    setStep(0)
    try {
      const token = await turnstileToken(widget.current!)
      setStep(1)
      const key = await actions.activate(token, () => setStep(2))
      onDone(key)
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith('Turnstile') ? actions.errorText(new actions.SyncApiError('turnstile')) : actions.errorText(e))
    }
  }, [onDone])

  useEffect(() => {
    if (started.current) return
    started.current = true
    void run()
  }, [run])

  const progress = step >= 2 && status.phase === 'syncing' ? status.progress : undefined
  const total = progress?.total ?? 0
  const done = progress?.sent ?? 0
  return (
    <main className="screen sync">
      <h1 className="page-title">{syncText.title}</h1>
      <Section n={1} title={syncText.activating} />
      <ol className="sync-steps">
        <li className={step >= 1 ? 'done' : ''}>{syncText.robot}</li>
        <li className={step >= 3 ? 'done' : ''}>
          {syncText.uploading}
          {step >= 2 && total > 0 && (
            <b className="num">
              {done.toLocaleString('es-ES')} / {total.toLocaleString('es-ES')}
            </b>
          )}
        </li>
      </ol>
      <div ref={widget} className="turnstile" />
      <span className="import-progress-bar big" aria-hidden="true">
        <i style={{ width: `${step < 2 ? 4 : total ? (done / total) * 100 : 50}%` }} />
      </span>
      {error ? (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          <div className="actions">
            <button type="button" className="btn btn-solid" onClick={() => void run()}>
              {syncText.activate}
            </button>
            <button type="button" className="btn" onClick={onCancel}>
              {t.cancel}
            </button>
          </div>
        </>
      ) : (
        <p className="note">{syncText.keepUsing}</p>
      )}
    </main>
  )
}

function KeyView({ value, onSaved }: { value: string; onSaved: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const toast = useToast()
  return (
    <main className="screen sync">
      <h1 className="page-title">{syncText.keyTitle}</h1>
      <p className="lead">{syncText.keyLead}</p>
      <Section n={1} title={syncText.keepIt} />
      <p className="visually-hidden">{spell(value)}</p>
      <div className="key-box" ref={box} data-testid="sync-key" aria-hidden="true">
        <KeyText value={value} />
      </div>
      <div className="actions">
        <button type="button" className="btn-small" onClick={async () => (await copyText(value, box.current)) && toast({ message: syncText.copied })}>
          {syncText.copy}
        </button>
        <button type="button" className="btn-small" onClick={() => download(syncText.keyFileName, syncText.keyFileText(value))}>
          {syncText.saveFile}
        </button>
      </div>
      <p className="note">{syncText.keyWarning}</p>
      <div className="actions">
        <button type="button" className="btn btn-solid wide" onClick={onSaved}>
          {syncText.saved}
        </button>
      </div>
    </main>
  )
}

function PasskeyOffer({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState('')
  const toast = useToast()
  return (
    <main className="screen sync">
      <h1 className="page-title">{syncText.fasterTitle}</h1>
      <p className="lead">{syncText.fasterLead}</p>
      <Section n={1} title={syncText.passkey} />
      <div className="actions">
        <button
          type="button"
          className="btn btn-solid"
          onClick={async () => {
            try {
              await actions.addPasskey()
              toast({ message: syncText.passkeyAdded })
              onDone()
            } catch (e) {
              setError(actions.errorText(e))
            }
          }}
        >
          {syncText.addPasskey}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          {syncText.notNow}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="note">{syncText.passkeyHint}</p>
    </main>
  )
}

/* ------------------------------------------------------------- vincular */

function LinkView({ autoCode, onBack, onDone }: { autoCode: string | null; onBack: () => void; onDone: () => void }) {
  const books = useBooks()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [joining, setJoining] = useState<0 | 1 | 2>(0)
  // Un código que llega en el enlace (/vincular#código) no se canjea sin preguntar: cualquiera podría
  // mandar un enlace de su biblioteca y llevarse la tuya (revisión independiente, 23-12-2026).
  const [offered, setOffered] = useState(autoCode)
  const status = useSyncStatus()

  const go = useCallback(
    async (run: (onLinked: () => void) => Promise<void>) => {
      setError('')
      setJoining(1)
      try {
        await run(() => setJoining(2))
        onDone()
      } catch (e) {
        setJoining(0)
        setError(actions.errorText(e))
      }
    },
    [onDone],
  )

  const redeem = useCallback((code: string) => void go((cb) => actions.link({ kind: 'code', value: code }, cb)), [go])

  const onScan = useCallback(
    (code: string) => {
      setScanning(false)
      redeem(code)
    },
    [redeem],
  )

  if (joining) {
    const p = joining >= 2 && status.phase === 'syncing' ? status.progress : undefined
    return (
      <main className="screen sync">
        <h1 className="page-title">{syncText.linkTitle}</h1>
        <Section n={1} title={syncText.linking} />
        <ol className="sync-steps">
          <li className={joining >= 2 ? 'done' : ''}>{syncText.linkedStep}</li>
          <li>
            {syncText.joining}
            {!!p?.received && <b className="num">{syncText.received(p.received)}</b>}
          </li>
        </ol>
        <span className="import-progress-bar big" aria-hidden="true">
          <i style={{ width: joining < 2 ? '10%' : p?.total ? `${30 + (70 * p.sent) / p.total}%` : '60%' }} />
        </span>
      </main>
    )
  }

  if (offered)
    return (
      <main className="screen sync">
        <nav className="subnav caps">
          <button type="button" className="link" onClick={onBack}>
            ← {syncText.title}
          </button>
        </nav>
        <h1 className="page-title">{syncText.linkTitle}</h1>
        <Section n={1} title={syncText.confirmLinkTitle} />
        <p className="lead">{syncText.confirmLink}</p>
        <p className="note num">{syncText.confirmLinkCode(offered)}</p>
        {!!books?.length && <p className="note">{syncText.mergeHint(books.length)}</p>}
        <div className="actions">
          <button
            type="button"
            className="btn btn-solid"
            onClick={() => {
              setOffered(null)
              redeem(offered)
            }}
          >
            {syncText.link}
          </button>
          <button type="button" className="btn" onClick={() => setOffered(null)}>
            {t.cancel}
          </button>
        </div>
      </main>
    )

  const submit = () => {
    const clean = text.trim()
    if (!clean) return setError(syncText.codeEmpty)
    const input = actions.parseLinkInput(clean)
    if (!input) return setError(syncText.codeWrongLength)
    void go((cb) => actions.link(input, cb))
  }

  return (
    <main className="screen sync">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={onBack}>
          ← {syncText.title}
        </button>
      </nav>
      <h1 className="page-title">{syncText.linkTitle}</h1>
      <Section n={1} title={syncText.withOther} />
      <button type="button" className="btn btn-solid wide" onClick={() => setScanning(true)} disabled={!navigator.mediaDevices?.getUserMedia}>
        {syncText.scan}
      </button>
      <p className="note">{syncText.scanHint}</p>
      <Section n={2} title={syncText.withCode} />
      <form
        className="field-row"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={syncText.codePlaceholder}
          aria-label={syncText.codeLabel}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
        />
        <button type="submit" className="btn">
          {syncText.link}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="note">{syncText.codeHint}</p>
      {actions.passkeysSupported() && (
        <>
          <Section n={3} title={syncText.withPasskey} />
          <button type="button" className="btn wide" onClick={() => void go((cb) => actions.linkWithPasskey(cb))}>
            {syncText.enterPasskey}
          </button>
        </>
      )}
      {!!books?.length && <p className="note">{syncText.mergeHint(books.length)}</p>}
      {scanning && <Scanner onCode={onScan} onCancel={() => setScanning(false)} />}
    </main>
  )
}

/* ------------------------------------------------------------- vinculado */

/** El error de la sincronización, en palabras (con qué pasa y cuándo se reintenta). */
function errorLine(error?: string): string {
  switch (error) {
    case 'quota':
      return syncText.quota
    case 'tooLarge':
      return syncText.tooLarge
    case 'blocked':
      return syncText.blocked
    case 'dailyLimit':
      return syncText.dailyLimit(limitResetTime())
    case 'serverFull':
      return syncText.serverFull
    case 'busy':
      return syncText.busy
    case 'tooMany':
      return syncText.tooMany
    default:
      return syncText.failed
  }
}

/**
 * Qué está haciendo la sincronización, en una línea (y la última vez que fue
 * bien, debajo). Nunca dice «Sincronizando…» si no está sincronizando de verdad.
 */
function statusLine(status: SyncStatus, savedLastSync: number | undefined, pending: number, now: number): { text: string; cls: string; detail?: string } {
  const last = status.lastSync ?? savedLastSync
  const detail = last ? syncText.lastTime(syncText.ago(now - last)) : undefined
  switch (status.phase) {
    case 'syncing': {
      const p = status.progress
      const text = p?.total ? syncText.syncingUp(p.sent, p.total) : p?.received ? syncText.syncingDown(p.received) : syncText.syncing
      return { text, cls: 'busy', detail }
    }
    case 'offline':
      return { text: syncText.offline(pending), cls: 'off', detail }
    case 'error':
      return {
        text: errorLine(status.error),
        cls: 'bad',
        detail,
      }
    case 'idle':
      return { text: last ? syncText.synced(syncText.ago(now - last)) : syncText.notYet, cls: '' }
    default:
      // Vinculado, pero el motor aún no ha empezado (la app se acaba de abrir).
      return { text: last ? syncText.synced(syncText.ago(now - last)) : syncText.notYet, cls: '' }
  }
}

function useNow(ms: number): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

type Confirm = { kind: 'device' | 'passkey'; id: string; name: string } | { kind: 'newKey' } | { kind: 'unlink' } | { kind: 'delete' } | null

function Panel({ state, status }: { state: SyncState; status: SyncStatus }) {
  const toast = useToast()
  const pending = usePendingCount(true)
  const now = useNow(10_000)
  const [account, setAccount] = useState<AccountInfo | null>(null)
  const [accountError, setAccountError] = useState('')
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [showKey, setShowKey] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [manual, setManual] = useState(false)
  const keyBox = useRef<HTMLDivElement>(null)

  /** «Sincronizar ahora»: empieza de cero (aunque otra se hubiera quedado colgada) y dice cómo ha ido. */
  const syncByHand = async () => {
    setManual(true)
    try {
      await syncNow({ force: true })
    } finally {
      setManual(false)
    }
    const after = getSyncStatus()
    toast({ message: after.phase === 'idle' ? syncText.syncedToast : statusLine(after, state.lastSync, pending, Date.now()).text })
    void refresh()
  }

  const refresh = useCallback(async () => {
    try {
      setAccount(await actions.loadAccount())
      setAccountError('')
    } catch (e) {
      setAccountError(actions.errorText(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const act = async (fn: () => Promise<unknown>, after?: () => void) => {
    setError('')
    setBusy(true)
    try {
      await fn()
      setConfirm(null)
      after?.()
    } catch (e) {
      setError(actions.errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const line = statusLine(status, state.lastSync, pending, now)
  const date = (ms: number) => new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

  return (
    <main className="screen sync">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'settings' })}>
          ← {settingsText.title}
        </button>
      </nav>
      <h1 className="page-title">{syncText.title}</h1>
      <p className={`sync-status ${line.cls}`}>
        <span role="status" className="visually-hidden">
          {syncText.syncPhase[status.phase] ?? ''}
        </span>
        <span>
          {line.text}
          {line.detail && <small>{line.detail}</small>}
        </span>
        <button type="button" className="btn-small" onClick={() => void syncByHand()} disabled={manual || status.phase === 'syncing'}>
          {manual || status.phase === 'syncing' ? syncText.syncing : syncText.syncNow}
        </button>
      </p>

      <Section n={1} title={syncText.linkOther} />
      <LinkQr onUsed={refresh} />

      <Section n={2} title={syncText.devices} aside={account?.devices.length} />
      {accountError && <p className="note">{accountError}</p>}
      {account?.devices.map((d) => (
        <div key={d.id}>
          <div className="setting-row">
            <span>
              {d.device || '—'}
              <small>{d.current ? syncText.thisDevice : syncText.usedAgo(syncText.ago(now - d.lastSeen))}</small>
            </span>
            {!d.current && (
              <button type="button" className="btn-small" onClick={() => setConfirm({ kind: 'device', id: d.id, name: d.device })}>
                {syncText.unlinkOther}
              </button>
            )}
          </div>
          {confirm?.kind === 'device' && confirm.id === d.id && (
            <div className="confirm">
              <p>{syncText.unlinkOtherAsk(confirm.name)}</p>
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-solid"
                  disabled={busy}
                  onClick={() => act(() => actions.removeDevice(d.id), () => (toast({ message: syncText.unlinkedOther(d.device) }), void refresh()))}
                >
                  {syncText.unlinkOther}
                </button>
                <button type="button" className="btn" onClick={() => setConfirm(null)}>
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}

      <Section n={3} title={syncText.passkeys} aside={account?.passkeys.length} />
      {account && !account.passkeys.length && <p className="note flush">{syncText.noPasskeys}</p>}
      {account?.passkeys.map((p) => (
        <div key={p.id}>
          <div className="setting-row">
            <span>
              {p.device || '—'}
              <small>{syncText.passkeyRow(date(p.createdAt))}</small>
            </span>
            <button type="button" className="btn-small" onClick={() => setConfirm({ kind: 'passkey', id: p.id, name: p.device || '—' })}>
              {syncText.removePasskey}
            </button>
          </div>
          {confirm?.kind === 'passkey' && confirm.id === p.id && (
            <div className="confirm">
              <p>{syncText.removePasskeyAsk(confirm.name)}</p>
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-solid"
                  disabled={busy}
                  onClick={() => act(() => actions.removePasskey(p.id), () => (toast({ message: syncText.passkeyRemoved }), void refresh()))}
                >
                  {syncText.removePasskey}
                </button>
                <button type="button" className="btn" onClick={() => setConfirm(null)}>
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
      {actions.passkeysSupported() ? (
        <div className="actions">
          <button
            type="button"
            className="btn-small"
            disabled={busy}
            onClick={() => act(() => actions.addPasskey(), () => (toast({ message: syncText.passkeyAdded }), void refresh()))}
          >
            + {syncText.addPasskey}
          </button>
        </div>
      ) : (
        <p className="note">{syncText.passkeysUnsupported}</p>
      )}
      <p className="note">{syncText.passkeysHint}</p>

      <Section n={4} title={syncText.key} />
      {state.key ? (
        <>
          <p className="visually-hidden">{showKey ? spell(state.key) : syncText.keyHidden}</p>
          <div className={`key-box${showKey ? '' : ' masked'}`} ref={keyBox} data-testid="sync-key" aria-hidden="true">
            <KeyText value={state.key} masked={!showKey} />
          </div>
          <div className="actions">
            <button type="button" className="btn-small" onClick={() => setShowKey(!showKey)} aria-pressed={showKey}>
              {showKey ? syncText.hide : syncText.show}
            </button>
            <button
              type="button"
              className="btn-small"
              onClick={async () => {
                setShowKey(true)
                if (await copyText(state.key!, keyBox.current)) toast({ message: syncText.copied })
              }}
            >
              {syncText.copy}
            </button>
          </div>
          <p className="note">{syncText.keyHint}</p>
        </>
      ) : (
        <p className="note flush">{syncText.keyUnknown}</p>
      )}
      {confirm?.kind === 'newKey' ? (
        <div className="confirm">
          <p>{syncText.newKeyAsk}</p>
          <div className="actions">
            <button
              type="button"
              className="btn btn-solid"
              disabled={busy}
              onClick={() => act(() => actions.rotateKey(), () => (setShowKey(true), toast({ message: syncText.newKeyDone }), void refresh()))}
            >
              {syncText.newKey}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="link-accent caps" onClick={() => setConfirm({ kind: 'newKey' })}>
          {syncText.newKey}
        </button>
      )}

      <Section n={5} title={syncText.stop} />
      {confirm?.kind === 'unlink' ? (
        <div className="confirm">
          <p>{syncText.unlinkAsk}</p>
          <div className="actions column">
            <button type="button" className="btn btn-solid" disabled={busy} onClick={() => act(() => actions.unlink(false), () => toast({ message: syncText.unlinked }))}>
              {syncText.unlinkKeep}
            </button>
            <button type="button" className="btn danger" disabled={busy} onClick={() => act(() => actions.unlink(true), () => toast({ message: syncText.unlinkedErased }))}>
              {syncText.unlinkErase}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn wide" onClick={() => setConfirm({ kind: 'unlink' })}>
          {syncText.unlinkThis}
        </button>
      )}
      <div className="gap" />
      {confirm?.kind === 'delete' ? (
        <div className="confirm danger-zone">
          <p>
            <strong>{syncText.deleteAsk}</strong>
          </p>
          <div className="actions">
            <button type="button" className="btn btn-solid danger" disabled={busy} onClick={() => act(() => actions.deleteServerData(), () => toast({ message: syncText.deleted }))}>
              {syncText.deleteServer}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn wide danger" onClick={() => setConfirm({ kind: 'delete' })}>
          {syncText.deleteServer}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="link-accent caps" onClick={() => navigate({ name: 'privacy' })}>
        {syncText.privacyLink}
      </button>
      <SyncDetails />
    </main>
  )
}

/** Registro técnico de la sincronización (src/sync/log.ts), plegado al final. */
function SyncDetails() {
  const [lines, setLines] = useState<string[]>([])
  const toast = useToast()
  return (
    <details className="sync-details" onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setLines(getSyncLog().reverse())}>
      <summary className="caps">{syncText.details}</summary>
      <p className="note">{syncText.detailsHint}</p>
      <pre>{lines.length ? lines.join('\n') : syncText.detailsEmpty}</pre>
      <div className="actions">
        <button type="button" className="btn-small" onClick={async () => (await copyText(lines.join('\n'))) && toast({ message: syncText.detailsCopied })}>
          {syncText.copy}
        </button>
        <button type="button" className="btn-small" onClick={() => setLines(getSyncLog().reverse())}>
          ↻
        </button>
      </div>
    </details>
  )
}

/** QR con un código de vinculación de un solo uso (10 minutos). Avisa cuando otro dispositivo lo usa. */
function LinkQr({ onUsed }: { onUsed: () => void }) {
  const [code, setCode] = useState<LinkCode | null>(null)
  const [error, setError] = useState('')
  const [used, setUsed] = useState<string | null>(null)
  const now = useNow(1000)
  /** Cuándo se creó el código, con la hora del servidor: un dispositivo dado de alta desde entonces es el que lo usó. */
  const since = useRef(0)

  const open = async () => {
    setError('')
    setUsed(null)
    try {
      const c = await actions.createLinkCode()
      since.current = c.expiresAt - LINK_CODE_TTL
      // La cuenta atrás va con el reloj de este dispositivo desde que llega el código: si su hora no
      // coincide con la del servidor, restar la `expiresAt` del servidor daría cualquier cosa.
      setCode({ ...c, expiresAt: Date.now() + LINK_CODE_TTL - 5000 })
    } catch (e) {
      setError(actions.errorText(e))
    }
  }

  // Mientras se ve el QR (y no ha caducado), se mira cada pocos segundos si entró un dispositivo nuevo.
  // Con la pestaña oculta o el código caducado, no: cada consulta cuenta en los límites diarios de D1.
  useEffect(() => {
    if (!code || used) return
    const id = setInterval(async () => {
      if (Date.now() >= code.expiresAt) return clearInterval(id)
      if (document.visibilityState === 'hidden') return
      try {
        const devices = await actions.loadDevices()
        const fresh = devices.filter((d) => !d.current && d.createdAt >= since.current).sort((a, b) => b.createdAt - a.createdAt)[0]
        if (fresh) {
          setUsed(fresh.device || '—')
          setCode(null)
          onUsed()
        }
      } catch {
        // Sin conexión: se vuelve a mirar.
      }
    }, 4000)
    return () => clearInterval(id)
  }, [code, used, onUsed])

  if (used)
    return (
      <>
        <p className="qr-done">✓ {used} vinculado.</p>
        <button type="button" className="link-accent caps" onClick={() => void open()}>
          {syncText.newCode}
        </button>
      </>
    )

  if (!code)
    return (
      <>
        <button type="button" className="btn btn-solid wide" onClick={() => void open()}>
          {syncText.showQr}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="note">{syncText.showQrHint}</p>
      </>
    )

  const left = Math.max(0, Math.ceil((code.expiresAt - now) / 1000))
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  if (!left)
    return (
      <>
        <p className="note flush">{syncText.expired}</p>
        <button type="button" className="link-accent caps" onClick={() => void open()}>
          {syncText.newCode}
        </button>
      </>
    )
  return (
    <div className="qr-panel">
      <QrCode text={`${location.origin}/vincular#${code.code}`} label={syncText.qrAlt} />
      <div>
        <p className="caps muted">{syncText.orTypeCode}</p>
        <p className="qr-code" data-testid="link-code">
          {code.code}
        </p>
        <p className="note num">{syncText.expiresIn(mmss)}</p>
        <button type="button" className="link-accent caps" onClick={() => setCode(null)}>
          {t.close}
        </button>
      </div>
    </div>
  )
}
