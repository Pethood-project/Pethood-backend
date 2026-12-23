/**
 * Entrada y salida del módulo de chat: listado de conversaciones (HU-5.1) y sala de
 * conversación (HU-5.2).
 *
 * El listado no tiene schemas de entrada —no recibe body ni query params— pero la sala sí:
 * el historial pagina por cursor y el envío recibe texto y/o imagen. Si HU-5.3 (búsqueda
 * por nombre de contacto) agrega un query param, su schema se compone acá.
 */
import { z } from 'zod';
import { LIMITES } from '../../shared/validation/limits';
import { idSchema, textoOpcionalNoNuloSchema } from '../../shared/validation/schemas';
import type { AdjuntoMensaje, TipoAdjunto } from '../../shared/adjuntos';

/**
 * El otro lado de la conversación, YA RESUELTO por el backend.
 *
 * El cliente no tiene que averiguar cuál de los dos participantes es "el otro" ni si es una
 * persona o un refugio: recibe nombre e imagen listos para pintar la fila.
 */
export interface ContactoChatDto {
  /**
   * DERIVADO por el backend, no es `chat_tipo`: sale de si el chat tiene refugio y de si
   * quien mira pertenece a ese refugio. `chat_tipo` no se lee — sus valores no están
   * definidos en MODELO_DATOS.md.
   */
  tipo: 'USUARIO' | 'REFUGIO';
  /** Id del Usuario o del Refugio según `tipo`. NO es el id del chat. */
  id: number;
  /** "Nombre Apellido" si es un usuario, la razón social si es un refugio. */
  nombre: string;
  imagenUrl: string | null;
  /**
   * `false` si la cuenta del contacto está dada de baja. El chat se muestra igual: el
   * placeholder ("cuenta dada de baja", grisado, input deshabilitado) lo decide el cliente,
   * el backend manda el hecho y no el texto.
   */
  activo: boolean;
}

/**
 * Qué es un mensaje. `TEXTO` es lo que escribe una persona, con o sin adjuntos; el resto son
 * tarjetas, con `contenido` vacío:
 *
 * - `SOLICITUD` y `ANIMAL_PERDIDO` las emite el usuario SISTEMA (no son de nadie de la sala).
 * - `SOLICITUD_ESTADO` también la emite SISTEMA, pero no es una tarjeta: es una línea con el aviso
 *   en `contenido` ("La solicitud fue aceptada").
 * - `MASCOTA` y `UBICACION_REFUGIO` las manda una persona: van de su lado y las puede eliminar.
 */
export type TipoMensajeDto =
  'TEXTO' | 'SOLICITUD' | 'SOLICITUD_ESTADO' | 'ANIMAL_PERDIDO' | 'MASCOTA' | 'UBICACION_REFUGIO';

/** Vista previa del último mensaje. `null` si la sala todavía no tiene ninguno. */
export interface UltimoMensajeDto {
  /** Sin truncar: el recorte visual es del cliente. */
  contenido: string;
  /** ISO 8601 crudo. El "hace 5 min" lo formatea el cliente. */
  fecha: string;
  /** Para el prefijo "Vos: ..." sin que el cliente compare ids. */
  esMio: boolean;
  /** Un mensaje puede ser sólo foto: sin esto el preview quedaría vacío. */
  tieneImagen: boolean;
  /**
   * El adjunto del último mensaje es un video y no una foto. Viaja aparte de `tieneImagen`
   * —que sigue en `true`— para no romper a los clientes que sólo conocen ese campo: los
   * viejos muestran "Foto" y los nuevos pueden mostrar "Video".
   */
  tieneVideo: boolean;
  /**
   * `SOLICITUD` cuando lo último de la sala es la tarjeta de una solicitud,
   * `ANIMAL_PERDIDO` cuando es la de un aviso reclamado (HU-13.2), `MASCOTA` cuando alguien
   * compartió una mascota y `UBICACION_REFUGIO` cuando el refugio mandó su ubicación: su
   * `contenido` va vacío y el cliente pone el texto ("Solicitud", "Mascota compartida"…),
   * igual que con la foto.
   */
  tipo: TipoMensajeDto;
  /**
   * El autor lo eliminó. Viaja con `contenido` vacío y sin adjuntos: el texto ("Se eliminó
   * este mensaje") lo pone el cliente, igual que con la foto o la tarjeta.
   */
  eliminado: boolean;
  /** Con `eliminado`: no fue su autor, lo ocultó un administrador. */
  eliminadoPorModeracion: boolean;
}

