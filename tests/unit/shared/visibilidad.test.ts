import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/shared/prisma', () => ({
  prisma: {
    publicacion: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    campania: { findMany: vi.fn() },
    animalPerdido: { findMany: vi.fn() },
  },
}));

import { prisma } from '../../../src/shared/prisma';
import * as animalesPerdidos from '../../../src/modules/animales-perdidos/animales-perdidos.repository';
import * as campanias from '../../../src/modules/campanias/campanias.repository';
import * as favoritos from '../../../src/modules/favoritos/favoritos.repository';
import * as publicaciones from '../../../src/modules/publicaciones/publicaciones.repository';
import * as solicitudes from '../../../src/modules/solicitudes/solicitudes.repository';

const REFUGIO_ACTIVO = { fechaBaja: null, estado: { nombre: 'Activo' } };
const USUARIO_HABILITADO = {
  fechaBaja: null,
  estado: { nombre: { notIn: ['Suspendido', 'Inactivo'] } },
};
/** La mascota la ofrece un refugio activo o, si es personal, una persona habilitada. */
const MASCOTA_OFRECIDA = {
  OR: [{ refugio: REFUGIO_ACTIVO }, { refugioId: null, usuario: USUARIO_HABILITADO }],
};

function whereDe(llamada: unknown): Record<string, unknown> {
  return vi.mocked(llamada as ReturnType<typeof vi.fn>).mock.lastCall![0].where;
}

describe('lo que publicó una cuenta suspendida o dada de baja no se ve', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['listado', null],
    ['listado de un miembro de refugio', 4],
  ])('adopción: %s', async (_caso, refugioId) => {
    await publicaciones.listarFeed(1, { limite: 10, desplazamiento: 0 } as never, refugioId);

    expect(whereDe(prisma.publicacion.findMany).mascota).toMatchObject({
      AND: expect.arrayContaining([MASCOTA_OFRECIDA]),
    });
  });

  it.each([
    ['ficha', () => publicaciones.buscarActivaPorId(5)],
    ['solicitud', () => solicitudes.buscarPublicacionParaSolicitar(5)],
    ['guardar en favoritos', () => favoritos.buscarPublicacionActiva(5)],
  ])('adopción: %s', async (_caso, consultar) => {
    await consultar();

    expect(whereDe(prisma.publicacion.findFirst).mascota).toMatchObject(MASCOTA_OFRECIDA);
  });

  it('portal de campañas', async () => {
    await campanias.listarActivas(10);

    expect(whereDe(prisma.campania.findMany).refugio).toEqual(REFUGIO_ACTIVO);
  });

  it('mascotas perdidas y las ubicaciones de su filtro', async () => {
    const filtros = { estados: [], especies: [], provincias: [], localidades: [] };

    await animalesPerdidos.listar(filtros, 10);
    expect(whereDe(prisma.animalPerdido.findMany).usuarioReportante).toEqual(USUARIO_HABILITADO);

    await animalesPerdidos.listarUbicaciones();
    expect(whereDe(prisma.animalPerdido.findMany).usuarioReportante).toEqual(USUARIO_HABILITADO);
  });
});
