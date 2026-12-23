# Spec 001 — Gestión de Perfiles y Autenticación

**Estado:** BORRADOR
**Sprint:** 1 · **Responsable:** (asignar) · **Última actualización:** 2026-07-06

## 1. Objetivo

Permitir que cualquier persona se registre como Adoptante o Refugio, inicie sesión de forma segura y gestione su perfil. Es la base de todos los demás módulos.

## 2. Alcance

- **Incluye:** registro con selector de rol, login/logout, recuperación de contraseña, edición de perfil (foto, datos, contraseña), JWT + middleware de auth y roles, **login social OAuth 2.0 con Google**.
- **NO incluye:** moderación/baneos (spec 008), verificación de refugios por admin (spec 008).

## 3. Entidades involucradas

Usuario, Rol, Usuario_Rol, Bio_Usuario, Refugio, Refugio_Miembro (ver MODELO_DATOS.md). El registro como Refugio crea el Usuario + el Refugio en estado `PEND_VERIFICACION` y lo vincula vía Refugio_Miembro.

## 4. API

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | /api/v1/auth/registro | público | Crea usuario (JSON o multipart con foto opcional `imagen`; si `R2_ENABLED=true` sube a R2 y guarda solo la URL) y manda un código al email. **No abre sesión**: → 201 `{ mensaje, email }` |
| POST | /api/v1/auth/registro-refugio | público | Lo mismo para un refugio nuevo |
| POST | /api/v1/auth/confirmar-email | público | `{ email, codigo }` → confirma el email y abre la sesión (`{ usuario, token }`) |
| POST | /api/v1/auth/reenviar-codigo | público | `{ email }` → manda otro código. No revela si el email existe |
| POST | /api/v1/auth/login | público | Devuelve JWT + datos básicos del usuario |
| POST | /api/v1/auth/logout | JWT | Cierra la sesión de ese dispositivo (client-side: las demás siguen, HU-1.2) |
| POST | /api/v1/auth/google | público | Login/registro con ID token de Google (mobile) |
| GET | /api/v1/auth/google | público | Redirige al consentimiento OAuth 2.0 de Google (web) |
| GET | /api/v1/auth/google/callback | público | Intercambia el code de Google y redirige al frontend con JWT |
| POST | /api/v1/auth/recuperar | público | Envía un código de 6 dígitos para resetear. No revela si el email existe. Solo lo devuelve en la respuesta con `DEVOLVER_CODIGO_RECUPERACION=true` fuera de producción. |
| POST | /api/v1/auth/resetear | público | Cambia la contraseña con email + código válido |
| GET | /api/v1/usuarios/me | JWT | Perfil propio (datos, foto, barrio/ciudad, conteos de mascotas/favoritos y valoración) |
| PATCH | /api/v1/usuarios/me | JWT | Edita nombre, apellido, teléfono, ubicación y foto (`multipart` campo `imagen`). Con otro email → `409 EMAIL_REQUIERE_CODIGO` |
| POST | /api/v1/usuarios/me/email | JWT | `{ emailNuevo, passwordActual? }` → manda un código al correo nuevo. Pide la contraseña si la cuenta tiene una |
| POST | /api/v1/usuarios/me/email/confirmar | JWT | `{ emailNuevo, codigo }` → cambia el correo, corta las demás sesiones y avisa al anterior. → 200 `{ token }` |
| PATCH | /api/v1/usuarios/me/password | JWT | Cambia contraseña (exige la actual si la cuenta ya tiene una). Corta las demás sesiones → 200 `{ token }` nuevo para el dispositivo que la cambió |

Ejemplo registro:

```json
POST /api/v1/auth/registro
{ "nombre": "Ana", "apellido": "Pérez", "email": "ana@mail.com",
  "password": "********", "telefono": "+54 261 ...", "rol": "ADOPTANTE" }
→ 201 { "mensaje": "...", "email": "ana@mail.com" }

POST /api/v1/auth/confirmar-email
{ "email": "ana@mail.com", "codigo": "123456" }
→ 200 { "usuario": { "id": 1, "email": "...", "roles": ["ADOPTANTE"] }, "token": "..." }
```

Ejemplo login Google (mobile, ID token):

```json
POST /api/v1/auth/google
{ "idToken": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..." }
→ 200 { "usuario": { "id": 1, "email": "...", "roles": ["ADOPTANTE"] }, "token": "..." }
```

Errores: `400 VALIDACION`, `409 EMAIL_DUPLICADO`, `401 CREDENCIALES_INVALIDAS`, `403 EMAIL_SIN_CONFIRMAR` (la contraseña es correcta: mandar a la pantalla del código), `400 CONTRASENA_INCORRECTA` (al cambiar el correo), `429 DEMASIADOS_INTENTOS`, `503 GOOGLE_NO_CONFIGURADO`.

## 5. Pantallas

1. **Registro:** foto opcional, datos personales, selector de rol (Adoptante/Refugio — si Refugio, campos extra del refugio), validaciones inline (email válido, contraseña ≥ 8 con mayúscula, minúscula, número y símbolo, confirmación).
2. **Login:** email + contraseña, link "¿Olvidaste tu contraseña?", errores sin revelar si el email existe.
3. **Recuperación:** ingreso de email → mensaje genérico de envío.
4. **Edición de perfil:** cambio de foto, datos y contraseña; modal de confirmación al descartar cambios sin guardar.

