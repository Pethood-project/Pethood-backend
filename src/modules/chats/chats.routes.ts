import { Router } from 'express';
import { requiereAmbito } from '../../middlewares/ambito';
import { autenticar } from '../../middlewares/auth';
import { comprimirImagen } from '../../middlewares/comprimirImagen';
import { limitar, porUsuario } from '../../middlewares/limitar';
import { uploadAdjuntosChatOpcional, validarTamanioAdjuntos } from '../../middlewares/uploadImagen';
import { validar } from '../../middlewares/validar';
import { LIMITE_MENSAJES } from '../../shared/rateLimit';
import { LIMITES } from '../../shared/validation/limits';
import * as controller from './chats.controller';
import { compartirMascotaSchema, enviarMensajeSchema } from './chats.dto';

export const chatsRouter = Router();

// Sin middleware de roles en todo el módulo, a propósito: cualquier usuario autenticado
// puede ver SUS conversaciones, y quién participa de cada sala lo define UsuarioChat, no el
// rol. La autorización de las rutas de sala es `exigirParticipante` en el service.
chatsRouter.use(autenticar);

// HU-5.1: listado de GUI-08 / GUI-31, ordenado por fecha del último mensaje descendente.
//
// Sin `validar(...)`: el endpoint no recibe body ni query params. Cuando HU-5.3 sume la
// búsqueda por nombre de contacto, el schema se compone en chats.dto.ts y se engancha acá.
chatsRouter.get('/', controller.listar);

// Cada perfil (personal / refugio) abre solo sus conversaciones — ver `shared/ambito.ts`.
// Va en cada ruta de sala antes que todo, incluido el multer del envío: si la sala es del
// otro perfil no tiene sentido ni parsear los adjuntos. La única que no lo lleva es
// `/entregados`: el acuse de recibo es del dispositivo, no del perfil que se está mirando.
const delAmbito = controller.exigirAmbitoDelChat;

// Todo lo que escribe en una sala: mensajes, mascotas y ubicación.
const limitarMensajes = limitar('chat', LIMITE_MENSAJES, porUsuario);

// HU-5.2: cabecera de la sala (GUI-14). Existe para que abrir el chat desde una notificación
// o un deep link no dependa de haber pasado por el listado.
chatsRouter.get('/:chatId', delAmbito, controller.obtenerCabecera);

// HU-5.2: historial paginado por cursor. La query se valida en el controller — `validar` es
// de body.
chatsRouter.get('/:chatId/mensajes', delAmbito, controller.listarMensajes);

// HU-5.2: envío. Acepta multipart (texto y/o fotos) y JSON (sólo texto), en ese orden:
// multer tiene que poblar `req.body` antes de que Zod lo valide, y las fotos se comprimen
// antes de que el service las persista. Mismo pipeline que el alta de mascota (HU-6.1).
//
// El campo sigue llamándose `foto` aunque acepte varias y aunque ahora también acepte video:
// es el nombre que ya usa el cliente y multipart admite repetirlo sin cambiar nada de su
// lado. Renombrarlo a `adjunto` obligaría a versionar el endpoint por un tema de nombre.
chatsRouter.post(
  '/:chatId/mensajes',
  limitarMensajes,
  delAmbito,
  uploadAdjuntosChatOpcional('foto', LIMITES.mensaje.fotos.maximo),
  // Antes de comprimir: después, el peso que se mide ya no es el que subió el usuario.
  validarTamanioAdjuntos,
  comprimirImagen,
  validar(enviarMensajeSchema),
  controller.enviarMensaje,
);

// Eliminar un mensaje propio (baja lógica): en la sala queda el aviso "Se eliminó este
// mensaje". Que sea del autor lo verifica el service; el ámbito, como en el resto de la sala.
chatsRouter.delete('/:chatId/mensajes/:mensajeId', delAmbito, controller.eliminarMensaje);

// Bloquear al contacto: nadie escribe hasta que lo levante quien lo puso (o su refugio).
chatsRouter.post('/:chatId/bloqueo', delAmbito, controller.bloquear);
chatsRouter.delete('/:chatId/bloqueo', delAmbito, controller.desbloquear);

// Tarjetas de la hoja "Enviar en el chat" que manda una persona (2026-10-12). Cada par es un
// GET para el diálogo que pregunta antes y un POST que deja la tarjeta.
//
// Compartir una mascota se puede desde los dos perfiles, con reglas distintas que decide el
// service mirando la sala: como persona, una favorita que sea de la contraparte; como refugio,
// una propia publicada. Mandar la ubicación es sólo del REFUGIO, y el service además verifica
// que la sala sea del refugio de quien la manda.
chatsRouter.get('/:chatId/mascotas-compartibles', delAmbito, controller.listarMascotasCompartibles);
chatsRouter.post(
  '/:chatId/mascotas',
  limitarMensajes,
  delAmbito,
  validar(compartirMascotaSchema),
  controller.compartirMascota,
);
chatsRouter.get(
  '/:chatId/ubicacion-refugio',
  delAmbito,
  requiereAmbito('REFUGIO'),
  controller.obtenerUbicacionRefugio,
);
chatsRouter.post(
  '/:chatId/ubicacion-refugio',
  limitarMensajes,
  delAmbito,
  requiereAmbito('REFUGIO'),
  controller.enviarUbicacionRefugio,
);

// HU-5.2: marcar la conversación como leída. Es POST y no PATCH porque no se edita un
// recurso identificado: se ejecuta la acción "leí esta sala" sobre un conjunto de mensajes.
chatsRouter.post('/:chatId/leidos', delAmbito, controller.marcarLeidos);

// HU-5.2: acusar que los mensajes LLEGARON, aunque no se haya abierto la conversación. Es
// el segundo tilde, y va por REST por lo mismo que el envío: el socket no escribe.
chatsRouter.post('/:chatId/entregados', controller.marcarEntregados);
