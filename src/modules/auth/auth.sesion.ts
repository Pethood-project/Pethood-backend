import { AppError } from '../../middlewares/errorHandler';
import { verificarToken, type PayloadToken } from '../../shared/jwt';
import { ESTADO_USUARIO, rolesDbAApi } from '../../shared/roles';
import { buscarSesion } from './auth.repository';

export interface SesionVigente {
  usuario: PayloadToken;
  /** Estado del refugio al que pertenece, o `null` si no pertenece a ninguno. */
  estadoRefugio: string | null;
}

/**
 * Valida un token contra la base. La usan `autenticar` (REST) y el handshake del chat, para que
 * haya una sola regla sobre quién puede seguir adentro.
 *
 * El JWT solo dice quién es: si la cuenta sigue habilitada, qué roles tiene y si la sesión fue
 * cortada se lee en cada pedido. Así suspender a alguien o sacarle un rol tiene efecto enseguida
 * y no cuando vence el token.
 */
export async function validarSesion(token: string): Promise<SesionVigente> {
  let payload: PayloadToken;
  try {
    payload = verificarToken(token);
  } catch {
    throw new AppError('NO_AUTENTICADO', 'Token inválido o expirado', 401);
  }

  const sesion = await buscarSesion(payload.usuarioId);

  if (sesion?.estado.nombre === ESTADO_USUARIO.SUSPENDIDO) {
    throw new AppError(
      'NO_AUTENTICADO',
      'Tu cuenta está suspendida. Escribinos a soporte para más información.',
      401,
    );
  }

  if (
    !sesion ||
    sesion.fechaBaja !== null ||
    sesion.estado.nombre === ESTADO_USUARIO.INACTIVO ||
    // Los tokens emitidos antes de que existiera la versión no la traen: valen como 0.
    sesion.versionSesion !== (payload.versionSesion ?? 0)
  ) {
    throw new AppError('NO_AUTENTICADO', 'Tu sesión se cerró. Volvé a iniciar sesión.', 401);
  }

  const { refugio } = sesion;
  return {
    usuario: { ...payload, roles: rolesDbAApi(sesion.roles.map((vinculo) => vinculo.rol.nombre)) },
    estadoRefugio: refugio && (refugio.fechaBaja ? 'Inactivo' : refugio.estado.nombre),
  };
}
