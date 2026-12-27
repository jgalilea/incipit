import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { BackupError, backupToCsv, buildBackup, download, downloadBackup, importBackup } from '../../backup/backup'
import { lastExport } from '../../backup/reminder'
import { useSettings } from '../../db/hooks'
import { saveSettings } from '../../db/settings'
import { db } from '../../db/db'
import { COUNTRY_JOB, countRechoosable, loadCountryJob, resumeCountryJob, startCountryJob, type CountryJob } from '../../import/recountry'
import { startMatchQueue } from '../../import/queue'
import { useImportStats } from '../../import/stats'
import { ACCENTS, systemIsDark } from '../../lib/appearance'
import { COUNTRIES, countryName, type CountryId } from '../../lib/countries'
import { today } from '../../lib/dates'
import type { Theme } from '../../lib/model'
import { back, navigate } from '../../router'
import { t } from '../../strings'
import { backupText, settingsText } from '../../settingsStrings'
import { syncText } from '../../syncStrings'
import { Icon } from '../../ui/Icon'
import { Section } from '../../ui/Section'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import { useSyncState, useSyncStatus } from '../../sync/useSync'
import type { SyncState, SyncStatus } from '../../sync/state'

/** Estado corto de la sincronización para la fila de Ajustes. */
function syncRow(state: SyncState | undefined, status: SyncStatus): string {
  const s = syncText.settingsRow
  if (!state) return ''
  if (!state.linked) return state.lost ? s.lost : s.off
  if (status.phase === 'syncing') return s.syncing
  if (status.phase === 'offline') return s.offline
  if (status.phase === 'error')
    return status.error === 'dailyLimit' ? s.dailyLimit : status.error === 'serverFull' ? s.serverFull : status.error === 'quota' ? s.quota : s.error
  const last = status.lastSync ?? state.lastSync
  return last ? s.on(syncText.ago(Date.now() - last)) : s.onNoDate
}

const VERSION = '2.0'

