import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../src/middlewares/errorHandler';
import { ESTADO_USUARIO, ROL_DB } from '../../../../src/shared/roles';
import type { UsuarioAdmin } from '../../../../src/modules/admin-usuarios/admin-usuarios.repository';

vi.mock('../../../../src/modules/admin-usuarios/admin-usuarios.repository', () => ({
  buscarUsuario: vi.fn(),
  listarUsuarios: vi.fn(),
  buscarEstadoUsuarioPorNombre: vi.fn(),
  buscarRolPorNombre: vi.fn(),
  contarUsuariosActivosConRol: vi.fn(),
  cambiarEstadoUsuario: vi.fn(),
  verificarUsuario: vi.fn(),
  revocarVerificacion: vi.fn(),
  darDeBajaUsuario: vi.fn(),
  buscarVinculoRolActivo: vi.fn(),
  agregarRol: vi.fn(),
  quitarRol: vi.fn(),
  cambiarRefugio: vi.fn(),
  resumenUsuario: vi.fn(),
  buscarRefugio: vi.fn(),
  buscarEstadoRefugioPorNombre: vi.fn(),
  darDeBajaRefugio: vi.fn(),
  listarIdsMiembrosDeRefugio: vi.fn(),
}));

vi.mock('../../../../src/modules/resenas/resenas.service', () => ({
  listarDeUsuario: vi
    .fn()
    .mockResolvedValue({ promedio: null, cantidad: 0, distribucion: [], resenas: [] }),
  listarDeRefugio: vi.fn(),
}));

vi.mock('../../../../src/websockets/emisor');
vi.mock('../../../../src/modules/notificaciones/notificaciones.service');

vi.mock('../../../../src/shared/logAuditoria', () => ({
  registrarAuditoria: vi.fn().mockResolvedValue(undefined),
}));

import * as repo from '../../../../src/modules/admin-usuarios/admin-usuarios.repository';
import { registrarAuditoria } from '../../../../src/shared/logAuditoria';
import * as service from '../../../../src/modules/admin-usuarios/admin-usuarios.service';

import { desconectarUsuario, sacarDeSalas } from '../../../../src/websockets/emisor';
import { notificar } from '../../../../src/modules/notificaciones/notificaciones.service';

const mockedRepo = vi.mocked(repo);

function usuarioFake(overrides: Partial<UsuarioAdmin> = {}): UsuarioAdmin {
  return {
    id: 5,
    nombre: 'Ana',
    apellido: 'Perez',
    email: 'ana@mail.com',
    contrasena: 'hash',
    telefono: '2615123456',
    dni: '30111222',
    fechaNacimiento: null,
    googleId: null,
    verificado: false,
    imagenUrl: null,
    dniImagenUrl: '/api/v1/archivos/documentos-identidad/dni.jpg',
    selfieUrl: '/api/v1/archivos/documentos-identidad/selfie.jpg',
    ubicacion: null,
    refugioId: null,
    estadoId: 1,
    usuarioAlta: 1,
    fechaAlta: new Date(),
    usuarioModificacion: null,
    fechaModificacion: null,
    usuarioBaja: null,
    fechaBaja: null,
    estado: {
      id: 1,
      nombre: ESTADO_USUARIO.ACTIVO,
      descripcion: null,
      usuarioAlta: 1,
      fechaAlta: new Date(),
      usuarioModificacion: null,
      fechaModificacion: null,
      usuarioBaja: null,
      fechaBaja: null,
    },
    refugio: null,
    roles: [],
    ...overrides,
  } as UsuarioAdmin;
}

function vinculoRol(rolNombre: string) {
  return {
    id: 99,
    usuarioId: 5,
    rolId: 1,
    usuarioAlta: 1,
    fechaAlta: new Date(),
    usuarioModificacion: null,
    fechaModificacion: null,
    usuarioBaja: null,
    fechaBaja: null,
    rol: {
      id: 1,
      nombre: rolNombre,
      descripcion: null,
      usuarioAlta: 1,
      fechaAlta: new Date(),
      usuarioModificacion: null,
      fechaModificacion: null,
      usuarioBaja: null,
      fechaBaja: null,
    },
  } as UsuarioAdmin['roles'][number];
}

