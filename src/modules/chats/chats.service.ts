/**
 * Chat: listado de conversaciones (HU-5.1, GUI-08 / GUI-31) y sala (HU-5.2, GUI-14).
 *
 * El listado es sólo lectura y NUNCA marca nada como leído: eso pasa al abrir la sala, con
 * su propio endpoint. Las salas las abren otros módulos a través de este: la solicitud de
 * adopción (`asegurarChatDeSolicitud`) y el reclamo de un aviso de animal perdido
 * (`asegurarChatDeReclamo`, HU-13.2).
 *
 * RENDIMIENTO del listado: traer el último mensaje y el conteo de no leídos chat por chat
 * sería un N+1 sobre una tabla sin cota. En vez de eso se hacen cuatro queries de tamaño
 * fijo, en dos tandas paralelas, y el cruce se resuelve en memoria con Maps por `chatId`. La
 * cantidad de queries no depende de cuántos chats tenga el usuario.
 *
 * LEÍDO Y ENTREGADO son una comparación de fechas contra `UsuarioChat`, no un booleano de
 * `Mensaje`: cada participante guarda hasta dónde tiene la sala leída y recibida. Un mensaje
 * está entregado cuando TODOS los que no lo emitieron lo recibieron, y leído cuando todos lo
 * leyeron. Así el contador no se rompe con tres o más personas y se puede distinguir el
 * segundo tilde del doble tilde pintado.
 *
 * No se escribe en `logAuditoria` en ninguna de las dos HU: leer no es una operación
 * crítica, y enviar un mensaje ya queda registrado de forma permanente en `mensaje`, que es
 * append-only por definición del modelo.
 */
import type { TipoMensaje } from '@prisma/client';
import { AppError } from '../../middlewares/errorHandler';
import type { Ambito } from '../../shared/ambito';
import { USUARIO_SISTEMA_ID } from '../../shared/auditoria';
import { borrarImagenes, guardarImagenes } from '../../shared/storage';
import { clasificarAdjuntos, esMimeDeVideo, tipoDeUrl } from '../../shared/adjuntos';
import { firmarUrlArchivo, firmarUrlsArchivo } from '../../shared/urlFirmada';
import { etiquetaUbicacion } from '../../shared/ubicacion';
import { aFechaISO } from '../../shared/validation/dates';
import { estaEnLinea } from '../../websockets/presencia';
import * as emisor from '../../websockets/emisor';
import { LIMITES } from '../../shared/validation/limits';
import * as notificaciones from '../notificaciones/notificaciones.service';
import type {
  AvisoEnChatDto,
  CabeceraChatDto,
  ConversacionDto,
  ContactoChatDto,
  EnviarMensajeDto,
  EntregadosDto,
  HistorialMensajesDto,
  HistorialQuery,
  LeidosDto,
  ListaChatsDto,
  MascotaEnChatDto,
  MascotasCompartiblesDto,
  MensajeCitadoDto,
  MensajeDto,
  MensajeEliminadoDto,
  SolicitudEnChatDto,
  UbicacionRefugioEnChatDto,
} from './chats.dto';
import * as repo from './chats.repository';
import type { UltimoMensajeFila } from './chats.repository';

/** Las fotos de chat van con el resto de los archivos subidos, en su propia subcarpeta. */
const SUBCARPETA_FOTOS = 'chats';

/**
 * Cuántos mensajes se miran para estimar en cuánto responde el contacto, y cuántas
 * respuestas hacen falta para animarse a decirlo. Con una sola no hay tendencia: un
 * "responde en ~2 h" basado en un caso es una promesa inventada.
 */
const MENSAJES_PARA_RESPUESTA = 60;
const MINIMO_RESPUESTAS = 2;

type MembresiaConChat = Awaited<ReturnType<typeof repo.listarChatsActivosDeUsuario>>[number];

/** El DTO más su clave de orden como Date, para no ordenar comparando strings. */
interface FilaOrdenable {
  conversacion: ConversacionDto;
  orden: Date;
}

/**
 * Resuelve el otro lado de la conversación.
 *
 * Regla de `Chat.refugioId` (docs/api-chats.md): el refugio es la contraparte SALVO que
 * quien mira sea justamente miembro de ese refugio, en cuyo caso la contraparte es la
 * persona del otro lado. Es simétrico — el adoptante ve al refugio, el refugio ve al
 * adoptante — y sobrevive a la rotación de personal: si quien atendió se va, el adoptante
 * sigue viendo el nombre del refugio y no el de un desconocido.
 *
 * Devuelve `null` cuando no queda ningún participante activo además del usuario: la fila no
 * se puede pintar (no hay nombre ni avatar) y el service la omite.
 */
function resolverContacto(
  chat: MembresiaConChat['chat'],
  refugioDelUsuario: number | null,
): ContactoChatDto | null {
  const { refugio } = chat;

  if (refugio && refugio.id !== refugioDelUsuario) {
    return {
      tipo: 'REFUGIO',
      id: refugio.id,
      nombre: refugio.nombre,
      imagenUrl: refugio.imagenUrl,
      activo: refugio.fechaBaja === null,
    };
  }

  // `participantes` ya viene filtrado por el repository a los activos distintos de quien
  // pregunta, así que el primero ES el otro lado.
  const otro = chat.participantes[0]?.usuario;

  if (!otro) return null;

  return {
    tipo: 'USUARIO',
    id: otro.id,
    nombre: `${otro.nombre} ${otro.apellido}`,
    imagenUrl: otro.imagenUrl,
    activo: otro.fechaBaja === null,
  };
}

/** Se dio de baja y no fue su autor: lo ocultó un administrador. */
function ocultoPorModeracion(mensaje: {
  usuarioId: number;
  fechaBaja?: Date | null;
  usuarioBaja?: number | null;
}): boolean {
  return mensaje.fechaBaja != null && mensaje.usuarioBaja !== mensaje.usuarioId;
}

function aConversacion(
  membresia: MembresiaConChat,
  usuarioId: number,
  refugioDelUsuario: number | null,
  ultimos: Map<number, UltimoMensajeFila>,
  noLeidos: Map<number, number>,
): FilaOrdenable | null {
  const { chat } = membresia;
  const contacto = resolverContacto(chat, refugioDelUsuario);

  if (!contacto) return null;

  const ultimo = ultimos.get(chat.id);

  // Una sala sin mensajes se ordena por su fecha de creación: es lo último que pasó en ella.
  const orden = ultimo?.fechaAlta ?? chat.fechaAlta;

  // Un último mensaje eliminado no muestra nada de lo que decía, igual que en la sala.
  const eliminado = ultimo?.fechaBaja != null;
  const imagenUrl = eliminado ? null : (ultimo?.imagenUrl ?? null);

  return {
    orden,
    conversacion: {
      chatId: chat.id,
      contacto,
      ultimoMensaje: ultimo
        ? {
            contenido: eliminado ? '' : ultimo.contenido,
            fecha: ultimo.fechaAlta.toISOString(),
            esMio: ultimo.usuarioId === usuarioId,
            tieneImagen: imagenUrl !== null,
            tieneVideo: imagenUrl !== null && tipoDeUrl(imagenUrl) === 'VIDEO',
            tipo: ultimo.tipo,
            eliminado,
            eliminadoPorModeracion: ocultoPorModeracion(ultimo),
          }
        : null,
      noLeidos: noLeidos.get(chat.id) ?? 0,
      fechaUltimaActividad: orden.toISOString(),
    },
  };
}

/**
 * A qué perfil del usuario pertenece una conversación (ver `shared/ambito.ts`): las que
 * tienen de contraparte institucional a SU refugio son del refugio; todas las demás
 * (con otro refugio o entre personas) son personales.
 */
function ambitoDelChat(refugioDelChat: number | null, refugioDelUsuario: number | null): Ambito {
  return refugioDelChat !== null && refugioDelChat === refugioDelUsuario ? 'REFUGIO' : 'PERSONAL';
}

/**
 * Guard de las rutas de sala: una conversación del otro perfil no se abre, igual que no
 * aparece en el listado. Si la sala no existe se deja pasar: el guard de participación de
 * cada caso de uso ya responde por eso.
 */
export async function exigirChatDelAmbito(
  usuarioId: number,
  chatId: number,
  ambito: Ambito,
): Promise<void> {
  const [chat, usuario] = await Promise.all([
    repo.buscarRefugioDeChat(chatId),
    repo.buscarRefugioDeUsuario(usuarioId),
  ]);

  if (chat && ambitoDelChat(chat.refugioId, usuario?.refugioId ?? null) !== ambito) {
    throw new AppError(
      'AMBITO_NO_PERMITIDO',
      'Esta conversación es de tu otro perfil. Cambiá de vista para abrirla',
      403,
    );
  }
}

