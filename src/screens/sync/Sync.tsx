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
          toast({ message: t.sync.linkedToast })
        }}
      />
    )
  if (state.linked) return <Panel state={state} status={status} />
  return <Intro state={state} onActivate={() => setView('activating')} onLink={() => setView('link')} />
}

/* ---------------------------------------------------------- sin vincular */

function Intro({ state, onActivate, onLink }: { state: SyncState; onActivate: () => void; onLink: () => void }) {
  const books = useBooks()
  return (
    <main className="screen sync">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'settings' })}>
          ← {t.settings.title}
        </button>
      </nav>
      <h1 className="page-title">{t.sync.title}</h1>
      <p className="lead">{t.sync.lead}</p>
      {state.lost && (
        <div className="banner" role="status">
          <b>{t.sync.lostTitle}</b>
          {t.sync.lostText}
        </div>
      )}
      <Section n={1} title={t.sync.start} />
      <button type="button" className="btn btn-solid wide" onClick={onActivate}>
        {t.sync.activate}
      </button>
      <p className="note">{t.sync.activateHint(books?.length ?? 0)}</p>
      <Section n={2} title={t.sync.haveOther} />
      <button type="button" className="btn wide" onClick={onLink}>
        {t.sync.linkThis}
      </button>
      <p className="note">{t.sync.linkThisHint}</p>
      {isIOS() && !standalone() && <p className="note">{t.sync.iosHint}</p>}
      <button type="button" className="link-accent caps" onClick={() => navigate({ name: 'privacy' })}>
        {t.sync.whatIsStored}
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
      <h1 className="page-title">{t.sync.title}</h1>
      <Section n={1} title={t.sync.activating} />
      <ol className="sync-steps">
        <li className={step >= 1 ? 'done' : ''}>{t.sync.robot}</li>
        <li className={step >= 3 ? 'done' : ''}>
          {t.sync.uploading}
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
              {t.sync.activate}
            </button>
            <button type="button" className="btn" onClick={onCancel}>
              {t.cancel}
            </button>
          </div>
        </>
      ) : (
        <p className="note">{t.sync.keepUsing}</p>
      )}
    </main>
  )
}