## 6. Reglas de negocio y validaciones

1. Email único (backend, índice único + error 409).
2. Contraseña hasheada con bcrypt (costo ≥ 10); nunca viaja ni se loguea en texto plano.
3. **Email confirmado para entrar:** la cuenta nace con `usuario_email_confirmado = false` y no puede entrar hasta poner el código de 6 dígitos que le llega por mail. Recuperar la contraseña o entrar con Google también lo confirma, porque prueban lo mismo. Si se vincula Google a una cuenta sin confirmar, su contraseña se anula: pudo ponerla otra persona.
4. Refugio nuevo nace `PEND_VERIFICACION` hasta aprobación del admin (spec 008); mientras tanto puede completar su perfil pero no publicar.
5. JWT expira (ej. 7 días); rutas privadas exigen token válido; rutas de refugio exigen rol MIEMBRO_REFUGIO.
6. Registro y cambios de contraseña generan entrada en LogAuditoria.
7. **Sesión vigente:** el JWT solo dice quién es. En cada pedido y al conectar el chat se leen de la base el estado, los roles y `usuario_version_sesion` (`auth.sesion.ts`). Cuenta suspendida o de baja, o versión distinta a la del token → `401 NO_AUTENTICADO`. Suben la versión: cambiar o restablecer la contraseña, suspender y dar de baja.
8. **Cuenta cerrada por su dueño (HU-1.8):** registrarse con ese email da `409 EMAIL_DUPLICADO`, como con cualquier cuenta. Se recupera entrando con la contraseña o con Google, o con el código de `/auth/recuperar`; el login la reactiva.
9. **Google prueba el email, no la identidad:** no toca `usuario_verificado`, que solo otorga un administrador (spec 002.1).

10. **Límite de intentos** (`shared/rateLimit.ts`, `middlewares/limitar.ts`): 5 cada 15 minutos por email para entrar, pedir o probar códigos; 100 cada 15 minutos por conexión en todo `/auth`; 20 registros por hora por conexión; 60 mensajes de chat por minuto y 60 subidas de archivos cada 10 minutos por persona. Pasarse responde `429 DEMASIADOS_INTENTOS` con `Retry-After`. Se cuenta en Redis y, si no responde, en memoria.
11. **Baja de la cuenta (HU-1.8):** se retiran mascotas, publicaciones, avisos de mascotas perdidas, favoritos y los teléfonos que recibían notificaciones. Los chats quedan para la otra persona, como «cuenta dada de baja». DNI y selfie se conservan (deuda #41).

## 7. Criterios de aceptación

- [ ] Puedo registrarme como adoptante y, con el código que me llega por mail, quedo logueado.
- [ ] Sin confirmar el email no puedo entrar, y puedo pedir otro código.
- [ ] Puedo registrarme como refugio y se crea el refugio en PEND_VERIFICACION.
- [ ] No puedo registrarme con un email ya usado (mensaje claro).
- [ ] Login con credenciales inválidas devuelve error genérico sin distinguir email/contraseña.
- [ ] Puedo editar mi perfil y ver los cambios reflejados.
- [ ] Descartar cambios en edición muestra modal de confirmación.
- [ ] Un request sin token a una ruta privada devuelve 401.
- [ ] Las contraseñas en la base están hasheadas (verificable en la tabla).

## 8. Casos borde

Token expirado (401 + redirección a login) · doble submit de registro (idempotencia por email único) · pérdida de conexión al guardar perfil (reintento, sin duplicar) · usuario SUSPENDIDO intenta loguear (403 con mensaje de contacto).

## 9. Notas y decisiones

- 2026-07-06: spec inicial generada a partir de historias de usuario (Integrante 1). Pendiente revisión del equipo.
- 2026-08-17: se agrega OAuth 2.0 con Google. El registro mobile envía `nombre`, `apellido`, `email`, `password`, `fechaNacimiento` y `telefono` (DNI opcional). `usuario_dni` y `usuario_contraseña` pasan a ser nullable para cuentas Google. El JWT incluye `usuarioId`, `id` (alias), `email` y `roles` en códigos de API (`ADOPTANTE` / `MIEMBRO_REFUGIO` / `ADMIN`).
- 2026-08-18: HU-1.3 a HU-1.6. `GET/PATCH /usuarios/me` cubren visualizar/editar/completar perfil (foto + barrio/ciudad). La foto se persiste en R2 si está habilitado, o en disco local. `POST /auth/recuperar` genera un código de 6 dígitos (en development/test viaja en la respuesta porque no hay SMTP). `POST /auth/resetear` lo consume. `PATCH /usuarios/me/password` actualiza la contraseña estando autenticado.
- 2026-12-23: revisión de seguridad. El registro ya no reactiva una cuenta dada de baja (permitía tomarla conociendo el email); la suspensión, la baja y el cambio de contraseña cortan las sesiones abiertas; Google deja de otorgar la verificación de identidad y de pisar la foto; el código de recuperación exige una variable explícita para viajar en la respuesta.
- 2026-12-23: el email se confirma con un código antes de poder entrar (decisión del equipo; cierra la deuda #49). Las cuentas anteriores quedaron confirmadas. La aceptación de términos y privacidad se posterga (deuda #51).