/**
 * Una fila de la lista de chats (GUI-08 / GUI-31).
 *
 * La forma está pensada para que sea también el payload de un evento de websocket
 * "llegó un mensaje nuevo" (HU-5.2): es autocontenida, `chatId` es un identificador estable
 * y `noLeidos` es un número absoluto, no un delta. Así el cliente reemplaza el ítem entero
 * y reordena en memoria, sin refetch del listado.
 */
export interface ConversacionDto {
  chatId: number;
  contacto: ContactoChatDto;
  ultimoMensaje: UltimoMensajeDto | null;
  /**
   * Mensajes del chat que el usuario autenticado no emitió y son posteriores a su última
   * lectura de esa sala (`usuario_chat_ultima_lectura`).
   */
  noLeidos: number;
  /**
   * Clave de orden, NUNCA null: fecha del último mensaje o, si la sala está vacía, fecha de
   * creación del chat. Viaja aparte de `ultimoMensaje.fecha` para que el cliente pueda
   * reordenar sin ramificar por el caso vacío.
   */
  fechaUltimaActividad: string;
}

/**
 * `total` alimenta el badge de la pestaña Chat.
 *
 * Hoy es siempre `chats.length` porque el listado no pagina — viaja como campo aparte, igual
 * que en Favoritos, para que agregar paginación no cambie la forma del contrato y el
 * contador pueda seguir siendo el total real y no el de la página.
 */
export interface ListaChatsDto {
  total: number;
  chats: ConversacionDto[];
}

// ─────────────── HU-5.2 · Sala de conversación (GUI-14) ───────────────

/**
 * Un mensaje, con la MISMA forma en el historial REST y en el evento `chat:mensaje-nuevo`
 * del socket. Es deliberado: el cliente usa un solo tipo y un solo mapper, y puede mezclar
 * en una lista mensajes que llegaron por caminos distintos.
 *
 * No lleva `esMio` calculado por el backend: viaja `usuarioId` y el cliente lo compara con
 * su sesión. Es un dato, no una vista — a diferencia del `esMio` del preview de HU-5.1, que
 * existe para no obligar al listado a conocer al emisor de cada última línea.
 */
export interface MensajeDto {
  id: number;
  /** Redundante dentro del historial, imprescindible en el evento de socket. */
  chatId: number;
  /** Cadena vacía en un mensaje de solo foto. Sin truncar. */
  contenido: string;
  /**
   * PRIMERA foto del mensaje, o null si es solo texto. Se mantiene por compatibilidad con
   * los clientes que sólo saben de una: es siempre `imagenes[0]`.
   */
  imagenUrl: string | null;
  /** Todas las fotos, en el orden en que se enviaron. Vacío si el mensaje es solo texto. */
  imagenes: string[];
  /**
   * Las MISMAS URLs de `imagenes`, cada una con su tipo ya resuelto por el backend.
   *
   * Existe porque `imagenes` hoy puede traer un video y su nombre ya no alcanza para saber
   * qué hay adentro. El cliente no deduce el tipo de la extensión: lo recibe, igual que
   * recibe el contacto del listado ya resuelto. `imagenes` se mantiene sin tocar para no
   * romper a los clientes que ya la consumen.
   */
  adjuntos: AdjuntoMensaje[];
  /** Id del emisor. El cliente decide de qué lado de la burbuja va. */
  usuarioId: number;
  /**
   * Qué es este mensaje. `SOLICITUD` y `ANIMAL_PERDIDO` los emite el usuario SISTEMA y
   * traen `solicitud` o `aviso` completos; `MASCOTA` y `UBICACION_REFUGIO` los manda una
   * persona y traen `mascota` o `ubicacion`. Todos son tarjetas, no burbujas de texto.
   */
  tipo: TipoMensajeDto;
  /**
   * El otro ya lo recibió en algún dispositivo, aunque no lo haya abierto. Es el segundo
   * tilde. Un mensaje leído está siempre entregado.
   */
  entregado: boolean;
  /** El otro lo leyó: el doble tilde pintado. */
  leido: boolean;
  /**
   * Cuándo lo leyó el otro, ISO 8601 crudo, o `null` si todavía no. Es la marca de lectura
   * del contacto, no del mensaje: con el modelo por participante, todos los mensajes que una
   * lectura cubrió comparten la misma hora.
   */
  fechaLectura: string | null;
  /** Sólo en los de tipo `SOLICITUD`. */
  solicitud: SolicitudEnChatDto | null;
  /** Sólo en los de tipo `ANIMAL_PERDIDO` (HU-13.2). */
  aviso: AvisoEnChatDto | null;
  /** Sólo en los de tipo `MASCOTA`: la mascota compartida. */
  mascota: MascotaEnChatDto | null;
  /** Sólo en los de tipo `UBICACION_REFUGIO`: la ubicación del refugio de la sala. */
  ubicacion: UbicacionRefugioEnChatDto | null;
  /**
   * El autor lo eliminó. El mensaje sigue en el historial —en su lugar la sala pinta "Se
   * eliminó este mensaje"— pero viaja vacío: `contenido` en `""`, sin adjuntos y sin cita. No
   * alcanza con esconderlo en el cliente: con la URL firmada en la mano, el otro podría seguir
   * abriendo la foto hasta que venza.
   */
  eliminado: boolean;
  /** Con `eliminado`: no fue su autor, lo ocultó un administrador. */
  eliminadoPorModeracion: boolean;
  /** El mensaje al que éste responde, ya resumido para la cita, o `null` si no responde a nada. */
  respondeA: MensajeCitadoDto | null;
  /** ISO 8601 crudo. La hora la formatea el cliente. */
  fechaAlta: string;
}

