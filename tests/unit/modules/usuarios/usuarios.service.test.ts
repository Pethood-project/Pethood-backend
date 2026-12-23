import { Prisma } from '@prisma/client';
import bcrypt from 'bcrypt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../src/middlewares/errorHandler';
import type { UsuarioPerfil } from '../../../../src/modules/usuarios/usuarios.repository';
import { ESTADO_USUARIO, ROL_API, ROL_DB } from '../../../../src/shared/roles';

vi.mock('../../../../src/modules/usuarios/usuarios.repository', () => ({
  buscarPerfil: vi.fn(),
  buscarPorEmail: vi.fn(),
  promedioValoracion: vi.fn(),
  contarMascotasDelAmbito: vi.fn(),
  actualizarPerfil: vi.fn(),
  actualizarUbicacion: vi.fn(),
  actualizarContrasena: vi.fn(),
  cambiarEmail: vi.fn(),
  buscarHashContrasena: vi.fn(),
  buscarEstadoUsuarioPorNombre: vi.fn(),
  buscarEstadoSolicitudPorNombre: vi.fn(),
  darDeBajaCuenta: vi.fn(),
  guardarDni: vi.fn(),
  actualizarDocumentos: vi.fn(),
}));

// El servicio real encola en BullMQ y sin Redis (como en el CI) se cuelga.
vi.mock('../../../../src/modules/notificaciones/notificaciones.service');
vi.mock('../../../../src/websockets/emisor');
vi.mock('../../../../src/shared/logAuditoria', () => ({
  registrarAuditoria: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../../src/shared/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/shared/storage')>()),
  guardarImagen: vi.fn().mockResolvedValue('/api/v1/archivos/documentos-identidad/x.jpg'),
  borrarImagenes: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../../src/shared/imagenPerfil', () => ({
  persistirImagenPerfil: vi.fn(),
}));

import * as notificaciones from '../../../../src/modules/notificaciones/notificaciones.service';
import * as repo from '../../../../src/modules/usuarios/usuarios.repository';
import {
  actualizarPerfil,
  actualizarUbicacion,
  cambiarPassword,
  cargarDni,
  confirmarCambioEmail,
  darDeBajaCuenta,
  obtenerPerfil,
  solicitarCambioEmail,
  subirDocumentos,
} from '../../../../src/modules/usuarios/usuarios.service';
import * as imagenPerfil from '../../../../src/shared/imagenPerfil';
import { env } from '../../../../src/config/env';
import { limpiarCodigos } from '../../../../src/shared/codigos';
import { verificarToken } from '../../../../src/shared/jwt';
import { limpiarIntentos } from '../../../../src/shared/rateLimit';
import { desconectarUsuario } from '../../../../src/websockets/emisor';

const mockedRepo = vi.mocked(repo);

function perfilFake(overrides: Partial<UsuarioPerfil> = {}): UsuarioPerfil {
  return {
    id: 10,
    nombre: 'Ana',
    apellido: 'Perez',
    email: 'ana@mail.com',
    contrasena: 'hash',
    telefono: '2615123456',
    dni: null,
    fechaNacimiento: new Date('1995-05-20'),
    googleId: null,
    verificado: false,
    imagenUrl: null,
    dniImagenUrl: null,
    selfieUrl: null,
    ubicacion: 'Palermo, CABA',
    refugioId: null,
    refugio: null,
    estadoId: 2,
    usuarioAlta: 1,
    fechaAlta: new Date(),
    usuarioModificacion: null,
    fechaModificacion: null,
    usuarioBaja: null,
    fechaBaja: null,
    estado: {
      id: 2,
      nombre: ESTADO_USUARIO.ACTIVO,
      descripcion: null,
      usuarioAlta: 1,
      fechaAlta: new Date(),
      usuarioModificacion: null,
      fechaModificacion: null,
      usuarioBaja: null,
      fechaBaja: null,
    },
    roles: [
      {
        id: 1,
        usuarioId: 10,
        rolId: 3,
        usuarioAlta: 10,
        fechaAlta: new Date(),
        usuarioModificacion: null,
        fechaModificacion: null,
        usuarioBaja: null,
        fechaBaja: null,
        rol: {
          id: 3,
          nombre: ROL_DB.ADOPTANTE,
          descripcion: null,
          usuarioAlta: 1,
          fechaAlta: new Date(),
          usuarioModificacion: null,
          fechaModificacion: null,
          usuarioBaja: null,
          fechaBaja: null,
        },
      },
    ],
    _count: { favoritos: 3 },
    ...overrides,
  };
}