beforeEach(() => {
  vi.clearAllMocks();
});

const estadoPendiente = {
  id: 5,
  nombre: ESTADO_USUARIO.PENDIENTE,
  descripcion: null,
  usuarioAlta: 1,
  fechaAlta: new Date(),
  usuarioModificacion: null,
  fechaModificacion: null,
  usuarioBaja: null,
  fechaBaja: null,
} as UsuarioAdmin['estado'];

describe('verificarUsuario', () => {
  it('verifica a un usuario Activo sin verificar (así nacen las cuentas de la app)', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake());
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 2 } as never);
    mockedRepo.verificarUsuario.mockResolvedValue(usuarioFake({ verificado: true }));

    await service.verificarUsuario(1, 5);

    expect(mockedRepo.verificarUsuario).toHaveBeenCalledWith(5, 1, 2);
  });

  it('rechaza con ESTADO_INVALIDO a un usuario suspendido', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(
      usuarioFake({ estado: { ...estadoPendiente, nombre: ESTADO_USUARIO.SUSPENDIDO } }),
    );

    await expect(service.verificarUsuario(1, 5)).rejects.toMatchObject({
      codigo: 'ESTADO_INVALIDO',
    } satisfies Partial<AppError>);
  });

  it('rechaza con DATOS_INCOMPLETOS si falta dni o telefono', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ dni: null, estado: estadoPendiente }));

    await expect(service.verificarUsuario(1, 5)).rejects.toMatchObject({
      codigo: 'DATOS_INCOMPLETOS',
    } satisfies Partial<AppError>);
  });

  it('rechaza con FALTA_DOCUMENTACION si no subió la foto del DNI o la selfie', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(
      usuarioFake({ estado: estadoPendiente, selfieUrl: null }),
    );

    await expect(service.verificarUsuario(1, 5)).rejects.toMatchObject({
      codigo: 'FALTA_DOCUMENTACION',
    } satisfies Partial<AppError>);
    expect(mockedRepo.verificarUsuario).not.toHaveBeenCalled();
  });

  it('rechaza con USUARIO_YA_VERIFICADO si ya estaba verificado', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ verificado: true }));

    await expect(service.verificarUsuario(1, 5)).rejects.toMatchObject({
      codigo: 'USUARIO_YA_VERIFICADO',
    } satisfies Partial<AppError>);
  });

  it('verifica cuando está Pendiente_Verificacion con dni, telefono y documentación', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ estado: estadoPendiente }));
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 2 } as never);
    mockedRepo.verificarUsuario.mockResolvedValue(usuarioFake({ verificado: true }));

    const resultado = await service.verificarUsuario(1, 5);

    expect(resultado.verificado).toBe(true);
    expect(mockedRepo.verificarUsuario).toHaveBeenCalledWith(5, 1, 2);
  });
});

describe('revocarVerificacion (baja lógica de documentos, spec 002.1)', () => {
  it('rechaza a un administrador', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(
      usuarioFake({ verificado: true, roles: [vinculoRol(ROL_DB.ADMIN)] }),
    );

    await expect(service.revocarVerificacion(1, 5, 'motivo')).rejects.toMatchObject({
      codigo: 'NO_SE_PUEDE_REVOCAR_ADMIN',
    } satisfies Partial<AppError>);
  });

  it('rechaza con USUARIO_NO_VERIFICADO si no estaba verificado', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ verificado: false }));

    await expect(service.revocarVerificacion(1, 5, 'motivo')).rejects.toMatchObject({
      codigo: 'USUARIO_NO_VERIFICADO',
    } satisfies Partial<AppError>);
  });

  it('rechaza con ESTADO_INVALIDO si no está Activo', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(
      usuarioFake({ verificado: true, estado: estadoPendiente }),
    );

    await expect(service.revocarVerificacion(1, 5, 'motivo')).rejects.toMatchObject({
      codigo: 'ESTADO_INVALIDO',
    } satisfies Partial<AppError>);
  });

  it('da 409 si el estado cambió entre el chequeo y la escritura', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ verificado: true }));
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 5 } as never);
    mockedRepo.revocarVerificacion.mockResolvedValue(null);

    await expect(service.revocarVerificacion(1, 5, 'motivo')).rejects.toMatchObject({
      codigo: 'ESTADO_INVALIDO',
    } satisfies Partial<AppError>);
  });

  it('revoca: vuelve a Pendiente_Verificacion con el id del estado pendiente', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ verificado: true }));
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 7 } as never);
    mockedRepo.revocarVerificacion.mockResolvedValue(
      usuarioFake({ verificado: false, dniImagenUrl: null, selfieUrl: null }),
    );

    const resultado = await service.revocarVerificacion(1, 5, 'DNI vencido');

    expect(resultado.verificado).toBe(false);
    expect(mockedRepo.buscarEstadoUsuarioPorNombre).toHaveBeenCalledWith(ESTADO_USUARIO.PENDIENTE);
    expect(mockedRepo.revocarVerificacion).toHaveBeenCalledWith(5, 1, 7);
  });
});