export async function listarConversaciones(
  usuarioId: number,
  ambito: Ambito,
): Promise<ListaChatsDto> {
  const [todas, usuario] = await Promise.all([
    repo.listarChatsActivosDeUsuario(usuarioId),
    repo.buscarRefugioDeUsuario(usuarioId),
  ]);

  const refugioDelUsuario = usuario?.refugioId ?? null;

  // Cada perfil ve solo sus conversaciones: las del refugio no se mezclan con las personales.
  const membresias = todas.filter(
    (membresia) => ambitoDelChat(membresia.chat.refugioId, refugioDelUsuario) === ambito,
  );

  // Sin conversaciones el empty state es un estado normal de la pantalla, no un error — y
  // además evita mandar dos queries con una lista de ids vacía.
  if (membresias.length === 0) {
    return { total: 0, chats: [] };
  }

  const chatIds = membresias.map((membresia) => membresia.chatId);

  const [ultimos, conteos] = await Promise.all([
    repo.ultimoMensajePorChat(chatIds),
    repo.contarNoLeidosPorChat(usuarioId, chatIds),
  ]);

  const ultimoPorChat = new Map(ultimos.map((fila) => [fila.chatId, fila]));
  const noLeidosPorChat = new Map(conteos.map((fila) => [fila.chatId, fila.noLeidos]));

  const filas = membresias
    .map((membresia) =>
      aConversacion(membresia, usuarioId, refugioDelUsuario, ultimoPorChat, noLeidosPorChat),
    )
    // Un chat sin contraparte activa es un dato inconsistente, no un caso de negocio: se
    // omite en vez de romper la pantalla entera, igual que en el listado de favoritos.
    .filter((fila): fila is FilaOrdenable => fila !== null);

  filas.sort((a, b) => b.orden.getTime() - a.orden.getTime());

  const chats = filas.map((fila) => fila.conversacion);

  // El total sale de la misma lista ya filtrada, para que el badge de la pestaña no pueda
  // discrepar de lo que se ve en el listado.
  return { total: chats.length, chats };
}

// ─────────────── HU-5.2 · Sala de conversación ───────────────

/**
 * Guard de toda la HU: sin fila activa en `UsuarioChat` no se entra a la sala.
 *
 * Es autorización por participación y no por rol, igual que el listado: quién puede leer una
 * conversación lo define haber sido puesto en ella, no ser adoptante o refugio. Lo usan el
 * historial, el marcado de leídos y `chat:unirse` del socket.
 *
 * 403 y no 404 a propósito: la sala existe, lo que falta es acceso. Devolver 404 para no
 * revelar su existencia sería contraproducente acá — el id sale del propio listado del
 * usuario, así que un 404 confundiría un chat ajeno con uno borrado.
 */
export async function exigirParticipante(usuarioId: number, chatId: number): Promise<void> {
  const membresia = await repo.buscarMembresiaActiva(usuarioId, chatId);

  if (!membresia) {
    throw new AppError('SIN_ACCESO_AL_CHAT', 'No tenés acceso a esta conversación', 403);
  }
}

type SalaConContacto = NonNullable<Awaited<ReturnType<typeof repo.buscarSalaConContacto>>>;

/** Igual que `exigirParticipante` pero trayendo la sala, para no repetir la query. */
async function exigirSala(usuarioId: number, chatId: number): Promise<SalaConContacto> {
  const sala = await repo.buscarSalaConContacto(usuarioId, chatId);

  if (!sala) {
    throw new AppError('SIN_ACCESO_AL_CHAT', 'No tenés acceso a esta conversación', 403);
  }

  return sala;
}

/** Hasta dónde tiene la sala leída y recibida un participante. */
interface MarcaParticipante {
  usuarioId: number;
  ultimaLectura: Date | null;
  ultimaEntrega: Date | null;
}

/** El mensaje citado por una respuesta, como lo trae el `include` del repository. */
interface CitaFila {
  id: number;
  usuarioId: number;
  contenido: string;
  imagenes: string[];
  tipo: TipoMensaje;
  fechaBaja: Date | null;
}

/** La fila de `mensaje` que este módulo devuelve al cliente. */
interface MensajeFila {
  id: number;
  chatId: number;
  contenido: string;
  imagenUrl: string | null;
  imagenes: string[];
  tipo: TipoMensaje;
  solicitudId: number | null;
  animalPerdidoId: number | null;
  usuarioId: number;
  fechaAlta: Date;
  /** Opcionales: las filas que no pasan por el `include` de la cita (tarjetas) no los traen. */
  mascotaId?: number | null;
  fechaBaja?: Date | null;
  usuarioBaja?: number | null;
  mensajeRespondido?: CitaFila | null;
}

/**
 * Las tarjetas que resolvió quien arma el DTO. Cada una viaja sólo en el mensaje que la
 * anuncia: `aMensajeDto` descarta la que no corresponde a su tipo o a su id.
 */
interface TarjetasDelMensaje {
  solicitud?: SolicitudEnChatDto | null;
  aviso?: AvisoEnChatDto | null;
  mascota?: MascotaEnChatDto | null;
  ubicacion?: UbicacionRefugioEnChatDto | null;
}

/**
 * Las tarjetas que emite SISTEMA. Las demás (`TEXTO`, `MASCOTA`, `UBICACION_REFUGIO`) las
 * escribe una persona de la sala: van de su lado y su autor las puede eliminar.
 */
const TIPOS_DE_SISTEMA: readonly TipoMensaje[] = [
  'SOLICITUD',
  'SOLICITUD_ESTADO',
  'ANIMAL_PERDIDO',
];

/**
 * Lo que la respuesta muestra del mensaje citado. Si el citado se eliminó, la cita lo dice y
 * no lleva nada de lo que decía: ni el texto ni la miniatura.
 */
function aCita(cita: CitaFila): MensajeCitadoDto {
  if (cita.fechaBaja !== null) {
    return {
      id: cita.id,
      usuarioId: cita.usuarioId,
      contenido: '',
      adjunto: null,
      eliminado: true,
    };
  }

  const adjuntos = clasificarAdjuntos(cita.imagenes);
  const primero = adjuntos[0];

  return {
    id: cita.id,
    usuarioId: cita.usuarioId,
    contenido: cita.contenido,
    adjunto: primero
      ? {
          tipo: primero.tipo,
          cantidad: adjuntos.length,
          // Firmada como cualquier adjunto de la sala. Un video no tiene miniatura: el
          // servidor no genera fotogramas.
          miniaturaUrl: primero.tipo === 'IMAGEN' ? firmarUrlArchivo(primero.url) : null,
        }
      : null,
    eliminado: false,
  };
}

/**
 * Estado de entrega de un mensaje según las marcas de la sala.
 *
 * Se mira a TODOS los participantes menos el autor: un mensaje está entregado cuando le
 * llegó a todos los demás y leído cuando todos los demás lo leyeron. `fechaLectura` es la
 * marca del ÚLTIMO en leerlo, que es el momento en que el mensaje pasó a estar leído para la
 * sala entera. En una conversación de dos —el único caso hoy— "todos los demás" es una sola
 * persona y esto se reduce a comparar contra su marca.
 *
 * Sin nadie más en la sala no hay a quién entregarle: queda sin entregar, que es honesto.
 */
function acuseDe(
  mensaje: { usuarioId: number; fechaAlta: Date },
  marcas: MarcaParticipante[],
): { entregado: boolean; leido: boolean; fechaLectura: string | null } {
  const destinatarios = marcas.filter((marca) => marca.usuarioId !== mensaje.usuarioId);

  if (destinatarios.length === 0) {
    return { entregado: false, leido: false, fechaLectura: null };
  }

  const cubre = (marca: Date | null): boolean => marca !== null && marca >= mensaje.fechaAlta;

  const leido = destinatarios.every((destinatario) => cubre(destinatario.ultimaLectura));

  // Leído implica entregado aunque la marca de entrega se haya perdido: no se puede leer
  // algo que no llegó.
  const entregado =
    leido || destinatarios.every((destinatario) => cubre(destinatario.ultimaEntrega));

  const fechaLectura = leido
    ? new Date(
        Math.max(...destinatarios.map((destinatario) => destinatario.ultimaLectura!.getTime())),
      ).toISOString()
    : null;

  return { entregado, leido, fechaLectura };
}

function aMensajeDto(
  mensaje: MensajeFila,
  marcas: MarcaParticipante[],
  tarjetas: TarjetasDelMensaje = {},
): MensajeDto {
  const { solicitud = null, aviso = null, mascota = null, ubicacion = null } = tarjetas;

  // Un mensaje eliminado viaja vacío: el hecho sí, nada de lo que decía. Tampoco sus
  // adjuntos, porque con la URL firmada en la mano se podrían seguir abriendo hasta que venza.
  const eliminado = mensaje.fechaBaja != null;
  const imagenes = eliminado ? [] : mensaje.imagenes;

  return {
    id: mensaje.id,
    chatId: mensaje.chatId,
    contenido: eliminado ? '' : mensaje.contenido,
    // Los adjuntos de una conversación son privados: la URL sale firmada y vence. El tipo se
    // clasifica ANTES de firmar, porque la firma le agrega query params y `tipoDeUrl` mira la
    // extensión del final.
    imagenUrl: eliminado ? null : firmarUrlArchivo(mensaje.imagenUrl),
    imagenes: firmarUrlsArchivo(imagenes),
    adjuntos: clasificarAdjuntos(imagenes).map((adjunto) => ({
      ...adjunto,
      url: firmarUrlArchivo(adjunto.url) ?? adjunto.url,
    })),
    usuarioId: mensaje.usuarioId,
    tipo: mensaje.tipo,
    ...acuseDe(mensaje, marcas),
    // La tarjeta sólo viaja en el mensaje que la anuncia: el que la pide resuelve la de cada
    // mensaje (ver `listarHistorial`). El aviso de estado la lleva también, para mostrar la
    // mascota con su foto.
    solicitud:
      (mensaje.tipo === 'SOLICITUD' || mensaje.tipo === 'SOLICITUD_ESTADO') &&
      solicitud !== null &&
      solicitud.id === mensaje.solicitudId
        ? solicitud
        : null,
    // Mismo criterio que la solicitud: la tarjeta viaja sólo en el mensaje que la anuncia.
    aviso:
      mensaje.tipo === 'ANIMAL_PERDIDO' && aviso !== null && aviso.id === mensaje.animalPerdidoId
        ? aviso
        : null,
    // Las que manda una persona, igual; salvo que un eliminado no muestra la suya: en su lugar
    // va sólo el aviso, como con el texto.
    mascota:
      !eliminado &&
      mensaje.tipo === 'MASCOTA' &&
      mascota !== null &&
      mascota.id === mensaje.mascotaId
        ? mascota
        : null,
    ubicacion: !eliminado && mensaje.tipo === 'UBICACION_REFUGIO' ? ubicacion : null,
    eliminado,
    eliminadoPorModeracion: ocultoPorModeracion(mensaje),
    // Un eliminado tampoco muestra a qué respondía: en su lugar va sólo el aviso.
    respondeA: eliminado || !mensaje.mensajeRespondido ? null : aCita(mensaje.mensajeRespondido),
    fechaAlta: mensaje.fechaAlta.toISOString(),
  };
}

