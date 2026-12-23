/**
 * Tipo real de un archivo según sus primeros bytes, o `null` si no es ninguno de los que el
 * proyecto acepta. El `mimetype` que llega en la subida lo declara quien la manda: sirve para
 * rechazar rápido, no para confiar.
 */
export function tipoDeArchivo(contenido: Buffer): string | null {
  const texto = (desde: number, hasta: number) => contenido.toString('latin1', desde, hasta);

  if (contenido[0] === 0xff && contenido[1] === 0xd8 && contenido[2] === 0xff) return 'image/jpeg';
  if (texto(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (texto(0, 4) === 'RIFF' && texto(8, 12) === 'WEBP') return 'image/webp';
  // La norma permite que haya algo antes, y algunos escáneres lo hacen.
  if (texto(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (texto(0, 4) === '\x1a\x45\xdf\xa3') return 'video/webm';

  // MP4 y MOV comparten contenedor; las fotos HEIC y AVIF del teléfono también, y no se aceptan.
  const bloque = texto(4, 8);
  if (bloque === 'ftyp') {
    const marca = texto(8, 12);
    if (/^(hei|hev|mif|msf|avi)/.test(marca)) return null;
    return marca === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  // MOV viejos, sin la marca inicial.
  if (['moov', 'mdat', 'wide'].includes(bloque)) return 'video/quicktime';

  return null;
}
