/**
 * Acceso a datos del chat: listado de conversaciones (HU-5.1) y sala (HU-5.2).
 *
 * El listado resuelve el último mensaje y el conteo de no leídos de TODOS los chats con dos
 * queries fijas, no una por chat: ver `ultimoMensajePorChat` y `contarNoLeidosPorChat`.
 *
 * Lo que se escribe es el alta de un mensaje, su baja lógica (el autor lo eliminó), las marcas
 * de lectura y entrega del participante y el alta de una sala. Nunca hay modificación de
 * `Mensaje`, y la baja no borra la fila: ver `darDeBajaMensaje`.
 *
 * **Leído y entregado viven en `UsuarioChat`, no en `Mensaje`.** Cada participante guarda
 * hasta qué momento tiene la sala leída y recibida, así que el estado de un mensaje es una
 * comparación de fechas y no un booleano compartido. Es lo que permite distinguir entregado
 * de leído y lo que hace que el contador no se rompa con tres o más personas en la sala.
 */
import { Prisma, type TipoMensaje } from '@prisma/client';
import { prisma } from '../../shared/prisma';
import { datosAlta, datosBaja, datosModificacion } from '../../shared/auditoria';

/**
 * Lo que hace falta del mensaje citado para pintar la cita dentro de la burbuja que responde:
 * quién lo escribió, el texto, si llevaba fotos o video y si ya se eliminó.
 *
 * Viaja como `include` de cada mensaje —un JOIN en la misma query del historial— y no en una
 * segunda pasada por ids: la relación es 1 a 1 y la página tiene como mucho 50 filas.
 */
const CITA_MENSAJE = {
  select: {
    id: true,
    usuarioId: true,
    contenido: true,
    imagenes: true,
    tipo: true,
    fechaBaja: true,
  },
} as const;

/**
 * Salas donde el usuario es participante ACTIVO, con el refugio y el otro participante.
 *
 * Los dos filtros de baja son los que definen qué ve el usuario:
 * - `fechaBaja: null` sobre UsuarioChat — lo sacaron de la sala, no la ve más.
 * - `chat: { fechaBaja: null }` — la sala entera fue dada de baja.
 *
 * `participantes` viene filtrado a los activos distintos de quien pregunta: eso ES "el otro
 * lado", y así el service no tiene que volver a filtrarse a sí mismo. Se traen las fechas de
 * baja de Usuario y Refugio porque una cuenta dada de baja NO oculta el chat, sólo marca el
 * contacto como inactivo.
 */
export function listarChatsActivosDeUsuario(usuarioId: number) {
  return prisma.usuarioChat.findMany({
    where: {
      usuarioId,
      fechaBaja: null,
      chat: { fechaBaja: null },
    },
    // `ultimaLectura` de esta misma fila es lo que define el contador de no leídos del chat.
    include: {
      chat: {
        include: {
          refugio: { select: { id: true, nombre: true, imagenUrl: true, fechaBaja: true } },
          participantes: {
            where: { fechaBaja: null, usuarioId: { not: usuarioId } },
            include: {
              usuario: {
                select: {
                  id: true,
                  nombre: true,
                  apellido: true,
                  imagenUrl: true,
                  fechaBaja: true,
                },
              },
            },
            orderBy: { fechaAlta: 'asc' },
          },
        },
      },
    },
  });
}

/**
 * Refugio al que pertenece quien pregunta, o `null` si es un adoptante.
 *
 * Hace falta para saber de qué lado del mostrador está: en un chat con refugio, el adoptante
 * ve al refugio y el miembro del refugio ve al adoptante.
 */
/** Nombre para mostrar del emisor de un mensaje (spec 004: texto de la notificación agrupada). */
export function buscarNombreUsuario(usuarioId: number) {
  return prisma.usuario.findFirst({
    where: { id: usuarioId },
    select: { nombre: true, apellido: true },
  });
}

/**
 * Quién escribe, para el texto de la notificación: la persona y, si la sala es con un
 * refugio, cuál. Sirve para distinguir cuándo habla alguien "como refugio".
 */
