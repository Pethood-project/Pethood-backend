import bcrypt from 'bcrypt';
import { AppError } from '../../middlewares/errorHandler';
import { codigoDeDesarrollo, consumirCodigo, crearCodigo } from '../../shared/codigos';
import { parsearFechaNacimiento } from '../../shared/fechas';
import { direccionDesdeCampos, geocodificarDireccion } from '../../shared/geocoding';
import { firmarToken } from '../../shared/jwt';
import { registrarAuditoria } from '../../shared/logAuditoria';
import { aRefugioDeSesion } from '../../shared/refugioSesion';
import { estaBloqueado, limpiarIntentos, registrarFallo } from '../../shared/rateLimit';
import { ESTADO_USUARIO, ROL_API, rolApiADb, rolesDbAApi } from '../../shared/roles';
import { r2Habilitado, subirImagenPerfil, type ArchivoSubida } from '../../shared/r2';
import { desconectarUsuario } from '../../websockets/emisor';
import * as notificaciones from '../notificaciones/notificaciones.service';
import type {
  ConfirmarEmailBody,
  LoginBody,
  RecuperarBody,
  ReenviarCodigoBody,
  RegistroBody,
  RegistroRefugioBody,
  ResetearBody,
  RespuestaAuth,
  RespuestaCodigo,
  RespuestaRegistro,
  RespuestaRegistroRefugio,
} from './auth.dto';
import type { PerfilGoogle } from './auth.google';
import type { UsuarioConRoles } from './auth.repository';
import * as authRepo from './auth.repository';

const BCRYPT_COST = 10;
const EMAIL_SISTEMA = 'sistema@pethood.internal';
const ESTADO_REFUGIO_ACTIVO = 'Activo';

function nombresDeRol(usuario: UsuarioConRoles): string[] {
  return usuario.roles
    .filter((vinculo) => vinculo.fechaBaja === null)
    .map((vinculo) => vinculo.rol.nombre);
}

function aRespuesta(usuario: UsuarioConRoles): RespuestaAuth {
  const rolesApi = rolesDbAApi(nombresDeRol(usuario));
  return {
    usuario: {
      id: usuario.id,
      nombre: usuario.nombre,
      apellido: usuario.apellido,
      email: usuario.email,
      roles: rolesApi,
      imagenUrl: usuario.imagenUrl,
      telefono: usuario.telefono,
      // `null` en un adoptante. El token no lo lleva: la pertenencia se resuelve contra la
      // base en cada request, para que sacar a alguien de un refugio tenga efecto sin
      // esperar a que le venza la sesión.
      refugio: aRefugioDeSesion(usuario.refugio),
    },
    token: firmarToken({
      usuarioId: usuario.id,
      email: usuario.email,
      roles: rolesApi,
      versionSesion: usuario.versionSesion,
    }),
  };
}

function asegurarPuedeIngresar(usuario: UsuarioConRoles): void {
  if (usuario.email === EMAIL_SISTEMA) {
    throw new AppError(
      'CREDENCIALES_INVALIDAS',
      'El correo o contraseña ingresados son incorrectos.',
      401,
    );
  }

  if (usuario.estado.nombre === ESTADO_USUARIO.SUSPENDIDO) {
    throw new AppError(
      'USUARIO_SUSPENDIDO',
      'Tu cuenta está suspendida. Escribinos a soporte para más información.',
      403,
    );
  }

  if (usuario.estado.nombre === ESTADO_USUARIO.INACTIVO) {
    throw new AppError(
      'CREDENCIALES_INVALIDAS',
      'El correo o contraseña ingresados son incorrectos.',
      401,
    );
  }
}

/** Baja hecha por el mismo usuario (HU-1.8). La baja de un admin no se auto-reactiva. */
function esBajaAutoReactivable(usuario: UsuarioConRoles): boolean {
  return usuario.fechaBaja !== null && usuario.usuarioBaja === usuario.id;
}

async function reactivarCuentaPropia(usuario: UsuarioConRoles): Promise<UsuarioConRoles> {
  const estado = await authRepo.buscarEstadoPorNombre(ESTADO_USUARIO.ACTIVO);
  if (!estado) {
    throw new AppError(
      'ERROR_INTERNO',
      'Faltan catálogos de roles o estados. Corré el seed de la base.',
      500,
    );
  }

  const reactivado = await authRepo.reactivarCuenta(usuario.id, estado.id);

  await registrarAuditoria({
    usuarioId: usuario.id,
    accion: 'REACTIVAR_CUENTA',
    entidad: 'Usuario',
    entidadId: usuario.id,
  });

  return reactivado;
}

