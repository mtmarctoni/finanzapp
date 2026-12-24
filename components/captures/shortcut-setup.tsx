'use client';

import { Check, Copy, Smartphone } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import {
  SettingsGroup,
  SettingsIcon,
  SettingsRow,
} from '@/components/settings/settings-group';

const CAPTURE_PATH = '/api/v1/captures';

/** The deployment's own origin, known only in the browser. */
const subscribeNoop = () => () => {};
function useOrigin() {
  return useSyncExternalStore(
    subscribeNoop,
    () => window.location.origin,
    () => '',
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-3 text-[12px] font-bold text-foreground"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}

const Strong = ({ children }: { children: React.ReactNode }) => (
  <span className="font-semibold text-foreground">{children}</span>
);

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-foreground [overflow-wrap:anywhere]">
    {children}
  </code>
);

/**
 * How to build the Apple Shortcut that sends a bank screenshot to FinanzApp
 * from the share sheet. Shown on /user next to the API keys it needs.
 */
export function ShortcutSetup() {
  const origin = useOrigin();
  const endpoint = `${origin}${CAPTURE_PATH}`;
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(endpoint);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked: the address stays visible to copy by hand.
    }
  };

  return (
    <div id="capturas" className="scroll-mt-6">
      <SettingsGroup
        title="Capturas desde el iPhone"
        footer="La imagen no se guarda: solo se lee y se descarta. Cada captura espera en Registros > Capturas hasta que la confirmes."
      >
        <SettingsRow
          icon={
            <SettingsIcon>
              <Smartphone />
            </SettingsIcon>
          }
          trailing={
            <button
              type="button"
              onClick={copy}
              disabled={!origin}
              aria-label="Copiar dirección del atajo"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-surface-2 hover:text-foreground disabled:opacity-40"
            >
              {copied ? (
                <Check className="h-4 w-4 text-positive" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </button>
          }
        >
          {/* Not `detail`: that truncates, and the owner must see the whole
              address to type it into the Shortcut. */}
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium">Dirección del atajo</div>
            <div className="break-all font-mono text-[12px] text-subtle">
              {origin ? endpoint : CAPTURE_PATH}
            </div>
          </div>
        </SettingsRow>
        <div className="px-4 py-4 text-[13px] leading-relaxed text-subtle">
          <p>
            Después de pagar, haz una captura del movimiento en la app de tu
            banco, compártela con el atajo y FinanzApp lo guarda como tú lo
            harías. Te avisa con una notificación. Después solo tienes que
            confirmarlo en Registros &gt; Capturas.
          </p>
          <p className="mt-2">
            Necesitas una clave API (más arriba). Crea el atajo una vez en la
            app Atajos:
          </p>
          <ol className="mt-4 space-y-3">
            <Step n={1}>
              Toca <Strong>+</Strong> para crear un atajo y llámalo{' '}
              <Strong>Guardar en FinanzApp</Strong>.
            </Step>
            <Step n={2}>
              Abre los detalles del atajo (icono <Strong>i</Strong>), activa{' '}
              <Strong>Mostrar en hoja de compartir</Strong> y en{' '}
              <Strong>Recibir</Strong> deja solo <Strong>Imágenes</Strong>.
            </Step>
            <Step n={3}>
              Añade <Strong>Convertir imagen</Strong> a <Strong>JPEG</Strong>{' '}
              con calidad media. Así la imagen queda por debajo de 4 MB.
            </Step>
            <Step n={4}>
              Añade <Strong>Obtener contenido de URL</Strong> con la dirección
              de arriba. Toca <Strong>Mostrar más</Strong>: método{' '}
              <Strong>POST</Strong>, cuerpo <Strong>Formulario</Strong>, un
              campo de tipo <Strong>Archivo</Strong> llamado <Code>image</Code>{' '}
              con la imagen convertida, y una cabecera <Code>X-API-Key</Code>{' '}
              con tu clave API.
            </Step>
            <Step n={5}>
              Añade <Strong>Obtener valor del diccionario</Strong> para la clave{' '}
              <Code>message</Code> del contenido de la URL.
            </Step>
            <Step n={6}>
              Añade <Strong>Si</Strong> con la condición: el valor del
              diccionario <Strong>no tiene ningún valor</Strong>. Dentro, añade{' '}
              <Strong>Mostrar notificación</Strong> con el texto{' '}
              <Strong>
                No se pudo guardar. Abre FinanzApp y añádelo a mano.
              </Strong>
            </Step>
            <Step n={7}>
              En <Strong>De lo contrario</Strong>, añade{' '}
              <Strong>Mostrar notificación</Strong> con el valor del
              diccionario. Ese texto dice qué se ha guardado, o qué ha fallado y
              qué hacer.
            </Step>
          </ol>
          <p className="mt-3">
            El paso 6 solo se ejecuta cuando el servidor responde con datos pero
            sin mensaje. Si el servidor tarda demasiado, si responde con algo
            que no son datos (por ejemplo, una página de error), si la imagen
            supera lo que admite el servidor (4,5 MB) o si el iPhone no tiene
            conexión, el atajo se detiene antes y Atajos muestra su propio
            error.
          </p>

          <h3 className="mt-5 text-[15px] font-medium text-foreground">
            Back Tap
          </h3>
          <p className="mt-1">
            Duplica el atajo y, en la copia, pon como primera acción{' '}
            <Strong>Hacer captura de pantalla</Strong> y úsala en{' '}
            <Strong>Convertir imagen</Strong>. Luego, en Ajustes &gt;
            Accesibilidad &gt; Tocar &gt; Tocar atrás, elige Doble toque y
            selecciona la copia. Con el movimiento en pantalla, dos toques en la
            parte trasera del iPhone hacen la captura y la envían.
          </p>

          <h3 className="mt-5 text-[15px] font-medium text-foreground">
            Revisar
          </h3>
          <p className="mt-1">
            Cada captura espera en Registros &gt; Capturas hasta que la
            confirmes, la edites o la borres. Cuando la notificación diga{' '}
            <Strong>Guardado para revisar</Strong>, hay algo que comprobar y te
            dice qué. La notificación no abre ningún enlace.
          </p>
        </div>
      </SettingsGroup>
    </div>
  );
}