export async function buscarRemitenteDeAviso(usuarioId: number, chatId: number) {
  const [usuario, chat] = await Promise.all([
    prisma.usuario.findFirst({
      where: { id: usuarioId },
      select: { nombre: true, apellido: true, refugioId: true },
    }),
    prisma.chat.findFirst({
      where: { id: chatId },
      select: { refugio: { select: { id: true, nombre: true } } },
    }),
  ]);

  return { usuario, refugio: chat?.refugio ?? null };
}

export function buscarRefugioDeUsuario(usuarioId: number) {
  return prisma.usuario.findUnique({
    where: { id: usuarioId },
    select: { refugioId: true },
  });
}

/** Fila cruda del último mensaje de un chat. */
export interface UltimoMensajeFila {
  chatId: number;
  contenido: string;
  usuarioId: number;
  imagenUrl: string | null;
  tipo: TipoMensaje;
  fechaAlta: Date;
  /** Lo eliminó su autor o, si `usuarioBaja` es otro, lo ocultó un administrador. */
  fechaBaja: Date | null;
  usuarioBaja: number | null;
}

/**
 * El último mensaje de CADA chat, en una sola query.
 *
 * Es el único `$queryRaw` del proyecto y es deliberado: Prisma no sabe hacer
 * greatest-n-per-group, y las alternativas (un `groupBy` con `_max` más una segunda query
 * con un OR de pares chat/fecha) son más frágiles ante empates de timestamp. La forma
 * natural en Postgres es `DISTINCT ON`, que además cae directo sobre
 * `mensaje_chat_fecha_alta_idx`.
 *
 * El desempate por `mensaje_id DESC` es para que dos mensajes con la misma marca de tiempo
 * al milisegundo no devuelvan una fila distinta en cada corrida.
 *
 * Los ids van parametrizados con `Prisma.join`, nunca interpolados en el string.
 */
export function ultimoMensajePorChat(chatIds: number[]): Promise<UltimoMensajeFila[]> {
  // `IN ()` vacío no es SQL válido. El service ya corta antes, esto es el cinturón.
  if (chatIds.length === 0) return Promise.resolve([]);

  return prisma.$queryRaw<UltimoMensajeFila[]>`
    SELECT DISTINCT ON (m."chat_id")
           m."chat_id"            AS "chatId",
           m."mensaje_contenido"  AS "contenido",
           m."usuario_id"         AS "usuarioId",
           m."mensaje_imagen_url" AS "imagenUrl",
           m."mensaje_tipo"       AS "tipo",
           m."mensaje_fecha_alta" AS "fechaAlta",
           m."mensaje_fecha_baja" AS "fechaBaja",
           m."mensaje_usuario_baja" AS "usuarioBaja"
      FROM "mensaje" m
     WHERE m."chat_id" IN (${Prisma.join(chatIds)})
     ORDER BY m."chat_id", m."mensaje_fecha_alta" DESC, m."mensaje_id" DESC
  `;
}

/** Cuántos mensajes sin leer tiene un chat para quien pregunta. */
export interface NoLeidosFila {
  chatId: number;
  noLeidos: number;
}

/**
 * Mensajes no leídos por chat, en una sola query.
 *
 * No leído "para mí" = del chat, que no emití yo, y POSTERIOR a mi última lectura de esa
 * sala. Con `ultima_lectura` en NULL nunca leí nada y cuentan todos. Excluir los propios es
 * imprescindible o el badge contaría los mensajes salientes del usuario.
 *
 * Va en SQL porque el umbral es distinto en cada chat —sale de la fila de `usuario_chat` de
 * ese chat— y Prisma no sabe comparar una columna contra otra de una tabla relacionada. La
 * alternativa sería traer las marcas y hacer un `OR` de pares chat/fecha, que crece con la
 * cantidad de chats. Los ids van parametrizados con `Prisma.join`, nunca interpolados.
 *
 * Devuelve sólo los chats con pendientes: el service completa el resto con 0.
 */