async function asegurarUsuarioActivo(usuario: UsuarioConRoles): Promise<UsuarioConRoles> {
  const vigente = esBajaAutoReactivable(usuario) ? await reactivarCuentaPropia(usuario) : usuario;
  asegurarPuedeIngresar(vigente);
  return vigente;
}

function codigoInvalido(): AppError {
  return new AppError(
    'CODIGO_INVALIDO',
    'El código es inválido o expiró. Pedí uno nuevo e intentalo de nuevo.',
    400,
  );
}

/** Manda al correo de la cuenta el código que hace falta para entrar por primera vez. */
async function enviarCodigoDeConfirmacion(id: number, email: string): Promise<{ codigo?: string }> {
  const codigo = crearCodigo('CONFIRMAR_EMAIL', email, id);
  await notificaciones.enviarMailDirecto({
    to: email,
    asunto: `${codigo} es tu código para entrar a PetHood`,
    texto: `Tu código es ${codigo}. Vence en 30 minutos.\n\nNo se lo pases a nadie. Si no creaste una cuenta en PetHood, ignorá este mensaje.`,
  });
  return codigoDeDesarrollo(email, codigo);
}

const MENSAJE_REENVIAR = 'Si la cuenta está sin confirmar, te enviamos un código nuevo.';

export async function reenviarCodigo(body: ReenviarCodigoBody): Promise<RespuestaCodigo> {
  const usuario = await authRepo.buscarPorEmail(body.email);
  if (!usuario || usuario.emailConfirmado || !puedeRecuperar(usuario)) {
    return { mensaje: MENSAJE_REENVIAR };
  }

  return {
    mensaje: MENSAJE_REENVIAR,
    ...(await enviarCodigoDeConfirmacion(usuario.id, usuario.email)),
  };
}

/** Confirma el correo con el código y abre la sesión. */
export async function confirmarEmail(body: ConfirmarEmailBody): Promise<RespuestaAuth> {
  const usuarioId = consumirCodigo('CONFIRMAR_EMAIL', body.email, body.codigo);
  const usuario = usuarioId ? await authRepo.buscarPorEmail(body.email) : null;
  if (!usuario || usuario.id !== usuarioId) throw codigoInvalido();

  await asegurarUsuarioActivo(usuario);
  const confirmado = await authRepo.confirmarEmail(usuario.id);

  await registrarAuditoria({
    usuarioId: usuario.id,
    accion: 'CONFIRMAR_EMAIL',
    entidad: 'Usuario',
    entidadId: usuario.id,
  });

  await notificaciones.notificar({
    usuarioId: usuario.id,
    tipo: 'CUENTA_BIENVENIDA',
    mensaje: `¡Bienvenido a PetHood, ${usuario.nombre}! Empezá completando tu perfil.`,
    asuntoMail: '¡Bienvenido a PetHood!',
    entidadTipo: 'PERFIL',
    entidadId: usuario.id,
    canal: { mail: true },
    usuarioAlta: usuario.id,
  });

  return aRespuesta(confirmado);
}

async function exigirCatalogos(rolApi: string) {
  const estado = await authRepo.buscarEstadoPorNombre(ESTADO_USUARIO.ACTIVO);
  const rol = await authRepo.buscarRolPorNombre(rolApiADb(rolApi));

  if (!estado || !rol) {
    throw new AppError(
      'ERROR_INTERNO',
      'Faltan catálogos de roles o estados. Corré el seed de la base.',
      500,
    );
  }

  return { estado, rol };
}