/** Resumen de la solicitud para la tarjeta embebida y el subtítulo de la cabecera. */
function aSolicitudEnChat(
  solicitud: NonNullable<Awaited<ReturnType<typeof repo.buscarSolicitudParaChat>>>,
): SolicitudEnChatDto {
  const { mascota } = solicitud.publicacion;

  return {
    id: solicitud.id,
    usuarioId: solicitud.usuarioId,
    tipo: solicitud.tipoSolicitud.nombre,
    // Sin estado vigente la solicitud está inconsistente; se informa como pendiente en vez
    // de romper la sala entera, igual que el listado omite un chat sin contraparte.
    estado: solicitud.historicoEstados[0]?.estadoSolicitud.nombre ?? 'Pendiente',
    fechaAlta: solicitud.fechaAlta.toISOString(),
    fechaRespuesta: solicitud.fechaRespuesta?.toISOString() ?? null,
    transito:
      solicitud.fechaInicioTransito && solicitud.fechaFinTransito
        ? {
            fechaInicio: aFechaISO(solicitud.fechaInicioTransito),
            fechaFin: aFechaISO(solicitud.fechaFinTransito),
          }
        : null,
    mascota: {
      id: mascota.id,
      nombre: mascota.nombre,
      especie: mascota.raza.especie.nombre,
      genero: mascota.genero,
      fechaNacimiento: mascota.fechaNacimiento?.toISOString() ?? null,
      // La foto de la publicación manda sobre la de la mascota: es la que el adoptante vio.
      imagenUrl: solicitud.publicacion.imagenUrl ?? mascota.imagenUrl,
    },
  };
}

/** Resumen del aviso para la tarjeta embebida y la cabecera de la sala de reencuentro. */
function aAvisoEnChat(
  aviso: NonNullable<Awaited<ReturnType<typeof repo.buscarAvisoParaChat>>>,
): AvisoEnChatDto {
  return {
    id: aviso.id,
    nombre: aviso.nombre,
    especie: aviso.especie?.nombre ?? null,
    estado: aviso.estadoAnimalPerdido.nombre,
    imagenUrl: aviso.imagenUrl,
    // Mismo formato que el portal: «referencia, localidad - provincia».
    ubicacion: etiquetaUbicacion({
      calleAltura: aviso.referencia,
      localidad: aviso.localidad,
      provincia: aviso.provincia,
    }),
    // Sólo el día, como en el portal: con hora, un día cargado en Argentina podría mostrarse
    // como el anterior en otra zona horaria.
    fechaSuceso: aviso.fechaSuceso ? aFechaISO(aviso.fechaSuceso) : null,
    fechaAlta: aviso.fechaAlta.toISOString(),
  };
}

type MascotaParaChat = NonNullable<Awaited<ReturnType<typeof repo.buscarMascotaParaChat>>>;

/**
 * La mascota para su tarjeta y para la lista de compartibles. La foto de la publicación manda
 * sobre la de la mascota, como en la solicitud: es la que se vio en el feed.
 */
function aMascotaEnChat(
  mascota: Omit<MascotaParaChat, 'fechaBaja'> & { fechaBaja?: Date | null },
): MascotaEnChatDto {
  const publicacion = mascota.publicaciones[0];

  return {
    id: mascota.id,
    nombre: mascota.nombre,
    especie: mascota.raza.especie.nombre,
    raza: mascota.raza.nombre,
    genero: mascota.genero,
    tamanio: mascota.tamanio,
    // Sólo el día, como en Favoritos: con hora, un día cargado en Argentina podría mostrarse
    // como el anterior en otra zona horaria.
    fechaNacimiento: mascota.fechaNacimiento ? aFechaISO(mascota.fechaNacimiento) : null,
    imagenUrl: publicacion?.imagenUrl ?? mascota.imagenUrl,
    estado: mascota.historicoEstados[0]?.estadoMascota.nombre ?? null,
    // Una mascota eliminada no tiene a dónde llevar, aunque le quede una publicación colgada.
    publicacionId: mascota.fechaBaja ? null : (publicacion?.id ?? null),
  };
}

type RefugioParaUbicacion = NonNullable<
  Awaited<ReturnType<typeof repo.buscarRefugioParaUbicacion>>
>;

/** La ubicación del refugio para su tarjeta: la dirección con el formato de siempre y el link. */
function aUbicacionRefugio(refugio: RefugioParaUbicacion): UbicacionRefugioEnChatDto {
  return {
    refugioId: refugio.id,
    nombre: refugio.nombre,
    imagenUrl: refugio.imagenUrl,
    ubicacion: etiquetaUbicacion({
      calleAltura: refugio.calleAltura,
      localidad: refugio.localidad,
      provincia: refugio.provincia,
    }),
    mapaUrl: refugio.mapaUrl,
  };
}

/**
 * Cuántos minutos suele tardar el contacto en responder en esta sala.
 *
 * Se recorre la conversación de atrás para adelante y se mide cada vez que el contacto
 * contesta: del primer mensaje nuestro sin responder hasta su respuesta. Se toma la MEDIANA
 * y no el promedio porque una sola respuesta al otro día —dormir, un fin de semana— corre el
 * promedio a un número que no describe nada.
 *
 * Mirando sólo los últimos mensajes de la sala: es un dato orientativo y la tabla no tiene
 * cota. Con menos de dos respuestas devuelve `null`, y el cliente no muestra la leyenda: es
 * preferible no decir nada a inventar una expectativa con un solo dato.
 */
function minutosDeRespuesta(
  mensajes: { usuarioId: number; fechaAlta: Date }[],
  contactoId: number,
): number | null {
  // El repository los devuelve del más nuevo al más viejo; acá se necesita el orden natural.
  const cronologicos = [...mensajes].reverse();

  const demoras: number[] = [];
  let preguntaPendiente: Date | null = null;

  for (const mensaje of cronologicos) {
    if (mensaje.usuarioId === contactoId) {
      if (preguntaPendiente !== null) {
        demoras.push(mensaje.fechaAlta.getTime() - preguntaPendiente.getTime());
        preguntaPendiente = null;
      }
      continue;
    }

    // Varios mensajes seguidos nuestros cuentan como una sola espera: la que arranca con el
    // primero, que es cuando el contacto podría haber contestado.
    preguntaPendiente ??= mensaje.fechaAlta;
  }

  if (demoras.length < MINIMO_RESPUESTAS) return null;

  demoras.sort((a, b) => a - b);
  const medio = Math.floor(demoras.length / 2);
  const mediana =
    demoras.length % 2 === 0 ? (demoras[medio - 1]! + demoras[medio]!) / 2 : demoras[medio]!;

  // Nunca 0: "responde en 0 minutos" se lee como un error, y por debajo del minuto el dato
  // no aporta nada.
  return Math.max(1, Math.round(mediana / 60_000));
}

/**
 * De qué se está hablando en la sala: de la solicitud o del aviso.
 *
 * Una conversación puede tener las dos tarjetas desde que el reclamo de un aviso entra en la
 * sala que ya existía con esa persona (HU-13.2), y el subtítulo de la cabecera muestra una. Se
 * elige la **más reciente**, que es la misma regla que ya regía para dos solicitudes en la
 * misma sala: lo vigente es la última tarjeta.
 *
 * El backend decide y el cliente obedece, para que la regla no quede escrita en dos lugares.
 */
function contextoVigente(
  fechaSolicitud: Date | null,
  fechaAviso: Date | null,
): 'SOLICITUD' | 'ANIMAL_PERDIDO' | null {
  if (fechaAviso === null) return fechaSolicitud === null ? null : 'SOLICITUD';
  if (fechaSolicitud === null) return 'ANIMAL_PERDIDO';

  return fechaAviso >= fechaSolicitud ? 'ANIMAL_PERDIDO' : 'SOLICITUD';
}

/**
 * Cabecera de la sala: contacto resuelto y su presencia.
 *
 * Un chat sin contraparte activa se trata como inexistente en vez de devolver una cabecera a
 * medio pintar. Es el mismo criterio con el que el listado lo omite, sólo que acá el usuario
 * pidió esta sala en particular, así que corresponde decírselo.
 */