export function contarNoLeidosPorChat(
  usuarioId: number,
  chatIds: number[],
): Promise<NoLeidosFila[]> {
  if (chatIds.length === 0) return Promise.resolve([]);

  return prisma.$queryRaw<NoLeidosFila[]>`
    SELECT m."chat_id"             AS "chatId",
           COUNT(*)::int           AS "noLeidos"
      FROM "mensaje" m
      JOIN "usuario_chat" uc
        ON uc."chat_id" = m."chat_id"
       AND uc."usuario_id" = ${usuarioId}
       AND uc."usuario_chat_fecha_baja" IS NULL
     WHERE m."chat_id" IN (${Prisma.join(chatIds)})
       AND m."usuario_id" <> ${usuarioId}
       AND (uc."usuario_chat_ultima_lectura" IS NULL
            OR m."mensaje_fecha_alta" > uc."usuario_chat_ultima_lectura")
     GROUP BY m."chat_id"
  `;
}

/**
 * Hasta dónde tiene leída y entregada la sala CADA participante activo.
 *
 * Es lo que define el acuse de un mensaje: está entregado cuando todos los que no lo
 * emitieron tienen una `ultima_entrega` posterior a su fecha, y leído cuando lo mismo vale
 * para `ultima_lectura`. Se traen todos y no sólo "los otros" porque quién queda excluido
 * depende del AUTOR de cada mensaje, no de quién está preguntando: eso lo resuelve el
 * service, que es el único que sabe de qué mensaje se trata.
 *
 * Una sola query por sala, no una por mensaje.
 */
export function marcasDeParticipantes(chatId: number) {
  return prisma.usuarioChat.findMany({
    where: { chatId, fechaBaja: null },
    select: { usuarioId: true, ultimaLectura: true, ultimaEntrega: true },
  });
}

// ─────────────── HU-5.2 · Sala de conversación ───────────────

/**
 * ¿El usuario es participante ACTIVO de esta sala?
 *
 * Es el guard de TODA la HU: historial, envío, marcado de leídos y `chat:unirse` del socket
 * pasan por acá antes de tocar nada. Los mismos dos filtros de baja que el listado, así que
 * lo que no se ve en GUI-08 tampoco se puede abrir por id.
 *
 * Devuelve el id de la membresía o `null`; el service traduce el null a 403.
 */
export function buscarMembresiaActiva(usuarioId: number, chatId: number) {
  return prisma.usuarioChat.findFirst({
    where: {
      usuarioId,
      chatId,
      fechaBaja: null,
      chat: { fechaBaja: null },
    },
    select: { id: true },
  });
}

/**
 * Refugio que es la contraparte institucional de la sala, o `null` si es una conversación
 * entre personas. Con eso se decide a qué perfil (personal o refugio) pertenece.
 */
export function buscarRefugioDeChat(chatId: number) {
  return prisma.chat.findFirst({
    where: { id: chatId, fechaBaja: null },
    select: { refugioId: true },
  });
}

/**
 * La sala con todo lo necesario para resolver el contacto de la cabecera (GUI-14).
 *
 * Mismo `include` que `listarChatsActivosDeUsuario` para que `resolverContacto` del service
 * sirva igual para una fila del listado y para la cabecera de la sala, sin una segunda
 * versión de la regla. Devuelve `null` si el usuario no participa: es el guard y el dato en
 * la misma query.
 */
export function buscarSalaConContacto(usuarioId: number, chatId: number) {
  return prisma.usuarioChat.findFirst({
    where: {
      usuarioId,
      chatId,
      fechaBaja: null,
      chat: { fechaBaja: null },
    },
    include: {
      chat: {
        include: {
          bloqueos: {
            where: { fechaBaja: null },
            select: { id: true, usuarioAlta: true, porRefugio: true },
          },
          refugio: { select: { id: true, nombre: true, imagenUrl: true, fechaBaja: true } },
          participantes: {
            where: { fechaBaja: null, usuarioId: { not: usuarioId } },
            include: {
              usuario: {
                select: {
                  id: true,
                  nombre: true,
                  apellido: true,
                  imagenUrl: true,
                  fechaBaja: true,
                },
              },
            },
            orderBy: { fechaAlta: 'asc' },
          },
        },
      },
    },
  });
}

/**
 * Con `skipDuplicates`, dos toques a la vez dejan uno solo: lo sostienen los índices únicos
 * parciales de la tabla.
 */
export function crearBloqueo(datos: { chatId: number; usuarioId: number; porRefugio: boolean }) {
  const { chatId, usuarioId, porRefugio } = datos;
  return prisma.chatBloqueo.createMany({
    data: [{ chatId, porRefugio, ...datosAlta(usuarioId) }],
    skipDuplicates: true,
  });
}