export async function registrarRefugio(
  body: RegistroRefugioBody,
  archivo?: ArchivoSubida,
  ip = 'desconocida',
): Promise<RespuestaRegistroRefugio> {
  // Endpoint público que crea cuentas: se cuenta cada intento por IP, no solo los fallidos.
  const clave = `registro-refugio:${ip}`;
  if (await estaBloqueado(clave)) {
    throw new AppError(
      'DEMASIADOS_INTENTOS',
      'Demasiados intentos de registro. Esperá unos minutos e intentalo de nuevo.',
      429,
    );
  }
  await registrarFallo(clave);

  if (await authRepo.buscarPorEmail(body.email)) {
    throw new AppError('EMAIL_DUPLICADO', 'Ya existe una cuenta con ese correo.', 409);
  }

  const [estadoUsuario, estadoRefugio, rolAdoptante, rolRefugio] = await Promise.all([
    authRepo.buscarEstadoPorNombre(ESTADO_USUARIO.ACTIVO),
    authRepo.buscarEstadoRefugioPorNombre('Pendiente_Verificacion'),
    authRepo.buscarRolPorNombre(rolApiADb(ROL_API.ADOPTANTE)),
    authRepo.buscarRolPorNombre(rolApiADb(ROL_API.MIEMBRO_REFUGIO)),
  ]);
  if (!estadoUsuario || !estadoRefugio || !rolAdoptante || !rolRefugio) {
    throw new AppError(
      'ERROR_INTERNO',
      'Faltan catálogos de roles o estados. Corré el seed de la base.',
      500,
    );
  }

  const hash = await bcrypt.hash(body.password, BCRYPT_COST);
  const imagenUrl = archivo && r2Habilitado() ? await subirImagenPerfil(archivo) : undefined;

  const { usuarioId, refugio } = await authRepo.crearRefugioConMiembro(
    {
      nombre: body.nombre,
      apellido: body.apellido,
      email: body.email,
      emailConfirmado: false,
      contrasena: hash,
      verificado: false,
      estadoId: estadoUsuario.id,
    },
    {
      nombre: body.refugioNombre,
      provincia: body.provincia,
      localidad: body.localidad,
      calleAltura: body.calleAltura,
      telefono: body.refugioTelefono,
      email: body.refugioEmail,
      descripcion: body.refugioDescripcion,
      imagenUrl,
      estadoId: estadoRefugio.id,
    },
    [rolAdoptante.id, rolRefugio.id],
  );

  await registrarAuditoria({
    usuarioId,
    accion: 'REGISTRO_REFUGIO',
    entidad: 'Refugio',
    entidadId: refugio.id,
  });

  return {
    mensaje:
      'Recibimos tu solicitud. Confirmá tu correo con el código que te enviamos; te avisamos cuando el refugio esté verificado.',
    email: body.email,
    ...(await enviarCodigoDeConfirmacion(usuarioId, body.email)),
    refugio: { id: refugio.id, nombre: refugio.nombre, estado: refugio.estado.nombre },
  };
}

export async function registrar(
  body: RegistroBody,
  archivo?: ArchivoSubida,
): Promise<RespuestaRegistro> {
  if (body.rol === ROL_API.MIEMBRO_REFUGIO) {
    throw new AppError(
      'VALIDACION',
      'El registro como refugio todavía no está disponible en esta versión.',
      400,
    );
  }

  // También si la cuenta está dada de baja: acá nadie probó ser dueño del correo. Se recupera
  // entrando con la contraseña o con Google, o con el código de `solicitarRecuperacion`.
  if (await authRepo.buscarPorEmail(body.email)) {
    throw new AppError('EMAIL_DUPLICADO', 'Ya existe una cuenta con ese correo.', 409);
  }

  const fechaNacimiento = parsearFechaNacimiento(body.fechaNacimiento);
  const hash = await bcrypt.hash(body.password, BCRYPT_COST);
  const imagenUrl = archivo && r2Habilitado() ? await subirImagenPerfil(archivo) : undefined;

  // Dirección opcional: con los tres campos completos se geocodifica y se guardan
  // coordenadas + URL de Maps. Sin dirección, la cuenta se crea igual, sin ubicación.
  const direccion = direccionDesdeCampos(body);
  const ubicacion = direccion ? await geocodificarDireccion(direccion) : null;

  if (direccion && !ubicacion) {
    throw new AppError(
      'DIRECCION_NO_GEOCODIFICADA',
      'No pudimos ubicar esa dirección. Revisá la localidad y la provincia.',
      422,
    );
  }

  const datosUbicacion = {
    provincia: body.provincia ?? undefined,
    localidad: body.localidad ?? undefined,
    calleAltura: body.calleAltura ?? undefined,
    mapaUrl: ubicacion?.mapaUrl,
    latitud: ubicacion?.latitud,
    longitud: ubicacion?.longitud,
  };

  const { estado, rol } = await exigirCatalogos(body.rol);
  const usuario = await authRepo.crearUsuarioConRol(
    {
      nombre: body.nombre,
      apellido: body.apellido,
      email: body.email,
      emailConfirmado: false,
      contrasena: hash,
      telefono: body.telefono,
      dni: body.dni,
      fechaNacimiento,
      imagenUrl,
      verificado: false,
      estadoId: estado.id,
      ...datosUbicacion,
    },
    rol.id,
  );

  await registrarAuditoria({
    usuarioId: usuario.id,
    accion: 'REGISTRO',
    entidad: 'Usuario',
    entidadId: usuario.id,
    detalle: `rol=${body.rol}`,
  });

  return {
    mensaje: 'Te enviamos un código a tu correo. Ingresalo para terminar de crear tu cuenta.',
    email: usuario.email,
    ...(await enviarCodigoDeConfirmacion(usuario.id, usuario.email)),
  };
}