describe('usuarios.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedRepo.promedioValoracion.mockResolvedValue(4.8);
    mockedRepo.contarMascotasDelAmbito.mockResolvedValue(2);
  });

  it('devuelve el perfil propio con métricas', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());

    const perfil = await obtenerPerfil(10, 'PERSONAL');

    expect(perfil.roles).toEqual([ROL_API.ADOPTANTE]);
    expect(perfil.mascotas).toBe(2);
    expect(perfil.favoritos).toBe(3);
    expect(perfil.valoracion).toBe(4.8);
    expect(perfil.tienePassword).toBe(true);
  });

  it('cuenta las mascotas del perfil con el que se consulta (switch refugio/adoptante)', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());

    await obtenerPerfil(10, 'REFUGIO');

    expect(mockedRepo.contarMascotasDelAmbito).toHaveBeenCalledWith(
      expect.objectContaining({ id: 10 }),
      'REFUGIO',
    );
  });

  it('actualiza el perfil y persiste la foto', async () => {
    const actual = perfilFake();
    const actualizado = perfilFake({
      nombre: 'Anita',
      imagenUrl: '/api/v1/archivos/perfiles/a.jpg',
    });
    mockedRepo.buscarPerfil.mockResolvedValue(actual);
    mockedRepo.actualizarPerfil.mockResolvedValue(actualizado);
    vi.mocked(imagenPerfil.persistirImagenPerfil).mockResolvedValue(
      '/api/v1/archivos/perfiles/a.jpg',
    );

    const archivo = { buffer: Buffer.from('fake'), mimetype: 'image/jpeg' };
    const perfil = await actualizarPerfil(
      10,
      'PERSONAL',
      {
        nombre: 'Anita',
        apellido: 'Perez',
        email: 'ana@mail.com',
        telefono: '2615123456',
        ubicacion: 'Palermo, CABA',
      },
      archivo,
    );

    expect(imagenPerfil.persistirImagenPerfil).toHaveBeenCalledWith(archivo);
    expect(mockedRepo.actualizarPerfil).toHaveBeenCalledWith(
      10,
      expect.objectContaining({ imagenUrl: '/api/v1/archivos/perfiles/a.jpg' }),
    );
    expect(perfil.nombre).toBe('Anita');
  });

  it('actualiza la ubicación desde un link de Maps y recalcula las coordenadas', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());
    mockedRepo.actualizarUbicacion.mockResolvedValue(perfilFake());

    await actualizarUbicacion(10, 'PERSONAL', 'https://www.google.com/maps?q=-32.889,-68.845');

    expect(mockedRepo.actualizarUbicacion).toHaveBeenCalledWith(10, {
      mapaUrl: 'https://www.google.com/maps?q=-32.889,-68.845',
      latitud: -32.889,
      longitud: -68.845,
    });
  });

  it('rechaza un link de mapa sin coordenadas', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());

    await expect(
      actualizarUbicacion(10, 'PERSONAL', 'https://www.google.com/'),
    ).rejects.toMatchObject({ codigo: 'LINK_MAPA_INVALIDO', httpStatus: 422 });
    expect(mockedRepo.actualizarUbicacion).not.toHaveBeenCalled();
  });

  it('el correo no se cambia desde la edición del perfil: hay que confirmarlo', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());

    await expect(
      actualizarPerfil(10, 'PERSONAL', {
        nombre: 'Ana',
        apellido: 'Perez',
        email: 'otro@mail.com',
        telefono: '2615123456',
      }),
    ).rejects.toMatchObject({ codigo: 'EMAIL_REQUIERE_CODIGO', httpStatus: 409 });
    expect(mockedRepo.actualizarPerfil).not.toHaveBeenCalled();
  });

  describe('cambiar el correo', () => {
    const PEDIDO = { emailNuevo: 'nuevo@mail.com', passwordActual: 'secreto123' };

    beforeEach(async () => {
      limpiarCodigos();
      await limpiarIntentos('cambio-email:10');
      env.DEVOLVER_CODIGO_RECUPERACION = true;
      mockedRepo.buscarPerfil.mockResolvedValue(
        perfilFake({ contrasena: await bcrypt.hash('secreto123', 4) }),
      );
      mockedRepo.buscarPorEmail.mockResolvedValue(null);
      mockedRepo.cambiarEmail.mockResolvedValue({
        email: 'nuevo@mail.com',
        versionSesion: 1,
        roles: [{ rol: { nombre: ROL_DB.ADOPTANTE } }],
      });
    });

    it('manda el código al correo nuevo y todavía no cambia nada', async () => {
      const { codigo } = await solicitarCambioEmail(10, PEDIDO);

      expect(notificaciones.enviarMailDirecto).toHaveBeenCalledTimes(1);
      expect(notificaciones.enviarMailDirecto).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'nuevo@mail.com', texto: expect.stringContaining(codigo!) }),
      );
      expect(mockedRepo.cambiarEmail).not.toHaveBeenCalled();
    });

    it.each([undefined, 'equivocada'])(
      'exige la contraseña actual (%s)',
      async (passwordActual) => {
        await expect(
          solicitarCambioEmail(10, { ...PEDIDO, passwordActual }),
        ).rejects.toBeInstanceOf(AppError);
        expect(notificaciones.enviarMailDirecto).not.toHaveBeenCalled();
      },
    );

    it('una cuenta de Google sin contraseña lo cambia solo con el código', async () => {
      mockedRepo.buscarPerfil.mockResolvedValue(perfilFake({ contrasena: null }));

      const { codigo } = await solicitarCambioEmail(10, { emailNuevo: 'nuevo@mail.com' });

      expect(codigo).toMatch(/^\d{6}$/);
    });

    it('rechaza un correo que ya usa otra cuenta', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue({ id: 99 });

      await expect(solicitarCambioEmail(10, PEDIDO)).rejects.toMatchObject({
        codigo: 'EMAIL_DUPLICADO',
      });
    });

    it('con el código lo cambia, corta las demás sesiones y avisa al correo viejo', async () => {
      const { codigo } = await solicitarCambioEmail(10, PEDIDO);
      vi.mocked(notificaciones.enviarMailDirecto).mockClear();

      const { token } = await confirmarCambioEmail(10, {
        emailNuevo: 'nuevo@mail.com',
        codigo: codigo!,
      });

      expect(mockedRepo.cambiarEmail).toHaveBeenCalledWith(10, 'nuevo@mail.com');
      expect(verificarToken(token)).toMatchObject({ email: 'nuevo@mail.com', versionSesion: 1 });
      expect(desconectarUsuario).toHaveBeenCalledWith(10);
      expect(notificaciones.enviarMailDirecto).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'ana@mail.com' }),
      );
    });

    it('el código de otra persona no sirve', async () => {
      const { codigo } = await solicitarCambioEmail(10, PEDIDO);

      await expect(
        confirmarCambioEmail(11, { emailNuevo: 'nuevo@mail.com', codigo: codigo! }),
      ).rejects.toMatchObject({ codigo: 'CODIGO_INVALIDO' });
      expect(mockedRepo.cambiarEmail).not.toHaveBeenCalled();
    });
  });

  it('cambiar password exige la actual si el usuario ya tiene una', async () => {
    mockedRepo.buscarHashContrasena.mockResolvedValue({ id: 10, contrasena: 'hash' });

    await expect(cambiarPassword(10, { passwordNueva: 'nuevaClave1' })).rejects.toBeInstanceOf(
      AppError,
    );
  });

  it('cambiar password corta las demás sesiones y devuelve un token con la versión nueva', async () => {
    mockedRepo.buscarHashContrasena.mockResolvedValue({ id: 10, contrasena: null });
    mockedRepo.actualizarContrasena.mockResolvedValue({
      email: 'ana@mail.com',
      versionSesion: 4,
      roles: [{ rol: { nombre: ROL_DB.ADOPTANTE } }],
    });

    const { token } = await cambiarPassword(10, { passwordNueva: 'nuevaClave1' });

    expect(verificarToken(token)).toMatchObject({
      usuarioId: 10,
      email: 'ana@mail.com',
      roles: [ROL_API.ADOPTANTE],
      versionSesion: 4,
    });
    expect(desconectarUsuario).toHaveBeenCalledWith(10);
  });

  it('da de baja la cuenta y deja auditoría, también si el usuario es de Google', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(
      perfilFake({ googleId: 'google-abc', contrasena: null }),
    );
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 4 } as never);
    mockedRepo.buscarEstadoSolicitudPorNombre.mockImplementation(((nombre: string) =>
      Promise.resolve({ id: nombre === 'Cancelada' ? 5 : 6 })) as never);
    mockedRepo.darDeBajaCuenta.mockResolvedValue([]);

    await darDeBajaCuenta(10);

    expect(mockedRepo.darDeBajaCuenta).toHaveBeenCalledWith(10, 4, 5, 6);
    expect(desconectarUsuario).toHaveBeenCalledWith(10);
  });

  it('avisa, sin culpar a nadie, a quienes esperaban respuesta de quien cerró su cuenta', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());
    mockedRepo.buscarEstadoUsuarioPorNombre.mockResolvedValue({ id: 4 } as never);
    mockedRepo.buscarEstadoSolicitudPorNombre.mockResolvedValue({ id: 5 } as never);
    mockedRepo.darDeBajaCuenta.mockResolvedValue([
      { id: 77, usuarioId: 31, nombreMascota: 'Toby' },
    ]);

    await darDeBajaCuenta(10);

    expect(notificaciones.notificar).toHaveBeenCalledWith(
      expect.objectContaining({
        usuarioId: 31,
        tipo: 'SOLICITUD_CERRADA',
        entidadId: 77,
        mensaje: expect.stringContaining('Quien publicó a Toby cerró su cuenta'),
      }),
    );
  });

  it('no deja dar de baja una cuenta de administrador', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(
      perfilFake({
        roles: [
          {
            id: 1,
            usuarioId: 10,
            rolId: 1,
            usuarioAlta: 10,
            fechaAlta: new Date(),
            usuarioModificacion: null,
            fechaModificacion: null,
            usuarioBaja: null,
            fechaBaja: null,
            rol: {
              id: 1,
              nombre: ROL_DB.ADMIN,
              descripcion: null,
              usuarioAlta: 1,
              fechaAlta: new Date(),
              usuarioModificacion: null,
              fechaModificacion: null,
              usuarioBaja: null,
              fechaBaja: null,
            },
          },
        ],
      }),
    );

    await expect(darDeBajaCuenta(10)).rejects.toMatchObject({
      codigo: 'NO_SE_PUEDE_BAJAR_ADMIN',
      httpStatus: 403,
    });
    expect(mockedRepo.darDeBajaCuenta).not.toHaveBeenCalled();
  });
});

