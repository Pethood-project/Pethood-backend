/**
 * Qué se muestra de una cuenta según su estado. Suspender o dar de baja no toca lo que publicó:
 * se filtra al leer, así levantar la suspensión lo devuelve como estaba.
 */
import type { Prisma } from '@prisma/client';
import { ESTADO_USUARIO } from './roles';

/** Único estado con el que un refugio opera y se muestra (prisma/seed/catalogos.ts). */
export const ESTADO_REFUGIO_ACTIVO = 'Activo';

const ESTADOS_USUARIO_OCULTOS: string[] = [ESTADO_USUARIO.SUSPENDIDO, ESTADO_USUARIO.INACTIVO];

export const REFUGIO_VISIBLE = {
  fechaBaja: null,
  estado: { nombre: ESTADO_REFUGIO_ACTIVO },
} satisfies Prisma.RefugioWhereInput;

export const USUARIO_VISIBLE = {
  fechaBaja: null,
  estado: { nombre: { notIn: ESTADOS_USUARIO_OCULTOS } },
} satisfies Prisma.UsuarioWhereInput;

/**
 * Quien la ofrece puede ofrecerla: el refugio o, si es personal, la persona. En las del refugio
 * no cuenta el estado de quien la cargó, porque la mascota sigue siendo del refugio.
 */
export const MASCOTA_OFRECIDA = {
  OR: [{ refugio: REFUGIO_VISIBLE }, { refugioId: null, usuario: USUARIO_VISIBLE }],
} satisfies Prisma.MascotaWhereInput;

interface Cuenta {
  fechaBaja: Date | null;
  estado: { nombre: string };
}

export function esRefugioVisible(refugio: Cuenta): boolean {
  return refugio.fechaBaja === null && refugio.estado.nombre === ESTADO_REFUGIO_ACTIVO;
}

export function esUsuarioVisible(usuario: Cuenta): boolean {
  return usuario.fechaBaja === null && !ESTADOS_USUARIO_OCULTOS.includes(usuario.estado.nombre);
}
