/**
 * Las subcarpetas cuyo contenido NO es público. Coinciden con las `SUBCARPETA_*` de cada
 * módulo: `chats`, historia clínica, seguimiento y documentos de identidad. Se abren con una
 * firma en la URL (`urlFirmada.ts`) y, con R2, se guardan en un bucket aparte (`storage.ts`).
 *
 * Lo que queda afuera es público a propósito: `mascotas` y `publicaciones` se muestran en el
 * feed de adopción, y `perfiles` es el avatar que ve cualquiera con quien hables.
 */
const CARPETAS_PRIVADAS = new Set([
  'chats',
  'historias-clinicas',
  'seguimientos',
  'documentos-identidad',
]);

/** `true` si esa ruta cae en una subcarpeta privada. Espera la ruta SIN el prefijo público. */
export function esRutaPrivada(rutaRelativa: string): boolean {
  const primerTramo = rutaRelativa.replace(/^\/+/, '').split('/')[0]?.toLowerCase();
  return primerTramo !== undefined && CARPETAS_PRIVADAS.has(primerTramo);
}
