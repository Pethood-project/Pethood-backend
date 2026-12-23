import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../src/config/prisma', () => ({
  prisma: { usuario: { update: vi.fn() } },
}));

import { prisma } from '../../../../src/config/prisma';
import {
  actualizarContrasena,
  vincularGoogleId,
} from '../../../../src/modules/auth/auth.repository';

const update = vi.mocked(prisma.usuario.update);

/** `data` del último `usuario.update`. */
function datosGuardados(): Record<string, unknown> {
  return update.mock.lastCall![0].data as Record<string, unknown>;
}

describe('auth.repository', () => {
  beforeEach(() => vi.clearAllMocks());

  it('vincular Google no toca la verificación de identidad', async () => {
    await vincularGoogleId(10, 'sub-google', { anularContrasena: false });

    expect(datosGuardados()).toMatchObject({ googleId: 'sub-google', emailConfirmado: true });
    expect(datosGuardados()).not.toHaveProperty('verificado');
    expect(datosGuardados()).not.toHaveProperty('contrasena');
  });

  it('vincular Google puede anular la contraseña y cortar las sesiones de quien la puso', async () => {
    await vincularGoogleId(10, 'sub-google', { anularContrasena: true });

    expect(datosGuardados()).toMatchObject({
      contrasena: null,
      versionSesion: { increment: 1 },
    });
  });

  it('cambiar la contraseña sube la versión de sesión', async () => {
    await actualizarContrasena(10, 'hash-nuevo');

    expect(datosGuardados()).toMatchObject({
      contrasena: 'hash-nuevo',
      emailConfirmado: true,
      versionSesion: { increment: 1 },
    });
  });
});
