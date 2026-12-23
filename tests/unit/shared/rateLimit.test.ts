import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const conexion = vi.hoisted(() => ({
  status: 'ready',
  eval: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
}));
vi.mock('../../../src/shared/redis', () => ({ redis: conexion }));

import { estaBloqueado, limpiarIntentos, registrarFallo } from '../../../src/shared/rateLimit';

const LIMITE = { max: 3, ventanaMs: 60_000 };

/** Redis de mentira: cuenta de verdad, sin vencimientos. */
function redisQueCuenta(): Map<string, number> {
  const datos = new Map<string, number>();
  conexion.eval.mockImplementation(async (_script: string, _n: number, clave: string) => {
    datos.set(clave, (datos.get(clave) ?? 0) + 1);
    return datos.get(clave);
  });
  conexion.get.mockImplementation(async (clave: string) => datos.get(clave)?.toString() ?? null);
  conexion.del.mockImplementation(async (clave: string) => datos.delete(clave));
  return datos;
}

async function fallar(clave: string, veces: number): Promise<void> {
  for (let i = 0; i < veces; i += 1) await registrarFallo(clave, LIMITE);
}

describe('rateLimit', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    conexion.status = 'end';
    for (const clave of ['a', 'b']) await limpiarIntentos(clave);
    conexion.status = 'ready';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('cuenta en Redis, para que el límite valga en todas las instancias y tras reiniciar', async () => {
    const datos = redisQueCuenta();

    await fallar('a', 2);
    expect(await estaBloqueado('a', LIMITE)).toBe(false);
    await fallar('a', 1);

    expect(await estaBloqueado('a', LIMITE)).toBe(true);
    expect(await estaBloqueado('b', LIMITE)).toBe(false);
    expect([...datos.values()]).toEqual([3]);
    expect(conexion.eval).toHaveBeenLastCalledWith(expect.any(String), 1, 'limite:a', 60_000);
  });

  it('limpiar reinicia la cuenta', async () => {
    redisQueCuenta();
    await fallar('a', 3);

    await limpiarIntentos('a');

    expect(await estaBloqueado('a', LIMITE)).toBe(false);
  });

  it('sin Redis sigue limitando en memoria, sin esperar la conexión', async () => {
    conexion.status = 'reconnecting';

    await fallar('a', 3);

    expect(await estaBloqueado('a', LIMITE)).toBe(true);
    expect(conexion.eval).not.toHaveBeenCalled();
  });

  it('si Redis no contesta, no cuelga el pedido', async () => {
    conexion.eval.mockReturnValue(new Promise(() => undefined));
    conexion.get.mockReturnValue(new Promise(() => undefined));

    await fallar('a', 3);

    expect(await estaBloqueado('a', LIMITE)).toBe(true);
  });

  it('en memoria, pasada la ventana se puede volver a intentar', async () => {
    vi.useFakeTimers();
    conexion.status = 'end';
    await fallar('a', 3);

    vi.advanceTimersByTime(LIMITE.ventanaMs + 1);

    expect(await estaBloqueado('a', LIMITE)).toBe(false);
  });
});
