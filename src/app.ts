import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { apiRouter } from './routes';
import { errorHandler } from './middlewares/errorHandler';
import { env } from './config/env';
import { opcionesCors } from './shared/origenes';
import { esRutaPrivada } from './shared/archivosPrivados';
import { enlaceTemporalR2, r2Habilitado } from './shared/r2';
import { DIRECTORIO_UPLOADS, RUTA_PUBLICA_ARCHIVOS } from './shared/storage';
import { normalizarRutaArchivo, verificarFirma } from './shared/urlFirmada';

export const app = express();

app.set('trust proxy', env.TRUST_PROXY);

// `cross-origin`: el panel está en otro dominio y muestra las fotos con <img>.
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors(opcionesCors));
app.use(express.json());

// Archivos subidos (fotos de mascotas, etc.). Va antes del router para que no lo
// intercepte el 404 de la API.
//
// Las subcarpetas privadas —adjuntos de chat, historia clínica, seguimiento— exigen la firma
// que emiten los DTOs; el resto (mascotas, publicaciones, perfiles) sigue siendo público
// porque se muestra en el feed de adopción. La autorización va en la URL y no en un header
// porque el `<Image>` de React Native no manda `Authorization` — ver `shared/urlFirmada.ts`.
app.use(RUTA_PUBLICA_ARCHIVOS, (req, res, next) => {
  const ruta = normalizarRutaArchivo(req.path);

  if (ruta !== null && !esRutaPrivada(ruta)) {
    next();
    return;
  }

  if (ruta !== null && verificarFirma(ruta, req.query.exp, req.query.sig)) {
    next();
    return;
  }

  res.status(403).json({
    error: {
      codigo: 'ARCHIVO_NO_AUTORIZADO',
      mensaje: 'El enlace no es válido o venció. Volvé a abrir la pantalla.',
    },
  });
});

app.use(RUTA_PUBLICA_ARCHIVOS, express.static(DIRECTORIO_UPLOADS));

// Lo privado que no está en el disco está en el bucket privado. A este punto la firma ya se
// verificó: se manda a un enlace de Cloudflare que no dura más que ella.
app.use(RUTA_PUBLICA_ARCHIVOS, async (req, res, next) => {
  const ruta = normalizarRutaArchivo(req.path);
  if (!r2Habilitado() || ruta === null || !esRutaPrivada(ruta)) {
    next();
    return;
  }

  const segundos = (Number(req.query.exp) - Date.now()) / 1000;
  const enlace = await enlaceTemporalR2(ruta.replace(/^\/+/, ''), segundos);
  res.set('Cache-Control', 'no-store').redirect(enlace);
});

app.use('/api/v1', apiRouter);

// 404 uniforme
app.use((_req, res) => {
  res.status(404).json({ error: { codigo: 'NO_ENCONTRADO', mensaje: 'Recurso inexistente' } });
});

// Manejo central de errores (siempre al final)
app.use(errorHandler);