export async function login(body: LoginBody): Promise<RespuestaAuth> {
  if (await estaBloqueado(body.email)) {
    throw new AppError(
      'DEMASIADOS_INTENTOS',
      'Demasiados intentos fallidos. Esperá unos minutos e intentalo de nuevo.',
      429,
    );
  }

  const usuario = await authRepo.buscarPorEmail(body.email);
  if (!usuario || !usuario.contrasena) {
    await registrarFallo(body.email);
    throw new AppError(
      'CREDENCIALES_INVALIDAS',
      'El correo o contraseña ingresados son incorrectos.',
      401,
    );
  }

  const ok = await bcrypt.compare(body.password, usuario.contrasena);
  if (!ok) {
    await registrarFallo(body.email);
    throw new AppError(
      'CREDENCIALES_INVALIDAS',
      'El correo o contraseña ingresados son incorrectos.',
      401,
    );
  }

  const vigente = await asegurarUsuarioActivo(usuario);
  await limpiarIntentos(body.email);

  if (!vigente.emailConfirmado) {
    throw new AppError(
      'EMAIL_SIN_CONFIRMAR',
      'Falta confirmar tu correo. Ingresá el código que te enviamos.',
      403,
    );
  }

  return aRespuesta(vigente);
}

/**
 * El panel web es para admins y refugios activos: no registra cuentas nuevas y exige permisos
 * antes de vincular el `googleId`, así un adoptante no deja rastro por intentar entrar.
 */
function exigirAccesoPanel(usuario: UsuarioConRoles): void {
  const roles = rolesDbAApi(nombresDeRol(usuario));
  const esAdmin = roles.includes(ROL_API.ADMIN);
  const refugioActivo = aRefugioDeSesion(usuario.refugio)?.estado === ESTADO_REFUGIO_ACTIVO;

  if (!esAdmin && !(roles.includes(ROL_API.MIEMBRO_REFUGIO) && refugioActivo)) {
    throw new AppError(
      'SIN_PERMISOS_PANEL',
      'Tu cuenta no tiene acceso al panel. Es para administradores y refugios verificados.',
      403,
    );
  }
}

export async function loginConGoogle(
  perfil: PerfilGoogle,
  { soloPanel = false }: { soloPanel?: boolean } = {},
): Promise<RespuestaAuth> {
  const porGoogle = await authRepo.buscarPorGoogleId(perfil.googleId);
  if (porGoogle) {
    const vigente = await asegurarUsuarioActivo(porGoogle);
    if (soloPanel) exigirAccesoPanel(vigente);
    return aRespuesta(vigente);
  }

  const porEmail = await authRepo.buscarPorEmail(perfil.email);
  if (porEmail) {
    const vigente = await asegurarUsuarioActivo(porEmail);
    if (soloPanel) exigirAccesoPanel(vigente);
    const vinculado = await authRepo.vincularGoogleId(vigente.id, perfil.googleId, {
      imagenUrl: vigente.imagenUrl ? undefined : perfil.imagenUrl,
      // Quien registró esa cuenta nunca probó que el correo fuera suyo: su contraseña no puede
      // seguir abriendo la cuenta de la persona que sí lo es.
      anularContrasena: !vigente.emailConfirmado,
    });
    await registrarAuditoria({
      usuarioId: vinculado.id,
      accion: 'VINCULAR_GOOGLE',
      entidad: 'Usuario',
      entidadId: vinculado.id,
    });
    return aRespuesta(vinculado);
  }

  if (soloPanel) {
    throw new AppError(
      'USUARIO_NO_REGISTRADO',
      'No encontramos una cuenta con ese correo. Registrate primero desde la app.',
      403,
    );
  }

  const { estado, rol } = await exigirCatalogos(ROL_API.ADOPTANTE);
  const usuario = await authRepo.crearUsuarioConRol(
    {
      nombre: perfil.nombre,
      apellido: perfil.apellido,
      email: perfil.email,
      emailConfirmado: true,
      googleId: perfil.googleId,
      imagenUrl: perfil.imagenUrl,
      // Google prueba el correo, no la identidad: eso lo hace un admin con DNI y selfie.
      verificado: false,
      estadoId: estado.id,
    },
    rol.id,
  );

  await registrarAuditoria({
    usuarioId: usuario.id,
    accion: 'REGISTRO_GOOGLE',
    entidad: 'Usuario',
    entidadId: usuario.id,
  });

  return aRespuesta(usuario);
}

