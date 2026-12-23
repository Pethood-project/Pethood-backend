import { prisma } from '../../shared/prisma';
import { datosAlta, datosBaja } from '../../shared/auditoria';
import { MASCOTA_OFRECIDA } from '../../shared/visibilidad';

/**
 * Favoritos que el usuario realmente ve: activos y de mascotas que no fueron eliminadas.
 *
 * El filtro por `mascota.fechaBaja` es lo que HU-6.3 dejó anotado como pendiente: una
 * mascota dada de baja sigue teniendo filas de Favorito apuntándole y, sin este `where`,
 * aparecería en la grilla de GUI-12.
 *
 * El listado y el contador comparten este filtro a propósito — si divergen, el header
 * dice "4 animales guardados" arriba de una grilla de 3.
 */
function visiblesDe(usuarioId: number) {
  return {
    usuarioId,
    fechaBaja: null,
    mascota: { fechaBaja: null },
  };
}

/** Estado vigente de la mascota + su raza/especie y su refugio, para armar la tarjeta. */
const RELACIONES_TARJETA = {
  raza: { include: { especie: true } },
  refugio: { select: { id: true, nombre: true } },
  historicoEstados: {
    where: { fechaBaja: null },
    include: { estadoMascota: true },
    orderBy: { fechaAlta: 'desc' },
    take: 1,
  },
} as const;

/**
 * Favoritos visibles del usuario, del más reciente al más antiguo (HU-6.6).
 *
 * Trae además la publicación activa de cada mascota y la solicitud viva que el usuario ya
 * tenga sobre ella: es lo que decide el botón de GUI-12 (HU-7.1). Sin publicación no hay
 * nada que solicitar aunque el favorito siga en la lista, y con una solicitud abierta la
 * tarjeta dice "Solicitud enviada" en vez de ofrecer un botón que iba a rebotar con 409.
 */
export function listarVisiblesDeUsuario(usuarioId: number) {
  return prisma.favorito.findMany({
    where: visiblesDe(usuarioId),
    include: {
      mascota: {
        include: {
          ...RELACIONES_TARJETA,
          publicaciones: {
            // Suspendido quien la ofrece, el favorito queda pero sin nada que solicitar.
            where: { fechaBaja: null, mascota: MASCOTA_OFRECIDA },
            select: {
              id: true,
              // Todas las solicitudes del usuario sobre la publicación (no solo la abierta):
              // la aprobada es la que dice que la adoptó él y no otra persona.
              solicitudes: {
                where: { usuarioId, fechaBaja: null },
                select: {
                  id: true,
                  fechaRespuesta: true,
                  tipoSolicitud: { select: { nombre: true } },
                  historicoEstados: {
                    where: { fechaBaja: null },
                    select: { estadoSolicitud: { select: { nombre: true } } },
                    orderBy: { fechaAlta: 'desc' },
                    take: 1,
                  },
                },
                orderBy: { id: 'desc' },
              },
            },
            take: 1,
          },
        },
      },
    },
    orderBy: { fechaAlta: 'desc' },
  });
}

/** Favorito activo de este usuario sobre esta mascota, si lo hay. */
export function buscarActivo(usuarioId: number, mascotaId: number) {
  return prisma.favorito.findFirst({ where: { usuarioId, mascotaId, fechaBaja: null } });
}

/** Quiénes tienen esta mascota en favoritos (spec 004: avisarles si deja de estar disponible). */
export async function listarUsuariosConFavorito(mascotaId: number): Promise<number[]> {
  const filas = await prisma.favorito.findMany({
    where: { mascotaId, fechaBaja: null },
    select: { usuarioId: true },
  });
  return filas.map((f) => f.usuarioId);
}

/**
 * Alta. No reactiva una fila dada de baja: inserta una nueva, así cada ciclo de
 * guardar/quitar queda registrado. El índice único parcial permite el par repetido
 * mientras sólo una de las filas esté activa.
 */
export function crear(usuarioId: number, mascotaId: number) {
  return prisma.favorito.create({
    data: { usuarioId, mascotaId, ...datosAlta(usuarioId) },
  });
}

/** Saca la mascota de los favoritos de todos: ya no está en circulación. Devuelve cuántos eran. */
export async function darDeBajaTodosDeMascota(
  mascotaId: number,
  usuarioBaja: number,
): Promise<number> {
  const { count } = await prisma.favorito.updateMany({
    where: { mascotaId, fechaBaja: null },
    data: datosBaja(usuarioBaja),
  });
  return count;
}

/** Baja lógica: la fila queda como histórico y deja de contar para el listado. */
export function darDeBaja(favoritoId: number, usuarioBaja: number) {
  return prisma.favorito.update({
    where: { id: favoritoId },
    data: datosBaja(usuarioBaja),
  });
}

/** Mascota activa por id, sin filtrar por dueño: la propiedad la chequea el servicio. */
export function buscarMascotaActiva(mascotaId: number) {
  return prisma.mascota.findFirst({ where: { id: mascotaId, fechaBaja: null } });
}

/** Para resolver si la mascota es del refugio del propio usuario (ver `esPropiaDelActor`). */
export function buscarUsuario(usuarioId: number) {
  return prisma.usuario.findFirst({ where: { id: usuarioId, fechaBaja: null } });
}

/**
 * Sólo se puede guardar una mascota que esté ofrecida en adopción. Se mira al agregar y
 * NO al listar: si después la publicación se da de baja, el favorito sigue visible con el
 * badge actualizado (HU-6.6: "una mascota que cambia de estado sigue en la lista").
 */
export function buscarPublicacionActiva(mascotaId: number) {
  return prisma.publicacion.findFirst({
    where: { mascotaId, fechaBaja: null, mascota: MASCOTA_OFRECIDA },
    select: { id: true },
  });
}