export async function obtenerCabecera(usuarioId: number, chatId: number): Promise<CabeceraChatDto> {
  const sala = await exigirSala(usuarioId, chatId);
  const refugio = await repo.buscarRefugioDeUsuario(usuarioId);
  const contacto = resolverContacto(sala.chat, refugio?.refugioId ?? null);

  if (!contacto) {
    throw new AppError('CHAT_SIN_CONTACTO', 'Esta conversación ya no tiene contraparte', 404);
  }

  const [ultimos, ultimaSolicitud, ultimoAviso] = await Promise.all([
    repo.ultimosMensajesParaRespuesta(chatId, MENSAJES_PARA_RESPUESTA),
    repo.buscarUltimaSolicitudDelChat(chatId),
    repo.buscarUltimoAvisoDelChat(chatId),
  ]);

  // La cabecera nombra la solicitud VIGENTE de la sala —la última tarjeta—, no la que la
  // abrió: una conversación con un refugio acumula pedidos y `chat.solicitudId` es sólo el
  // primero.
  const solicitud =
    ultimaSolicitud?.solicitudId == null
      ? null
      : await repo.buscarSolicitudParaChat(ultimaSolicitud.solicitudId);

  // Lo mismo con el aviso: la sala puede tener las dos tarjetas desde que el reclamo entra en
  // la conversación que ya existía con esa persona.
  const avisoFila =
    ultimoAviso?.animalPerdidoId == null
      ? null
      : await repo.buscarAvisoParaChat(ultimoAviso.animalPerdidoId);

  // El tiempo de respuesta se mide contra QUIEN CONTESTA, que es una persona aunque la
  // contraparte se muestre como refugio: un refugio no emite mensajes, los emite su gente.
  const quienResponde = sala.chat.participantes[0]?.usuarioId ?? null;
  const bloqueado = sala.chat.bloqueos.length > 0;

  return {
    chatId: sala.chatId,
    contacto,
    // Un refugio es una institución, no una sesión: sólo las personas se conectan.
    enLinea: contacto.tipo === 'USUARIO' && !bloqueado && estaEnLinea(contacto.id),
    bloqueado,
    bloqueadoPorMi: bloqueoPropio(usuarioId, refugio?.refugioId ?? null, sala) !== undefined,
    minutosRespuesta: quienResponde === null ? null : minutosDeRespuesta(ultimos, quienResponde),
    solicitud: solicitud === null ? null : aSolicitudEnChat(solicitud),
    aviso: avisoFila === null ? null : aAvisoEnChat(avisoFila),
    contexto: contextoVigente(ultimaSolicitud?.fechaAlta ?? null, ultimoAviso?.fechaAlta ?? null),
  };
}

/**
 * Una página del historial, de la más reciente a la más vieja.
 *
 * Se pide una fila de más que el límite para saber si quedan mensajes anteriores sin una
 * segunda query de conteo; esa fila extra se descarta y su id no sale nunca al cliente.
 */
export async function listarHistorial(
  usuarioId: number,
  chatId: number,
  query: HistorialQuery,
): Promise<HistorialMensajesDto> {
  await exigirParticipante(usuarioId, chatId);

  // Un cursor de otra sala paginaría desde un punto arbitrario de esta: se corta antes.
  if (query.antesDe !== undefined) {
    const cursor = await repo.buscarMensajeDeChat(chatId, query.antesDe);

    if (!cursor) {
      throw new AppError('CURSOR_INVALIDO', 'No pudimos seguir cargando la conversación', 400);
    }
  }

  const [filas, marcas] = await Promise.all([
    repo.listarMensajes(chatId, query.limite, query.antesDe),
    repo.marcasDeParticipantes(chatId),
  ]);

  const hayMas = filas.length > query.limite;
  const pagina = hayMas ? filas.slice(0, query.limite) : filas;

  // Cada tarjeta de la página lleva SU solicitud o SU aviso. La conversación es entre las
  // partes, así que una misma página puede traer dos solicitudes, dos avisos o uno de cada uno:
  // resolver sólo la primera dejaba a las demás sin carga y el cliente no las dibujaba (el
  // aviso anterior "desaparecía" al reclamar otro). Se piden sólo las que la página trae: la
  // mayoría de las páginas son mensajes de texto y no pagan ninguna query.
  const idsDeSolicitud = new Set(
    pagina.flatMap((fila) =>
      (fila.tipo === 'SOLICITUD' || fila.tipo === 'SOLICITUD_ESTADO') && fila.solicitudId !== null
        ? [fila.solicitudId]
        : [],
    ),
  );
  const idsDeAviso = new Set(
    pagina.flatMap((fila) =>
      fila.tipo === 'ANIMAL_PERDIDO' && fila.animalPerdidoId !== null ? [fila.animalPerdidoId] : [],
    ),
  );

  // Lo mismo con las tarjetas que manda una persona. Las eliminadas no se resuelven: viajan
  // como el aviso, sin carga.
  const vigentes = pagina.filter((fila) => fila.fechaBaja == null);
  const idsDeMascota = new Set(
    vigentes.flatMap((fila) =>
      fila.tipo === 'MASCOTA' && fila.mascotaId !== null ? [fila.mascotaId] : [],
    ),
  );
  // La ubicación es siempre la del refugio de la sala: una sola consulta, aunque la página
  // traiga varias tarjetas.
  const hayUbicacion = vigentes.some((fila) => fila.tipo === 'UBICACION_REFUGIO');

  const [solicitudes, avisos, mascotas, ubicacion] = await Promise.all([
    Promise.all([...idsDeSolicitud].map((id) => repo.buscarSolicitudParaChat(id))),
    Promise.all([...idsDeAviso].map((id) => repo.buscarAvisoParaChat(id))),
    Promise.all([...idsDeMascota].map((id) => repo.buscarMascotaParaChat(id))),
    hayUbicacion ? ubicacionDeLaSala(chatId) : Promise.resolve(null),
  ]);

  const solicitudPorId = new Map(
    solicitudes.flatMap((fila) => (fila === null ? [] : [[fila.id, aSolicitudEnChat(fila)]])),
  );
  const avisoPorId = new Map(
    avisos.flatMap((fila) => (fila === null ? [] : [[fila.id, aAvisoEnChat(fila)]])),
  );
  const mascotaPorId = new Map(
    mascotas.flatMap((fila) => (fila === null ? [] : [[fila.id, aMascotaEnChat(fila)]])),
  );

  return {
    mensajes: pagina.map((fila) =>
      aMensajeDto(fila, marcas, {
        solicitud:
          fila.solicitudId === null ? null : (solicitudPorId.get(fila.solicitudId) ?? null),
        aviso:
          fila.animalPerdidoId === null ? null : (avisoPorId.get(fila.animalPerdidoId) ?? null),
        mascota: fila.mascotaId === null ? null : (mascotaPorId.get(fila.mascotaId) ?? null),
        ubicacion,
      }),
    ),
    hayMas,
    proximoCursor: hayMas ? (pagina[pagina.length - 1]?.id ?? null) : null,
  };
}

/**
 * Guard del mensaje que se cita al responder: tiene que ser de ESTA sala y de tipo TEXTO.
 *
 * Un id de otra sala dejaría leer, a través de la cita, un pedazo de una conversación ajena.
 * Las tarjetas (`SOLICITUD`, `ANIMAL_PERDIDO`) no se responden: no las escribió nadie de la
 * sala, y la cita no tendría qué mostrar.
 *
 * Un mensaje ya eliminado SÍ se acepta: el otro pudo eliminarlo mientras se escribía la
 * respuesta, y rechazarla haría perder lo escrito. La cita va a decir "Se eliminó este
 * mensaje", que es exactamente lo que pasó.
 */
async function exigirMensajeRespondible(chatId: number, mensajeId: number): Promise<void> {
  const citado = await repo.buscarMensajeDeChat(chatId, mensajeId);

  if (!citado || citado.tipo !== 'TEXTO') {
    throw new AppError('RESPUESTA_INVALIDA', 'No podés responder a ese mensaje', 400);
  }
}

/**
 * Guard de todo lo que se escribe en la sala (texto o tarjeta): tiene que haber contraparte, su
 * cuenta tiene que seguir activa y ninguno de los dos puede haber bloqueado al otro. Devuelve el contacto y el refugio de quien escribe, que
 * las tarjetas necesitan para sus propias reglas.
 */
async function exigirContactoParaEscribir(
  usuarioId: number,
  sala: SalaConContacto,
): Promise<{ contacto: ContactoChatDto; refugioDelUsuario: number | null }> {
  const usuario = await repo.buscarRefugioDeUsuario(usuarioId);
  const refugioDelUsuario = usuario?.refugioId ?? null;
  const contacto = resolverContacto(sala.chat, refugioDelUsuario);

  if (!contacto) {
    throw new AppError('CHAT_SIN_CONTACTO', 'Esta conversación ya no tiene contraparte', 404);
  }

  // Leer una conversación con alguien dado de baja se puede; escribirle no. El listado
  // expone `activo` justamente para que el cliente deshabilite el input antes de llegar acá.
  if (!contacto.activo) {
    throw new AppError(
      'CONTACTO_INACTIVO',
      'No podés escribirle: la cuenta de este contacto fue dada de baja',
      409,
    );
  }

  if (sala.chat.bloqueos.length > 0) {
    throw new AppError(
      'CHAT_BLOQUEADO',
      bloqueoPropio(usuarioId, refugioDelUsuario, sala)
        ? 'Bloqueaste a este contacto. Desbloquealo para volver a escribirle'
        : 'No podés escribir en esta conversación',
      403,
    );
  }

  return { contacto, refugioDelUsuario };
}

// ─────────────── Bloquear a un contacto ───────────────

