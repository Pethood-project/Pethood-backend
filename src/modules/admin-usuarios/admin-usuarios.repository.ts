import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/prisma';
import { CORTAR_SESIONES, datosAlta, datosBaja, datosModificacion } from '../../shared/auditoria';
import { estaAbierta } from '../../shared/requestStates';
import { ROL_DB } from '../../shared/roles';

const includeUsuario = {
  estado: true,
  refugio: true,
  roles: { where: { fechaBaja: null }, include: { rol: true } },
} as const;

export type UsuarioAdmin = Prisma.UsuarioGetPayload<{ include: typeof includeUsuario }>;

export interface FiltrosUsuariosRepo {
  q?: string;
  rolNombre?: string;
  estadoNombre?: string;
  verificado?: boolean;
  page: number;
  limit: number;
}

function whereUsuarios(filtros: FiltrosUsuariosRepo): Prisma.UsuarioWhereInput {
  return {
    fechaBaja: null,
    ...(filtros.verificado !== undefined ? { verificado: filtros.verificado } : {}),
    ...(filtros.estadoNombre ? { estado: { nombre: filtros.estadoNombre } } : {}),
    ...(filtros.rolNombre
      ? { roles: { some: { fechaBaja: null, rol: { nombre: filtros.rolNombre } } } }
      : {}),
    ...(filtros.q
      ? {
          OR: [
            { nombre: { contains: filtros.q, mode: 'insensitive' } },
            { apellido: { contains: filtros.q, mode: 'insensitive' } },
            { email: { contains: filtros.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

/** Conteos de actividad del usuario para el modal de detalle. */
export async function resumenUsuario(usuarioId: number) {
  const [mascotas, solicitudes, donaciones] = await Promise.all([
    prisma.mascota.count({ where: { usuarioId, fechaBaja: null } }),
    prisma.solicitud.count({ where: { usuarioId, fechaBaja: null } }),
    prisma.donacion.count({ where: { usuarioId, fechaBaja: null } }),
  ]);
  return { mascotas, solicitudes, donaciones };
}

export async function listarUsuarios(
  filtros: FiltrosUsuariosRepo,
): Promise<{ usuarios: UsuarioAdmin[]; total: number }> {
  const where = whereUsuarios(filtros);
  const [usuarios, total] = await Promise.all([
    prisma.usuario.findMany({
      where,
      include: includeUsuario,
      orderBy: { id: 'asc' },
      skip: (filtros.page - 1) * filtros.limit,
      take: filtros.limit,
    }),
    prisma.usuario.count({ where }),
  ]);
  return { usuarios, total };
}

export function buscarUsuario(id: number): Promise<UsuarioAdmin | null> {
  return prisma.usuario.findFirst({ where: { id, fechaBaja: null }, include: includeUsuario });
}

export function buscarEstadoUsuarioPorNombre(nombre: string) {
  return prisma.estadoUsuario.findUniqueOrThrow({ where: { nombre } });
}

export function buscarRolPorNombre(nombre: string) {
  return prisma.rol.findUniqueOrThrow({ where: { nombre } });
}

export function contarUsuariosActivosConRol(rolId: number, excluirUsuarioId?: number) {
  return prisma.usuario.count({
    where: {
      fechaBaja: null,
      estado: { nombre: 'Activo' },
      roles: { some: { fechaBaja: null, rolId } },
      ...(excluirUsuarioId ? { id: { not: excluirUsuarioId } } : {}),
    },
  });
}

export function cambiarEstadoUsuario(id: number, adminId: number, estadoId: number) {
  return prisma.usuario.update({
    where: { id },
    data: { estadoId, ...CORTAR_SESIONES, ...datosModificacion(adminId) },
    include: includeUsuario,
  });
}

export function verificarUsuario(id: number, adminId: number, estadoActivoId: number) {
  return prisma.usuario.update({
    where: { id },
    data: { verificado: true, estadoId: estadoActivoId, ...datosModificacion(adminId) },
    include: includeUsuario,
  });
}

/**
 * Baja lógica de la verificación documental (spec 002.1): `verificado=false`, vuelve a
 * Pendiente_Verificacion y se anulan las referencias a DNI y selfie. No hay DELETE físico ni
 * se borran los archivos del storage.
 *
 * Exige `verificado` y estado Activo en el propio `where`: dos admins a la vez, o un cambio
 * de estado entre el chequeo y la escritura, dan P2025 y se devuelve `null`.
 */
export async function revocarVerificacion(
  id: number,
  adminId: number,
  estadoPendienteId: number,
): Promise<UsuarioAdmin | null> {
  try {
    return await prisma.usuario.update({
      where: { id, verificado: true, fechaBaja: null, estado: { nombre: 'Activo' } },
      data: {
        verificado: false,
        estadoId: estadoPendienteId,
        dniImagenUrl: null,
        selfieUrl: null,
        ...datosModificacion(adminId),
      },
      include: includeUsuario,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return null;
    }
    throw error;
  }
}

export function darDeBajaUsuario(id: number, adminId: number, estadoInactivoId: number) {
  return prisma.usuario.update({
    where: { id },
    data: { estadoId: estadoInactivoId, ...CORTAR_SESIONES, ...datosBaja(adminId) },
    include: includeUsuario,
  });
}

export function buscarVinculoRolActivo(usuarioId: number, rolId: number) {
  return prisma.rolUsuario.findFirst({ where: { usuarioId, rolId, fechaBaja: null } });
}

export function agregarRol(usuarioId: number, rolId: number, adminId: number) {
  return prisma.rolUsuario.create({
    data: { usuarioId, rolId, usuarioAlta: adminId },
  });
}

export function quitarRol(vinculoId: number, adminId: number) {
  return prisma.rolUsuario.update({
    where: { id: vinculoId },
    data: datosBaja(adminId),
  });
}

/** Ids de los miembros activos de un refugio (spec 004: a quién avisarle su validación/suspensión). */
export async function listarIdsMiembrosDeRefugio(refugioId: number): Promise<number[]> {
  const filas = await prisma.usuario.findMany({
    where: { refugioId, fechaBaja: null },
    select: { id: true },
  });
  return filas.map((f) => f.id);
}

/** Ids de administradores activos (spec 004: a quién avisarle un refugio nuevo esperando validación). */
export async function listarIdsAdmins(): Promise<number[]> {
  const filas = await prisma.rolUsuario.findMany({
    where: { fechaBaja: null, rol: { nombre: ROL_DB.ADMIN }, usuario: { fechaBaja: null } },
    select: { usuarioId: true },
  });
  return filas.map((f) => f.usuarioId);
}

/**
 * Cambia el refugio de una persona (`null` = ninguno) y, en la misma operación, las
 * conversaciones que atiende: deja las del refugio anterior y entra a las del nuevo. La
 * participación en la sala es el permiso para leerla, así que no puede quedar desfasada.
 *
 * Devuelve las salas que dejó, para sacar también sus conexiones abiertas.
 */
export function cambiarRefugio(
  usuarioId: number,
  refugioId: number | null,
  adminId: number,
): Promise<number[]> {
  return prisma.$transaction(async (tx) => {
    const { refugioId: anterior } = await tx.usuario.findUniqueOrThrow({
      where: { id: usuarioId },
      select: { refugioId: true },
    });

    await tx.usuario.update({
      where: { id: usuarioId },
      data: { refugioId, ...datosModificacion(adminId) },
    });

    const dejadas =
      anterior === null || anterior === refugioId
        ? []
        : await tx.usuarioChat.findMany({
            where: {
              usuarioId,
              fechaBaja: null,
              chat: {
                refugioId: anterior,
                // Con alguien de afuera del otro lado, atendía como refugio. Si no lo hay, el de
                // afuera es él: la conversación es suya, de cuando adoptó ahí, y la conserva.
                participantes: {
                  some: {
                    fechaBaja: null,
                    usuarioId: { not: usuarioId },
                    usuario: { OR: [{ refugioId: null }, { refugioId: { not: anterior } }] },
                  },
                },
              },
            },
            select: { id: true, chatId: true },
          });

    await tx.usuarioChat.updateMany({
      where: { id: { in: dejadas.map((fila) => fila.id) } },
      data: datosBaja(adminId),
    });

    if (refugioId !== null) {
      const faltantes = await tx.chat.findMany({
        where: {
          refugioId,
          fechaBaja: null,
          participantes: { none: { usuarioId, fechaBaja: null } },
        },
        select: { id: true },
      });
      // Lo anterior entra como leído: si no, le aparecería todo el historial pendiente y los
      // mensajes ya leídos por el refugio volverían a figurar sin leer.
      const ahora = new Date();
      await tx.usuarioChat.createMany({
        data: faltantes.map((chat) => ({
          chatId: chat.id,
          usuarioId,
          ultimaLectura: ahora,
          ultimaEntrega: ahora,
          ...datosAlta(adminId),
        })),
      });
    }

    return dejadas.map((fila) => fila.chatId);
  });
}

export function buscarRefugio(id: number) {
  return prisma.refugio.findFirst({ where: { id, fechaBaja: null }, include: { estado: true } });
}

// ─────────────── Refugios ───────────────

const includeRefugio = { estado: true } as const;

export type RefugioAdmin = Prisma.RefugioGetPayload<{ include: typeof includeRefugio }>;

export interface FiltrosRefugiosRepo {
  q?: string;
  estadoNombre?: string;
  verificado?: boolean;
  page: number;
  limit: number;
}

function whereRefugios(filtros: FiltrosRefugiosRepo): Prisma.RefugioWhereInput {
  return {
    fechaBaja: null,
    ...(filtros.verificado !== undefined ? { verificado: filtros.verificado } : {}),
    ...(filtros.estadoNombre ? { estado: { nombre: filtros.estadoNombre } } : {}),
    ...(filtros.q ? { nombre: { contains: filtros.q, mode: 'insensitive' } } : {}),
  };
}

export async function listarRefugios(
  filtros: FiltrosRefugiosRepo,
): Promise<{ refugios: RefugioAdmin[]; total: number }> {
  const where = whereRefugios(filtros);
  const [refugios, total] = await Promise.all([
    prisma.refugio.findMany({
      where,
      include: includeRefugio,
      orderBy: { id: 'asc' },
      skip: (filtros.page - 1) * filtros.limit,
      take: filtros.limit,
    }),
    prisma.refugio.count({ where }),
  ]);
  return { refugios, total };
}

export function buscarRefugioDetalle(id: number) {
  return prisma.refugio.findFirst({
    where: { id, fechaBaja: null },
    include: {
      estado: true,
      usuarios: {
        where: { fechaBaja: null },
        select: {
          id: true,
          nombre: true,
          apellido: true,
          email: true,
          roles: { where: { fechaBaja: null }, include: { rol: true } },
        },
      },
    },
  });
}

export function buscarEstadoRefugioPorNombre(nombre: string) {
  return prisma.estadoRefugio.findUniqueOrThrow({ where: { nombre } });
}

/** Resumen de actividad del refugio para el modal de detalle (spec 002, tabla §4 fila 41). */
export async function resumenRefugio(refugioId: number) {
  const [mascotasActivas, publicacionesActivas, solicitudesConEstado, campaniasActivas, resenas] =
    await Promise.all([
      prisma.mascota.count({ where: { refugioId, fechaBaja: null } }),
      prisma.publicacion.count({
        where: { fechaBaja: null, mascota: { refugioId, fechaBaja: null } },
      }),
      prisma.solicitud.findMany({
        where: { fechaBaja: null, publicacion: { mascota: { refugioId } } },
        include: {
          historicoEstados: {
            where: { fechaBaja: null },
            include: { estadoSolicitud: true },
            orderBy: { fechaAlta: 'desc' },
            take: 1,
          },
        },
      }),
      prisma.campania.count({
        where: { refugioId, fechaBaja: null, estadoCampania: { nombre: 'Activa' } },
      }),
      prisma.resena.aggregate({
        where: { refugioReportadoId: refugioId, fechaBaja: null },
        _count: { _all: true },
        _avg: { puntuacion: true },
      }),
    ]);

  const solicitudesPendientes = solicitudesConEstado.filter((s) =>
    estaAbierta(s.historicoEstados[0]?.estadoSolicitud.nombre),
  ).length;

  return {
    mascotasActivas,
    publicacionesActivas,
    solicitudesPendientes,
    campaniasActivas,
    resenasRecibidas: resenas._count._all,
    promedioResenas: resenas._avg.puntuacion ? Math.round(resenas._avg.puntuacion * 10) / 10 : null,
  };
}

export function crearRefugio(
  datos: {
    nombre: string;
    provincia: string;
    localidad: string;
    calleAltura: string;
    telefono?: string;
    email?: string;
    descripcion: string | null;
  },
  estadoPendienteId: number,
  adminId: number,
) {
  return prisma.refugio.create({
    data: {
      nombre: datos.nombre,
      provincia: datos.provincia,
      localidad: datos.localidad,
      calleAltura: datos.calleAltura,
      telefono: datos.telefono,
      email: datos.email,
      descripcion: datos.descripcion,
      verificado: false,
      estadoId: estadoPendienteId,
      usuarioAlta: adminId,
    },
    include: includeRefugio,
  });
}

export function verificarRefugio(id: number, adminId: number, estadoActivoId: number) {
  return prisma.refugio.update({
    where: { id },
    data: { verificado: true, estadoId: estadoActivoId, ...datosModificacion(adminId) },
    include: includeRefugio,
  });
}

export function cambiarEstadoRefugio(id: number, adminId: number, estadoId: number) {
  return prisma.refugio.update({
    where: { id },
    data: { estadoId, ...datosModificacion(adminId) },
    include: includeRefugio,
  });
}

export function darDeBajaRefugio(id: number, adminId: number, estadoInactivoId: number) {
  return prisma.refugio.update({
    where: { id },
    data: { estadoId: estadoInactivoId, ...datosBaja(adminId) },
    include: includeRefugio,
  });
}
