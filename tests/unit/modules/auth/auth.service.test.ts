import bcrypt from 'bcrypt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../src/middlewares/errorHandler';
import type { UsuarioConRoles } from '../../../../src/modules/auth/auth.repository';
import { ESTADO_USUARIO, ROL_API, ROL_DB } from '../../../../src/shared/roles';

vi.mock('../../../../src/modules/auth/auth.repository', () => ({
  buscarPorEmail: vi.fn(),
  buscarPorGoogleId: vi.fn(),
  buscarPorId: vi.fn(),
  buscarEstadoPorNombre: vi.fn(),
  buscarRolPorNombre: vi.fn(),
  crearUsuarioConRol: vi.fn(),
  buscarEstadoRefugioPorNombre: vi.fn(),
  crearRefugioConMiembro: vi.fn(),
  vincularGoogleId: vi.fn(),
  actualizarContrasena: vi.fn(),
  reactivarCuenta: vi.fn(),
  confirmarEmail: vi.fn(),
}));

// El servicio real encola en BullMQ y sin Redis (como en el CI) se cuelga.
vi.mock('../../../../src/modules/notificaciones/notificaciones.service');
vi.mock('../../../../src/websockets/emisor');
vi.mock('../../../../src/shared/logAuditoria', () => ({
  registrarAuditoria: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../../src/shared/r2', () => ({
  r2Habilitado: vi.fn(),
  subirImagenPerfil: vi.fn(),
}));

import * as authRepo from '../../../../src/modules/auth/auth.repository';
import {
  confirmarEmail,
  login,
  loginConGoogle,
  reenviarCodigo,
  registrar,
  registrarRefugio,
  resetearPassword,
  solicitarRecuperacion,
} from '../../../../src/modules/auth/auth.service';
import { limpiarIntentos } from '../../../../src/shared/rateLimit';
import { limpiarCodigos } from '../../../../src/shared/codigos';
import { env } from '../../../../src/config/env';
import * as notificaciones from '../../../../src/modules/notificaciones/notificaciones.service';
import { verificarToken } from '../../../../src/shared/jwt';
import * as r2 from '../../../../src/shared/r2';
import { desconectarUsuario } from '../../../../src/websockets/emisor';

const mockedRepo = vi.mocked(authRepo);

function estadoUsuario(nombre: string, id = 2) {
  return {
    id,
    nombre,
    descripcion: null,
    usuarioAlta: 1,
    fechaAlta: new Date(),
    usuarioModificacion: null,
    fechaModificacion: null,
    usuarioBaja: null,
    fechaBaja: null,
  };
}

function usuarioFake(overrides: Partial<UsuarioConRoles> = {}): UsuarioConRoles {
  return {
    id: 10,
    nombre: 'Ana',
    apellido: 'Perez',
    email: 'ana@mail.com',
    emailConfirmado: true,
    contrasena: 'hash',
    telefono: null,
    dni: null,
    fechaNacimiento: new Date('1995-05-20'),
    googleId: null,
    verificado: false,
    versionSesion: 0,
    imagenUrl: null,
    ubicacion: null,
    refugioId: null,
    estadoId: 2,
    usuarioAlta: 1,
    fechaAlta: new Date(),
    usuarioModificacion: null,
    fechaModificacion: null,
    usuarioBaja: null,
    fechaBaja: null,
    estado: estadoUsuario(ESTADO_USUARIO.ACTIVO),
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
    ...overrides,
  };
}

function usuarioDadoDeBaja(overrides: Partial<UsuarioConRoles> = {}): UsuarioConRoles {
  return usuarioFake({
    estadoId: 4,
    usuarioBaja: 10,
    fechaBaja: new Date('2026-09-01'),
    estado: estadoUsuario(ESTADO_USUARIO.INACTIVO, 4),
    ...overrides,
  });
}

