import type { Server } from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../../src/config/env';
import { autenticar } from '../../../src/middlewares/auth';
import { errorHandler } from '../../../src/middlewares/errorHandler';
import { requiereRol } from '../../../src/middlewares/roles';
import * as authRepo from '../../../src/modules/auth/auth.repository';
import { firmarToken } from '../../../src/shared/jwt';
import { ESTADO_USUARIO, ROL_DB } from '../../../src/shared/roles';
import { sesionEnBase } from '../../helpers/sesion';

vi.mock('../../../src/modules/auth/auth.repository');

const buscarSesion = vi.mocked(authRepo.buscarSesion);
const ADMIN = { roles: [{ rol: { nombre: ROL_DB.ADMIN } }] };

describe('autenticar + requiereRol (integración)', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = express();
    app.get('/privado', autenticar, requiereRol('ADMIN'), (_req, res) => {
      res.json({ ok: true });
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

  beforeEach(() => {
    vi.resetAllMocks();
    buscarSesion.mockResolvedValue(sesionEnBase(ADMIN));
  });

  async function pedir(token: string) {
    const res = await fetch(`${baseUrl}/privado`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as { ok?: boolean; error?: { codigo: string } };
    return { status: res.status, codigo: body.error?.codigo };
  }

  it('sin token responde 401 NO_AUTENTICADO', async () => {
    const res = await fetch(`${baseUrl}/privado`);
    const body = (await res.json()) as { error: { codigo: string } };

    expect(res.status).toBe(401);
    expect(body.error.codigo).toBe('NO_AUTENTICADO');
  });

  it('con token inválido responde 401 NO_AUTENTICADO', async () => {
    const res = await fetch(`${baseUrl}/privado`, {
      headers: { Authorization: 'Bearer esto-no-es-un-token' },
    });
    const body = (await res.json()) as { error: { codigo: string } };

    expect(res.status).toBe(401);
    expect(body.error.codigo).toBe('NO_AUTENTICADO');
  });

  it('con token expirado responde 401 NO_AUTENTICADO', async () => {
    const token = jwt.sign(
      { usuarioId: 1, roles: ['Administrador'], exp: Math.floor(Date.now() / 1000) - 10 },
      env.JWT_SECRET,
    );

    const res = await fetch(`${baseUrl}/privado`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as { error: { codigo: string } };

    expect(res.status).toBe(401);
    expect(body.error.codigo).toBe('NO_AUTENTICADO');
  });

  it('con token válido pero rol insuficiente responde 403 ROL_NO_AUTORIZADO', async () => {
    buscarSesion.mockResolvedValue(sesionEnBase());
    const token = firmarToken({ usuarioId: 1, roles: ['ADOPTANTE'] });

    const res = await fetch(`${baseUrl}/privado`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as { error: { codigo: string } };

    expect(res.status).toBe(403);
    expect(body.error.codigo).toBe('ROL_NO_AUTORIZADO');
  });

  it('con token válido y rol correcto responde 200', async () => {
    const token = firmarToken({ usuarioId: 1, roles: ['ADMIN'] });

    const res = await fetch(`${baseUrl}/privado`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as { ok: boolean };

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
  });

  it('una cuenta suspendida queda afuera en el siguiente pedido', async () => {
    const token = firmarToken({ usuarioId: 1, roles: ['ADMIN'] });
    expect((await pedir(token)).status).toBe(200);

    buscarSesion.mockResolvedValue(
      sesionEnBase({ ...ADMIN, estado: { nombre: ESTADO_USUARIO.SUSPENDIDO } }),
    );

    expect(await pedir(token)).toEqual({ status: 401, codigo: 'NO_AUTENTICADO' });
  });

  it('una cuenta dada de baja responde 401', async () => {
    buscarSesion.mockResolvedValue(sesionEnBase({ ...ADMIN, fechaBaja: new Date() }));

    expect(await pedir(firmarToken({ usuarioId: 1, roles: ['ADMIN'] }))).toEqual({
      status: 401,
      codigo: 'NO_AUTENTICADO',
    });
  });

  it('un usuario que ya no existe responde 401', async () => {
    buscarSesion.mockResolvedValue(null);

    expect((await pedir(firmarToken({ usuarioId: 1, roles: ['ADMIN'] }))).status).toBe(401);
  });

  it('un token anterior al último cambio de contraseña responde 401; el nuevo entra', async () => {
    buscarSesion.mockResolvedValue(sesionEnBase({ ...ADMIN, versionSesion: 1 }));

    const viejo = firmarToken({ usuarioId: 1, roles: ['ADMIN'], versionSesion: 0 });
    const nuevo = firmarToken({ usuarioId: 1, roles: ['ADMIN'], versionSesion: 1 });

    expect((await pedir(viejo)).status).toBe(401);
    expect((await pedir(nuevo)).status).toBe(200);
  });

  it('los roles salen de la base: a quien le sacaron el de admin no le alcanza el del token', async () => {
    buscarSesion.mockResolvedValue(sesionEnBase());

    expect(await pedir(firmarToken({ usuarioId: 1, roles: ['ADMIN'] }))).toEqual({
      status: 403,
      codigo: 'ROL_NO_AUTORIZADO',
    });
  });

  it('si falla la base responde 500 y no 401, para no cerrarle la sesión a todo el mundo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    buscarSesion.mockRejectedValue(new Error('sin conexión'));

    expect((await pedir(firmarToken({ usuarioId: 1, roles: ['ADMIN'] }))).status).toBe(500);
  });
});