/** El bloqueo que puso quien pregunta: el suyo o, si habla como refugio, el de su refugio. */
function bloqueoPropio(usuarioId: number, refugioDelUsuario: number | null, sala: SalaConContacto) {
  const comoRefugio = hablaComoRefugio(sala, refugioDelUsuario);

  return sala.chat.bloqueos.find((bloqueo) =>
    comoRefugio ? bloqueo.porRefugio : !bloqueo.porRefugio && bloqueo.usuarioAlta === usuarioId,
  );
}

/**
 * Bloquea la conversación: nadie puede escribir hasta que la desbloquee quien la bloqueó. Lo ya
 * escrito se sigue leyendo, y las solicitudes en curso no se tocan: tienen su propio cierre.
 */
export async function bloquear(usuarioId: number, chatId: number): Promise<void> {
  const sala = await exigirSala(usuarioId, chatId);
  const refugioId = (await repo.buscarRefugioDeUsuario(usuarioId))?.refugioId ?? null;

  if (bloqueoPropio(usuarioId, refugioId, sala)) return;

  await repo.crearBloqueo({ chatId, usuarioId, porRefugio: hablaComoRefugio(sala, refugioId) });
}

/** Levanta el bloqueo propio. Si el otro lado también bloqueó, el suyo sigue. */
export async function desbloquear(usuarioId: number, chatId: number): Promise<void> {
  const sala = await exigirSala(usuarioId, chatId);
  const refugioId = (await repo.buscarRefugioDeUsuario(usuarioId))?.refugioId ?? null;
  const bloqueo = bloqueoPropio(usuarioId, refugioId, sala);

  if (bloqueo) await repo.levantarBloqueo(bloqueo.id, usuarioId);
}

export interface ContextoEnvio {
  usuarioId: number;
  chatId: number;
  /** Fotos ya comprimidas, en el orden en que las eligió quien escribe. */
  archivos?: { buffer: Buffer; mimetype: string }[];
}

/**
 * Alta de mensaje: persiste primero y recién después emite por socket.
 *
 * El orden es el punto de toda la decisión de hacer esto por REST: cuando el cliente recibe
 * el 201 el mensaje YA está en base, con su id y su fecha reales. Si el socket está caído el
 * envío funciona igual —el otro lo ve al refetchear—, porque el tiempo real es una
 * optimización de entrega y no el canal de escritura.
 *
 * Todas las validaciones corren ANTES de tocar el storage: guardar la imagen primero
 * dejaría un archivo huérfano cada vez que el envío se rechaza.
 */
export async function enviarMensaje(
  datos: EnviarMensajeDto,
  contexto: ContextoEnvio,
): Promise<MensajeDto> {
  const sala = await exigirSala(contexto.usuarioId, contexto.chatId);
  const archivos = contexto.archivos ?? [];

  // Un mensaje puede ser sólo texto o sólo foto, pero no nada.
  if (!datos.contenido && archivos.length === 0) {
    throw new AppError('MENSAJE_VACIO', 'Escribí un mensaje o adjuntá una foto', 400);
  }

  // El middleware de upload ya corta por cantidad; esto cubre el caso de que alguien llame
  // al service desde otro lado (un job, un test) sin pasar por la ruta.
  if (archivos.length > LIMITES.mensaje.fotos.maximo) {
    throw new AppError(
      'DEMASIADOS_ARCHIVOS',
      `Podés subir hasta ${LIMITES.mensaje.fotos.maximo} archivos`,
      400,
    );
  }

  // Un video por mensaje y sin mezclar con fotos: la grilla del artboard 37 tiene
  // disposiciones propias para 1, 2, 3 y 4+ miniaturas y un video en el medio obliga a
  // resolver miniatura, visor y validación de un caso que ninguna HU pidió. El middleware
  // no puede hacer cumplir esto: mira un archivo por vez, no el conjunto.
  const videos = archivos.filter((archivo) => esMimeDeVideo(archivo.mimetype));

  if (videos.length > LIMITES.mensaje.videos.maximo) {
    throw new AppError('DEMASIADOS_ARCHIVOS', 'Podés adjuntar un solo video por mensaje', 400);
  }

  if (
    !LIMITES.mensaje.videos.mezclaConFotos &&
    videos.length > 0 &&
    videos.length !== archivos.length
  ) {
    throw new AppError(
      'ADJUNTOS_MEZCLADOS',
      'Mandá el video solo: no se puede combinar con fotos en el mismo mensaje',
      400,
    );
  }

  await exigirContactoParaEscribir(contexto.usuarioId, sala);

  if (datos.respondeAId !== undefined) {
    await exigirMensajeRespondible(contexto.chatId, datos.respondeAId);
  }

  // En paralelo y en orden: `guardarImagenes` conserva la posición de cada archivo, que es
  // la que el cliente ve en la grilla.
  const imagenes = archivos.length === 0 ? [] : await guardarImagenes(archivos, SUBCARPETA_FOTOS);

  let mensaje;
  try {
    mensaje = await repo.crearMensaje({
      chatId: contexto.chatId,
      usuarioId: contexto.usuarioId,
      contenido: datos.contenido,
      imagenes,
      mensajeRespondidoId: datos.respondeAId ?? null,
    });
  } catch (err) {
    // No dejar las fotos huérfanas si la escritura en base falló.
    await borrarImagenes(imagenes);
    throw err;
  }

  // Un mensaje recién nacido no puede estar entregado ni leído: sin marcas que consultar.
  const dto = aMensajeDto(mensaje, []);

  // Los participantes salen de la sala que ya trajimos: no hace falta otra query. El emisor
  // se incluye a propósito, para que se sincronicen sus otros dispositivos.
  const participantes = [
    contexto.usuarioId,
    ...sala.chat.participantes.map((participante) => participante.usuarioId),
  ];

  emisor.emitirMensajeNuevo(dto, participantes);

  await avisarDestinatarios(contexto.usuarioId, contexto.chatId, participantes, {
    texto: datos.contenido ?? '',
    cantidadImagenes: imagenes.length,
  });

  return dto;
}

/**
 * El autor elimina un mensaje que mandó: baja lógica y aviso a la sala.
 *
 * **Para todos y sin límite de tiempo** (decisión del 2026-10-12). En el historial de los dos
 * queda el aviso "Se eliminó este mensaje" en vez de la burbuja; la fila sigue en la base con
 * su contenido, que es lo que permite que un reporte previo se siga pudiendo moderar.
 *
 * Sólo los propios: un mensaje ajeno se reporta, no se borra. Las tarjetas de SISTEMA
 * (solicitud, aviso) no son de nadie de la sala; las que manda una persona (mascota, ubicación)
 * sí, y su autor las puede eliminar como a un texto. Eliminar no depende de que el contacto
 * siga activo —retirar lo que uno dijo no es escribirle—.
 *
 * Idempotente: eliminar algo ya eliminado (un doble toque, un reintento) responde lo mismo
 * sin volver a escribir ni a despertar a nadie.
 *
 * Lo que no se puede deshacer es la push: si el mensaje ya se había notificado, la vista
 * previa quedó en el celular del otro. La bandeja sólo guarda "Nuevo mensaje de X", sin texto.
 */
export async function eliminarMensaje(
  usuarioId: number,
  chatId: number,
  mensajeId: number,
): Promise<MensajeEliminadoDto> {
  const sala = await exigirSala(usuarioId, chatId);
  const mensaje = await repo.buscarMensajeDeChat(chatId, mensajeId);

  // Un id de otra sala se trata como inexistente en ésta, igual que el cursor del historial.
  if (!mensaje) {
    throw new AppError('MENSAJE_NO_ENCONTRADO', 'El mensaje no existe', 404);
  }

  if (mensaje.usuarioId !== usuarioId || TIPOS_DE_SISTEMA.includes(mensaje.tipo)) {
    throw new AppError('MENSAJE_AJENO', 'Sólo podés eliminar los mensajes que enviaste vos', 403);
  }

  const resultado = { chatId, mensajeId };

  if (mensaje.fechaBaja !== null) return resultado;

  await repo.darDeBajaMensaje(mensajeId, usuarioId);

  // A todos, incluido el autor: sus otros dispositivos también tienen que cambiar la burbuja.
  emisor.emitirMensajeEliminado(resultado, [
    usuarioId,
    ...sala.chat.participantes.map((participante) => participante.usuarioId),
  ]);

  return resultado;
}

/**
 * Un administrador oculta un mensaje reportado. Es la misma baja que la del autor, a nombre del
 * administrador: así la sala puede decir quién lo sacó. Las validaciones son de `reportes`.
 */
export async function ocultarPorModeracion(
  adminId: number,
  chatId: number,
  mensajeId: number,
): Promise<void> {
  await repo.darDeBajaMensaje(mensajeId, adminId);

  const participantes = await repo.marcasDeParticipantes(chatId);
  emisor.emitirMensajeEliminado(
    { chatId, mensajeId, porModeracion: true },
    participantes.map((participante) => participante.usuarioId),
  );
}

// ─────────────── Tarjetas que manda una persona (2026-10-12) ───────────────

/**
 * Con quién se compara una mascota para poder compartirla: la contraparte de la sala. Con un
 * refugio, sus mascotas; con una persona, las suyas personales.
 */
function contraparteDe(contacto: ContactoChatDto): repo.Contraparte {
  return contacto.tipo === 'REFUGIO' ? { refugioId: contacto.id } : { usuarioId: contacto.id };
}

