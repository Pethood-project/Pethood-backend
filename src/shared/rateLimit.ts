import { redis } from './redis';

/** `max` intentos cada `ventanaMs`, desde el primero. */
export interface Limite {
  max: number;
  ventanaMs: number;
}

const MINUTO = 60 * 1000;

/** El de siempre para contraseñas, códigos y registros: 5 cada 15 minutos. */
export const LIMITE_INTENTOS: Limite = { max: 5, ventanaMs: 15 * MINUTO };

// Los límites por conexión son holgados: en una red móvil, muchas personas comparten la misma IP.
export const LIMITE_ACCESO_POR_IP: Limite = { max: 100, ventanaMs: 15 * MINUTO };
export const LIMITE_REGISTRO_POR_IP: Limite = { max: 20, ventanaMs: 60 * MINUTO };
export const LIMITE_MENSAJES: Limite = { max: 60, ventanaMs: MINUTO };
export const LIMITE_SUBIDAS: Limite = { max: 60, ventanaMs: 10 * MINUTO };

const PREFIJO = 'limite:';
const ESPERA_REDIS_MS = 500;
/** Suma uno y, si es el primero, arranca la ventana. En un solo paso para no dejar claves eternas. */
const SUMAR = `local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n`;

interface Contador {
  cantidad: number;
  reiniciaEn: number;
}

// Respaldo por si Redis no está: el límite sigue valiendo, pero solo en esta instancia.
const enMemoria = new Map<string, Contador>();
const MAX_EN_MEMORIA = 10_000;

function contadorVigente(clave: string): Contador | undefined {
  const actual = enMemoria.get(clave);
  if (actual && Date.now() > actual.reiniciaEn) {
    enMemoria.delete(clave);
    return undefined;
  }
  return actual;
}

function sumarEnMemoria(clave: string, ventanaMs: number): number {
  const actual = contadorVigente(clave);
  if (actual) {
    actual.cantidad += 1;
    return actual.cantidad;
  }
  if (enMemoria.size >= MAX_EN_MEMORIA) [...enMemoria.keys()].forEach(contadorVigente);
  enMemoria.set(clave, { cantidad: 1, reiniciaEn: Date.now() + ventanaMs });
  return 1;
}

/**
 * Corre `operacion` en Redis, o `undefined` si no está disponible. La conexión es la de BullMQ,
 * que reintenta para siempre: sin este corte, con Redis caído nadie podría iniciar sesión.
 */
async function enRedis<T>(operacion: () => Promise<T>): Promise<T | undefined> {
  if (redis.status !== 'ready') return undefined;

  let temporizador: NodeJS.Timeout | undefined;
  const corte = new Promise<undefined>((resolve) => {
    temporizador = setTimeout(() => resolve(undefined), ESPERA_REDIS_MS);
  });
  try {
    return await Promise.race([operacion(), corte]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(temporizador);
  }
}

/** Suma un intento y devuelve cuántos van en la ventana. */
async function sumar(clave: string, ventanaMs: number): Promise<number> {
  const cantidad = await enRedis(() => redis.eval(SUMAR, 1, PREFIJO + clave, ventanaMs));
  return cantidad === undefined ? sumarEnMemoria(clave, ventanaMs) : Number(cantidad);
}

/** Cuenta este intento y dice si se pasó del límite. */
export async function superaLimite(clave: string, limite: Limite): Promise<boolean> {
  return (await sumar(clave, limite.ventanaMs)) > limite.max;
}

export async function estaBloqueado(clave: string, limite = LIMITE_INTENTOS): Promise<boolean> {
  const cantidad = await enRedis(() => redis.get(PREFIJO + clave));
  // Se mira también la memoria: ahí quedó lo contado mientras Redis no estaba.
  return Math.max(Number(cantidad ?? 0), contadorVigente(clave)?.cantidad ?? 0) >= limite.max;
}

export async function registrarFallo(clave: string, limite = LIMITE_INTENTOS): Promise<void> {
  await sumar(clave, limite.ventanaMs);
}

export async function limpiarIntentos(clave: string): Promise<void> {
  enMemoria.delete(clave);
  await enRedis(() => redis.del(PREFIJO + clave));
}