export async function perfilPropio(usuarioId: number): Promise<RespuestaAuth['usuario']> {
  const usuario = await authRepo.buscarPorId(usuarioId);
  if (!usuario) {
    throw new AppError('NO_AUTENTICADO', 'No encontramos tu sesión.', 401);
  }
  return aRespuesta(usuario).usuario;
}

const MENSAJE_RECUPERAR =
  'Si el correo está registrado, te enviamos un código para restablecer tu contraseña.';

function puedeRecuperar(usuario: UsuarioConRoles): boolean {
  if (usuario.email === EMAIL_SISTEMA) return false;
  // Quien cerró su propia cuenta la recupera así: el código prueba que el correo es suyo y el
  // login siguiente la reactiva.
  if (esBajaAutoReactivable(usuario)) return true;
  const estado = usuario.estado.nombre;
  return estado !== ESTADO_USUARIO.SUSPENDIDO && estado !== ESTADO_USUARIO.INACTIVO;
}

export async function solicitarRecuperacion(body: RecuperarBody): Promise<RespuestaCodigo> {
  const usuario = await authRepo.buscarPorEmail(body.email);

  if (!usuario || !puedeRecuperar(usuario)) {
    return { mensaje: MENSAJE_RECUPERAR };
  }

  const codigo = crearCodigo('RECUPERAR', usuario.email, usuario.id);

  await registrarAuditoria({
    usuarioId: usuario.id,
    accion: 'SOLICITAR_RECUPERACION',
    entidad: 'Usuario',
    entidadId: usuario.id,
  });

  // Solo mail (regla 2: seguridad) y sin persistir en bandeja — el código en sí es sensible
  // y, a diferencia del resto de las notificaciones, no tiene sentido que quede guardado.
  await notificaciones.enviarMailDirecto({
    to: usuario.email,
    asunto: 'Tu código para restablecer la contraseña',
    texto: `Tu código es ${codigo}. Vence en poco tiempo. Si no lo pediste vos, ignorá este mensaje.`,
  });

  return { mensaje: MENSAJE_RECUPERAR, ...codigoDeDesarrollo(usuario.email, codigo) };
}

export async function resetearPassword(body: ResetearBody): Promise<void> {
  const usuarioId = consumirCodigo('RECUPERAR', body.email, body.codigo);
  if (!usuarioId) throw codigoInvalido();

  const usuario = await authRepo.buscarPorEmail(body.email);
  if (!usuario || usuario.id !== usuarioId || !puedeRecuperar(usuario)) throw codigoInvalido();

  const hash = await bcrypt.hash(body.password, BCRYPT_COST);
  await authRepo.actualizarContrasena(usuario.id, hash);
  desconectarUsuario(usuario.id);

  await registrarAuditoria({
    usuarioId: usuario.id,
    accion: 'RESETEAR_CONTRASENA',
    entidad: 'Usuario',
    entidadId: usuario.id,
  });

  await notificaciones.notificar({
    usuarioId: usuario.id,
    tipo: 'CONTRASENA_CAMBIADA',
    mensaje: 'Tu contraseña se cambió. Si no fuiste vos, contactate con nosotros ya mismo.',
    asuntoMail: 'Tu contraseña de PetHood cambió',
    entidadTipo: 'PERFIL',
    entidadId: usuario.id,
    canal: { mail: true, push: true },
    usuarioAlta: usuario.id,
  });
}