/**
 * Quien comparte habla **como refugio** cuando la sala es de su refugio (la contraparte es un
 * adoptante). Es el mismo criterio que separa las conversaciones por perfil: se mira el dato,
 * no la cabecera, así que no se puede forzar desde el cliente.
 */
function hablaComoRefugio(sala: SalaConContacto, refugioDelUsuario: number | null): boolean {
  const refugioDeLaSala = sala.chat.refugio?.id ?? null;
  return refugioDelUsuario !== null && refugioDeLaSala === refugioDelUsuario;
}

/**
 * Las mascotas que el usuario puede compartir en esta sala. Es lo que lista la hoja "Compartir
 * una mascota", y la regla cambia según quién habla (decisión del equipo, 2026-10-12):
 *
 * - **Como persona:** las que tiene **en favoritos** y que son **de la contraparte**. Sirve para
 *   decirle a un refugio o a una persona "me interesa esta tuya", no para recomendar mascotas
 *   de terceros.
 * - **Como refugio:** las **propias del refugio que están publicadas**. Sirve para mostrarle a
 *   un adoptante otra mascota que podría adoptar; el refugio no tiene favoritos.
 */
export async function listarMascotasCompartibles(
  usuarioId: number,
  chatId: number,
): Promise<MascotasCompartiblesDto> {
  const sala = await exigirSala(usuarioId, chatId);
  const usuario = await repo.buscarRefugioDeUsuario(usuarioId);
  const refugioDelUsuario = usuario?.refugioId ?? null;

  if (hablaComoRefugio(sala, refugioDelUsuario)) {
    const propias = await repo.listarMascotasPublicadasDeRefugio(refugioDelUsuario!);
    return { mascotas: propias.map(aMascotaEnChat) };
  }

  const contacto = resolverContacto(sala.chat, refugioDelUsuario);

  // Sin contraparte no hay de quién pueda ser la mascota: la lista vacía es honesta.
  if (!contacto) return { mascotas: [] };

  const favoritos = await repo.listarMascotasCompartibles(usuarioId, contraparteDe(contacto));

  return { mascotas: favoritos.map((favorito) => aMascotaEnChat(favorito.mascota)) };
}

/** Alta de una tarjeta que manda una persona: persiste, emite y avisa, como un texto. */
async function publicarTarjeta(
  usuarioId: number,
  sala: SalaConContacto,
  datos: { tipo: 'MASCOTA' | 'UBICACION_REFUGIO'; mascotaId?: number },
  tarjetas: TarjetasDelMensaje,
  textoDelAviso: string,
): Promise<MensajeDto> {
  const mensaje = await repo.crearMensaje({
    chatId: sala.chatId,
    usuarioId,
    // Las tarjetas no tienen texto propio: lo pone la UI, como en la solicitud.
    contenido: '',
    imagenes: [],
    tipo: datos.tipo,
    mascotaId: datos.mascotaId ?? null,
  });

  const dto = aMensajeDto(mensaje, [], tarjetas);
  const participantes = [
    usuarioId,
    ...sala.chat.participantes.map((participante) => participante.usuarioId),
  ];

  emisor.emitirMensajeNuevo(dto, participantes);
  await avisarDestinatarios(usuarioId, sala.chatId, participantes, {
    texto: '',
    cantidadImagenes: 0,
    tarjeta: textoDelAviso,
  });

  return dto;
}

/**
 * Comparte una mascota en la sala: deja la tarjeta con su foto, sus datos y "Ver mascota".
 *
 * Se vuelve a verificar la regla de la lista (ver `listarMascotasCompartibles`) porque el
 * cliente puede mandar cualquier id. Se puede compartir la misma mascota más de una vez.
 */
export async function compartirMascota(
  usuarioId: number,
  chatId: number,
  mascotaId: number,
): Promise<MensajeDto> {
  const sala = await exigirSala(usuarioId, chatId);
  const { contacto, refugioDelUsuario } = await exigirContactoParaEscribir(usuarioId, sala);

  if (hablaComoRefugio(sala, refugioDelUsuario)) {
    const propia = await repo.buscarMascotaPublicadaDeRefugio(refugioDelUsuario!, mascotaId);

    if (!propia) {
      throw new AppError(
        'MASCOTA_NO_COMPARTIBLE',
        'Sólo podés compartir mascotas publicadas de tu refugio',
        409,
      );
    }
  } else {
    const favorito = await repo.buscarFavoritoCompartible(
      usuarioId,
      mascotaId,
      contraparteDe(contacto),
    );

    if (!favorito) {
      throw new AppError(
        'MASCOTA_NO_COMPARTIBLE',
        `Sólo podés compartir mascotas que tengas en favoritos y que sean de ${contacto.nombre}`,
        409,
      );
    }
  }

  const fila = await repo.buscarMascotaParaChat(mascotaId);
  const mascota = fila === null ? null : aMascotaEnChat(fila);
  const nombre = mascota?.nombre ?? 'una mascota';

  return publicarTarjeta(
    usuarioId,
    sala,
    { tipo: 'MASCOTA', mascotaId },
    { mascota },
    mascota?.nombre ? `Te compartió a ${nombre}` : 'Te compartió una mascota',
  );
}

/** La ubicación del refugio de la sala, sólo si quien pregunta es de ese refugio. */
async function ubicacionDeMiRefugio(
  refugioDelUsuario: number | null,
  sala: SalaConContacto,
): Promise<UbicacionRefugioEnChatDto> {
  const refugioDeLaSala = sala.chat.refugio?.id ?? null;

  // La ruta ya exige la vista de refugio; esto mira el dato, no la cabecera: la sala tiene que
  // ser de SU refugio, no de otro con el que habla como adoptante.
  if (refugioDeLaSala === null || refugioDeLaSala !== refugioDelUsuario) {
    throw new AppError(
      'SOLO_REFUGIO',
      'Sólo el refugio puede mandar su ubicación en esta conversación',
      403,
    );
  }

  const ubicacion = await ubicacionDeLaSala(sala.chatId);

  if (!ubicacion || (ubicacion.ubicacion === null && ubicacion.mapaUrl === null)) {
    throw new AppError(
      'REFUGIO_SIN_UBICACION',
      'Tu refugio todavía no cargó su ubicación. Cargala desde el perfil del refugio',
      409,
    );
  }

  return ubicacion;
}

/** La ubicación del refugio de una sala, o `null` si la sala no es con un refugio. */
async function ubicacionDeLaSala(chatId: number): Promise<UbicacionRefugioEnChatDto | null> {
  const chat = await repo.buscarRefugioDeChat(chatId);
  if (chat?.refugioId == null) return null;

  const refugio = await repo.buscarRefugioParaUbicacion(chat.refugioId);
  return refugio === null ? null : aUbicacionRefugio(refugio);
}

/**
 * Lo que va a mandar el refugio, para el diálogo que pregunta antes: la dirección y el link
 * de Google Maps de su perfil. Si no cargó ninguno de los dos responde `REFUGIO_SIN_UBICACION`
 * y el cliente explica cómo cargarla.
 */
export async function obtenerUbicacionRefugio(
  usuarioId: number,
  chatId: number,
): Promise<UbicacionRefugioEnChatDto> {
  const sala = await exigirSala(usuarioId, chatId);
  const usuario = await repo.buscarRefugioDeUsuario(usuarioId);

  return ubicacionDeMiRefugio(usuario?.refugioId ?? null, sala);
}

/** Manda la ubicación del refugio a la sala: la tarjeta con su foto, la dirección y el mapa. */
export async function enviarUbicacionRefugio(
  usuarioId: number,
  chatId: number,
): Promise<MensajeDto> {
  const sala = await exigirSala(usuarioId, chatId);
  const { refugioDelUsuario } = await exigirContactoParaEscribir(usuarioId, sala);
  const ubicacion = await ubicacionDeMiRefugio(refugioDelUsuario, sala);

  return publicarTarjeta(
    usuarioId,
    sala,
    { tipo: 'UBICACION_REFUGIO' },
    { ubicacion },
    'Te mandó la ubicación del refugio',
  );
}

/**
 * Spec 004, regla 4: un mensaje de chat se notifica (bandeja/push) solo si el destinatario
 * NO tiene esa conversación abierta en este momento, y los mensajes seguidos se agrupan en
 * una sola fila ("Tenés N mensajes nuevos de X") — lo resuelve
 * `notificaciones.notificarMensajeChat` con un upsert; acá solo se arma el texto y se decide
 * a quién le toca.
 */
const LARGO_MAXIMO_VISTA_PREVIA = 90;

/** Lo que dice el push de un mensaje: su texto, sus fotos o, si es una tarjeta, qué es. */
interface ContenidoAvisado {
  texto: string;
  cantidadImagenes: number;
  /** Sólo en las tarjetas, que no tienen texto: "Te compartió a Greta". */
  tarjeta?: string;
}

/** Lo que se ve en el push: el texto recortado, o un aviso si el mensaje es solo imágenes. */
function vistaPreviaDelMensaje(mensaje: ContenidoAvisado): string {
  if (mensaje.tarjeta) return mensaje.tarjeta;

  const texto = mensaje.texto.replace(/\s+/g, ' ').trim();

  if (texto === '') {
    return mensaje.cantidadImagenes > 1 ? 'Te envió fotos' : 'Te envió una foto';
  }

  return texto.length > LARGO_MAXIMO_VISTA_PREVIA
    ? `${texto.slice(0, LARGO_MAXIMO_VISTA_PREVIA - 1).trimEnd()}…`
    : texto;
}