function KeyView({ value, onSaved }: { value: string; onSaved: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const toast = useToast()
  return (
    <main className="screen sync">
      <h1 className="page-title">{t.sync.keyTitle}</h1>
      <p className="lead">{t.sync.keyLead}</p>
      <Section n={1} title={t.sync.keepIt} />
      <p className="visually-hidden">{spell(value)}</p>
      <div className="key-box" ref={box} data-testid="sync-key" aria-hidden="true">
        <KeyText value={value} />
      </div>
      <div className="actions">
        <button type="button" className="btn-small" onClick={async () => (await copyText(value, box.current)) && toast({ message: t.sync.copied })}>
          {t.sync.copy}
        </button>
        <button type="button" className="btn-small" onClick={() => download(t.sync.keyFileName, t.sync.keyFileText(value))}>
          {t.sync.saveFile}
        </button>
      </div>
      <p className="note">{t.sync.keyWarning}</p>
      <div className="actions">
        <button type="button" className="btn btn-solid wide" onClick={onSaved}>
          {t.sync.saved}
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
      <h1 className="page-title">{t.sync.fasterTitle}</h1>
      <p className="lead">{t.sync.fasterLead}</p>
      <Section n={1} title={t.sync.passkey} />
      <div className="actions">
        <button
          type="button"
          className="btn btn-solid"
          onClick={async () => {
            try {
              await actions.addPasskey()
              toast({ message: t.sync.passkeyAdded })
              onDone()
            } catch (e) {
              setError(actions.errorText(e))
            }
          }}
        >
          {t.sync.addPasskey}
        </button>
        <button type="button" className="btn" onClick={onDone}>
          {t.sync.notNow}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="note">{t.sync.passkeyHint}</p>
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
        <h1 className="page-title">{t.sync.linkTitle}</h1>
        <Section n={1} title={t.sync.linking} />
        <ol className="sync-steps">
          <li className={joining >= 2 ? 'done' : ''}>{t.sync.linkedStep}</li>
          <li>
            {t.sync.joining}
            {!!p?.received && <b className="num">{t.sync.received(p.received)}</b>}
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
            ← {t.sync.title}
          </button>
        </nav>
        <h1 className="page-title">{t.sync.linkTitle}</h1>
        <Section n={1} title={t.sync.confirmLinkTitle} />
        <p className="lead">{t.sync.confirmLink}</p>
        <p className="note num">{t.sync.confirmLinkCode(offered)}</p>
        {!!books?.length && <p className="note">{t.sync.mergeHint(books.length)}</p>}
        <div className="actions">
          <button
            type="button"
            className="btn btn-solid"
            onClick={() => {
              setOffered(null)
              redeem(offered)
            }}
          >
            {t.sync.link}
          </button>
          <button type="button" className="btn" onClick={() => setOffered(null)}>
            {t.cancel}
          </button>
        </div>
      </main>
    )

  const submit = () => {
    const clean = text.trim()
    if (!clean) return setError(t.sync.codeEmpty)
    const input = actions.parseLinkInput(clean)
    if (!input) return setError(t.sync.codeWrongLength)
    void go((cb) => actions.link(input, cb))
  }

  return (
    <main className="screen sync">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={onBack}>
          ← {t.sync.title}
        </button>
      </nav>
      <h1 className="page-title">{t.sync.linkTitle}</h1>
      <Section n={1} title={t.sync.withOther} />
      <button type="button" className="btn btn-solid wide" onClick={() => setScanning(true)} disabled={!navigator.mediaDevices?.getUserMedia}>
        {t.sync.scan}
      </button>
      <p className="note">{t.sync.scanHint}</p>
      <Section n={2} title={t.sync.withCode} />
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
          placeholder={t.sync.codePlaceholder}
          aria-label={t.sync.codeLabel}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
        />
        <button type="submit" className="btn">
          {t.sync.link}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="note">{t.sync.codeHint}</p>
      {actions.passkeysSupported() && (
        <>
          <Section n={3} title={t.sync.withPasskey} />
          <button type="button" className="btn wide" onClick={() => void go((cb) => actions.linkWithPasskey(cb))}>
            {t.sync.enterPasskey}
          </button>
        </>
      )}
      {!!books?.length && <p className="note">{t.sync.mergeHint(books.length)}</p>}
      {scanning && <Scanner onCode={onScan} onCancel={() => setScanning(false)} />}
    </main>
  )
}

/* ------------------------------------------------------------- vinculado */

/** El error de la sincronización, en palabras (con qué pasa y cuándo se reintenta). */
function errorLine(error?: string): string {
  switch (error) {
    case 'quota':
      return t.sync.quota
    case 'tooLarge':
      return t.sync.tooLarge
    case 'blocked':
      return t.sync.blocked
    case 'dailyLimit':
      return t.sync.dailyLimit(limitResetTime())
    case 'serverFull':
      return t.sync.serverFull
    case 'busy':
      return t.sync.busy
    case 'tooMany':
      return t.sync.tooMany
    default:
      return t.sync.failed
  }
}

/**
 * Qué está haciendo la sincronización, en una línea (y la última vez que fue
 * bien, debajo). Nunca dice «Sincronizando…» si no está sincronizando de verdad.
 */
function statusLine(status: SyncStatus, savedLastSync: number | undefined, pending: number, now: number): { text: string; cls: string; detail?: string } {
  const last = status.lastSync ?? savedLastSync
  const detail = last ? t.sync.lastTime(t.sync.ago(now - last)) : undefined
  switch (status.phase) {
    case 'syncing': {
      const p = status.progress
      const text = p?.total ? t.sync.syncingUp(p.sent, p.total) : p?.received ? t.sync.syncingDown(p.received) : t.sync.syncing
      return { text, cls: 'busy', detail }
    }
    case 'offline':
      return { text: t.sync.offline(pending), cls: 'off', detail }
    case 'error':
      return {
        text: errorLine(status.error),
        cls: 'bad',
        detail,
      }
    case 'idle':
      return { text: last ? t.sync.synced(t.sync.ago(now - last)) : t.sync.notYet, cls: '' }
    default:
      // Vinculado, pero el motor aún no ha empezado (la app se acaba de abrir).
      return { text: last ? t.sync.synced(t.sync.ago(now - last)) : t.sync.notYet, cls: '' }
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
    toast({ message: after.phase === 'idle' ? t.sync.syncedToast : statusLine(after, state.lastSync, pending, Date.now()).text })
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
          ← {t.settings.title}
        </button>
      </nav>
      <h1 className="page-title">{t.sync.title}</h1>
      <p className={`sync-status ${line.cls}`}>
        <span role="status" className="visually-hidden">
          {t.sync.syncPhase[status.phase] ?? ''}
        </span>
        <span>
          {line.text}
          {line.detail && <small>{line.detail}</small>}
        </span>
        <button type="button" className="btn-small" onClick={() => void syncByHand()} disabled={manual || status.phase === 'syncing'}>
          {manual || status.phase === 'syncing' ? t.sync.syncing : t.sync.syncNow}
        </button>
      </p>

      <Section n={1} title={t.sync.linkOther} />
      <LinkQr onUsed={refresh} />

      <Section n={2} title={t.sync.devices} aside={account?.devices.length} />
      {accountError && <p className="note">{accountError}</p>}
      {account?.devices.map((d) => (
        <div key={d.id}>
          <div className="setting-row">
            <span>
              {d.device || '—'}
              <small>{d.current ? t.sync.thisDevice : t.sync.usedAgo(t.sync.ago(now - d.lastSeen))}</small>
            </span>
            {!d.current && (
              <button type="button" className="btn-small" onClick={() => setConfirm({ kind: 'device', id: d.id, name: d.device })}>
                {t.sync.unlinkOther}
              </button>
            )}
          </div>
          {confirm?.kind === 'device' && confirm.id === d.id && (
            <div className="confirm">
              <p>{t.sync.unlinkOtherAsk(confirm.name)}</p>
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-solid"
                  disabled={busy}
                  onClick={() => act(() => actions.removeDevice(d.id), () => (toast({ message: t.sync.unlinkedOther(d.device) }), void refresh()))}
                >
                  {t.sync.unlinkOther}
                </button>
                <button type="button" className="btn" onClick={() => setConfirm(null)}>
                  {t.cancel}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}

      <Section n={3} title={t.sync.passkeys} aside={account?.passkeys.length} />
      {account && !account.passkeys.length && <p className="note flush">{t.sync.noPasskeys}</p>}
      {account?.passkeys.map((p) => (
        <div key={p.id}>
          <div className="setting-row">
            <span>
              {p.device || '—'}
              <small>{t.sync.passkeyRow(date(p.createdAt))}</small>
            </span>
            <button type="button" className="btn-small" onClick={() => setConfirm({ kind: 'passkey', id: p.id, name: p.device || '—' })}>
              {t.sync.removePasskey}
            </button>
          </div>
          {confirm?.kind === 'passkey' && confirm.id === p.id && (
            <div className="confirm">
              <p>{t.sync.removePasskeyAsk(confirm.name)}</p>
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-solid"
                  disabled={busy}
                  onClick={() => act(() => actions.removePasskey(p.id), () => (toast({ message: t.sync.passkeyRemoved }), void refresh()))}
                >
                  {t.sync.removePasskey}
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
            onClick={() => act(() => actions.addPasskey(), () => (toast({ message: t.sync.passkeyAdded }), void refresh()))}
          >
            + {t.sync.addPasskey}
          </button>
        </div>
      ) : (
        <p className="note">{t.sync.passkeysUnsupported}</p>
      )}
      <p className="note">{t.sync.passkeysHint}</p>

      <Section n={4} title={t.sync.key} />
      {state.key ? (
        <>
          <p className="visually-hidden">{showKey ? spell(state.key) : t.sync.keyHidden}</p>
          <div className={`key-box${showKey ? '' : ' masked'}`} ref={keyBox} data-testid="sync-key" aria-hidden="true">
            <KeyText value={state.key} masked={!showKey} />
          </div>
          <div className="actions">
            <button type="button" className="btn-small" onClick={() => setShowKey(!showKey)} aria-pressed={showKey}>
              {showKey ? t.sync.hide : t.sync.show}
            </button>
            <button
              type="button"
              className="btn-small"
              onClick={async () => {
                setShowKey(true)
                if (await copyText(state.key!, keyBox.current)) toast({ message: t.sync.copied })
              }}
            >
              {t.sync.copy}
            </button>
          </div>
          <p className="note">{t.sync.keyHint}</p>
        </>
      ) : (
        <p className="note flush">{t.sync.keyUnknown}</p>
      )}
      {confirm?.kind === 'newKey' ? (
        <div className="confirm">
          <p>{t.sync.newKeyAsk}</p>
          <div className="actions">
            <button
              type="button"
              className="btn btn-solid"
              disabled={busy}
              onClick={() => act(() => actions.rotateKey(), () => (setShowKey(true), toast({ message: t.sync.newKeyDone }), void refresh()))}
            >
              {t.sync.newKey}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="link-accent caps" onClick={() => setConfirm({ kind: 'newKey' })}>
          {t.sync.newKey}
        </button>
      )}

      <Section n={5} title={t.sync.stop} />
      {confirm?.kind === 'unlink' ? (
        <div className="confirm">
          <p>{t.sync.unlinkAsk}</p>
          <div className="actions column">
            <button type="button" className="btn btn-solid" disabled={busy} onClick={() => act(() => actions.unlink(false), () => toast({ message: t.sync.unlinked }))}>
              {t.sync.unlinkKeep}
            </button>
            <button type="button" className="btn danger" disabled={busy} onClick={() => act(() => actions.unlink(true), () => toast({ message: t.sync.unlinkedErased }))}>
              {t.sync.unlinkErase}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn wide" onClick={() => setConfirm({ kind: 'unlink' })}>
          {t.sync.unlinkThis}
        </button>
      )}
      <div className="gap" />
      {confirm?.kind === 'delete' ? (
        <div className="confirm danger-zone">
          <p>
            <strong>{t.sync.deleteAsk}</strong>
          </p>
          <div className="actions">
            <button type="button" className="btn btn-solid danger" disabled={busy} onClick={() => act(() => actions.deleteServerData(), () => toast({ message: t.sync.deleted }))}>
              {t.sync.deleteServer}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn wide danger" onClick={() => setConfirm({ kind: 'delete' })}>
          {t.sync.deleteServer}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="link-accent caps" onClick={() => navigate({ name: 'privacy' })}>
        {t.sync.privacyLink}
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
      <summary className="caps">{t.sync.details}</summary>
      <p className="note">{t.sync.detailsHint}</p>
      <pre>{lines.length ? lines.join('\n') : t.sync.detailsEmpty}</pre>
      <div className="actions">
        <button type="button" className="btn-small" onClick={async () => (await copyText(lines.join('\n'))) && toast({ message: t.sync.detailsCopied })}>
          {t.sync.copy}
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
        const info = await actions.loadAccount()
        const fresh = info.devices.filter((d) => !d.current && d.createdAt >= since.current).sort((a, b) => b.createdAt - a.createdAt)[0]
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
          {t.sync.newCode}
        </button>
      </>
    )

  if (!code)
    return (
      <>
        <button type="button" className="btn btn-solid wide" onClick={() => void open()}>
          {t.sync.showQr}
        </button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="note">{t.sync.showQrHint}</p>
      </>
    )

  const left = Math.max(0, Math.ceil((code.expiresAt - now) / 1000))
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  if (!left)
    return (
      <>
        <p className="note flush">{t.sync.expired}</p>
        <button type="button" className="link-accent caps" onClick={() => void open()}>
          {t.sync.newCode}
        </button>
      </>
    )
  return (
    <div className="qr-panel">
      <QrCode text={`${location.origin}/vincular#${code.code}`} label={t.sync.qrAlt} />
      <div>
        <p className="caps muted">{t.sync.orTypeCode}</p>
        <p className="qr-code" data-testid="link-code">
          {code.code}
        </p>
        <p className="note num">{t.sync.expiresIn(mmss)}</p>
        <button type="button" className="link-accent caps" onClick={() => setCode(null)}>
          {t.close}
        </button>
      </div>
    </div>
  )
}
