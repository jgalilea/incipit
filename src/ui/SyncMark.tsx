import { navigate } from '../router'
import { useSyncState, useSyncStatus } from '../sync/useSync'
import { t } from '../strings'

/**
 * Marca discreta de la sincronización bajo la fecha de la Biblioteca (decidido
 * con el usuario: «siempre, discreto»). Solo si está activada o se acaba de
 * perder; lleva a Ajustes → Sincronizar dispositivos.
 */
export function SyncMark() {
  const state = useSyncState()
  const status = useSyncStatus()
  if (!state || (!state.linked && !state.lost)) return null
  const m = t.sync.mark
  const [text, cls] = !state.linked
    ? [m.lost, 'bad']
    : status.phase === 'syncing'
      ? [m.syncing, 'busy']
      : status.phase === 'offline'
        ? [m.offline, 'off']
        : status.phase === 'error'
          ? [status.error === 'tooLarge' && status.skipped ? t.sync.markSkipped(status.skipped) : m.error, 'bad']
          : [m.synced, '']
  return (
    <button type="button" className={`sync-mark ${cls}`} onClick={() => navigate({ name: 'sync' })}>
      {text}
    </button>
  )
}
