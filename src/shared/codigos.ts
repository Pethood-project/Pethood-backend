import { createHash, randomInt } from 'node:crypto';
import { env } from '../config/env';

const TTL_MS = 30 * 60 * 1000;
const MAX_INTENTOS = 5;

/** Para qué se mandó. Un código pedido para una cosa no sirve para otra. */
export type PropositoCodigo = 'RECUPERAR' | 'CONFIRMAR_EMAIL' | 'CAMBIAR_EMAIL';

interface CodigoVigente {
  hash: string;
  usuarioId: number;
  expiraEn: number;
  intentos: number;
}

// En memoria: si el servidor se reinicia, la persona pide otro código.
const codigos = new Map<string, CodigoVigente>();

function claveDe(proposito: PropositoCodigo, email: string): string {
  return `${proposito}:${email.trim().toLowerCase()}`;
}

function hashear(clave: string, codigo: string): string {
  return createHash('sha256').update(`${clave}:${codigo}`).digest('hex');
}

/** Código de 6 dígitos para mandar a `email`. Reemplaza al anterior del mismo propósito. */
export function crearCodigo(proposito: PropositoCodigo, email: string, usuarioId: number): string {
  const codigo = randomInt(100000, 1_000_000).toString();
  const clave = claveDe(proposito, email);
  codigos.set(clave, {
    hash: hashear(clave, codigo),
    usuarioId,
    expiraEn: Date.now() + TTL_MS,
    intentos: 0,
  });
  return codigo;
}

/** Devuelve el usuarioId si el código es válido; si no, `null`. */
export function consumirCodigo(
  proposito: PropositoCodigo,
  email: string,
  codigo: string,
): number | null {
  const clave = claveDe(proposito, email);
  const actual = codigos.get(clave);

  if (!actual) return null;

  if (Date.now() > actual.expiraEn) {
    codigos.delete(clave);
    return null;
  }

  if (actual.hash !== hashear(clave, codigo)) {
    actual.intentos += 1;
    if (actual.intentos >= MAX_INTENTOS) {
      codigos.delete(clave);
    }
    return null;
  }

  codigos.delete(clave);
  return actual.usuarioId;
}

/**
 * El código para la respuesta HTTP, solo en desarrollo sin SMTP. Variable explícita y no solo
 * NODE_ENV: si en un servidor falta NODE_ENV vale «development», y devolver el código deja
 * entrar a la cuenta de cualquiera.
 */
export function codigoDeDesarrollo(email: string, codigo: string): { codigo?: string } {
  if (!env.DEVOLVER_CODIGO_RECUPERACION || env.NODE_ENV === 'production') return {};
  console.info(`[auth] Código para ${email}: ${codigo}`);
  return { codigo };
}

export function limpiarCodigos(): void {
  codigos.clear();
}
