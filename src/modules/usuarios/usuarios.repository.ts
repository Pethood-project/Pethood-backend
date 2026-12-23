import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { CORTAR_SESIONES, datosAlta, datosBaja, datosModificacion } from '../../shared/auditoria';
import { AppError } from '../../middlewares/errorHandler';
import type { Ambito } from '../../shared/ambito';
import { estaAbierta } from '../../shared/requestStates';

const includePerfil = {
  estado: true,
  roles: { include: { rol: true } },
  // Mismo dato que devuelve el login: si no viniera acá, refrescar el perfil lo borraría de
  // la sesión (y el encabezado de Chats se quedaría sin el nombre del refugio).
  refugio: {
    select: { id: true, nombre: true, fechaBaja: true, estado: { select: { nombre: true } } },
  },
  _count: {
    select: {
      // Las mascotas no se cuentan acá: dependen del perfil con el que se mira (personal o
      // refugio), ver `contarMascotasDelAmbito`.
      // El filtro por `mascota` no es opcional: tiene que dar el mismo número que
      // `GET /favoritos`, que descarta las mascotas dadas de baja. Sin él, al eliminarse
      // una mascota guardada el perfil muestra "5" y GUI-12 lista 4.
      favoritos: { where: { fechaBaja: null, mascota: { fechaBaja: null } } },
    },
  },
} as const;

export type UsuarioPerfil = Prisma.UsuarioGetPayload<{ include: typeof includePerfil }>;

export interface DatosActualizarPerfil {
  nombre: string;
  apellido: string;
  telefono: string;
  provincia: string | null;
  localidad: string | null;
  calleAltura: string | null;
  // Opcionales: si no se geocodificó una dirección nueva, no se tocan (así no se borra un
  // link de Maps cargado a mano).
  mapaUrl?: string;
  latitud?: number;
  longitud?: number;
  ubicacionVerificada?: boolean;
  imagenUrl?: string;
}

function mapearErrorUnico(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    const target = error.meta?.target;
    const campos = Array.isArray(target) ? target.join(',') : String(target ?? '');
    if (campos.includes('email')) {
      throw new AppError('EMAIL_DUPLICADO', 'El correo ingresado ya está en uso.', 409);
    }
  }
  throw error;
}

/** Cuentas activas, registradas hace 2 días o más, con foto, teléfono o localidad sin cargar
 * (spec 004: recordatorio de "perfil incompleto"). El job de arriba decide si ya se avisó. */
export function listarPerfilesIncompletos(desde: Date) {
  return prisma.usuario.findMany({
    where: {
      fechaBaja: null,
      fechaAlta: { lte: desde },
      OR: [
        { imagenUrl: null },
        { telefono: null },
        { provincia: null },
        { localidad: null },
        { calleAltura: null },
      ],
    },
    select: { id: true, nombre: true },
  });
}

export async function buscarPerfil(usuarioId: number): Promise<UsuarioPerfil | null> {
  return prisma.usuario.findFirst({
    where: { id: usuarioId, fechaBaja: null },
    include: includePerfil,
  });
}

/**
 * Mismo criterio que `GET /mascotas/mias` para el perfil pedido (ver `shared/ambito.ts`),
 * para que el contador de Mi Perfil no pueda discrepar del listado.
 */
export function contarMascotasDelAmbito(
  usuario: { id: number; refugioId: number | null },
  ambito: Ambito,
): Promise<number> {
  const where: Prisma.MascotaWhereInput =
    ambito === 'REFUGIO'
      ? { fechaBaja: null, refugioId: usuario.refugioId ?? -1 }
      : { fechaBaja: null, usuarioId: usuario.id, refugioId: null };

  return prisma.mascota.count({ where });
}

/** También las cuentas dadas de baja: el correo es único y sigue siendo de ellas. */
export async function buscarPorEmail(email: string): Promise<{ id: number } | null> {
  return prisma.usuario.findFirst({
    where: { email },
    select: { id: true },
  });
}

export async function promedioValoracion(usuarioId: number): Promise<number | null> {
  const resultado = await prisma.resena.aggregate({
    where: { usuarioReportadoId: usuarioId, fechaBaja: null },
    _avg: { puntuacion: true },
  });
  return resultado._avg.puntuacion;
}