/**
 * Lo que la burbuja que responde muestra del mensaje citado (deslizar para responder).
 *
 * Es un resumen y no el mensaje entero, por lo mismo que la solicitud embebida: la cita pinta
 * una línea de texto y, como mucho, una miniatura. Si el citado se eliminó después, la cita lo
 * dice (`eliminado`) y no muestra nada de lo que decía.
 */
export interface MensajeCitadoDto {
  id: number;
  /** Autor del citado. Si dice "Vos" o el nombre del contacto lo decide el cliente. */
  usuarioId: number;
  /** Sin truncar. Vacío si el citado era sólo adjuntos o si se eliminó. */
  contenido: string;
  /**
   * Qué adjuntos llevaba, para el "Foto" / "Video" de la cita, o `null` si ninguno.
   * `miniaturaUrl` es la primera foto, firmada; un video no tiene miniatura (el servidor no
   * genera fotogramas), así que va `null` y el cliente pone el ícono.
   */
  adjunto: { tipo: TipoAdjunto; cantidad: number; miniaturaUrl: string | null } | null;
  eliminado: boolean;
}

/**
 * Respuesta de eliminar un mensaje, y payload del evento `chat:mensaje-eliminado`: con el id
 * alcanza para que cada cliente reemplace la burbuja por el aviso, sin pedir nada más.
 */
export interface MensajeEliminadoDto {
  chatId: number;
  mensajeId: number;
  /** Lo ocultó un administrador. Ausente si lo eliminó su autor. */
  porModeracion?: true;
}

/**
 * La solicitud que originó la sala, tal como la pinta la tarjeta embebida y el subtítulo de
 * la cabecera (GUI-14).
 *
 * Es un resumen y no la solicitud entera: lo que el chat necesita mostrar. El detalle
 * completo sigue viviendo en `GET /solicitudes/:id`, y el cliente navega ahí con el `id`.
 */
export interface SolicitudEnChatDto {
  id: number;
  /** Quien la envió: el cliente lo compara con la sesión para saber de qué lado va la tarjeta. */
  usuarioId: number;
  /** "Adopcion" o "Transito", del catálogo `TipoSolicitud`. */
  tipo: string;
  /** Estado vigente: "Pendiente", "Aceptada", "Rechazada"… El color lo decide el cliente. */
  estado: string;
  /** ISO 8601 crudo: cuándo se envió. */
  fechaAlta: string;
  /** ISO 8601 crudo: cuándo se resolvió, o `null` si sigue abierta. */
  fechaRespuesta: string | null;
  /** El período ofrecido, solo en un tránsito (fechas `AAAA-MM-DD`). */
  transito: { fechaInicio: string; fechaFin: string } | null;
  mascota: {
    id: number;
    /** `null` en una mascota sin nombre cargado: el texto de relleno lo pone el cliente. */
    nombre: string | null;
    /** Nombre de la especie, del catálogo. */
    especie: string;
    /** Para decir "adoptado" o "adoptada" como corresponde. */
    genero: 'MACHO' | 'HEMBRA';
    /** ISO 8601 crudo, o `null` si no se cargó. La edad la calcula el cliente. */
    fechaNacimiento: string | null;
    imagenUrl: string | null;
  };
}