describe('auth.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    limpiarCodigos();
    env.NODE_ENV = 'test';
    env.DEVOLVER_CODIGO_RECUPERACION = true;
    vi.mocked(r2.r2Habilitado).mockReturnValue(false);
    mockedRepo.buscarEstadoPorNombre.mockResolvedValue({
      id: 2,
      nombre: ESTADO_USUARIO.ACTIVO,
      descripcion: null,
      usuarioAlta: 1,
      fechaAlta: new Date(),
      usuarioModificacion: null,
      fechaModificacion: null,
      usuarioBaja: null,
      fechaBaja: null,
    });
    mockedRepo.buscarRolPorNombre.mockResolvedValue({
      id: 3,
      nombre: ROL_DB.ADOPTANTE,
      descripcion: null,
      usuarioAlta: 1,
      fechaAlta: new Date(),
      usuarioModificacion: null,
      fechaModificacion: null,
      usuarioBaja: null,
      fechaBaja: null,
    });
  });

  const ALTA = {
    nombre: 'Ana',
    apellido: 'Perez',
    email: 'ana@mail.com',
    password: 'secreto123',
    fechaNacimiento: '20/05/1995',
    telefono: '2615123456',
    dni: '30111222',
    rol: ROL_API.ADOPTANTE,
  };
  const sinConfirmar = (extra: Partial<UsuarioConRoles> = {}) =>
    usuarioFake({ emailConfirmado: false, ...extra });

  describe('confirmar el correo para entrar', () => {
    it('al registrarse no se entra: se manda un código al correo', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(null);
      mockedRepo.crearUsuarioConRol.mockResolvedValue(sinConfirmar());

      const resultado = await registrar(ALTA);

      expect(resultado).toEqual({
        mensaje: expect.any(String),
        email: 'ana@mail.com',
        codigo: expect.stringMatching(/^\d{6}$/),
      });
      expect(mockedRepo.crearUsuarioConRol).toHaveBeenCalledWith(
        expect.objectContaining({ emailConfirmado: false }),
        3,
      );
      expect(notificaciones.enviarMailDirecto).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'ana@mail.com',
          texto: expect.stringContaining(resultado.codigo!),
        }),
      );
      expect(notificaciones.notificar).not.toHaveBeenCalled();
    });

    it('en producción la respuesta no trae el código', async () => {
      env.NODE_ENV = 'production';
      mockedRepo.buscarPorEmail.mockResolvedValue(null);
      mockedRepo.crearUsuarioConRol.mockResolvedValue(sinConfirmar());

      expect(await registrar(ALTA)).not.toHaveProperty('codigo');
    });

    it('con el código se confirma, se entra y recién ahí llega la bienvenida', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar());
      mockedRepo.confirmarEmail.mockResolvedValue(usuarioFake());

      const { codigo } = await reenviarCodigo({ email: 'ana@mail.com' });
      const sesion = await confirmarEmail({ email: 'ana@mail.com', codigo: codigo! });

      expect(mockedRepo.confirmarEmail).toHaveBeenCalledWith(10);
      expect(verificarToken(sesion.token)).toMatchObject({ usuarioId: 10 });
      expect(notificaciones.notificar).toHaveBeenCalledWith(
        expect.objectContaining({ tipo: 'CUENTA_BIENVENIDA' }),
      );
    });

    it('un código equivocado no confirma nada', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar());
      const { codigo } = await reenviarCodigo({ email: 'ana@mail.com' });

      await expect(
        confirmarEmail({
          email: 'ana@mail.com',
          codigo: codigo === '111111' ? '222222' : '111111',
        }),
      ).rejects.toMatchObject({ codigo: 'CODIGO_INVALIDO', httpStatus: 400 });
      expect(mockedRepo.confirmarEmail).not.toHaveBeenCalled();
    });

    it('el código de recuperar la contraseña no sirve para confirmar', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar());
      const { codigo } = await solicitarRecuperacion({ email: 'ana@mail.com' });

      await expect(
        confirmarEmail({ email: 'ana@mail.com', codigo: codigo! }),
      ).rejects.toMatchObject({ codigo: 'CODIGO_INVALIDO' });
    });

    it('si la cuenta se suspendió mientras tanto, el código no la deja entrar', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar());
      const { codigo } = await reenviarCodigo({ email: 'ana@mail.com' });
      mockedRepo.buscarPorEmail.mockResolvedValue(
        sinConfirmar({ estado: estadoUsuario(ESTADO_USUARIO.SUSPENDIDO, 3) }),
      );

      await expect(
        confirmarEmail({ email: 'ana@mail.com', codigo: codigo! }),
      ).rejects.toMatchObject({ codigo: 'USUARIO_SUSPENDIDO' });
      expect(mockedRepo.confirmarEmail).not.toHaveBeenCalled();
    });

    it('login con la contraseña correcta avisa que falta confirmar y no da sesión', async () => {
      const contrasena = await bcrypt.hash('secreto123', 4);
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar({ contrasena }));

      await expect(login({ email: 'ana@mail.com', password: 'secreto123' })).rejects.toMatchObject({
        codigo: 'EMAIL_SIN_CONFIRMAR',
        httpStatus: 403,
      });
    });

    it('login con otra contraseña no cuenta que la cuenta está sin confirmar', async () => {
      const contrasena = await bcrypt.hash('secreto123', 4);
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar({ contrasena }));

      await expect(login({ email: 'ana@mail.com', password: 'otra' })).rejects.toMatchObject({
        codigo: 'CREDENCIALES_INVALIDAS',
      });
      await limpiarIntentos('ana@mail.com');
    });

    it.each([
      ['no existe', null],
      ['ya está confirmada', usuarioFake()],
    ])('reenviar responde lo mismo si la cuenta %s, sin mandar nada', async (_caso, cuenta) => {
      mockedRepo.buscarPorEmail.mockResolvedValue(cuenta);

      const resultado = await reenviarCodigo({ email: 'ana@mail.com' });

      expect(resultado).toEqual({ mensaje: expect.any(String) });
      expect(notificaciones.enviarMailDirecto).not.toHaveBeenCalled();
    });

    it('Google en una cuenta sin confirmar anula la contraseña que puso otra persona', async () => {
      mockedRepo.buscarPorGoogleId.mockResolvedValue(null);
      mockedRepo.buscarPorEmail.mockResolvedValue(sinConfirmar());
      mockedRepo.vincularGoogleId.mockResolvedValue(usuarioFake({ googleId: 'sub-google' }));

      await loginConGoogle({
        googleId: 'sub-google',
        email: 'ana@mail.com',
        nombre: 'Ana',
        apellido: 'Perez',
      });

      expect(mockedRepo.vincularGoogleId).toHaveBeenCalledWith(10, 'sub-google', {
        imagenUrl: undefined,
        anularContrasena: true,
      });
    });
  });

  it('sube la foto a R2 y guarda solo la URL en el usuario', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(null);
    mockedRepo.crearUsuarioConRol.mockResolvedValue(
      usuarioFake({ imagenUrl: 'https://cdn.pethood.test/perfiles/abc.jpg' }),
    );
    vi.mocked(r2.r2Habilitado).mockReturnValue(true);
    vi.mocked(r2.subirImagenPerfil).mockResolvedValue('https://cdn.pethood.test/perfiles/abc.jpg');

    const archivo = { buffer: Buffer.from('fake'), mimetype: 'image/jpeg' };
    await registrar(
      {
        nombre: 'Ana',
        apellido: 'Perez',
        email: 'ana@mail.com',
        password: 'secreto123',
        fechaNacimiento: '20/05/1995',
        telefono: '2615123456',
        rol: ROL_API.ADOPTANTE,
      },
      archivo,
    );

    expect(r2.subirImagenPerfil).toHaveBeenCalledWith(archivo);
    expect(mockedRepo.crearUsuarioConRol).toHaveBeenCalledWith(
      expect.objectContaining({ imagenUrl: 'https://cdn.pethood.test/perfiles/abc.jpg' }),
      3,
    );
  });

  it('si R2 está desactivado, registra sin subir la foto', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(null);
    mockedRepo.crearUsuarioConRol.mockResolvedValue(usuarioFake({ imagenUrl: null }));

    const archivo = { buffer: Buffer.from('fake'), mimetype: 'image/jpeg' };
    await registrar(
      {
        nombre: 'Ana',
        apellido: 'Perez',
        email: 'ana@mail.com',
        password: 'secreto123',
        fechaNacimiento: '20/05/1995',
        telefono: '2615123456',
        rol: ROL_API.ADOPTANTE,
      },
      archivo,
    );

    expect(r2.subirImagenPerfil).not.toHaveBeenCalled();
    expect(mockedRepo.crearUsuarioConRol).toHaveBeenCalledWith(
      expect.objectContaining({ imagenUrl: undefined }),
      3,
    );
  });

  it('rechaza registro con email duplicado', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    await expect(
      registrar({
        nombre: 'Ana',
        apellido: 'Perez',
        email: 'ana@mail.com',
        password: 'secreto123',
        fechaNacimiento: '20/05/1995',
        telefono: '2615123456',
        rol: ROL_API.ADOPTANTE,
      }),
    ).rejects.toMatchObject({ codigo: 'EMAIL_DUPLICADO', httpStatus: 409 });
  });

  it('login con contraseña inválida no distingue si el email existe', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(null);

    await expect(login({ email: 'nadie@mail.com', password: 'secreto123' })).rejects.toBeInstanceOf(
      AppError,
    );
    await expect(login({ email: 'nadie@mail.com', password: 'secreto123' })).rejects.toMatchObject({
      codigo: 'CREDENCIALES_INVALIDAS',
      httpStatus: 401,
    });
  });

  it('login de usuario suspendido responde 403', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(
      usuarioFake({
        contrasena: await (await import('bcrypt')).hash('secreto123', 4),
        estado: estadoUsuario(ESTADO_USUARIO.SUSPENDIDO, 3),
      }),
    );

    await expect(login({ email: 'ana@mail.com', password: 'secreto123' })).rejects.toMatchObject({
      codigo: 'USUARIO_SUSPENDIDO',
      httpStatus: 403,
    });
  });

  it('login reactiva una cuenta dada de baja por el mismo usuario', async () => {
    const password = 'secreto123';
    const hash = await (await import('bcrypt')).hash(password, 4);
    const dadaDeBaja = usuarioDadoDeBaja({ contrasena: hash, googleId: null });
    const reactivada = usuarioFake({ contrasena: hash });

    mockedRepo.buscarPorEmail.mockResolvedValue(dadaDeBaja);
    mockedRepo.reactivarCuenta.mockResolvedValue(reactivada);

    const resultado = await login({ email: 'ana@mail.com', password });

    expect(resultado.usuario.id).toBe(10);
    expect(mockedRepo.reactivarCuenta).toHaveBeenCalledWith(10, 2);
  });

  it('login firma el token con la versión de sesión de la cuenta', async () => {
    const hash = await (await import('bcrypt')).hash('secreto123', 4);
    mockedRepo.buscarPorEmail.mockResolvedValue(
      usuarioFake({ contrasena: hash, versionSesion: 3 }),
    );

    const { token } = await login({ email: 'ana@mail.com', password: 'secreto123' });

    expect(verificarToken(token).versionSesion).toBe(3);
  });

  it('login no reactiva una cuenta dada de baja por un admin', async () => {
    const password = 'secreto123';
    const hash = await (await import('bcrypt')).hash(password, 4);
    mockedRepo.buscarPorEmail.mockResolvedValue(
      usuarioDadoDeBaja({ contrasena: hash, usuarioBaja: 99 }),
    );

    await expect(login({ email: 'ana@mail.com', password })).rejects.toMatchObject({
      codigo: 'CREDENCIALES_INVALIDAS',
      httpStatus: 401,
    });
    expect(mockedRepo.reactivarCuenta).not.toHaveBeenCalled();
  });

  it('login con Google crea adoptante si no existe', async () => {
    mockedRepo.buscarPorGoogleId.mockResolvedValue(null);
    mockedRepo.buscarPorEmail.mockResolvedValue(null);
    mockedRepo.crearUsuarioConRol.mockResolvedValue(
      usuarioFake({
        email: 'ana@gmail.com',
        googleId: 'sub-google',
        verificado: true,
        contrasena: null,
      }),
    );

    const resultado = await loginConGoogle({
      googleId: 'sub-google',
      email: 'ana@gmail.com',
      nombre: 'Ana',
      apellido: 'Perez',
    });

    expect(resultado.usuario.email).toBe('ana@gmail.com');
    expect(mockedRepo.crearUsuarioConRol).toHaveBeenCalledOnce();
    // La identidad la verifica un administrador con DNI y selfie (spec 002.1), no Google.
    expect(mockedRepo.crearUsuarioConRol).toHaveBeenCalledWith(
      expect.objectContaining({ verificado: false }),
      3,
    );
  });

  it('login con Google vincula la cuenta si el email ya existe', async () => {
    const existente = usuarioFake({ googleId: null });
    mockedRepo.buscarPorGoogleId.mockResolvedValue(null);
    mockedRepo.buscarPorEmail.mockResolvedValue(existente);
    mockedRepo.vincularGoogleId.mockResolvedValue({ ...existente, googleId: 'sub-google' });

    const resultado = await loginConGoogle({
      googleId: 'sub-google',
      email: 'ana@mail.com',
      nombre: 'Ana',
      apellido: 'Perez',
    });

    expect(resultado.usuario.id).toBe(10);
    expect(mockedRepo.vincularGoogleId).toHaveBeenCalledWith(10, 'sub-google', {
      imagenUrl: undefined,
      anularContrasena: false,
    });
  });

  it('vincular Google no pisa la foto que la persona ya tenía', async () => {
    const existente = usuarioFake({ imagenUrl: 'https://cdn.test/propia.jpg' });
    mockedRepo.buscarPorGoogleId.mockResolvedValue(null);
    mockedRepo.buscarPorEmail.mockResolvedValue(existente);
    mockedRepo.vincularGoogleId.mockResolvedValue({ ...existente, googleId: 'sub-google' });

    await loginConGoogle({
      googleId: 'sub-google',
      email: 'ana@mail.com',
      nombre: 'Ana',
      apellido: 'Perez',
      imagenUrl: 'https://google.test/foto.jpg',
    });

    expect(mockedRepo.vincularGoogleId).toHaveBeenCalledWith(10, 'sub-google', {
      imagenUrl: undefined,
      anularContrasena: false,
    });
  });

  it('login con Google reactiva una cuenta dada de baja por el mismo usuario', async () => {
    const dadaDeBaja = usuarioDadoDeBaja({
      googleId: 'sub-google',
      email: 'ana@gmail.com',
      contrasena: null,
      verificado: true,
    });
    const reactivada = usuarioFake({
      googleId: 'sub-google',
      email: 'ana@gmail.com',
      contrasena: null,
      verificado: true,
    });

    mockedRepo.buscarPorGoogleId.mockResolvedValue(dadaDeBaja);
    mockedRepo.reactivarCuenta.mockResolvedValue(reactivada);

    const resultado = await loginConGoogle({
      googleId: 'sub-google',
      email: 'ana@gmail.com',
      nombre: 'Ana',
      apellido: 'Perez',
    });

    expect(resultado.usuario.email).toBe('ana@gmail.com');
    expect(mockedRepo.reactivarCuenta).toHaveBeenCalledWith(10, 2);
    expect(mockedRepo.crearUsuarioConRol).not.toHaveBeenCalled();
  });

  it('login con Google no reactiva una cuenta dada de baja por un admin', async () => {
    mockedRepo.buscarPorGoogleId.mockResolvedValue(
      usuarioDadoDeBaja({ googleId: 'sub-google', usuarioBaja: 99 }),
    );

    await expect(
      loginConGoogle({
        googleId: 'sub-google',
        email: 'ana@gmail.com',
        nombre: 'Ana',
        apellido: 'Perez',
      }),
    ).rejects.toMatchObject({ codigo: 'CREDENCIALES_INVALIDAS', httpStatus: 401 });
    expect(mockedRepo.reactivarCuenta).not.toHaveBeenCalled();
    expect(mockedRepo.crearUsuarioConRol).not.toHaveBeenCalled();
  });

  describe('login con Google desde el panel (soloPanel)', () => {
    const perfil = {
      googleId: 'sub-google',
      email: 'ana@mail.com',
      nombre: 'Ana',
      apellido: 'Perez',
    };

    function conRol(nombre: string, extras: Partial<UsuarioConRoles> = {}) {
      const base = usuarioFake();
      return usuarioFake({
        roles: [{ ...base.roles[0]!, rol: { ...base.roles[0]!.rol, nombre } }],
        ...extras,
      });
    }

    function refugioConEstado(estado: string) {
      return { id: 1, nombre: 'Patitas', fechaBaja: null, estado: { nombre: estado } };
    }

    beforeEach(() => {
      mockedRepo.buscarPorGoogleId.mockResolvedValue(null);
    });

    it('no crea la cuenta si no existe', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(null);

      await expect(loginConGoogle(perfil, { soloPanel: true })).rejects.toMatchObject({
        codigo: 'USUARIO_NO_REGISTRADO',
        httpStatus: 403,
      });
      expect(mockedRepo.crearUsuarioConRol).not.toHaveBeenCalled();
    });

    it('rechaza a un adoptante sin vincularle el googleId', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

      await expect(loginConGoogle(perfil, { soloPanel: true })).rejects.toMatchObject({
        codigo: 'SIN_PERMISOS_PANEL',
        httpStatus: 403,
      });
      expect(mockedRepo.vincularGoogleId).not.toHaveBeenCalled();
    });

    it('rechaza a un miembro de un refugio sin verificar', async () => {
      mockedRepo.buscarPorEmail.mockResolvedValue(
        conRol(ROL_DB.MIEMBRO_REFUGIO, {
          refugio: refugioConEstado('Pendiente'),
        } as Partial<UsuarioConRoles>),
      );

      await expect(loginConGoogle(perfil, { soloPanel: true })).rejects.toMatchObject({
        codigo: 'SIN_PERMISOS_PANEL',
      });
    });

    it('deja entrar a un miembro de un refugio activo y vincula la cuenta', async () => {
      const miembro = conRol(ROL_DB.MIEMBRO_REFUGIO, {
        refugio: refugioConEstado('Activo'),
      } as Partial<UsuarioConRoles>);
      mockedRepo.buscarPorEmail.mockResolvedValue(miembro);
      mockedRepo.vincularGoogleId.mockResolvedValue({ ...miembro, googleId: 'sub-google' });

      const resultado = await loginConGoogle(perfil, { soloPanel: true });

      expect(resultado.usuario.roles).toContain(ROL_API.MIEMBRO_REFUGIO);
      expect(mockedRepo.vincularGoogleId).toHaveBeenCalledOnce();
    });

    it('deja entrar a un administrador', async () => {
      const admin = conRol(ROL_DB.ADMIN, { googleId: 'sub-google' });
      mockedRepo.buscarPorGoogleId.mockResolvedValue(admin);

      const resultado = await loginConGoogle(perfil, { soloPanel: true });

      expect(resultado.usuario.roles).toContain(ROL_API.ADMIN);
    });
  });

  it('registrar con el email de una cuenta dada de baja no la reactiva ni la toca', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioDadoDeBaja());
    mockedRepo.reactivarCuenta.mockResolvedValue(usuarioFake());

    await expect(
      registrar({
        nombre: 'Otra',
        apellido: 'Persona',
        email: 'ana@mail.com',
        password: 'secreto123',
        fechaNacimiento: '20/05/1995',
        telefono: '2615123456',
        rol: ROL_API.ADOPTANTE,
      }),
    ).rejects.toMatchObject({ codigo: 'EMAIL_DUPLICADO', httpStatus: 409 });

    expect(mockedRepo.reactivarCuenta).not.toHaveBeenCalled();
    expect(mockedRepo.crearUsuarioConRol).not.toHaveBeenCalled();
  });

  it('recuperar no revela si el email existe', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(null);

    const resultado = await solicitarRecuperacion({ email: 'nadie@mail.com' });

    expect(resultado.mensaje).toContain('Si el correo está registrado');
    expect(resultado.codigo).toBeUndefined();
  });

  it('recuperar devuelve el código solo con la variable explícita', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    const resultado = await solicitarRecuperacion({ email: 'ana@mail.com' });

    expect(resultado.codigo).toMatch(/^\d{6}$/);
  });

  it('recuperar no devuelve ni escribe en consola el código sin la variable', async () => {
    env.DEVOLVER_CODIGO_RECUPERACION = false;
    const consola = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    const resultado = await solicitarRecuperacion({ email: 'ana@mail.com' });

    expect(resultado.codigo).toBeUndefined();
    expect(consola).not.toHaveBeenCalled();
    consola.mockRestore();
  });

  it('recuperar no devuelve el código en producción aunque la variable esté activa', async () => {
    env.NODE_ENV = 'production';
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    const resultado = await solicitarRecuperacion({ email: 'ana@mail.com' });

    expect(resultado.codigo).toBeUndefined();
  });

  it('resetear cambia la contraseña con un código válido', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    const { codigo } = await solicitarRecuperacion({ email: 'ana@mail.com' });
    await resetearPassword({ email: 'ana@mail.com', codigo: codigo!, password: 'nuevaClave1' });

    expect(mockedRepo.actualizarContrasena).toHaveBeenCalledWith(10, expect.any(String));
    expect(desconectarUsuario).toHaveBeenCalledWith(10);
  });

  it('quien dio de baja su cuenta la recupera con el código y el login la reactiva', async () => {
    let cuenta = usuarioDadoDeBaja({ contrasena: null });
    mockedRepo.buscarPorEmail.mockImplementation(async () => cuenta);
    mockedRepo.actualizarContrasena.mockImplementation(async (_id, hash) => {
      cuenta = { ...cuenta, contrasena: hash };
    });
    mockedRepo.reactivarCuenta.mockResolvedValue(usuarioFake());

    const { codigo } = await solicitarRecuperacion({ email: 'ana@mail.com' });
    await resetearPassword({ email: 'ana@mail.com', codigo: codigo!, password: 'nuevaClave1' });
    expect(mockedRepo.reactivarCuenta).not.toHaveBeenCalled();

    const sesion = await login({ email: 'ana@mail.com', password: 'nuevaClave1' });

    expect(sesion.usuario.id).toBe(10);
    expect(mockedRepo.reactivarCuenta).toHaveBeenCalledWith(10, 2);
  });

  it('recuperar no manda código a una cuenta dada de baja por un admin', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioDadoDeBaja({ usuarioBaja: 99 }));

    const resultado = await solicitarRecuperacion({ email: 'ana@mail.com' });

    expect(resultado.codigo).toBeUndefined();
    expect(notificaciones.enviarMailDirecto).not.toHaveBeenCalled();
  });

  it('resetear rechaza el código si la cuenta se suspendió después de pedirlo', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValueOnce(usuarioFake());
    const { codigo } = await solicitarRecuperacion({ email: 'ana@mail.com' });
    mockedRepo.buscarPorEmail.mockResolvedValue(
      usuarioFake({ estado: estadoUsuario(ESTADO_USUARIO.SUSPENDIDO, 3) }),
    );

    await expect(
      resetearPassword({ email: 'ana@mail.com', codigo: codigo!, password: 'nuevaClave1' }),
    ).rejects.toMatchObject({ codigo: 'CODIGO_INVALIDO', httpStatus: 400 });
    expect(mockedRepo.actualizarContrasena).not.toHaveBeenCalled();
  });

  it('resetear rechaza un código inválido', async () => {
    await expect(
      resetearPassword({ email: 'ana@mail.com', codigo: '000000', password: 'nuevaClave1' }),
    ).rejects.toMatchObject({ codigo: 'CODIGO_INVALIDO', httpStatus: 400 });
  });
});