export function levantarBloqueo(id: number, usuarioId: number) {
  return prisma.chatBloqueo.updateMany({
    where: { id, fechaBaja: null },
    data: datosBaja(usuarioId),
  });
}

/** ¿Alguno de los dos lados bloqueó al otro? */
export async function hayBloqueo(chatId: number): Promise<boolean> {
  return (await prisma.chatBloqueo.count({ where: { chatId, fechaBaja: null } })) > 0;
}

/**
 * Una página del historial, de la más reciente a la más vieja.
 *
 * Se piden `limite + 1` filas para saber si quedan más sin una segunda query de conteo: si
 * vuelve la de más, hay página siguiente. El service descarta la sobrante.
 *
 * El orden es el MISMO desempate que usa el último mensaje del listado
 * (`fechaAlta DESC, id DESC`), para que la última línea de GUI-08 sea siempre la primera
 * fila de la sala. Cae sobre `mensaje_chat_fecha_alta_idx`, que ya existe desde HU-5.1.
 *
 * `skip: 1` sobre el cursor porque `antesDe` es un mensaje que el cliente YA tiene.
 *
 * Los mensajes eliminados vienen igual —la sala los pinta como el aviso "Se eliminó este
 * mensaje"—: vaciarles el contenido es trabajo del service, que arma el DTO.
 */
export function listarMensajes(chatId: number, limite: number, antesDe?: number) {
  return prisma.mensaje.findMany({
    where: { chatId },
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    take: limite + 1,
    ...(antesDe === undefined ? {} : { cursor: { id: antesDe }, skip: 1 }),
    include: { mensajeRespondido: CITA_MENSAJE },
  });
}

/**
 * ¿El mensaje pertenece a esta sala? Es el guard del cursor del historial (un id de otro chat
 * paginaría desde cualquier lado), del mensaje que se cita al responder y del que se elimina:
 * en los tres casos, un id de otra sala no puede tocar ésta.
 */
export function buscarMensajeDeChat(chatId: number, mensajeId: number) {
  return prisma.mensaje.findFirst({
    where: { id: mensajeId, chatId },
    select: { id: true, usuarioId: true, tipo: true, fechaBaja: true },
  });
}

/**
 * Alta de mensaje. Nunca se edita; lo único que puede pasarle después es su baja lógica.
 *
 * `imagenUrl` guarda la PRIMERA de `imagenes`, desnormalizada, para que el preview del
 * listado no tenga que mirar el array — mismo par que en `Publicacion`.
 *
 * `usuarioAlta` es siempre el emisor: un mensaje no se da de alta en nombre de otro. En un
 * mensaje de sistema el emisor es el usuario SISTEMA, que es un usuario real del seed.
 */
export function crearMensaje(datos: {
  chatId: number;
  usuarioId: number;
  contenido: string;
  imagenes: string[];
  tipo?: TipoMensaje;
  solicitudId?: number | null;
  animalPerdidoId?: number | null;
  mascotaId?: number | null;
  mensajeRespondidoId?: number | null;
}) {
  return prisma.mensaje.create({
    data: {
      chatId: datos.chatId,
      usuarioId: datos.usuarioId,
      contenido: datos.contenido,
      imagenes: datos.imagenes,
      imagenUrl: datos.imagenes[0] ?? null,
      tipo: datos.tipo ?? 'TEXTO',
      solicitudId: datos.solicitudId ?? null,
      animalPerdidoId: datos.animalPerdidoId ?? null,
      mascotaId: datos.mascotaId ?? null,
      mensajeRespondidoId: datos.mensajeRespondidoId ?? null,
      ...datosAlta(datos.usuarioId),
    },
    // La misma forma que el historial: el DTO del envío lleva la cita ya resuelta.
    include: { mensajeRespondido: CITA_MENSAJE },
  });
}

/**
 * Baja lógica de un mensaje: el autor lo eliminó, o un administrador lo ocultó.
 *
 * **La fila no se borra, ni sus adjuntos.** La sala la sigue listando como el aviso "Se
 * eliminó este mensaje" —y las respuestas que lo citaban siguen apuntando a algo—, y si alguien
 * lo había reportado el administrador lo sigue viendo entero en el contexto del reporte. Lo
 * que deja de salir hacia los participantes es el contenido, y eso lo resuelve el DTO.
 */