/**
 * El aviso de animal perdido/encontrado que abrió la sala de reencuentro (HU-13.2), tal como
 * lo pintan la tarjeta embebida y la cabecera.
 *
 * Mismo criterio que `SolicitudEnChatDto`: es un resumen y no el aviso entero. El detalle
 * completo sigue saliendo del portal (`GET /animales-perdidos`), y el cliente navega ahí
 * con el `id`.
 *
 * NO lleva coordenadas ni distancia: la regla 6 de la spec 020 es que las del dispositivo no
 * se exponen nunca, y la distancia depende de dónde está quien mira, que en una sala de chat
 * no es un dato que la tarjeta necesite.
 */
export interface AvisoEnChatDto {
  id: number;
  /** `null` en un aviso "Encontrado" sin nombre: el texto de relleno lo pone el cliente. */
  nombre: string | null;
  /** Nombre de la especie, del catálogo, o `null` si el aviso no la tiene cargada. */
  especie: string | null;
  /** Estado vigente: "Perdido", "Encontrado" o "Resuelto". El color lo decide el cliente. */
  estado: string;
  /** Portada del aviso. */
  imagenUrl: string;
  /** «referencia, localidad - provincia», ya armada por el backend. */
  ubicacion: string | null;
  /** Sólo el día, como en el portal, o `null` si el aviso no la tiene. */
  fechaSuceso: string | null;
  /** ISO 8601 crudo: cuándo se publicó el aviso. */
  fechaAlta: string;
}

/**
 * Una mascota compartida en la sala, tal como la pinta su tarjeta y la lista para elegirla.
 *
 * Se resuelve en el momento del pedido, como la solicitud embebida: si la adoptaron o se
 * despublicó después de compartirla, la tarjeta lo dice.
 */
export interface MascotaEnChatDto {
  id: number;
  /** `null` en una mascota sin nombre cargado: el texto de relleno lo pone el cliente. */
  nombre: string | null;
  especie: string;
  raza: string;
  genero: 'MACHO' | 'HEMBRA';
  tamanio: 'PEQUENO' | 'MEDIANO' | 'GRANDE' | null;
  /** Sólo el día (`AAAA-MM-DD`), o `null`. La edad la calcula el cliente. */
  fechaNacimiento: string | null;
  /** La foto de la publicación, o la de la mascota si aquélla no tiene. */
  imagenUrl: string | null;
  /** Estado vigente ("Disponible", "Adoptado"…), o `null` si la mascota no tiene ninguno. */
  estado: string | null;
  /**
   * La publicación activa, que es a donde lleva "Ver mascota". `null` si ya no está publicada
   * (pausada, finalizada o la mascota se eliminó): el cliente esconde el botón.
   */
  publicacionId: number | null;
}

/**
 * La ubicación del refugio de la sala, tal como la pinta su tarjeta y el diálogo que pregunta
 * antes de mandarla. Sale del perfil del refugio en cada pedido: muestra siempre la dirección
 * vigente.
 */
export interface UbicacionRefugioEnChatDto {
  refugioId: number;
  nombre: string;
  imagenUrl: string | null;
  /** «calle y altura, localidad - provincia», ya armada, o `null` si no la cargó. */
  ubicacion: string | null;
  /** El link de Google Maps del perfil, o `null`. Nunca vienen los dos en `null`. */
  mapaUrl: string | null;
}

/** Las mascotas que se pueden compartir en una sala: favoritas y de la contraparte. */
export interface MascotasCompartiblesDto {
  mascotas: MascotaEnChatDto[];
}

/**
 * Una página del historial, de la más reciente a la más vieja.
 *
 * El orden DESCENDENTE es el que consume una lista invertida (`FlatList inverted`), el que
 * devuelve el índice sin ordenar aparte y el que hace que el cursor signifique "seguir
 * hacia atrás". El cliente NO tiene que dar vuelta la página.
 */
export interface HistorialMensajesDto {
  mensajes: MensajeDto[];
  /** `true` si quedan mensajes más viejos que pedir con `antesDe`. */
  hayMas: boolean;
  /**
   * Id a mandar como `antesDe` para traer la página siguiente (o sea, la anterior en el
   * tiempo). `null` cuando ya se llegó al principio de la conversación.
   */
  proximoCursor: number | null;
}

/**
 * Cabecera de la sala (GUI-14): con esto la pantalla se pinta sola.
 *
 * Existe porque abrir el chat desde una notificación push (HU-4.3) o por deep link no pasa
 * por el listado, así que no hay de dónde sacar nombre ni foto del contacto.
 */
