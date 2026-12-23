/** CORS y cabeceras de protección de la app real (sin base: ninguna ruta de acá la consulta). */
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../../src/app';
import { env } from '../../../src/config/env';
import { origenPermitido } from '../../../src/shared/origenes';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  const direccion = server.address();
  if (direccion === null || typeof direccion === 'string') throw new Error('Sin servidor');
  baseUrl = `http://localhost:${direccion.port}`;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  env.NODE_ENV = 'production';
  env.FRONTEND_WEB_URL = 'https://panel.pethood.test/';
  env.CORS_ORIGENES = ['https://otro.pethood.test'];
});

async function origenDevuelto(origen: string): Promise<string | null> {
  const res = await fetch(`${baseUrl}/api/v1/inexistente`, { headers: { Origin: origen } });
  return res.headers.get('access-control-allow-origin');
}

describe('CORS', () => {
  it('acepta el panel y los orígenes configurados', async () => {
    expect(await origenDevuelto('https://panel.pethood.test')).toBe('https://panel.pethood.test');
    expect(await origenDevuelto('https://otro.pethood.test')).toBe('https://otro.pethood.test');
  });

  it('no autoriza a un sitio cualquiera', async () => {
    expect(await origenDevuelto('https://malicioso.test')).toBeNull();
    expect(await origenDevuelto('https://panel.pethood.test.malicioso.test')).toBeNull();
  });

  it('la app móvil no manda Origin y sigue entrando', async () => {
    const res = await fetch(`${baseUrl}/api/v1/inexistente`);

    expect(res.status).toBe(404);
    expect(origenPermitido(undefined)).toBe(true);
  });

  it('localhost vale solo fuera de producción (Expo web y panel local)', () => {
    expect(origenPermitido('http://localhost:8081')).toBe(false);
    env.NODE_ENV = 'development';
    expect(origenPermitido('http://localhost:8081')).toBe(true);
    expect(origenPermitido('http://localhost.malicioso.test')).toBe(false);
  });
});

describe('cabeceras', () => {
  it('manda las de protección y no anuncia Express', async () => {
    const { headers } = await fetch(`${baseUrl}/api/v1/inexistente`);

    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('strict-transport-security')).toContain('max-age=');
    expect(headers.get('x-powered-by')).toBeNull();
  });

  it('las imágenes se pueden mostrar desde el panel, que está en otro dominio', async () => {
    const { headers } = await fetch(`${baseUrl}/api/v1/archivos/mascotas/no-existe.jpg`);

    expect(headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  });
});