export function darDeBajaMensaje(mensajeId: number, usuarioId: number) {
  return prisma.mensaje.update({
    where: { id: mensajeId },
    data: datosBaja(usuarioId),
    select: { id: true },
  });
}

// ─────────────── Salas que nacen de una solicitud (CONSTITUTION §7) ───────────────

/**
 * La sala viva que ya existe entre el solicitante y su contraparte, si la hay.
 *
 * Con refugio, la contraparte es la institución: cualquier sala del refugio donde el
 * solicitante participe, sin importar qué miembro la atendió. Sin refugio, es la persona
 * que publicó: la sala donde los dos participan y que no pertenece a ningún refugio.
 *
 * Es lo que hace que una segunda solicitud al mismo refugio caiga en la misma conversación
 * en vez de abrir otra: la relación es entre las partes, no entre las solicitudes.
 */
export function buscarChatEntre(
  solicitanteId: number,
  contraparte: { refugioId: number } | { usuarioId: number },
) {
  return prisma.chat.findFirst({
    where: {
      fechaBaja: null,
      ...('refugioId' in contraparte ? { refugioId: contraparte.refugioId } : { refugioId: null }),
      participantes: { some: { usuarioId: solicitanteId, fechaBaja: null } },
      ...('usuarioId' in contraparte
        ? {
            AND: [
              { participantes: { some: { usuarioId: contraparte.usuarioId, fechaBaja: null } } },
            ],
          }
        : {}),
    },
    orderBy: { fechaAlta: 'asc' },
    select: { id: true },
  });
}

/** ¿Esta solicitud ya dejó su tarjeta en alguna sala? Evita repetirla en un reintento. */
export function buscarMensajeDeSolicitud(solicitudId: number) {
  return prisma.mensaje.findFirst({
    where: { tipo: 'SOLICITUD', solicitudId },
    select: { chatId: true },
  });
}

/**
 * La solicitud más reciente de la sala: la última tarjeta que se dejó en ella.
 *
 * Una conversación puede acumular varias solicitudes (dos mascotas del mismo refugio, un
 * segundo intento). La cabecera muestra la vigente, que es la última.
 */
export function buscarUltimaSolicitudDelChat(chatId: number) {
  return prisma.mensaje.findFirst({
    where: { chatId, tipo: 'SOLICITUD', solicitudId: { not: null } },
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    select: { solicitudId: true, fechaAlta: true },
  });
}

/**
 * Crea la sala de una solicitud con TODOS sus participantes, en una transacción.
 *
 * La fila de `UsuarioChat` de cada miembro del refugio es imprescindible: la autorización de
 * todo el módulo es la membresía, así que una sala sin ellas no aparecería en GUI-31 ni
 * dejaría entrar por REST ni por socket.
 *
 * `chat_tipo` NO se escribe: sus valores siguen sin definirse en MODELO_DATOS.md.
 */
export function crearChatDeSolicitud(datos: {
  solicitudId: number;
  refugioId: number | null;
  participantesIds: number[];
  creadoPor: number;
}) {
  return prisma.chat.create({
    data: {
      solicitudId: datos.solicitudId,
      refugioId: datos.refugioId,
      ...datosAlta(datos.creadoPor),
      participantes: {
        create: datos.participantesIds.map((usuarioId) => ({
          usuarioId,
          ...datosAlta(datos.creadoPor),
        })),
      },
    },
    select: { id: true },
  });
}

/** Miembros activos del refugio: son los que atienden la sala desde GUI-31. */
export function listarMiembrosDeRefugio(refugioId: number) {
  return prisma.usuario.findMany({
    where: { refugioId, fechaBaja: null },
    select: { id: true },
  });
}