export function Settings() {
  const settings = useSettings()
  const stats = useImportStats()
  const toast = useToast()
  const syncState = useSyncState()
  const syncStatus = useSyncStatus()
  // «¿Cambiar también los libros que ya tienes?», y lo que queda por cambiar.
  const [ask, setAsk] = useState(false)
  const job = useLiveQuery(async () => (await db.meta.get(COUNTRY_JOB))?.value as CountryJob | undefined, [])
  const changeCountry = async (country: CountryId) => {
    await saveSettings({ country })
    // Con un cambio a medias no se pregunta: sigue con el país nuevo, para que no quede una mezcla.
    if (await loadCountryJob()) return void resumeCountryJob()
    setAsk((await countRechoosable()) > 0)
  }
  const [confirmWipe, setConfirmWipe] = useState(false)
  const [wiping, setWiping] = useState(false)
  const [wipeError, setWipeError] = useState('')

  const wipe = async () => {
    setWiping(true)
    setWipeError('')
    try {
      const { wipeDeviceData } = await import('../../db/wipe')
      await wipeDeviceData()
      // La app vuelve a empezar de cero (también lo que tiene en memoria).
      location.replace('/')
    } catch (e) {
      const { errorText, SyncApiError } = await import('../../sync/actions')
      setWipeError(e instanceof SyncApiError && e.code === 'network' ? settingsText.wipeNeedsNetwork : errorText(e))
      setWiping(false)
    }
  }
  const [dark, setDark] = useState(systemIsDark())
  const isDark = settings.theme === 'dark' || (settings.theme === 'auto' && dark)

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => setDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  // Cuándo fue la última copia: `null` si nunca; `undefined` mientras se lee.
  const copiedAt = useLiveQuery(async () => (await lastExport()) ?? null, [])

  const exportAs = async (kind: 'json' | 'csv') => {
    try {
      // El CSV no cuenta como copia: no se puede volver a importar.
      if (kind === 'json') await downloadBackup()
      else download(`incipit-${today()}.csv`, backupToCsv(await buildBackup()), 'text/csv;charset=utf-8')
    } catch {
      toast({ message: backupText.failed })
    }
  }

  const importFile = async (file: File) => {
    try {
      const r = await importBackup(await file.text(), today())
      const parts = [`${r.added} libros nuevos`]
      if (r.updated) parts.push(`${r.updated} actualizados`)
      if (r.skipped) parts.push(`${r.skipped} ya estaban`)
      if (r.invalid) parts.push(`${r.invalid} ${r.invalid === 1 ? 'registro dañado descartado' : 'registros dañados descartados'}`)
      toast({ message: `Copia importada: ${parts.join(', ')}.` })
      if (r.toMatch) void startMatchQueue()
    } catch (e) {
      toast({ message: e instanceof BackupError ? e.message : 'No se ha podido leer la copia.' })
    }
  }

  const toReview = (stats?.review ?? 0) + (stats?.notFound ?? 0)

  return (
    <main className="screen settings">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'library' })}>
          ← {t.tabs.library}
        </button>
      </nav>
      <h1 className="page-title">{settingsText.title}</h1>

      <Section n={1} title={settingsText.appearance} />
      <p className="label" id="accent-label">
        {settingsText.accent}
      </p>
      <div className="accents" role="radiogroup" aria-labelledby="accent-label">
        {ACCENTS.map((a) => {
          const c = isDark ? a.dark : a.light
          const checked = a.id === settings.accent
          return (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={checked}
              style={{ '--c': c.fill, '--s': c.on } as React.CSSProperties}
              onClick={() => saveSettings({ accent: a.id })}
            >
              <i aria-hidden="true">{checked ? '✓' : ''}</i>
              <span>{(isDark && a.darkName) || a.name}</span>
            </button>
          )
        })}
      </div>
      <div className="setting-row">
        <span>{settingsText.theme}</span>
        <Segmented<Theme>
          label={settingsText.theme}
          value={settings.theme}
          onChange={(theme) => saveSettings({ theme })}
          options={(['auto', 'light', 'dark'] as const).map((v) => ({ value: v, label: settingsText.themes[v] }))}
        />
      </div>
      {settings.theme === 'auto' && <p className="note">{settingsText.followsSystem(dark)}</p>}

      <Section n={2} title={settingsText.reading} />
      <div className="setting-row">
        <span>{settingsText.defaultUnit}</span>
        <Segmented
          label={settingsText.defaultUnit}
          value={settings.defaultUnit}
          onChange={(defaultUnit) => saveSettings({ defaultUnit })}
          options={[
            { value: 'percent', label: '%' },
            { value: 'pages', label: 'Pág.' },
          ]}
        />
      </div>
      <p className="note">{settingsText.unitHint}</p>
      <label className="setting-row">
        <span>{settingsText.country}</span>
        <select className="setting-select" value={settings.country} onChange={(e) => void changeCountry(e.target.value as CountryId)}>
          {COUNTRIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <p className="note">{settingsText.countryHint(countryName(settings.country))}</p>
      {ask && (
        <div className="confirm" role="group" aria-label={settingsText.applyTitle}>
          <p>
            <strong>{settingsText.applyTitle}</strong>
          </p>
          <p className="note">{settingsText.applyHint}</p>
          <div className="actions">
            <button type="button" className="btn btn-solid" onClick={() => setAsk(false)}>
              {settingsText.applyNew}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAsk(false)
                void startCountryJob()
              }}
            >
              {settingsText.applyAll}
            </button>
          </div>
        </div>
      )}
      {!!job?.pending.length && (
        <p className="note" role="status">
          {settingsText.applying(job.pending.length)}
        </p>
      )}

      <Section n={3} title={settingsText.data} />
      <button type="button" className="setting-row link-row" onClick={() => navigate({ name: 'sync' })}>
        <span>{settingsText.sync}</span>
        <b>{syncRow(syncState, syncStatus)}</b>
        <Icon name="chevron" size={14} />
      </button>
      <button type="button" className="setting-row link-row" onClick={() => navigate({ name: 'import' })}>
        <span>{settingsText.importGoodreads}</span>
        <b>{stats?.pending ? `${stats.total - stats.pending} / ${stats.total}` : ''}</b>
        <Icon name="chevron" size={14} />
      </button>
      {toReview > 0 && (
        <button type="button" className="setting-row link-row" onClick={() => navigate({ name: 'review' })}>
          <span>{settingsText.review}</span>
          <b className="num">{toReview}</b>
          <Icon name="chevron" size={14} />
        </button>
      )}
      <label className="setting-row link-row file-row">
        <span>{settingsText.importBackup}</span>
        <b>{settingsText.importBackupHint}</b>
        <Icon name="chevron" size={14} />
        <input type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
      </label>
      <button type="button" className="setting-row link-row" onClick={() => exportAs('json')}>
        <span>{settingsText.exportBackup}</span>
        <b>JSON</b>
        <Icon name="chevron" size={14} />
      </button>
      {copiedAt !== undefined && <p className="note">{backupText.settings(copiedAt ?? undefined, Date.now())}</p>}
      <button type="button" className="setting-row link-row" onClick={() => exportAs('csv')}>
        <span>{settingsText.exportCsv}</span>
        <b>CSV</b>
        <Icon name="chevron" size={14} />
      </button>
      {confirmWipe ? (
        <div className="confirm danger-zone">
          <p>
            <strong>{settingsText.wipeAsk}</strong>
          </p>
          {syncState?.linked && <p className="note">{settingsText.wipeSynced}</p>}
          <button type="button" className="link-accent caps" onClick={() => exportAs('json')}>
            {settingsText.wipeExportFirst}
          </button>
          <div className="actions">
            <button type="button" className="btn btn-solid danger" disabled={wiping} onClick={() => void wipe()}>
              {settingsText.wipe}
            </button>
            <button type="button" className="btn" disabled={wiping} onClick={() => (setConfirmWipe(false), setWipeError(''))}>
              {t.cancel}
            </button>
          </div>
          {wipeError && (
            <p className="error" role="alert">
              {wipeError}
            </p>
          )}
        </div>
      ) : (
        <button type="button" className="setting-row link-row danger-row" onClick={() => setConfirmWipe(true)}>
          <span>{settingsText.wipe}</span>
          <b />
          <Icon name="chevron" size={14} />
        </button>
      )}
      <p className="note">{syncState?.linked ? settingsText.privacySynced : settingsText.privacy}</p>

      <Section n={4} title={settingsText.about} />
      <button type="button" className="setting-row link-row" onClick={() => navigate({ name: 'privacy' })}>
        <span>{settingsText.privacyRow}</span>
        <b />
        <Icon name="chevron" size={14} />
      </button>
      <a className="setting-row link-row" href="https://github.com/jgalilea/incipit/issues" target="_blank" rel="noopener noreferrer">
        <span>{settingsText.feedback}</span>
        <b>GitHub</b>
        <Icon name="chevron" size={14} />
      </a>
      <p className="note">{settingsText.version(VERSION)}</p>
    </main>
  )
}
