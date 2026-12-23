# DESPLIEGUE.md — PetHood

Qué hay que configurar fuera del código al actualizar el entorno local y al pasar a producción
(`main` → Render). **Leer antes de unir a `main`.** Quien agregue una variable, una migración o un
paso manual lo suma acá en el mismo PR. Nunca escribir valores secretos en este archivo.

## Pendiente para el próximo pase a `main`

Tildar cada punto cuando esté hecho en Render y borrar la sección cuando el pase esté terminado.

**Seguridad de cuentas y sesiones** (rama `fix/etapa-1-cuentas-y-accesos`, 2026-12-23)

Antes de desplegar, en el Environment del servicio de Render:

- [ ] `NODE_ENV=production`. Si falta, el servidor se cree en desarrollo y CORS acepta `localhost`.
- [ ] `FRONTEND_WEB_URL` = URL real del panel, con `https://`. Es el sitio que CORS autoriza: con el
      valor por defecto (`http://localhost:3001`) **el panel deja de funcionar**.
- [ ] `CORS_ORIGENES` (opcional) = otros sitios que usen la API desde el navegador, separados por
      coma. La app móvil no lo necesita.
- [ ] `DEVOLVER_CODIGO_RECUPERACION`: **no cargarla**. Es solo para desarrollo.
- [ ] `SMTP_USER` y `SMTP_PASS` cargadas: el código para recuperar la cuenta llega solo por mail.

**Moderación y datos personales** (rama `fix/etapa-2-moderacion-y-datos-personales`, 2026-12-23)

- [ ] **El mail es obligatorio.** El registro pide un código que solo llega por mail: sin `SMTP_USER` y
      `SMTP_PASS` funcionando, nadie nuevo puede entrar. Las cuentas que ya existen no se enteran.
- [ ] `TRUST_PROXY` = cuántos proxys hay delante del servidor. Con `0`, detrás de Render, **no hay
      límite de intentos por conexión** (sí por cuenta) y el log lo avisa una vez. No hay un número
      oficial: probar con `1`, pasarse de intentos desde un celular con datos móviles y mirar en el
      log «Límite … superado desde <dirección>». Si es la del celular, está bien; si es otra, sumar 1
      y repetir. Un número de más deja falsear la dirección.
- [ ] `R2_PRIVATE_BUCKET_NAME` (solo si se activa R2) = un segundo bucket **sin acceso público**.

Al desplegar:

- [ ] Aplicar las migraciones con `npx prisma migrate deploy` antes de arrancar la versión nueva.
      `20261223120000_usuario_version_sesion` agrega una columna; sin ella falla todo pedido con sesión.
- [ ] De la etapa 2: `20261223200000_salas_de_refugio_segun_miembros` corrige quién participa de los
      chats de cada refugio, `20261223210000_usuario_email_confirmado` agrega una columna (las cuentas
      existentes quedan confirmadas) y `20261223220000_chat_bloqueo` crea una tabla.
- [ ] Desplegar back, panel y app juntos. Con una app anterior, cambiar la contraseña cierra la sesión
      y **no se puede terminar un registro**: no tiene la pantalla del código.

Después de desplegar, comprobar:

- [ ] Se puede entrar al panel y ver sus datos (prueba CORS).
- [ ] `POST /api/v1/auth/recuperar` responde solo `mensaje`, sin `codigo`, y el mail llega.
- [ ] Una cuenta de prueba suspendida queda afuera en el siguiente pedido.
- [ ] Registrar una cuenta nueva: llega el código y con él se entra.
- [ ] Un refugio de prueba suspendido deja de aparecer, con sus publicaciones y campañas.

## Entorno local después de actualizar

Quien baje estos cambios, en el back:

1. `npm install` y `npx prisma migrate dev`.
2. En el `.env`, agregar `DEVOLVER_CODIGO_RECUPERACION="true"` para seguir viendo los códigos
   (recuperar la cuenta, confirmar el registro, cambiar el correo) sin configurar el mail. Sin la
   variable llegan solo por mail.
3. `FRONTEND_WEB_URL` y `CORS_ORIGENES` no hacen falta: fuera de producción se acepta cualquier
   `localhost`. Para abrir el panel o Expo web desde otra dirección (ej. la IP de la PC), sumarla a
   `CORS_ORIGENES`.

En el front: `npm install` en `apps/mobile` y en `apps/web-admin`. Sin variables nuevas.

## Otros requisitos de producción

| Tema | Dónde está |
|---|---|
| Todas las variables, con su explicación | `.env.example` |
| Mercado Pago (`MP_*`) | `docs/api-mercadopago.md` |
| Archivos: el disco de Render se borra en cada deploy, faltan los buckets de R2 | `docs/DEUDA_TECNICA.md`, ítem 3 |
| R2 necesita **dos** buckets, uno público y uno privado | `docs/DEUDA_TECNICA.md`, ítem 3 |
| **Términos y política de privacidad**: faltan, y son necesarios antes de tener usuarios reales | `docs/DEUDA_TECNICA.md`, ítem 51 |
| Límite de intentos por conexión detrás de un proxy (`TRUST_PROXY`) | Más arriba y `.env.example` |