/** Datos de la solicitud que pinta la tarjeta embebida y la cabecera de la sala. */
export function buscarSolicitudParaChat(solicitudId: number) {
  return prisma.solicitud.findUnique({
    where: { id: solicitudId },
    select: {
      id: true,
      fechaAlta: true,
      fechaRespuesta: true,
      fechaInicioTransito: true,
      fechaFinTransito: true,
      usuarioId: true,
      motivacion: true,
      tipoSolicitud: { select: { nombre: true } },
      historicoEstados: {
        where: { fechaBaja: null },
        orderBy: { fechaAlta: 'desc' },
        take: 1,
        select: { estadoSolicitud: { select: { nombre: true } } },
      },
      publicacion: {
        select: {
          id: true,
          imagenUrl: true,
          mascota: {
            select: {
              id: true,
              nombre: true,
              genero: true,
              fechaNacimiento: true,
              imagenUrl: true,
              refugioId: true,
              usuarioId: true,
              // La especie cuelga de la raza: `Mascota` no la tiene directa.
              raza: { select: { especie: { select: { nombre: true } } } },
            },
          },
        },
      },
    },
  });
}

/** Qué se está acusando: haber recibido los mensajes o haberlos leído. */
export type Acuse = 'entrega' | 'lectura';

/**
 * Adelanta la marca de entrega o de lectura del participante hasta `hasta`, y devuelve
 * cuántos mensajes ajenos quedaron cubiertos por ese avance.
 *
 * Es UNA escritura por sala en lugar del UPDATE masivo sobre `mensaje` que hacía el modelo
 * viejo, y no puede retroceder: si la marca guardada ya es posterior (llegó antes un acuse
 * de otro dispositivo) se deja como está y el conteo da 0.
 *
 * El conteo se hace ANTES de escribir, contra la marca vieja: es exactamente "cuántos
 * pasaron de pendientes a acusados en esta llamada", que es lo que el cliente necesita para
 * decidir si vale la pena avisarle a los demás dispositivos.
 *
 * `leido` de `Mensaje` se sigue poblando en el acuse de lectura por compatibilidad con
 * lecturas viejas de la columna; ninguna query del módulo la consulta.
 */
export async function acusarHasta(
  chatId: number,
  usuarioId: number,
  acuse: Acuse,
  hasta: Date,
): Promise<number> {
  const membresia = await prisma.usuarioChat.findFirst({
    where: { chatId, usuarioId, fechaBaja: null },
    select: { id: true, ultimaLectura: true, ultimaEntrega: true },
  });

  if (!membresia) return 0;

  const marcaActual = acuse === 'lectura' ? membresia.ultimaLectura : membresia.ultimaEntrega;

  if (marcaActual !== null && marcaActual >= hasta) return 0;

  const alcanzados = await prisma.mensaje.count({
    where: {
      chatId,
      usuarioId: { not: usuarioId },
      fechaAlta: { lte: hasta, ...(marcaActual === null ? {} : { gt: marcaActual }) },
    },
  });

  await prisma.usuarioChat.update({
    where: { id: membresia.id },
    data: {
      ...(acuse === 'lectura' ? { ultimaLectura: hasta } : { ultimaEntrega: hasta }),
      // La entrega es condición de la lectura: no se puede haber leído algo que no llegó.
      ...(acuse === 'lectura' &&
      (membresia.ultimaEntrega === null || membresia.ultimaEntrega < hasta)
        ? { ultimaEntrega: hasta }
        : {}),
      ...datosModificacion(usuarioId),
    },
  });

  if (acuse === 'lectura' && alcanzados > 0) {
    // Compatibilidad: la columna vieja sigue reflejando lo leído, aunque nada la lea.
    await prisma.mensaje.updateMany({
      where: {
        chatId,
        usuarioId: { not: usuarioId },
        leido: false,
        fechaAlta: { lte: hasta },
      },
      data: { leido: true },
    });
  }

  return alcanzados;
}

/** Fecha del último mensaje ajeno de la sala: el techo hasta el que se puede acusar. */
export async function ultimoMensajeAjeno(chatId: number, usuarioId: number) {
  return prisma.mensaje.findFirst({
    where: { chatId, usuarioId: { not: usuarioId } },
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    select: { fechaAlta: true },
  });
}

/**
 * Los últimos mensajes de la sala, para calcular en cuánto suele responder el contacto.
 *
 * Sólo se traen emisor y fecha: el cálculo no mira el contenido. El tope lo pone el service
 * — una sala sin cota podría tener miles de filas y el dato sólo necesita los últimos.
 */
