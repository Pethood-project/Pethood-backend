import type { SesionEnBase } from '../../src/modules/auth/auth.repository';
import { ESTADO_USUARIO, ROL_DB } from '../../src/shared/roles';

/** Lo que `buscarSesion` lee de la base en cada pedido: por defecto, un adoptante activo. */
export function sesionEnBase(cambios: Partial<SesionEnBase> = {}): SesionEnBase {
  return {
    versionSesion: 0,
    fechaBaja: null,
    estado: { nombre: ESTADO_USUARIO.ACTIVO },
    roles: [{ rol: { nombre: ROL_DB.ADOPTANTE } }],
    refugio: null,
    ...cambios,
  };
}
