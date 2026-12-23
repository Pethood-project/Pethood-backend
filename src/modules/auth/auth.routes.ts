import { Router } from 'express';
import { autenticar } from '../../middlewares/auth';
import { comprimirImagen } from '../../middlewares/comprimirImagen';
import { limitar, porEmail, porIp } from '../../middlewares/limitar';
import { uploadImagenOpcional } from '../../middlewares/uploadImagen';
import { validar } from '../../middlewares/validar';
import {
  LIMITE_ACCESO_POR_IP,
  LIMITE_INTENTOS,
  LIMITE_REGISTRO_POR_IP,
} from '../../shared/rateLimit';
import * as authController from './auth.controller';
import {
  canjeGoogleBodySchema,
  confirmarEmailBodySchema,
  googleIdTokenBodySchema,
  loginBodySchema,
  recuperarBodySchema,
  reenviarCodigoBodySchema,
  registroBodySchema,
  registroRefugioBodySchema,
  resetearBodySchema,
} from './auth.dto';

export const authRouter = Router();

// Además de los 5 intentos por cuenta del login: frena a quien prueba muchas cuentas distintas.
authRouter.use(limitar('acceso', LIMITE_ACCESO_POR_IP, porIp));

authRouter.post(
  '/registro',
  limitar('registro', LIMITE_REGISTRO_POR_IP, porIp),
  uploadImagenOpcional('imagen'),
  comprimirImagen,
  validar(registroBodySchema),
  authController.registro,
);
authRouter.post(
  '/registro-refugio',
  uploadImagenOpcional('imagen'),
  comprimirImagen,
  validar(registroRefugioBodySchema),
  authController.registroRefugio,
);
// Confirmar el correo: registrarse no abre sesión hasta ingresar el código que llega por mail.
authRouter.post(
  '/confirmar-email',
  validar(confirmarEmailBodySchema),
  authController.confirmarEmail,
);
authRouter.post(
  '/reenviar-codigo',
  validar(reenviarCodigoBodySchema),
  limitar('reenviar-codigo', LIMITE_INTENTOS, porEmail),
  authController.reenviarCodigo,
);
authRouter.post('/login', validar(loginBodySchema), authController.login);
authRouter.post('/logout', autenticar, authController.logout);
authRouter.post(
  '/recuperar',
  validar(recuperarBodySchema),
  limitar('recuperar', LIMITE_INTENTOS, porEmail),
  authController.recuperar,
);
authRouter.post('/resetear', validar(resetearBodySchema), authController.resetear);

authRouter.post('/google', validar(googleIdTokenBodySchema), authController.loginGoogleIdToken);
authRouter.post('/google/canje', validar(canjeGoogleBodySchema), authController.canjearGoogle);
authRouter.get('/google', authController.iniciarGoogle);
authRouter.get('/google/callback', authController.callbackGoogle);