export async function actualizarPerfil(
  usuarioId: number,
  datos: DatosActualizarPerfil,
): Promise<UsuarioPerfil> {
  try {
    return await prisma.usuario.update({
      where: { id: usuarioId },
      data: {
        nombre: datos.nombre,
        apellido: datos.apellido,
        telefono: datos.telefono,
        provincia: datos.provincia,
        localidad: datos.localidad,
        calleAltura: datos.calleAltura,
        ...(datos.mapaUrl !== undefined
          ? {
              mapaUrl: datos.mapaUrl,
              latitud: datos.latitud ?? null,
              longitud: datos.longitud ?? null,
            }
          : {}),
        ...(datos.ubicacionVerificada !== undefined
          ? { ubicacionVerificada: datos.ubicacionVerificada }
          : {}),
        ...(datos.imagenUrl ? { imagenUrl: datos.imagenUrl } : {}),
        ...datosModificacion(usuarioId),
      },
      include: includePerfil,
    });
  } catch (error) {
    mapearErrorUnico(error);
  }
}

/**
 * Reemplaza el DNI y/o la selfie (spec 002.1). No toca `verificado` ni el estado.
 *
 * El estado se exige en el propio `where` y no sólo en el service: entre el chequeo y la
 * escritura una cuenta puede pasar a Suspendido/Inactivo. Si ya no califica, Prisma lanza
 * P2025 y se devuelve `null`.
 */
