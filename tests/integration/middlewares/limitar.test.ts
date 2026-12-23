import type { Server } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../src/config/env';
import { errorHandler } from '../../../src/middlewares/errorHandler';
import { limitar, porEmail, porIp, porUsuario } from '../../../src/middlewares/limitar';
import { uploadImagen } from '../../../src/middlewares/uploadImagen';
import { limpiarIntentos } from '../../../src/shared/rateLimit';

const LIMITE = { max: 2, ventanaMs: 60_000 };

describe('límites por conexión y por cuenta', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use((req, _res, next) => {
      const id = Number(req.headers['x-usuario']);
      if (id) req.usuario = { usuarioId: id } as never;
      next();
    });
    const ok: express.RequestHandler = (_req, res) => void res.json({ ok: true });
    app.post('/ip', limitar('t-ip', LIMITE, porIp), ok);
    app.post('/email', limitar('t-email', LIMITE, porEmail), ok);
    app.post('/usuario', limitar('t-usuario', LIMITE, porUsuario), ok);
    app.post('/foto', uploadImagen('foto'), ok);
    app.use(errorHandler);
    await new Promise<void>((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://localhost:${(server.address() as { port: number }).port}`;
  });

  afterAll(() => {
    server.close();
  });

  beforeEach(async () => {
    env.TRUST_PROXY = 1;
    for (const c of ['t-ip:1.1.1.1', 't-ip:2.2.2.2', 't-email:ana@mail.com', 't-usuario:1']) {
      await limpiarIntentos(c);
    }
  });

  async function pedir(ruta: string, cabeceras: Record<string, string>, body: object = {}) {
    return fetch(`${baseUrl}${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...cabeceras },
      body: JSON.stringify(body),
    });
  }

  it('corta con 429 y dice cuándo volver; otra conexión sigue entrando', async () => {
    const desde = (ip: string) => pedir('/ip', { 'X-Forwarded-For': ip });
    expect((await desde('1.1.1.1')).status).toBe(200);
    expect((await desde('1.1.1.1')).status).toBe(200);

    const cortado = await desde('1.1.1.1');

    expect(cortado.status).toBe(429);
    expect(cortado.headers.get('retry-after')).toBe('60');
    expect(await cortado.json()).toMatchObject({ error: { codigo: 'DEMASIADOS_INTENTOS' } });
    expect((await desde('2.2.2.2')).status).toBe(200);
  });

  it('por correo no importan las mayúsculas ni desde dónde se pide', async () => {
    await pedir('/email', { 'X-Forwarded-For': '1.1.1.1' }, { email: 'ana@mail.com' });
    await pedir('/email', { 'X-Forwarded-For': '2.2.2.2' }, { email: ' ANA@mail.com' });

    expect((await pedir('/email', {}, { email: 'ana@mail.com' })).status).toBe(429);
    expect((await pedir('/email', {}, { email: 'otra@mail.com' })).status).toBe(200);
  });

  it('por usuario, uno no frena a otro', async () => {
    for (let i = 0; i < 2; i += 1) await pedir('/usuario', { 'X-Usuario': '1' });

    expect((await pedir('/usuario', { 'X-Usuario': '1' })).status).toBe(429);
    expect((await pedir('/usuario', { 'X-Usuario': '2' })).status).toBe(200);
  });

  // Detrás de un proxy sin declarar, todos parecen venir de la misma conexión: el límite
  // dejaría afuera a todo el mundo.
  it('sin TRUST_PROXY detrás de un proxy no limita por conexión, y lo avisa', async () => {
    env.TRUST_PROXY = 0;
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    for (let i = 0; i < 3; i += 1) {
      expect((await pedir('/ip', { 'X-Forwarded-For': '1.1.1.1' })).status).toBe(200);
    }

    expect(aviso).toHaveBeenCalledTimes(1);
    expect(aviso.mock.calls[0]?.[0]).toContain('TRUST_PROXY');
    aviso.mockRestore();
  });

  it('las subidas de archivos tienen tope por usuario', async () => {
    await limpiarIntentos('subidas:u7');
    const subir = () => {
      const form = new FormData();
      form.set('otro', 'sin archivo');
      return fetch(`${baseUrl}/foto`, {
        method: 'POST',
        headers: { 'X-Usuario': '7' },
        body: form,
      });
    };
    for (let i = 0; i < 60; i += 1) expect((await subir()).status).toBe(200);

    expect((await subir()).status).toBe(429);
  });
});