describe('cortar la conexión al chat', () => {
  beforeEach(() => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake());
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 3 } as never);
    mockedRepo.cambiarEstadoUsuario.mockResolvedValue(usuarioFake());
    mockedRepo.darDeBajaUsuario.mockResolvedValue(usuarioFake());
  });

  it('suspender desconecta los sockets de la persona', async () => {
    await service.suspenderUsuario(1, 5, 'motivo');

    expect(desconectarUsuario).toHaveBeenCalledWith(5);
  });

  it('dar de baja desconecta los sockets de la persona', async () => {
    await service.bajaUsuario(1, 5, 'motivo');

    expect(desconectarUsuario).toHaveBeenCalledWith(5);
  });
});

describe('blindaje de administradores', () => {
  it('no permite suspender a un usuario con rol ADMIN', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ roles: [vinculoRol(ROL_DB.ADMIN)] }));

    await expect(service.suspenderUsuario(1, 5, 'motivo')).rejects.toMatchObject({
      codigo: 'NO_SE_PUEDE_SUSPENDER_ADMIN',
    });
  });

  it('no permite dar de baja a un usuario con rol ADMIN', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ roles: [vinculoRol(ROL_DB.ADMIN)] }));

    await expect(service.bajaUsuario(1, 5, 'motivo')).rejects.toMatchObject({
      codigo: 'NO_SE_PUEDE_BAJAR_ADMIN',
    });
  });
});

describe('gestionarRoles — último administrador', () => {
  it('rechaza con ULTIMO_ADMINISTRADOR si no queda otro admin activo', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ roles: [vinculoRol(ROL_DB.ADMIN)] }));
    mockedRepo.buscarRolPorNombre.mockResolvedValue({ id: 1, nombre: ROL_DB.ADMIN } as never);
    mockedRepo.contarUsuariosActivosConRol.mockResolvedValue(0);

    await expect(
      service.gestionarRoles(2, 5, {
        agregar: [],
        quitar: ['ADMIN'],
        refugioId: undefined,
      } as never),
    ).rejects.toMatchObject({ codigo: 'ULTIMO_ADMINISTRADOR' });

    expect(mockedRepo.quitarRol).not.toHaveBeenCalled();
  });

  it('permite quitar ADMIN si queda otro admin activo', async () => {
    mockedRepo.buscarUsuario
      .mockResolvedValueOnce(usuarioFake({ roles: [vinculoRol(ROL_DB.ADMIN)] }))
      .mockResolvedValueOnce(usuarioFake({ roles: [] }));
    mockedRepo.buscarRolPorNombre.mockResolvedValue({ id: 1, nombre: ROL_DB.ADMIN } as never);
    mockedRepo.contarUsuariosActivosConRol.mockResolvedValue(1);
    mockedRepo.buscarVinculoRolActivo.mockResolvedValue({ id: 99 } as never);

    await service.gestionarRoles(2, 5, {
      agregar: [],
      quitar: ['ADMIN'],
      refugioId: undefined,
    } as never);

    expect(mockedRepo.quitarRol).toHaveBeenCalledWith(99, 2);
  });
});

