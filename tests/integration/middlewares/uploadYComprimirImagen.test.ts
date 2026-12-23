import type { Server } from 'node:http';
import express from 'express';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comprimirImagen } from '../../../src/middlewares/comprimirImagen';
import { errorHandler } from '../../../src/middlewares/errorHandler';
import { uploadDocumento } from '../../../src/middlewares/uploadDocumento';
import { uploadAdjuntosChatOpcional, uploadImagen } from '../../../src/middlewares/uploadImagen';

describe('uploadImagen + comprimirImagen (integración)', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.post('/test', uploadImagen('imagen'), comprimirImagen, (req, res) => {
      res.json({ size: req.file?.size, mimetype: req.file?.mimetype });
    });
    app.post('/documento', uploadDocumento('documento'), comprimirImagen, (req, res) => {
      res.json({ mimetype: req.file?.mimetype });
    });
    app.post('/chat', uploadAdjuntosChatOpcional('foto', 3), comprimirImagen, (req, res) => {
      res.json({ tipos: (req.files as Express.Multer.File[]).map((f) => f.mimetype) });
    });
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('No se pudo levantar el servidor de prueba');
    }
    baseUrl = `http://localhost:${address.port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('comprime una imagen jpeg válida y responde 200', async () => {
    const original = await sharp({
      create: { width: 2000, height: 2000, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg({ quality: 100 })
      .toBuffer();

    const form = new FormData();
    form.append('imagen', new Blob([original], { type: 'image/jpeg' }), 'test.jpg');

    const res = await fetch(`${baseUrl}/test`, { method: 'POST', body: form });
    const body = (await res.json()) as { size: number; mimetype: string };

    expect(res.status).toBe(200);
    expect(body.mimetype).toBe('image/jpeg');
    expect(body.size).toBeLessThan(original.length);
  });

  it('rechaza un archivo que no es imagen con 400 y el formato de error del proyecto', async () => {
    const form = new FormData();
    form.append(
      'imagen',
      new Blob([Buffer.from('no es una imagen')], { type: 'text/plain' }),
      'archivo.txt',
    );

    const res = await fetch(`${baseUrl}/test`, { method: 'POST', body: form });
    const body = (await res.json()) as { error: { codigo: string; mensaje: string } };

    expect(res.status).toBe(400);
    expect(body.error.codigo).toBe('ARCHIVO_INVALIDO');
  });

  it('recorta y rota la imagen antes de comprimir cuando vienen esos parámetros', async () => {
    const original = await sharp({
      create: { width: 2000, height: 1000, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg({ quality: 100 })
      .toBuffer();

    const form = new FormData();
    form.append('imagen', new Blob([original], { type: 'image/jpeg' }), 'test.jpg');
    form.append('cropX', '0');
    form.append('cropY', '0');
    form.append('cropWidth', '1000');
    form.append('cropHeight', '1000');
    form.append('rotacion', '90');

    const res = await fetch(`${baseUrl}/test`, { method: 'POST', body: form });
    const body = (await res.json()) as { size: number; mimetype: string };

    expect(res.status).toBe(200);
    expect(body.mimetype).toBe('image/jpeg');
    expect(body.size).toBeLessThan(original.length);
  });

  it('rechaza un recorte que excede el tamaño de la imagen', async () => {
    const original = await sharp({
      create: { width: 500, height: 500, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg({ quality: 100 })
      .toBuffer();

    const form = new FormData();
    form.append('imagen', new Blob([original], { type: 'image/jpeg' }), 'test.jpg');
    form.append('cropX', '0');
    form.append('cropY', '0');
    form.append('cropWidth', '600');
    form.append('cropHeight', '600');

    const res = await fetch(`${baseUrl}/test`, { method: 'POST', body: form });
    const body = (await res.json()) as { error: { codigo: string; mensaje: string } };

    expect(res.status).toBe(400);
    expect(body.error.codigo).toBe('RECORTE_INVALIDO');
  });

  it('rechaza una rotación fuera de los ángulos permitidos', async () => {
    const original = await sharp({
      create: { width: 500, height: 500, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg({ quality: 100 })
      .toBuffer();

    const form = new FormData();
    form.append('imagen', new Blob([original], { type: 'image/jpeg' }), 'test.jpg');
    form.append('rotacion', '45');

    const res = await fetch(`${baseUrl}/test`, { method: 'POST', body: form });
    const body = (await res.json()) as { error: { codigo: string; mensaje: string } };

    expect(res.status).toBe(400);
    expect(body.error.codigo).toBe('VALIDACION');
  });

  describe('el tipo sale del contenido, no de lo que declara quien sube', () => {
    const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom0000isommp42')]);
    const MOV = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypqt  0000qt  ')]);
    const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic0000mif1heic')]);
    const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);
    const PDF = Buffer.from('%PDF-1.7\n1 0 obj');
    const HTML = Buffer.from('<html><script>alert(1)</script></html>');

    async function subir(ruta: string, campo: string, tipo: string, contenido: Buffer) {
      const form = new FormData();
      form.append(campo, new Blob([new Uint8Array(contenido)], { type: tipo }), 'archivo');
      const res = await fetch(`${baseUrl}${ruta}`, { method: 'POST', body: form });
      return { status: res.status, body: (await res.json()) as Record<string, never> };
    }

    it.each([
      ['imagen', '/test', 'imagen', 'image/jpeg', HTML],
      ['imagen HEIC renombrada', '/test', 'imagen', 'image/jpeg', HEIC],
      ['pdf', '/documento', 'documento', 'application/pdf', HTML],
      ['video', '/chat', 'foto', 'video/mp4', HTML],
      ['video que en realidad es un pdf', '/chat', 'foto', 'video/mp4', PDF],
      ['foto en un campo de imagen que es un video', '/test', 'imagen', 'image/jpeg', MP4],
      ['archivo vacío', '/test', 'imagen', 'image/png', Buffer.alloc(0)],
    ])('rechaza con 400: %s', async (_caso, ruta, campo, tipo, contenido) => {
      const { status, body } = await subir(ruta, campo, tipo, contenido);

      expect(status).toBe(400);
      expect(body.error).toMatchObject({ codigo: 'ARCHIVO_INVALIDO' });
    });

    it('acepta un pdf real', async () => {
      expect(await subir('/documento', 'documento', 'application/pdf', PDF)).toEqual({
        status: 200,
        body: { mimetype: 'application/pdf' },
      });
    });

    it.each([
      ['mp4', MP4, 'video/mp4'],
      ['mov', MOV, 'video/quicktime'],
      ['webm', WEBM, 'video/webm'],
    ])('acepta un video %s y corrige el tipo mal declarado', async (_caso, contenido, real) => {
      expect(await subir('/chat', 'foto', 'video/mp4', contenido)).toEqual({
        status: 200,
        body: { tipos: [real] },
      });
    });

    it('acepta una foto png declarada como jpeg (pasa en algunos teléfonos)', async () => {
      const png = await sharp({
        create: { width: 20, height: 20, channels: 3, background: '#fff' },
      })
        .png()
        .toBuffer();

      expect(await subir('/test', 'imagen', 'image/jpeg', png)).toMatchObject({
        status: 200,
        body: { mimetype: 'image/png' },
      });
    });

    it('una imagen dañada da un mensaje claro y no un error interno', async () => {
      const entera = await sharp({
        create: { width: 300, height: 300, channels: 3, background: '#a33' },
      })
        .png()
        .toBuffer();

      const { status, body } = await subir('/test', 'imagen', 'image/png', entera.subarray(0, 40));

      expect(status).toBe(400);
      expect(body.error).toMatchObject({
        codigo: 'ARCHIVO_INVALIDO',
        mensaje: expect.stringContaining('dañada'),
      });
    });
  });
});
