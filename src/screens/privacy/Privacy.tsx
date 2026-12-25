import { back } from '../../router'
import { settingsText } from '../../settingsStrings'
import { privacyText } from '../../syncStrings'
import { Section } from '../../ui/Section'

/** Política de privacidad (fase 3): breve, en claro y fiel a lo que hace el código. */
export function Privacy() {
  return (
    <main className="screen privacy">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'settings' })}>
          ← {settingsText.title}
        </button>
      </nav>
      <h1 className="page-title">{privacyText.title}</h1>
      <p className="lead">{privacyText.lead}</p>

      <Section n={1} title="Sin sincronizar" />
      <p>
        Todo se queda en este dispositivo. Para buscar libros y completar sus datos, la app pregunta a Open Library, Wikidata, Wikipedia y la
        Biblioteca Nacional de España solo por lo que buscas (título, autor o ISBN). Si Wikidata no responde desde tu navegador,
        esas consultas pasan por el servidor de Incipit, que no las guarda. Las portadas vienen de Open Library.
      </p>

      <p>
        <strong>La cámara</strong> lee el código QR de vincular y el código de barras de los libros en el propio dispositivo: ninguna
        imagen se envía ni se guarda.
      </p>
      <p>
        <strong>Traducir una sinopsis:</strong> si el navegador sabe, se traduce en el dispositivo. Si no, al servidor de Incipit solo
        va el identificador de la obra en Open Library; el servidor pide allí la sinopsis (que es pública) y la traduce la inteligencia
        artificial de Cloudflare. No se guarda quién la pidió.
      </p>

      <Section n={2} title="Con la sincronización activada" />
      <p>
        <strong>Se guarda en el servidor de Incipit:</strong>
      </p>
      <ul>
        <li>tus libros, lecturas, notas y ajustes;</li>
        <li>el hash de tu clave (nunca la clave);</li>
        <li>la parte pública de tus passkeys;</li>
        <li>por cada dispositivo vinculado, su nombre («iPhone · Safari») y cuándo se usó por última vez.</li>
      </ul>
      <p>
        <strong>No se guarda:</strong> email, nombre, teléfono ni tu dirección IP. Cloudflare la ve para frenar abusos (y, al activar la
        sincronización, Cloudflare Turnstile comprueba que no eres un robot), pero Incipit no la guarda.
      </p>
      <p>
        Las cookies son dos y solo sirven para mantener vinculado este dispositivo. No hay analítica, publicidad ni cookies de terceros.
      </p>

      <Section n={3} title="Dónde" />
      <p>
        En Cloudflare, en una base de datos D1 restringida a la Unión Europea: los datos no salen de la UE. Cloudflare hace
        copias de seguridad automáticas que se borran solas a los 7 días.
      </p>

      <Section n={4} title="Tus datos son tuyos" />
      <p>
        Puedes exportarlo todo cuando quieras (Ajustes → Exportar copia). <strong>Borrar tus datos del servidor</strong> (Ajustes →
        Sincronizar dispositivos) los borra al momento; de las copias automáticas desaparecen en 7 días.
      </p>

      <Section n={5} title="Contacto" />
      <p>
        En{' '}
        <a href="https://github.com/jgalilea/incipit/issues" target="_blank" rel="noopener noreferrer">
          GitHub
        </a>{' '}
        (Ajustes → Sugerencias y errores).
      </p>
      <p className="note">{privacyText.updated}</p>
    </main>
  )
}
