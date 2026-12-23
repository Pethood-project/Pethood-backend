import { expect, it, vi } from 'vitest';

vi.mock('../../../../src/shared/prisma', () => ({
  prisma: { dispositivoPush: { findMany: vi.fn().mockResolvedValue([]) } },
}));
vi.mock('../../../../src/config/prisma', async () => import('../../../../src/shared/prisma'));

import { listarDispositivosActivos } from '../../../../src/modules/notificaciones/notificaciones.repository';
import { prisma } from '../../../../src/shared/prisma';

it('no manda push a los dispositivos de una cuenta dada de baja o suspendida', async () => {
  await listarDispositivosActivos(10);

  expect(prisma.dispositivoPush.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        usuario: { fechaBaja: null, estado: { nombre: { not: 'Suspendido' } } },
      }),
    }),
  );
});
