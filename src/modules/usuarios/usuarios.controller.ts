import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { idDeParametro } from '../../shared/responder';
import type {
  ActualizarPerfilBody,
  ActualizarUbicacionBody,
  CambiarPasswordBody,
  ConfirmarCambioEmailBody,
  SolicitarCambioEmailBody,
  PreviewUbicacionBody,
} from './usuarios.dto';
import * as service from './usuarios.service';

export async function obtenerMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const usuario = await service.obtenerPerfil(req.usuario.usuarioId, req.ambito!);
    res.json({ usuario });
  } catch (error) {
    next(error);
  }
}

export async function actualizarMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const usuario = await service.actualizarPerfil(
      req.usuario.usuarioId,
      req.ambito!,
      req.body as ActualizarPerfilBody,
      req.file,
    );
    res.json({ usuario });
  } catch (error) {
    next(error);
  }
}

export async function subirDocumentos(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const archivos = (req.files ?? {}) as service.ArchivosDocumentos;
    const documentos = await service.subirDocumentos(req.usuario.usuarioId, archivos);
    res.json({ mensaje: 'Recibimos tu documentación. La revisamos a la brevedad.', documentos });
  } catch (error) {
    next(error);
  }
}

export async function actualizarUbicacion(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const { mapaUrl } = req.body as ActualizarUbicacionBody;
    const usuario = await service.actualizarUbicacion(req.usuario.usuarioId, req.ambito!, mapaUrl);
    res.json({ usuario });
  } catch (error) {
    next(error);
  }
}

export async function previewUbicacion(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const ubicacion = await service.previewUbicacion(req.body as PreviewUbicacionBody);
    res.json({ ubicacion });
  } catch (error) {
    next(error);
  }
}

export async function cambiarPassword(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    res.json(await service.cambiarPassword(req.usuario.usuarioId, req.body as CambiarPasswordBody));
  } catch (error) {
    next(error);
  }
}

export async function solicitarCambioEmail(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const body = req.body as SolicitarCambioEmailBody;
    res.json(await service.solicitarCambioEmail(req.usuario.usuarioId, body));
  } catch (error) {
    next(error);
  }
}

export async function confirmarCambioEmail(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const body = req.body as ConfirmarCambioEmailBody;
    res.json(await service.confirmarCambioEmail(req.usuario.usuarioId, body));
  } catch (error) {
    next(error);
  }
}

/** Carga única del DNI (spec 027). */
export async function cargarDni(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    const usuario = await service.cargarDni(req.usuario.usuarioId, req.body.dni, req.ambito!);
    res.json({ usuario });
  } catch (error) {
    next(error);
  }
}

export async function darDeBajaMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.usuario) {
      throw new AppError('NO_AUTENTICADO', 'Falta el token de autenticación', 401);
    }
    await service.darDeBajaCuenta(req.usuario.usuarioId);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

/** Perfil público de otra persona (spec 023). */
export async function obtenerPerfilPublico(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    res.json(await service.obtenerPerfilPublico(idDeParametro(req), req.usuario!.usuarioId));
  } catch (error) {
    next(error);
  }
}