describe('gestionarRoles — adoptante', () => {
  it('rechaza quitar ADOPTANTE', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake());

    await expect(
      service.gestionarRoles(2, 5, {
        agregar: [],
        quitar: ['ADOPTANTE'],
        refugioId: undefined,
      } as never),
    ).rejects.toMatchObject({ codigo: 'NO_SE_PUEDE_QUITAR_ADOPTANTE' });

    expect(mockedRepo.quitarRol).not.toHaveBeenCalled();
  });

  it('al quitar MIEMBRO_REFUGIO desasocia el refugio y lo saca de sus conversaciones', async () => {
    mockedRepo.cambiarRefugio.mockResolvedValue([7, 8]);
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake({ refugioId: 3 }));
    mockedRepo.buscarRolPorNombre.mockResolvedValue({
      id: 2,
      nombre: ROL_DB.MIEMBRO_REFUGIO,
    } as never);
    mockedRepo.buscarVinculoRolActivo.mockResolvedValue({ id: 98 } as never);

    await service.gestionarRoles(2, 5, {
      agregar: [],
      quitar: ['MIEMBRO_REFUGIO'],
      refugioId: undefined,
    } as never);

    expect(mockedRepo.quitarRol).toHaveBeenCalledWith(98, 2);
    expect(mockedRepo.cambiarRefugio).toHaveBeenCalledWith(5, null, 2);
    expect(sacarDeSalas).toHaveBeenCalledWith(5, [7, 8]);
  });
});

describe('obtenerDetalleUsuario', () => {
  it('devuelve usuario, resumen y reseñas', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake());
    mockedRepo.resumenUsuario.mockResolvedValue({ mascotas: 1, solicitudes: 2, donaciones: 0 });

    const r = await service.obtenerDetalleUsuario(1, 5);

    expect(r.usuario).toMatchObject({ id: 5, refugio: null });
    expect(r.resumen).toEqual({ mascotas: 1, solicitudes: 2, donaciones: 0 });
    expect(r.resenas.cantidad).toBe(0);
  });

  it('audita el acceso a los documentos con las rutas de los archivos', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(usuarioFake());
    mockedRepo.resumenUsuario.mockResolvedValue({ mascotas: 0, solicitudes: 0, donaciones: 0 });

    await service.obtenerDetalleUsuario(1, 5);

    expect(registrarAuditoria).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: 1,
        accion: 'VER_DOCUMENTOS_USUARIO',
        entidadId: 5,
        detalle: expect.stringContaining('documentos-identidad/dni.jpg'),
      }),
    );
  });

  it('no audita si el usuario no tiene documentos', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(
      usuarioFake({ dniImagenUrl: null, selfieUrl: null }),
    );
    mockedRepo.resumenUsuario.mockResolvedValue({ mascotas: 0, solicitudes: 0, donaciones: 0 });

    await service.obtenerDetalleUsuario(1, 5);

    expect(registrarAuditoria).not.toHaveBeenCalled();
  });

  it('usuario inexistente lanza USUARIO_NO_ENCONTRADO', async () => {
    mockedRepo.buscarUsuario.mockResolvedValue(null);

    await expect(service.obtenerDetalleUsuario(1, 9)).rejects.toMatchObject({
      codigo: 'USUARIO_NO_ENCONTRADO',
    });
  });
});

describe('bajaRefugio', () => {
  it('avisa a los miembros con el motivo', async () => {
    const refugio = {
      id: 4,
      nombre: 'Patitas',
      estado: { nombre: 'Activo' },
      fechaAlta: new Date(),
    };
    mockedRepo.buscarRefugio.mockResolvedValue(refugio as never);
    mockedRepo.buscarEstadoRefugioPorNombre.mockResolvedValue({ id: 9 } as never);
    mockedRepo.darDeBajaRefugio.mockResolvedValue(refugio as never);
    mockedRepo.listarIdsMiembrosDeRefugio.mockResolvedValue([20, 21]);

    await service.bajaRefugio(1, 4, 'cerró');

    expect(notificar).toHaveBeenCalledTimes(2);
    expect(notificar).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: 20,
        tipo: 'REFUGIO_DADO_DE_BAJA',
        mensaje: 'Patitas fue dado de baja: cerró',
      }),
    );
  });
});