describe('registrarRefugio', () => {
  const body = {
    nombre: 'Bruno',
    apellido: 'Diaz',
    email: 'bruno@mail.com',
    password: 'Secreto123',
    refugioNombre: 'Patitas',
    provincia: 'Mendoza',
    localidad: 'Godoy Cruz',
    calleAltura: 'San Martin 1234',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await limpiarIntentos('registro-refugio:1.2.3.4');
    vi.mocked(r2.r2Habilitado).mockReturnValue(false);
    mockedRepo.buscarEstadoPorNombre.mockResolvedValue({ id: 2 } as never);
    mockedRepo.buscarEstadoRefugioPorNombre.mockResolvedValue({ id: 7 } as never);
    mockedRepo.buscarRolPorNombre.mockImplementation(
      async (nombre) => ({ id: nombre === ROL_DB.ADOPTANTE ? 3 : 4 }) as never,
    );
  });

  it('crea persona y refugio sin verificar, con roles Adoptante y Refugio', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(null);
    mockedRepo.crearRefugioConMiembro.mockResolvedValue({
      usuarioId: 10,
      refugio: { id: 5, nombre: 'Patitas', estado: { nombre: 'Pendiente_Verificacion' } },
    } as never);

    const r = await registrarRefugio(body);

    expect(r.refugio).toEqual({ id: 5, nombre: 'Patitas', estado: 'Pendiente_Verificacion' });
    expect(r.email).toBe('bruno@mail.com');
    expect(notificaciones.enviarMailDirecto).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'bruno@mail.com' }),
    );
    const [persona, refugio, rolIds] = mockedRepo.crearRefugioConMiembro.mock.calls[0]!;
    expect(persona.contrasena).not.toBe(body.password);
    expect(refugio).toMatchObject({ nombre: 'Patitas', estadoId: 7 });
    expect(rolIds).toEqual([3, 4]);
  });

  it('rechaza email duplicado', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    await expect(registrarRefugio(body)).rejects.toMatchObject({ codigo: 'EMAIL_DUPLICADO' });
    expect(mockedRepo.crearRefugioConMiembro).not.toHaveBeenCalled();
  });

  it('bloquea con 429 tras 5 intentos desde la misma IP', async () => {
    mockedRepo.buscarPorEmail.mockResolvedValue(usuarioFake());

    for (let i = 0; i < 5; i += 1) {
      await expect(registrarRefugio(body, undefined, '1.2.3.4')).rejects.toMatchObject({
        codigo: 'EMAIL_DUPLICADO',
      });
    }

    await expect(registrarRefugio(body, undefined, '1.2.3.4')).rejects.toMatchObject({
      codigo: 'DEMASIADOS_INTENTOS',
    });
  });
});
