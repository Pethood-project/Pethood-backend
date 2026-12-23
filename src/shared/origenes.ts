import type { CorsOptions } from 'cors';
import { env } from '../config/env';

const LOCALHOST = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * Qué sitios web pueden leer respuestas de la API desde un navegador: el panel, los de
 * `CORS_ORIGENES` y, fuera de producción, cualquier localhost (panel y Expo web).
 *
 * Sin `Origin` se acepta: así llegan la app móvil y los pedidos de servidor a servidor. CORS no
 * reemplaza al JWT, solo evita que otra página use el navegador de alguien para leer la API.
 */
export function origenPermitido(origen: string | undefined): boolean {
  if (origen === undefined) return true;
  if (origen === new URL(env.FRONTEND_WEB_URL).origin) return true;
  if (env.CORS_ORIGENES.includes(origen)) return true;
  return env.NODE_ENV !== 'production' && LOCALHOST.test(origen);
}

/** Misma regla para Express y para el servidor de websockets. */
export const opcionesCors: CorsOptions = {
  origin: (origen, callback) => callback(null, origenPermitido(origen)),
};