export async function actualizarDocumentos(
  usuarioId: number,
  datos: { dniImagenUrl?: string; selfieUrl?: string },
  estadosPermitidos: string[],
): Promise<UsuarioPerfil | null> {
  try {
    return await prisma.usuario.update({
      where: { id: usuarioId, fechaBaja: null, estado: { nombre: { in: estadosPermitidos } } },
      data: {
        ...(datos.dniImagenUrl ? { dniImagenUrl: datos.dniImagenUrl } : {}),
        ...(datos.selfieUrl ? { selfieUrl: datos.selfieUrl } : {}),
        ...datosModificacion(usuarioId),
      },
      include: includePerfil,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return null;
    }
    throw error;
  }
}

export interface DatosUbicacion {
  mapaUrl: string;
  latitud: number;
  longitud: number;
}

/** Actualiza solo el link del mapa y sus coordenadas, sin tocar el resto del perfil. */
export async function actualizarUbicacion(
  usuarioId: number,
  datos: DatosUbicacion,
): Promise<UsuarioPerfil> {
  return prisma.usuario.update({
    where: { id: usuarioId },
    data: {
      ...datos,
      // El link cargado a mano lo eligió el usuario: queda verificado.
      ubicacionVerificada: true,
      ...datosModificacion(usuarioId),
    },
    include: includePerfil,
  });
}

/** Cambia la contraseña, corta las sesiones abiertas y devuelve lo necesario para firmar otra. */
const selectParaToken = {
  email: true,
  versionSesion: true,
  roles: { where: { fechaBaja: null }, select: { rol: { select: { nombre: true } } } },
} as const;

/** El código ya probó que el correo nuevo es suyo. */
export async function cambiarEmail(usuarioId: number, email: string) {
  try {
    return await prisma.usuario.update({
      where: { id: usuarioId, fechaBaja: null },
      data: {
        email,
        emailConfirmado: true,
        ...CORTAR_SESIONES,
        ...datosModificacion(usuarioId),
      },
      select: selectParaToken,
    });
  } catch (error) {
    mapearErrorUnico(error);
  }
}

export async function actualizarContrasena(usuarioId: number, hash: string) {
  return prisma.usuario.update({
    where: { id: usuarioId },
    data: {
      contrasena: hash,
      ...CORTAR_SESIONES,
      ...datosModificacion(usuarioId),
    },
    select: selectParaToken,
  });
}

export async function buscarHashContrasena(
  usuarioId: number,
): Promise<{ id: number; contrasena: string | null } | null> {
  return prisma.usuario.findFirst({
    where: { id: usuarioId, fechaBaja: null },
    select: { id: true, contrasena: true },
  });
}

export function buscarEstadoUsuarioPorNombre(nombre: string) {
  return prisma.estadoUsuario.findFirst({ where: { nombre, fechaBaja: null } });
}

export function buscarEstadoSolicitudPorNombre(nombre: string) {
  return prisma.estadoSolicitud.findFirst({ where: { nombre, fechaBaja: null } });
}

/** Solicitud de otra persona que se cerró porque quien publicó cerró su cuenta. */
export interface SolicitudCerradaPorBaja {
  id: number;
  usuarioId: number;
  nombreMascota: string | null;
}

/**
 * Cierra los trámites abiertos del usuario y deja la cuenta Inactiva (baja lógica).
 *
 * En la misma transacción:
 * - las solicitudes abiertas que envió quedan Canceladas, y las que le llegaron sobre
 *   mascotas particulares quedan Cerradas (las del refugio las siguen viendo los demás
 *   miembros). Ninguna se da de baja: se siguen viendo con su estado final;
 * - retira publicaciones y mascotas particulares;
 * - retira sus avisos de mascotas perdidas: sin cuenta no hay a quién escribirle;
 * - limpia favoritos y los teléfonos que recibían sus notificaciones;
 * - marca al usuario con estado Inactivo + fechaBaja.
 *
 * Devuelve las solicitudes de otras personas que se cerraron, para avisarles.
 */
export async function darDeBajaCuenta(
  usuarioId: number,
  estadoInactivoId: number,
  estadoCanceladaId: number,
  estadoCerradaId: number,
): Promise<SolicitudCerradaPorBaja[]> {
  const baja = datosBaja(usuarioId);

  return prisma.$transaction(async (tx) => {
    const solicitudes = await tx.solicitud.findMany({
      where: {
        fechaBaja: null,
        OR: [{ usuarioId }, { publicacion: { usuarioId, mascota: { refugioId: null } } }],
      },
      include: {
        publicacion: { select: { mascota: { select: { nombre: true } } } },
        historicoEstados: {
          where: { fechaBaja: null },
          include: { estadoSolicitud: true },
          orderBy: { fechaAlta: 'desc' },
          take: 1,
        },
      },
    });

    const abiertas = solicitudes.filter((solicitud) =>
      estaAbierta(solicitud.historicoEstados[0]?.estadoSolicitud.nombre),
    );
    const cerradasDeOtros: SolicitudCerradaPorBaja[] = [];

    for (const solicitud of abiertas) {
      const laEnvioElUsuario = solicitud.usuarioId === usuarioId;

      await tx.solicitud.update({
        where: { id: solicitud.id },
        data: datosModificacion(usuarioId),
      });
      await tx.solicitudEstado.create({
        data: {
          solicitudId: solicitud.id,
          estadoSolicitudId: laEnvioElUsuario ? estadoCanceladaId : estadoCerradaId,
          motivo: laEnvioElUsuario ? 'CUENTA_CERRADA_SOLICITANTE' : 'PUBLICANTE_CERRO_CUENTA',
          ...datosAlta(usuarioId),
        },
      });

      if (!laEnvioElUsuario) {
        cerradasDeOtros.push({
          id: solicitud.id,
          usuarioId: solicitud.usuarioId,
          nombreMascota: solicitud.publicacion.mascota.nombre,
        });
      }
    }

    const mascotas = await tx.mascota.findMany({
      where: { usuarioId, fechaBaja: null, refugioId: null },
      select: { id: true },
    });
    const mascotaIds = mascotas.map((mascota) => mascota.id);

    if (mascotaIds.length > 0) {
      await tx.publicacion.updateMany({
        where: { mascotaId: { in: mascotaIds }, fechaBaja: null },
        data: baja,
      });
      await tx.mascota.updateMany({
        where: { id: { in: mascotaIds } },
        data: baja,
      });
    }

    await tx.animalPerdido.updateMany({
      where: { usuarioReportanteId: usuarioId, fechaBaja: null },
      data: baja,
    });
    await tx.favorito.updateMany({
      where: { usuarioId, fechaBaja: null },
      data: baja,
    });
    await tx.dispositivoPush.updateMany({
      where: { usuarioId, fechaBaja: null },
      data: baja,
    });

    await tx.usuario.update({
      where: { id: usuarioId },
      data: { estadoId: estadoInactivoId, ...CORTAR_SESIONES, ...baja },
    });

    return cerradasDeOtros;
  });
}

/** Lo mínimo para el perfil público (spec 023): sin email, teléfono, DNI ni dirección exacta. */
export function buscarPerfilPublico(id: number) {
  return prisma.usuario.findFirst({
    where: { id, fechaBaja: null },
    select: {
      id: true,
      nombre: true,
      apellido: true,
      email: true,
      imagenUrl: true,
      verificado: true,
      provincia: true,
      localidad: true,
      fechaAlta: true,
      estado: { select: { nombre: true } },
    },
  });
}

/** Carga el DNI sólo si todavía no tiene (spec 027 §6.11). `false` si ya tenía. */
export async function guardarDni(usuarioId: number, dni: string): Promise<boolean> {
  const { count } = await prisma.usuario.updateMany({
    where: { id: usuarioId, fechaBaja: null, dni: null },
    data: { dni, ...datosModificacion(usuarioId) },
  });
  return count === 1;
}