describe('cargarDni (spec 027)', () => {
  beforeEach(() => {
    mockedRepo.promedioValoracion.mockResolvedValue(null);
    mockedRepo.contarMascotasDelAmbito.mockResolvedValue(0);
  });

  it('sin DNI: lo guarda, audita y devuelve el perfil con el DNI', async () => {
    mockedRepo.buscarPerfil
      .mockResolvedValueOnce(perfilFake({ dni: null }))
      .mockResolvedValueOnce(perfilFake({ dni: '30123456' }));
    mockedRepo.guardarDni.mockResolvedValue(true);

    const perfil = await cargarDni(10, '30123456', 'PERSONAL');

    expect(mockedRepo.guardarDni).toHaveBeenCalledWith(10, '30123456');
    expect(perfil.dni).toBe('30123456');
  });

  it('con DNI ya cargado: DNI_YA_CARGADO y no guarda', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake({ dni: '30123456' }));

    await expect(cargarDni(10, '40111222', 'PERSONAL')).rejects.toMatchObject({
      codigo: 'DNI_YA_CARGADO',
      httpStatus: 409,
    });
    expect(mockedRepo.guardarDni).not.toHaveBeenCalled();
  });

  it('si otro pedido lo cargó en el medio: DNI_YA_CARGADO', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake({ dni: null }));
    mockedRepo.guardarDni.mockResolvedValue(false);

    await expect(cargarDni(10, '30123456', 'PERSONAL')).rejects.toMatchObject({
      codigo: 'DNI_YA_CARGADO',
    });
  });

  it('un DNI de otra cuenta: DNI_DUPLICADO', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake({ dni: null }));
    mockedRepo.guardarDni.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '5' }),
    );

    await expect(cargarDni(10, '30123456', 'PERSONAL')).rejects.toMatchObject({
      codigo: 'DNI_DUPLICADO',
      mensaje: 'Ya existe una cuenta con ese DNI.',
    });
  });
});