export function ultimosMensajesParaRespuesta(chatId: number, limite: number) {
  return prisma.mensaje.findMany({
    where: { chatId },
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    take: limite,
    select: { usuarioId: true, fechaAlta: true },
  });
}

// ─────────────── La tarjeta de un aviso reclamado (HU-13.2) ───────────────

/**
 * Crea la sala de un reclamo con sus dos participantes, en una transacción.
 *
 * Sólo se llama cuando NO existe conversación entre las dos personas: si existe, el reclamo
 * deja su tarjeta ahí (ver `asegurarChatDeReclamo`), igual que hace una segunda solicitud.
 *
 * `refugioId` queda en `null` SIEMPRE: el aviso es de la persona que lo cargó, no de su
 * refugio (ver `animales-perdidos.service.ts`), así que la sala es entre personas y las dos
 * la ven desde su perfil personal.
 *
 * `chat_tipo` NO se escribe: sus valores siguen sin definirse en MODELO_DATOS.md.
 */
export function crearChatDeReclamo(datos: {
  animalPerdidoId: number;
  participantesIds: number[];
  creadoPor: number;
}) {
  return prisma.chat.create({
    data: {
      animalPerdidoId: datos.animalPerdidoId,
      refugioId: null,
      ...datosAlta(datos.creadoPor),
      participantes: {
        create: datos.participantesIds.map((usuarioId) => ({
          usuarioId,
          ...datosAlta(datos.creadoPor),
        })),
      },
    },
    select: { id: true },
  });
}

/**
 * ¿Este aviso ya dejó su tarjeta en esta sala?
 *
 * Es la idempotencia del reclamo: el botón "Enviar mensaje" no se esconde después del
 * primero, así que volver a tocarlo tiene que devolver la misma conversación sin repetir la
 * tarjeta. Es por (aviso, sala) y no por aviso a secas: el mismo aviso reclamado por cinco
 * personas deja cinco tarjetas, una en la conversación de cada una con el reportante.
 */
export function buscarMensajeDeReclamo(animalPerdidoId: number, chatId: number) {
  return prisma.mensaje.findFirst({
    where: { tipo: 'ANIMAL_PERDIDO', animalPerdidoId, chatId },
    select: { chatId: true },
  });
}

/** Datos del aviso que pinta la tarjeta embebida y la cabecera de la sala. */
export function buscarAvisoParaChat(animalPerdidoId: number) {
  return prisma.animalPerdido.findUnique({
    where: { id: animalPerdidoId },
    select: {
      id: true,
      nombre: true,
      descripcion: true,
      imagenUrl: true,
      provincia: true,
      localidad: true,
      referencia: true,
      fechaSuceso: true,
      fechaAlta: true,
      fechaBaja: true,
      usuarioReportanteId: true,
      estadoAnimalPerdido: { select: { id: true, nombre: true } },
      especie: { select: { nombre: true } },
    },
  });
}

/**
 * El aviso de la ÚLTIMA tarjeta de aviso de la sala, con su fecha.
 *
 * Mismo criterio que `buscarUltimaSolicitudDelChat`: la cabecera nombra lo vigente, que es lo
 * último que se dejó en la conversación. La fecha sale para poder compararla con la de la
 * última solicitud, porque una sala puede tener las dos cosas y el subtítulo muestra una.
 */
export function buscarUltimoAvisoDelChat(chatId: number) {
  return prisma.mensaje.findFirst({
    where: { chatId, tipo: 'ANIMAL_PERDIDO', animalPerdidoId: { not: null } },
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    select: { animalPerdidoId: true, fechaAlta: true },
  });
}

// ─────────────── Tarjetas que manda una persona: mascota y ubicación del refugio ───────────────

/** De quién tiene que ser una mascota para poder compartirla en la sala. */
export type Contraparte = { refugioId: number } | { usuarioId: number };

/**
 * Las mascotas "de la contraparte": las de su refugio, o las PERSONALES de esa persona. Una
 * mascota que alguien publicó a nombre de su refugio no es suya en una charla personal: es del
 * refugio, igual que en `shared/ambito.ts`.
 */
