import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { env } from '../config/env';
import { LIMITE_SUBIDAS, superaLimite, type Limite } from '../shared/rateLimit';
import { AppError } from './errorHandler';

/** A quién se le cuenta el pedido. `undefined` = no se puede saber, no se limita. */
type ClaveDe = (req: Request) => string | undefined;

let avisoProxy = false;

/**
 * La conexión de quien pide. Detrás de un proxy sin declarar en `TRUST_PROXY`, `req.ip` es la
 * del proxy, la misma para todos: limitar por ella dejaría afuera a todo el mundo.
 */
export const porIp: ClaveDe = (req) => {
  if (env.TRUST_PROXY === 0 && req.headers['x-forwarded-for'] !== undefined) {
    if (!avisoProxy) {
      avisoProxy = true;
      console.warn('⚠️  Hay un proxy delante y falta TRUST_PROXY: no se limita por conexión.');
    }
    return undefined;
  }
  return req.ip;
};

export const porUsuario: ClaveDe = (req) => req.usuario?.usuarioId.toString();

export const porEmail: ClaveDe = (req) => {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase() : undefined;
};

/** Corta con 429 cuando `claveDe` supera `limite`. Cuenta todos los pedidos, salgan bien o mal. */
export function limitar(nombre: string, limite: Limite, claveDe: ClaveDe): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const clave = claveDe(req);
    if (clave === undefined || !(await superaLimite(`${nombre}:${clave}`, limite))) {
      next();
      return;
    }

    // Si la dirección que aparece acá es la de un proxy, `TRUST_PROXY` está mal (DESPLIEGUE.md).
    if (claveDe === porIp) console.warn(`⚠️  Límite «${nombre}» superado desde ${clave}`);

    res.set('Retry-After', String(Math.ceil(limite.ventanaMs / 1000)));
    next(
      new AppError(
        'DEMASIADOS_INTENTOS',
        'Hiciste demasiados pedidos seguidos. Esperá un momento e intentalo de nuevo.',
        429,
      ),
    );
  };
}

/** Por persona o, sin sesión (registro), por conexión. */
const limitarSubidas = limitar('subidas', LIMITE_SUBIDAS, (req) => {
  const usuario = porUsuario(req);
  return usuario === undefined ? porIp(req) : `u${usuario}`;
});

/** Recibe archivos solo si no se pasó del tope: se corta antes de leer el cuerpo. */
export function conTopeDeSubidas(recibir: RequestHandler): RequestHandler {
  return (req, res, next) =>
    void limitarSubidas(req, res, (error?: unknown) => {
      if (error) next(error);
      else void recibir(req, res, next);
    });
}