export interface CabeceraChatDto {
  chatId: number;
  contacto: ContactoChatDto;
  /**
   * Presencia en vivo del contacto, tomada del registro en memoria de websockets. Es un
   * snapshot del momento del pedido: a partir de ahí lo actualiza `chat:presencia`.
   */
  enLinea: boolean;
  /** Un lado bloqueó al otro: ninguno puede escribir. */
  bloqueado: boolean;
  /** Lo bloqueó quien pregunta (o su refugio), así que lo puede levantar. */
  bloqueadoPorMi: boolean;
  /**
   * En cuántos MINUTOS suele responder el contacto en esta conversación, o `null` si
   * todavía no contestó lo suficiente como para decir algo.
   *
   * Viaja como número y no como "responde en ~2 h" por el mismo motivo que las fechas van en
   * ISO: el texto es una decisión de UI y el redondeo depende del idioma.
   */
  minutosRespuesta: number | null;
  /** La solicitud vigente de la sala, o `null` si no hay ninguna. */
  solicitud: SolicitudEnChatDto | null;
  /**
   * El aviso de la última tarjeta de aviso de la sala (HU-13.2), o `null` si no hay ninguna.
   *
   * **No es excluyente con `solicitud`**: desde que el reclamo entra en la conversación que ya
   * existía con esa persona, una sala puede tener las dos tarjetas.
   */
  aviso: AvisoEnChatDto | null;
  /**
   * De qué se está hablando: cuál de las dos tarjetas es la vigente, o `null` si no hay
   * ninguna. Es la más reciente, la misma regla que ya regía para dos solicitudes en la misma
   * sala.
   *
   * Lo decide el backend para que el subtítulo de la cabecera no tenga que comparar fechas ni
   * conocer la regla.
   */
  contexto: 'SOLICITUD' | 'ANIMAL_PERDIDO' | null;
}

/**
 * Resultado de marcar la sala como leída.
 *
 * `noLeidos: 0` es constante por definición —se acaba de marcar todo— pero viaja igual para
 * que el cliente actualice el ítem del listado de HU-5.1 en memoria sin refetch ni cuentas
 * propias. `marcados` es cuántos cambiaron de estado en esta llamada: 0 si ya estaba todo
 * leído, que es el caso normal al reabrir una sala.
 */
export interface LeidosDto {
  chatId: number;
  noLeidos: number;
  marcados: number;
}

/**
 * Resultado de acusar recibo de la sala.
 *
 * `marcados` es cuántos mensajes pasaron de "sin entregar" a "entregado" en esta llamada: 0
 * cuando el cliente acusa algo que ya había acusado, que es el caso normal cuando hay varios
 * dispositivos. `hasta` es la marca que quedó guardada, para que el cliente no tenga que
 * adivinar hasta dónde llegó.
 */
export interface EntregadosDto {
  chatId: number;
  marcados: number;
  hasta: string | null;
}

/**
 * Query del historial. Ausencia de `antesDe` = primera página (la más reciente).
 *
 * El cursor es un id de mensaje y no un offset: mientras el usuario scrollea hacia arriba
 * pueden entrar mensajes nuevos, y con offset esa ventana se corre y termina duplicando o
 * salteando filas.
 */
export const historialQuerySchema = z.object({
  antesDe: idSchema('El cursor').optional(),
  limite: z.coerce
    .number()
    .int()
    .positive()
    .max(LIMITES.mensaje.pagina.maximo)
    .optional()
    .default(LIMITES.mensaje.pagina.porDefecto),
});

export type HistorialQuery = z.infer<typeof historialQuerySchema>;

/**
 * Body del envío. El texto es opcional porque un mensaje puede ser solo foto; que venga al
 * menos uno de los dos lo valida el service, que es el único que ve los archivos.
 *
 * Las fotos no se declaran acá: viajan como multipart y las valida el middleware de upload
 * (formato, peso y cantidad), no Zod.
 *
 * `respondeAId` es el mensaje que se cita al responder. Acá sólo se valida que sea un id: que
 * exista, que sea de esta sala y que se pueda responder lo decide el service.
 */
export const enviarMensajeSchema = z.object({
  contenido: textoOpcionalNoNuloSchema({
    max: LIMITES.mensaje.contenido.max,
    etiqueta: 'El mensaje',
  }),
  respondeAId: idSchema('El mensaje que respondés').optional(),
});

export type EnviarMensajeDto = z.infer<typeof enviarMensajeSchema>;

/**
 * Body de compartir una mascota. Acá sólo se valida que sea un id: que esté en favoritos y que
 * sea de la contraparte lo decide el service.
 */
export const compartirMascotaSchema = z.object({
  mascotaId: idSchema('La mascota'),
});

export type CompartirMascotaDto = z.infer<typeof compartirMascotaSchema>;