async function avisarDestinatarios(
  remitenteId: number,
  chatId: number,
  participantesIds: number[],
  contenido: ContenidoAvisado,
): Promise<void> {
  const destinatarios = participantesIds.filter((id) => id !== remitenteId);
  if (destinatarios.length === 0) return;

  // Best-effort, mismo criterio que `asegurarChatDeSolicitud`: el mensaje ya se guardó y se
  // emitió por socket; que la bandeja/push falle no puede convertir el envío en un error.
  try {
    // Si la sala es con un refugio y escribe alguien de ese refugio, habla el refugio: el
    // destinatario ve su nombre y no el de la persona que atendió.
    const { usuario: remitente, refugio } = await repo.buscarRemitenteDeAviso(remitenteId, chatId);
    const habloComoRefugio = refugio !== null && remitente?.refugioId === refugio.id;
    const nombreRemitente = habloComoRefugio
      ? refugio.nombre
      : remitente
        ? `${remitente.nombre} ${remitente.apellido}`
        : 'alguien';

    await Promise.all(
      destinatarios.map(async (destinatarioId) => {
        // Ya la está viendo: la recibe en vivo por el socket, no hace falta bandeja ni push.
        if (emisor.estaEnSalaChat(destinatarioId, chatId)) return;

        const [fila] = (await repo.contarNoLeidosPorChat(destinatarioId, [chatId])) ?? [];
        const noLeidos = fila?.noLeidos ?? 1;

        const mensaje =
          noLeidos <= 1
            ? `Nuevo mensaje de ${nombreRemitente}`
            : `Tenés ${noLeidos} mensajes nuevos de ${nombreRemitente}`;

        await notificaciones.notificarMensajeChat({
          destinatarioId,
          chatId,
          mensaje,
          push: {
            titulo:
              noLeidos <= 1 ? nombreRemitente : `${nombreRemitente} (${noLeidos} mensajes nuevos)`,
            cuerpo: vistaPreviaDelMensaje(contenido),
          },
        });
      }),
    );
  } catch (err) {
    console.error('No se pudo avisar el mensaje nuevo del chat', chatId, err);
  }
}

/**
 * Marca como leída la conversación entera y sincroniza los contadores.
 *
 * "Leer" sigue siendo una operación de SALA y no de mensaje —el cliente no acusa mensaje por
 * mensaje—, pero ahora se guarda como una marca de tiempo propia de quien lee, así que dos
 * participantes pueden ir por lugares distintos de la conversación sin pisarse.
 *
 * El techo es el último mensaje ajeno y no `new Date()`: con el reloj del servidor se
 * estaría marcando como leído un mensaje que entre entre la consulta y la escritura.
 *
 * `noLeidos` vuelve siempre en 0 —se acaba de marcar todo— para que el cliente actualice el
 * ítem del listado de HU-5.1 en memoria, sin refetch. `marcados` es cuántos cambiaron de
 * verdad: 0 al reabrir una sala que ya estaba leída, que es el caso normal.
 *
 * Se emite sólo si algo cambió: reabrir una sala leída no tiene por qué despertar a nadie.
 */
export async function marcarLeidos(usuarioId: number, chatId: number): Promise<LeidosDto> {
  await exigirParticipante(usuarioId, chatId);

  const ultimo = await repo.ultimoMensajeAjeno(chatId, usuarioId);

  if (!ultimo) return { chatId, noLeidos: 0, marcados: 0 };

  const marcados = await repo.acusarHasta(chatId, usuarioId, 'lectura', ultimo.fechaAlta);

  if (marcados > 0) {
    // A la sala: habilita el doble check en la pantalla del emisor.
    emisor.emitirLeido(chatId, usuarioId, ultimo.fechaAlta.toISOString());
    // A los otros dispositivos de quien leyó: les baja el badge.
    emisor.emitirNoLeidos(usuarioId, chatId, 0);
  }

  return { chatId, noLeidos: 0, marcados };
}

/**
 * Acusa que los mensajes de la sala LLEGARON a este usuario, aunque no los haya abierto.
 *
 * Es el segundo tilde. Existe aparte de `marcarLeidos` porque son dos hechos distintos: el
 * cliente llama a éste apenas recibe el evento de mensaje nuevo —esté donde esté, incluso en
 * el listado— y al otro sólo cuando abre la conversación.
 *
 * Va por REST y no por socket para no convertir el socket en un canal de escritura: seguiría
 * necesitando su propia validación y su propio manejo de errores, duplicando lo que el
 * pipeline HTTP ya hace. El precio es una petición por ráfaga de mensajes, que es barata
 * porque escribe una sola fila.
 */
export async function marcarEntregados(usuarioId: number, chatId: number): Promise<EntregadosDto> {
  await exigirParticipante(usuarioId, chatId);

  const ultimo = await repo.ultimoMensajeAjeno(chatId, usuarioId);

  if (!ultimo) return { chatId, marcados: 0, hasta: null };

  const marcados = await repo.acusarHasta(chatId, usuarioId, 'entrega', ultimo.fechaAlta);

  if (marcados > 0) {
    emisor.emitirEntregado(chatId, usuarioId, ultimo.fechaAlta.toISOString());
  }

  return { chatId, marcados, hasta: ultimo.fechaAlta.toISOString() };
}

// ─────────────── La sala que nace de una solicitud (CONSTITUTION §7) ───────────────

/** Texto de la tarjeta embebida. Lo pone la UI; acá va sólo lo que identifica al hecho. */
const CONTENIDO_MENSAJE_SOLICITUD = '';

/**
 * Deja la tarjeta de una solicitud en la conversación con su contraparte, abriéndola si
 * todavía no existe.
 *
 * **La sala es entre las partes, no entre las solicitudes.** Un adoptante que pide una
 * segunda mascota al mismo refugio —o vuelve a intentar con la misma— sigue en la
 * conversación que ya tenía, y la tarjeta nueva aparece ahí. Se abre una sala nueva sólo
 * cuando no hay ninguna viva entre los dos. `chat.solicitudId` queda como la que la ABRIÓ;
 * cada tarjeta lleva la suya en `mensaje.solicitudId`.
 *
 * Es uno de los dos lugares donde se crean chats —el otro es `asegurarChatDeReclamo`, más
 * abajo— y por eso concentra las condiciones que `docs/api-chats.md` venía anotando:
 *
 * 1. **CONSTITUTION §7** — sólo hay chat tras una interacción previa. Acá la interacción es
 *    la solicitud misma, que el llamador ya persistió.
 * 2. **Fila de `UsuarioChat` para TODOS** los participantes, incluidos los miembros del
 *    refugio: la autorización del módulo es la membresía, así que sin ellas el refugio no
 *    vería la conversación en GUI-31 ni podría entrar.
 * 3. **`Chat.refugioId`** cuando la contraparte es un refugio: de eso depende qué nombre e
 *    imagen muestra el listado, y es la clave con la que se reencuentra la sala.
 * 4. **Sin salas duplicadas**: se busca la existente antes de crear, y el índice único
 *    parcial sobre `solicitud_id` cubre dos requests concurrentes de la misma solicitud.
 * 5. **`chat_tipo` no se escribe**: sus valores siguen sin definirse en MODELO_DATOS.md.
 *
 * No lanza: si algo falla, la solicitud ya se creó y no tiene por qué caerse por no haber
 * podido abrir la sala. Devuelve el id del chat o `null`.
 */
export async function asegurarChatDeSolicitud(solicitudId: number): Promise<number | null> {
  // Idempotente: un reintento no deja dos tarjetas de la misma solicitud.
  const yaAnunciada = await repo.buscarMensajeDeSolicitud(solicitudId);
  if (yaAnunciada) return yaAnunciada.chatId;

  const solicitud = await repo.buscarSolicitudParaChat(solicitudId);
  if (!solicitud) return null;

  const { mascota } = solicitud.publicacion;
  const refugioId = mascota.refugioId;

  // Del otro lado está el refugio entero o, si la publicó una persona, esa persona.
  const contraparte = refugioId
    ? (await repo.listarMiembrosDeRefugio(refugioId)).map((miembro) => miembro.id)
    : [mascota.usuarioId];

  const participantesIds = [
    ...new Set([solicitud.usuarioId, ...contraparte].filter((id) => id !== undefined)),
  ];

  // Sin contraparte no hay conversación posible: una mascota de refugio sin ningún miembro
  // activo, o alguien solicitando su propia publicación (que el módulo de solicitudes ya
  // rechaza antes de llegar acá).
  if (participantesIds.length < 2) return null;

  const existente = await repo.buscarChatEntre(
    solicitud.usuarioId,
    refugioId ? { refugioId } : { usuarioId: mascota.usuarioId },
  );

  const chatId =
    existente?.id ??
    (
      await repo.crearChatDeSolicitud({
        solicitudId,
        refugioId: refugioId ?? null,
        participantesIds,
        // El alta es del solicitante: es quien disparó la interacción que habilita la sala.
        creadoPor: solicitud.usuarioId,
      })
    ).id;

  // La tarjeta la emite SISTEMA y no el solicitante: no es algo que él haya escrito, y con
  // su autoría se pintaría como una burbuja propia en su pantalla.
  const mensaje = await repo.crearMensaje({
    chatId,
    usuarioId: USUARIO_SISTEMA_ID,
    contenido: CONTENIDO_MENSAJE_SOLICITUD,
    imagenes: [],
    tipo: 'SOLICITUD',
    solicitudId,
  });

  emisor.emitirMensajeNuevo(
    aMensajeDto(mensaje, [], { solicitud: aSolicitudEnChat(solicitud) }),
    participantesIds,
  );

  await enviarSaludoDeSolicitud(solicitud, chatId, participantesIds);

  return chatId;
}