describe('subirDocumentos (spec 002.1)', () => {
  const archivo = { buffer: Buffer.from('x'), mimetype: 'image/jpeg', size: 1 } as never;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rechaza si no viene ningún archivo', async () => {
    await expect(subirDocumentos(10, {})).rejects.toMatchObject({ codigo: 'VALIDACION' });
    expect(mockedRepo.actualizarDocumentos).not.toHaveBeenCalled();
  });

  it('rechaza con USUARIO_YA_VERIFICADO si ya está verificado (no reemplaza documentos)', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake({ verificado: true }));

    await expect(subirDocumentos(11, { selfie: [archivo] })).rejects.toMatchObject({
      codigo: 'USUARIO_YA_VERIFICADO',
    } satisfies Partial<AppError>);
    expect(mockedRepo.actualizarDocumentos).not.toHaveBeenCalled();
  });

  it('corta con 429 después de 5 subidas seguidas', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());
    mockedRepo.actualizarDocumentos.mockResolvedValue(perfilFake());

    for (let i = 0; i < 5; i++) await subirDocumentos(99, { selfie: [archivo] });

    await expect(subirDocumentos(99, { selfie: [archivo] })).rejects.toMatchObject({
      codigo: 'DEMASIADOS_INTENTOS',
    } satisfies Partial<AppError>);
  });

  it('rechaza si la cuenta está suspendida', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(
      perfilFake({ estado: { ...perfilFake().estado, nombre: ESTADO_USUARIO.SUSPENDIDO } }),
    );

    await expect(subirDocumentos(10, { selfie: [archivo] })).rejects.toMatchObject({
      codigo: 'CUENTA_NO_ACTIVA',
    } satisfies Partial<AppError>);
  });

  it('rechaza (y no deja archivos) si la cuenta deja de calificar entre el chequeo y la escritura', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());
    mockedRepo.actualizarDocumentos.mockResolvedValue(null);

    await expect(subirDocumentos(10, { selfie: [archivo] })).rejects.toMatchObject({
      codigo: 'CUENTA_NO_ACTIVA',
    } satisfies Partial<AppError>);
  });

  it('guarda DNI y selfie sin tocar el estado', async () => {
    mockedRepo.buscarPerfil.mockResolvedValue(perfilFake());
    mockedRepo.actualizarDocumentos.mockResolvedValue(
      perfilFake({
        dniImagenUrl: '/api/v1/archivos/documentos-identidad/x.jpg',
        selfieUrl: '/api/v1/archivos/documentos-identidad/x.jpg',
      }),
    );

    const resultado = await subirDocumentos(10, { dni_imagen: [archivo], selfie: [archivo] });

    expect(mockedRepo.actualizarDocumentos).toHaveBeenCalledWith(
      10,
      {
        dniImagenUrl: '/api/v1/archivos/documentos-identidad/x.jpg',
        selfieUrl: '/api/v1/archivos/documentos-identidad/x.jpg',
      },
      [ESTADO_USUARIO.PENDIENTE, ESTADO_USUARIO.ACTIVO],
    );
    // Namespace privado: la URL sale firmada.
    expect(resultado.dniImagenUrl).toContain('sig=');
  });
});
