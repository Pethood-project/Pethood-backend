import type { NextFunction, Request } from 'express';
import { tipoDeArchivo } from '../shared/tipoDeArchivo';
import { AppError } from './errorHandler';

/** Todo lo que subió el pedido, venga de `single`, `array` o `fields`. */
export function archivosDe(req: Request): Express.Multer.File[] {
  const varios = Array.isArray(req.files) ? req.files : Object.values(req.files ?? {}).flat();
  return [...(req.file ? [req.file] : []), ...varios];
}

/** `image/png` → `image`. Un PDF es su propia familia. */
const familia = (mimetype: string): string =>
  mimetype.startsWith('image/') || mimetype.startsWith('video/')
    ? mimetype.split('/')[0]!
    : mimetype;

/**
 * Compara lo que se declaró con el contenido. Si es de la misma familia (un PNG enviado como
 * JPG, un MOV como MP4: pasa en algunos teléfonos) corrige el tipo, del que sale la extensión
 * con la que se guarda. Si no, rechaza.
 */
export function corregirTipos(req: Request, next: NextFunction): void {
  for (const archivo of archivosDe(req)) {
    const real = tipoDeArchivo(archivo.buffer);
    if (real === null || familia(real) !== familia(archivo.mimetype)) {
      next(
        new AppError(
          'ARCHIVO_INVALIDO',
          'El archivo está dañado o no es del formato que dice ser. Probá con otro.',
          400,
        ),
      );
      return;
    }
    archivo.mimetype = real;
  }
  next();
}