/** Lo que dice la sala cuando la solicitud avanza. Neutro: lo leen las dos partes. */
const TEXTO_DE_ESTADO_DE_SOLICITUD = {
  REVISADA: 'La solicitud fue revisada',
  APROBADA: 'La solicitud fue aceptada',
  RECHAZADA: 'La solicitud no fue aceptada',
} as const;

export type EtapaAnunciable = keyof typeof TEXTO_DE_ESTADO_DE_SOLICITUD;

/**
 * Deja en la sala de la solicitud una línea que avisa que fue revisada, aceptada o no aceptada.
 * La emite SISTEMA y no manda push: el cambio de estado ya tiene su propio aviso.
 *
 * Best-effort y sin efecto si la solicitud no tiene sala (no se pudo abrir al enviarla): el
 * cambio de estado ya está escrito y no puede caerse por esto.
 */
export async function anunciarEstadoDeSolicitud(
  solicitudId: number,
  etapa: EtapaAnunciable,
): Promise<void> {
  try {
    const tarjeta = await repo.buscarMensajeDeSolicitud(solicitudId);
    if (!tarjeta) return;

    const participantesIds = (await repo.marcasDeParticipantes(tarjeta.chatId)).map(
      (participante) => participante.usuarioId,
    );

    const mensaje = await repo.crearMensaje({
      chatId: tarjeta.chatId,
      usuarioId: USUARIO_SISTEMA_ID,
      contenido: TEXTO_DE_ESTADO_DE_SOLICITUD[etapa],
      imagenes: [],
      tipo: 'SOLICITUD_ESTADO',
      solicitudId,
    });

    // Lleva la mascota y su foto: una aceptación no puede pasar como una línea más.
    const solicitud = await repo.buscarSolicitudParaChat(solicitudId);

    emisor.emitirMensajeNuevo(
      aMensajeDto(mensaje, [], { solicitud: solicitud ? aSolicitudEnChat(solicitud) : null }),
      participantesIds,
    );
  } catch (err) {
    console.error('No se pudo anunciar el estado de la solicitud en el chat', solicitudId, err);
  }
}

/**
 * El saludo que escribió quien solicita va como mensaje suyo, justo debajo de la tarjeta, para
 * romper el hielo. Es el único texto que la persona escribió al pedir: sale con su autoría y
 * despierta al refugio como cualquier mensaje.
 *
 * Best-effort: la tarjeta ya está y la solicitud también; un saludo que no se pudo mandar no
 * tira abajo nada.
 */
async function enviarSaludoDeSolicitud(
  solicitud: { id: number; usuarioId: number; motivacion: string },
  chatId: number,
  participantesIds: number[],
): Promise<void> {
  try {
    const saludo = await repo.crearMensaje({
      chatId,
      usuarioId: solicitud.usuarioId,
      contenido: solicitud.motivacion,
      imagenes: [],
    });

    emisor.emitirMensajeNuevo(aMensajeDto(saludo, []), participantesIds);

    await avisarDestinatarios(solicitud.usuarioId, chatId, participantesIds, {
      texto: solicitud.motivacion,
      cantidadImagenes: 0,
    });
  } catch (err) {
    console.error('No se pudo enviar el saludo de la solicitud', solicitud.id, err);
  }
}

// ─────────────── La tarjeta de un aviso reclamado (HU-13.2) ───────────────

/**
 * Deja la tarjeta de un aviso de mascota perdida en la conversación con quien lo publicó,
 * abriéndola si todavía no existe.
 *
 * **La sala es entre las partes, igual que la de una solicitud.** Si las dos personas ya se
 * estaban escribiendo —por una adopción, o por otro aviso— el reclamo cae en la conversación
 * que ya tenían en vez de abrir una segunda con el mismo contacto. Decisión del equipo del
 * 2026-10-01: dos filas con el mismo nombre y la misma foto en el listado son indistinguibles,
 * y el motivo que tenía la variante anterior (aislar el cierre del caso) desapareció cuando se
 * descartó que resolver un aviso cerrara la conversación. Ver spec 024 §9.
 *
 * `chat.animalPerdidoId` queda como el aviso que ABRIÓ la sala; cada tarjeta lleva el suyo en
 * `mensaje.animalPerdidoId`, que es lo que permite que una conversación acumule dos avisos, o
 * un aviso y una solicitud.
 *
 * Condiciones, en el mismo orden en que las concentra `asegurarChatDeSolicitud`:
 *
 * 1. **CONSTITUTION §7** — la interacción previa es el reclamo, que el artículo nombra
 *    explícitamente junto con la solicitud ("solicitud de adopción o reporte de mascota
 *    perdida").
 * 2. **Fila de `UsuarioChat` para los dos**: la autorización del módulo es la membresía.
 * 3. **`Chat.refugioId` siempre `null`**: el aviso es de la persona que lo cargó, no de su
 *    refugio, así que las dos partes ven la sala desde su perfil personal.
 * 4. **Sin tarjetas duplicadas**: se busca la conversación y la tarjeta antes de crear, y el
 *    índice único parcial sobre `(animal_perdido_id, chat_id)` de `mensaje` cubre dos requests
 *    concurrentes.
 * 5. **`chat_tipo` no se escribe**: sus valores siguen sin definirse en MODELO_DATOS.md.
 *
 * A diferencia de la de solicitudes, esta función SÍ lanza: el reclamo no persistió nada antes
 * de llamarla —la conversación ES el resultado de la acción—, así que si no se puede abrir, el
 * endpoint tiene que decirlo y no devolver un 200 vacío.
 *
 * Las validaciones del aviso (que exista, que no sea propio, que no esté resuelto) las hace
 * `animales-perdidos.service`, que es el dueño de esa entidad.
 *
 * `nueva` es `true` sólo cuando hubo que abrir la conversación: con `false` el cliente está
 * entrando a una que ya tenía.
 */
/** Best-effort: la sala y la tarjeta ya existen, un aviso que falla no las deshace. */
async function avisarReclamo(
  reclamanteId: number,
  reportanteId: number,
  chatId: number,
): Promise<void> {
  try {
    const reclamante = await repo.buscarNombreUsuario(reclamanteId);
    const nombre = reclamante ? `${reclamante.nombre} ${reclamante.apellido}` : 'Alguien';

    await notificaciones.notificar({
      usuarioId: reportanteId,
      tipo: 'ANIMAL_PERDIDO_RECLAMADO',
      mensaje: `${nombre} se contactó por tu aviso de mascota perdida o encontrada.`,
      entidadTipo: 'CHAT',
      entidadId: chatId,
      canal: { push: true },
      usuarioAlta: reclamanteId,
    });
  } catch (err) {
    console.error('No se pudo avisar el reclamo del aviso', chatId, err);
  }
}

export async function asegurarChatDeReclamo(
  animalPerdidoId: number,
  reclamanteId: number,
  reportanteId: number,
): Promise<{ chatId: number; nueva: boolean }> {
  // La conversación entre las dos personas, sin refugio de por medio: la misma regla que usa
  // una segunda solicitud para no abrir otra sala con el mismo contacto.
  const existente = await repo.buscarChatEntre(reclamanteId, { usuarioId: reportanteId });

  const chatId =
    existente?.id ??
    (
      await repo.crearChatDeReclamo({
        animalPerdidoId,
        participantesIds: [reclamanteId, reportanteId],
        // El alta es de quien reclama: es quien disparó la interacción que habilita la sala.
        creadoPor: reclamanteId,
      })
    ).id;

  // Idempotente: volver a tocar "Enviar mensaje" entra a la misma conversación sin repetir la
  // tarjeta. Es el caso normal, porque el botón no se esconde después del primer reclamo.
  const yaAnunciado = await repo.buscarMensajeDeReclamo(animalPerdidoId, chatId);

  if (yaAnunciado) return { chatId, nueva: false };

  // La tarjeta avisa a quien publicó: con un bloqueo de por medio sería una forma de esquivarlo.
  if (await repo.hayBloqueo(chatId)) {
    throw new AppError(
      'CHAT_BLOQUEADO',
      'No podés iniciar una conversación con quien publicó este aviso',
      403,
    );
  }

  const aviso = await repo.buscarAvisoParaChat(animalPerdidoId);

  // La tarjeta la emite SISTEMA y no el reclamante: no es algo que él haya escrito, y con su
  // autoría se pintaría como una burbuja propia en su pantalla.
  const mensaje = await repo.crearMensaje({
    chatId,
    usuarioId: USUARIO_SISTEMA_ID,
    contenido: '',
    imagenes: [],
    tipo: 'ANIMAL_PERDIDO',
    animalPerdidoId,
  });

  emisor.emitirMensajeNuevo(
    aMensajeDto(mensaje, [], { aviso: aviso === null ? null : aAvisoEnChat(aviso) }),
    [reclamanteId, reportanteId],
  );

  await avisarReclamo(reclamanteId, reportanteId, chatId);

  return { chatId, nueva: existente === null };
}

/** La conversación donde quedó la tarjeta de una solicitud, o `null` si todavía no existe. */
export async function chatIdDeSolicitud(solicitudId: number): Promise<number | null> {
  const tarjeta = await repo.buscarMensajeDeSolicitud(solicitudId);
  return tarjeta?.chatId ?? null;
}