function deLaContraparte(contraparte: Contraparte) {
  return 'refugioId' in contraparte
    ? { refugioId: contraparte.refugioId }
    : { usuarioId: contraparte.usuarioId, refugioId: null };
}

/**
 * Lo que pinta la tarjeta de una mascota compartida y la fila de la lista para elegirla: los
 * datos principales, el estado vigente y la publicación activa (que es a donde lleva "Ver
 * mascota").
 */
const MASCOTA_PARA_CHAT = {
  id: true,
  nombre: true,
  fechaNacimiento: true,
  genero: true,
  tamanio: true,
  imagenUrl: true,
  raza: { select: { nombre: true, especie: { select: { nombre: true } } } },
  historicoEstados: {
    where: { fechaBaja: null },
    orderBy: { fechaAlta: 'desc' },
    take: 1,
    select: { estadoMascota: { select: { nombre: true } } },
  },
  publicaciones: {
    where: { fechaBaja: null },
    orderBy: { fechaAlta: 'desc' },
    take: 1,
    select: { id: true, imagenUrl: true },
  },
} as const;

/**
 * Las mascotas que el usuario puede compartir en esta sala: las que tiene en favoritos y son
 * de la contraparte, de la guardada más reciente a la más vieja (el orden de Favoritos).
 *
 * Los mismos filtros que el listado de favoritos: favorito activo y mascota no eliminada.
 */
export function listarMascotasCompartibles(usuarioId: number, contraparte: Contraparte) {
  return prisma.favorito.findMany({
    where: {
      usuarioId,
      fechaBaja: null,
      mascota: { fechaBaja: null, ...deLaContraparte(contraparte) },
    },
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    select: { mascota: { select: MASCOTA_PARA_CHAT } },
  });
}

/** ¿Esta mascota está en los favoritos del usuario y es de la contraparte? */
export function buscarFavoritoCompartible(
  usuarioId: number,
  mascotaId: number,
  contraparte: Contraparte,
) {
  return prisma.favorito.findFirst({
    where: {
      usuarioId,
      mascotaId,
      fechaBaja: null,
      mascota: { fechaBaja: null, ...deLaContraparte(contraparte) },
    },
    select: { id: true },
  });
}

/**
 * Una mascota del refugio, no eliminada y con una publicación activa. Sólo las publicadas
 * porque la tarjeta lleva a la publicación: una sin publicar no tendría a dónde llevar.
 */
function publicadaDelRefugio(refugioId: number) {
  return { refugioId, fechaBaja: null, publicaciones: { some: { fechaBaja: null } } };
}

/**
 * Las mascotas que el REFUGIO puede compartir en una charla con un adoptante: las suyas que
 * están publicadas, de la más nueva a la más vieja.
 */
export function listarMascotasPublicadasDeRefugio(refugioId: number) {
  return prisma.mascota.findMany({
    where: publicadaDelRefugio(refugioId),
    orderBy: [{ fechaAlta: 'desc' }, { id: 'desc' }],
    select: MASCOTA_PARA_CHAT,
  });
}

/** ¿Esta mascota es del refugio y está publicada? */
export function buscarMascotaPublicadaDeRefugio(refugioId: number, mascotaId: number) {
  return prisma.mascota.findFirst({
    where: { id: mascotaId, ...publicadaDelRefugio(refugioId) },
    select: { id: true },
  });
}

/**
 * La mascota de una tarjeta, resuelta en el momento del pedido: si la adoptaron o se despublicó
 * después de compartirla, la tarjeta lo muestra. Trae también las eliminadas —la tarjeta queda
 * en la conversación, como la de un aviso eliminado—.
 */
export function buscarMascotaParaChat(mascotaId: number) {
  return prisma.mascota.findUnique({
    where: { id: mascotaId },
    select: { ...MASCOTA_PARA_CHAT, fechaBaja: true },
  });
}

/** Lo que pinta la tarjeta de la ubicación: sale del perfil del refugio, en cada pedido. */
export function buscarRefugioParaUbicacion(refugioId: number) {
  return prisma.refugio.findUnique({
    where: { id: refugioId },
    select: {
      id: true,
      nombre: true,
      imagenUrl: true,
      calleAltura: true,
      localidad: true,
      provincia: true,
      mapaUrl: true,
    },
  });
}
