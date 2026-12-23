# DEUDA_TECNICA.md — PetHood

Registro de lo que sabemos que está a medias, mal resuelto o postergado, **en los dos repos**
(`pethood-backend` y `pethood-frontend`). Vive acá, junto al resto de los documentos rectores,
porque la mayor parte de la deuda es transversal y no tiene un módulo dueño.

> Última revisión: **2026-10-22**

## Cómo se usa

- **Deuda transversal** (toca varios módulos, o ninguno en particular): va acá, con su ficha
  completa.
- **Deuda de un módulo**: va en el contrato de API de ese módulo, que es donde está el
  contexto, y acá queda **sólo un renglón con el link**. No se duplica el texto: si se
  duplica, una de las dos copias envejece.
- Cuando algo se arregla, se saca de acá y se anota en el contrato o en el commit. Este
  archivo lista lo que **sigue pendiente**, no el historial.

Las **ambigüedades del documento fuente** (cosas que nadie decidió todavía) no son deuda
técnica: viven en `REQUISITOS.md` sección 10.

---

## Resumen

Los números no se reciclan: un ítem cerrado deja su hueco, para que un link o un comentario
viejo que diga «ítem 7» siga apuntando a lo mismo.

| # | Deuda | Gravedad | Repo |
|---|---|---|---|
| ~~1~~ | ~~Los archivos subidos se sirven sin autenticación~~ | ✅ cerrada | — |
| ~~2~~ | ~~`r2.ts` no conoce los formatos de video~~ | ✅ cerrada | — |
| 3 | Disco efímero en Render: **falta aprovisionar el bucket de R2** | Media | infra |
| 4 | `REQUISITOS.md` §4 contradice el límite real del video de chat | Media | docs |
| 5 | `apps/mobile` no tiene linter, formateador ni runner de tests | Media | frontend |
| 6 | El CI del frontend no corre los tests que sí existen | Media | frontend |
| 7 | `limits.ts` está duplicado a mano entre los dos repos | Media | ambos |
| 8 | Falta `.gitattributes`: en Windows el checkout queda con CRLF | Media | ambos |
| 9 | Multer bufferiza en RAM archivos de hasta 30 MB | Baja | backend |
| 10 | El tipo de adjunto se deduce de la extensión de la URL | Baja | backend |
| 11 | La duración máxima del video la valida sólo el cliente | Baja | ambos |
| 12 | En el frontend, `fotos` nombra algo que puede ser un video | Baja | frontend |
| 13 | El socket de chat no conoce el perfil activo (switch refugio/adoptante) | Baja | ambos |
| 14 | Al activar R2, los archivos privados vuelven a quedar públicos | **Alta** | backend |
| 15 | Nada llama a la sincronización del estado de la publicación: la mascota no cambia de estado | Baja | backend |
| 16 | No se puede eliminar una publicación (sí editarla y pausarla/finalizarla) | Baja | ambos |
| 17 | Cualquier miembro del refugio puede editar el perfil del refugio | Media | ambos |
| 18 | Cualquier miembro del refugio puede editar y cambiar de estado sus publicaciones | Media | backend |
| 19 | Pausar o finalizar una publicación no toca sus solicitudes abiertas | Media | backend |
| 20 | Las vacunas cargadas antes de la spec 019 no tienen tipo y no dan medalla | Baja | backend |
| 21 | El catálogo de Provincia/Localidad vive sólo en el cliente, y la publicación sigue con ubicación en texto libre | Media | ambos |
| 22 | Los `limite` de otros listados responden en inglés si vienen fuera de rango | Baja | backend |
| 23 | Las tarjetas de Inicio no muestran datos de campañas, y el refugio arma sus contadores con cuatro pedidos | Baja | frontend |
| 24 | Módulo 11 usa GPS, contra el criterio original de "no GPS" (decisión de equipo) | Decisión de equipo | ambos |
| 25 | Reseña no avisa al recibir una reseña (el reporte ya existe, spec 008) | Baja | ambos |
| ~~26~~ | ~~Las vacunas son un enum: el admin no puede agregarlas desde el panel~~ | ✅ cerrada | — |
| 27 | Moderación: las notificaciones no se pueden leer, no hay correo y no se avisa al reportado | Baja | backend |
| ~~28~~ | ~~El dueño de un aviso de mascota perdida no puede retirarlo~~ | ✅ cerrada | — |
| 29 | Campaña: el modelo no tiene alias ni CBU, ni confirmación de donaciones, ni baja | Media | backend |
| 30 | El admin no puede ocultar un mensaje reportado (el autor sí puede eliminarlo) y ve una ventana fija de contexto | Baja | backend |
| 31 | El perfil público de un refugio cuenta publicaciones que su lista filtrada no muestra | Baja | backend |
| 32 | En Render/Railway el log de auditoría en `logs/` se pierde en cada deploy | Media | backend |
| 33 | `chat` tiene dos FK de origen y nada en base impide llenar las dos | Baja | backend |
| 34 | Sin tope de donaciones pendientes por adoptante | Baja | backend |
| 35 | La quota de campañas no es atómica | Baja | backend |
| 36 | «Hoy» depende de la zona horaria del proceso Node, que no está fijada | Media | backend |
| 37 | Sin webhook de Mercado Pago: una transferencia que llega después de «Terminar donación» tarda hasta 5 minutos en confirmarse | Baja | backend |
| 38 | Las donaciones desde otro banco o billetera no se confirman solas | Media | ambos |
| 39 | Notificaciones de Campañas/Perdidos/Reputación/Moderación completa/Historia Clínica/Soporte: pausado a propósito | Baja | backend |
| 40 | `usuarios.repository.ts` importa `config/prisma.ts`, un `PrismaClient` DISTINTO del de `shared/prisma.ts` que usa el resto de los módulos — dos pools de conexión en vez de uno | Media | backend |
| 41 | Documentos de identidad: archivos huérfanos al reemplazar y expuestos si se activa R2 | Media | backend |
| 42 | `LogAuditoria` es un archivo efímero y ahora respalda el rollback de documentos | Media | backend |
| 43 | El seguimiento de un tránsito ignora el período que declaró el adoptante (usa 180 días fijos) | Media | backend |
| 44 | El backend tiene dos configuraciones de ESLint y probablemente solo corre la más corta | Baja | backend |
| 45 | `apps/mobile/NUL` sin ignorar en el frontend: un nombre reservado de Windows | Baja | frontend |
| 46 | El índice de `docs/specs/README.md` no coincide con el estado real de las specs | Baja | docs |
| 47 | Los dashboards cuentan transiciones de estado, no el estado vigente de cada solicitud | Media | backend |

---

## 3. Disco efímero en Render — Media · **el código ya está, falta el bucket**

**Qué pasa.** En Render el disco del contenedor se recrea en cada deploy y en cada reinicio.
Todo lo que hay en `uploads/` desaparece y las filas de la base quedan apuntando a archivos
que ya no existen: una conversación con las fotos rotas y sin forma de recuperarlas. Además
impide correr más de una instancia — dos instancias son dos discos, y el que sube no es el
que sirve.

**Qué ya se hizo.** [`shared/storage.ts`](../src/shared/storage.ts) pasó a ser la única
puerta de persistencia de archivos y ramifica por `R2_ENABLED`: con R2 habilitado sube a
Cloudflare, si no escribe en disco. Los **cinco** módulos que la usan —mascotas,
publicaciones, historia clínica, seguimiento y chat— quedaron migrados **sin cambiar una
línea**, porque la decisión vive adentro de las cuatro funciones que ya llamaban.

`borrarImagen` decide por la **forma de la URL** y no por el flag, así que lo guardado antes
de la migración se sigue borrando del disco y lo nuevo del bucket. Las dos épocas conviven sin
migrar datos, y el frontend no cambió nada: `urlAbsoluta` ya dejaba pasar las URLs absolutas.

**Qué falta, y es lo único que falta.** Aprovisionar R2:

1. Crear un bucket y un API token S3 en `https://dash.cloudflare.com` → R2.
2. Completar `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` y
   `R2_PUBLIC_BASE_URL` en el entorno de Render.
3. Poner `R2_ENABLED=true`.

**Hasta que eso pase, la deuda sigue abierta**: con el flag en `false` todo va a disco y los
archivos se siguen perdiendo en cada deploy. El código está listo y es seguro de mergear
porque con R2 apagado el comportamiento es idéntico al de antes — pero mergearlo **no** cierra
el problema, sólo lo deja a un cambio de configuración de distancia.

> Ojo al activarlo: un bucket público expone los archivos a quien tenga el link. No es peor
> que hoy (`express.static` hace lo mismo), pero tampoco lo arregla — eso es el ítem 1, y
> conviene resolverlo antes o junto con la activación.

---

## 4. `REQUISITOS.md` §4 contradice el límite real del video — Media

**Qué pasa.** La tabla de validez de campos de [`REQUISITOS.md`](./REQUISITOS.md) §4 dice
`≤5MB` para todo archivo. Desde que el chat acepta video, **el límite real de un video es
30 MB**, y el código ya lo aplica.

**Por qué se cambió.** Un teléfono graba 1080p a unos 13 Mbps: en 5 MB entran **3 segundos**.
La duración útil acordada es 15 s, que a 1080p pesan ~25 MB. El razonamiento completo, con la
tabla de calidades, está en [`api-chat-sala.md`](./api-chat-sala.md), sección «Por qué 30 MB y
no 5».

**Ojo:** es una excepción **acotada al video de chat**. Imágenes y documentos siguen en 5 MB
en todos los módulos, incluidas las fotos del propio chat.

**Cómo se arregla.** Agregar la fila de video a la tabla §4 con su excepción. Es una decisión
de equipo sobre un documento rector, no un cambio de código — por eso no se hizo solo.

---

## 5. `apps/mobile` no tiene linter, formateador ni runner de tests — Media

**Qué pasa.** Las `devDependencies` de `apps/mobile` son `@types/*`, `babel-preset-expo`,
`tailwindcss` y `typescript`. **No hay ESLint, ni Prettier, ni Jest/Vitest.** ESLint 9 existe
sólo en `apps/web-admin`.

Lo que sí hay: TypeScript en modo `strict`, y el CI corre `tsc --noEmit`.

**Consecuencia.** El estilo del código mobile se sostiene por imitación del archivo de al
lado, y nada impide un `any` explícito ni una importación sin usar. Para una entrega académica
donde el backend sí tiene lint y formato, la asimetría se nota.

**Cómo se arregla.** Montar ESLint 9 + Prettier en `apps/mobile` con la configuración de Expo
(`eslint-config-expo`), y sumar los dos pasos al workflow. Es un PR de infraestructura, no de
producto: conviene hacerlo solo, porque el primer `--fix` va a tocar muchísimos archivos.

---

## 6. El CI del frontend no corre los tests que sí existen — Media

**Qué pasa.** `apps/mobile/lib/listaChats.test.ts` tiene 13 tests de la lógica de filtrado de
HU-5.3 y corre con el runner nativo de Node, sin dependencias:

```bash
cd apps/mobile && node --test --experimental-strip-types lib/listaChats.test.ts
```

Pero el `.github/workflows/ci.yml` del repo `pethood-frontend` sólo verifica conflictos, `tsc --noEmit`, `expo-doctor`, `expo export` y que Metro
levante. **Nadie los corre salvo a mano**, y un test que no corre no protege de nada.

**Cómo se arregla.** Un paso más en el job `check-mobile`, después del de TypeScript:

```yaml
- name: Tests unitarios
  working-directory: apps/mobile
  run: node --test lib/*.test.ts
```

(En el Node 22 del CI el flag `--experimental-strip-types` ya no hace falta: el borrado de
tipos viene activado desde 22.18.)

---

## 7. `limits.ts` está duplicado a mano entre los dos repos — Media

**Qué pasa.** `src/shared/validation/limits.ts` (backend) y
`apps/mobile/shared/validation/limits.ts` (frontend) son **espejos mantenidos a mano**. Son
repos separados: no hay import posible.

Ya está advertido en la cabecera de los dos archivos. Se anota acá porque el riesgo es real y
silencioso: si divergen, el input corta a una longitud y el servidor valida otra, y el usuario
se come un error que el formulario decía que no iba a pasar.

**Cómo se arregla.** La solución de fondo es publicar `packages/shared` como paquete, que es
justo lo que `AGENTS.md` del frontend dice que no hay que armar sin una duplicación real que
lo justifique — y esta lo es. Mientras tanto: si cambiás un número, cambialo en los dos en el
mismo PR.

---

## 8. Falta `.gitattributes` — Media

**Qué pasa.** Ningún repo tiene `.gitattributes`. Con `core.autocrlf=true`, que es el default
de Git para Windows, el working copy queda con **CRLF** mientras que los blobs del repo tienen
LF. Como `.prettierrc` fija `"endOfLine": "lf"`:

- `npx prettier --check` **falla localmente en Windows para todos los archivos**, aunque el
  repo esté perfecto.
- `npm run format` los reescribe con CRLF y ensucia el `git status` con archivos que nadie
  tocó.
- En el CI (Linux, checkout con LF) todo pasa, así que el problema es invisible desde ahí.

**No es que el repo esté mal formateado.** Se comprobó corriendo Prettier sobre el árbol
normalizado a LF — que es lo que el CI descarga — y pasan los 156 archivos. Es la herramienta
local la que pelea con el checkout, no el repo.

**Cómo se arregla.** Un `.gitattributes` en la raíz de cada repo:

```
* text=auto eol=lf
```

y después `git add --renormalize .` una vez.

---

## 9. Multer bufferiza en RAM archivos de hasta 30 MB — Baja

**Qué pasa.** Todos los uploads usan `multer.memoryStorage()`: el archivo entero vive en RAM
hasta que se persiste. Con el nuevo tope de video son 30 MB por request.

**Por qué es baja.** En el free tier de Render (512 MB, de los que Node ya usa ~150) entran
unas 10 subidas simultáneas antes de que moleste. Está muy por encima de la escala real del
proyecto.

**Cómo se arregla, si algún día hace falta.** Un `StorageEngine` de multer que ramifique por
mimetype: las imágenes siguen en memoria —las necesita `sharp` y pesan ≤5 MB— y el video va a
un archivo temporal y de ahí se strimea al storage. Son unas 30 líneas. **No escribirlas hasta
tener un problema medido.**

---

## 10. El tipo de adjunto se deduce de la extensión de la URL — Baja

`mensaje_imagenes` es un `String[]` de URLs sin columna de tipo, así que
[`shared/adjuntos.ts`](../src/shared/adjuntos.ts) deduce si es imagen o video mirando la
extensión. Es confiable —la extensión la pone `storage.ts` desde el mimetype que validó
multer, no el cliente— y evitó una migración.

**Deja de alcanzar** el día que un adjunto necesite guardar algo más: duración, miniatura,
tamaño, orden explícito. Ahí corresponde una tabla `MensajeAdjunto` propia, con su entrada en
`MODELO_DATOS.md`. El razonamiento completo está en el docstring de `adjuntos.ts`.

Ver también el ítem 2: mientras `r2.ts` no conozca las extensiones de video, esta deducción
devuelve mal el tipo.

---

## 11. La duración máxima del video la valida sólo el cliente — Baja

El tope de 15 segundos lo hace cumplir la app: al grabar con `videoMaxDuration`, y al elegir
de la galería revisando `asset.duration`. **El backend no lo verifica**, porque medir la
duración necesita `ffmpeg`, una dependencia nativa pesada que complicaría el deploy.

El límite duro que sí se verifica en el servidor es el de **peso** (30 MB), que acota la
duración de forma indirecta. Un cliente modificado podría mandar un video de 30 MB y 2 minutos
a 480p.

Está documentado en el contrato y en los comentarios de los dos `limits.ts`. Se anota acá
porque es la única regla del proyecto que **no** tiene al backend como fuente de verdad, y eso
contradice el principio de `CONSTITUTION.md` de no confiar en el cliente.

---

## 12. En el frontend, `fotos` nombra algo que puede ser un video — Baja

`useSalaChat.enviar(contenido, fotos)`, `MensajePendiente.fotos` y la prop `fotos` de
`BarraEscritura` siguen llamándose así aunque ahora pueden llevar un video. Los componentes y
el view-model sí se renombraron (`GrillaAdjuntosMensaje`, `VisorAdjuntos`, `ItemChat.adjuntos`).

Es cosmético y no confunde al compilador, pero confunde a quien lee. No se hizo en el mismo PR
porque `LIMITES.mensaje.fotos.maximo` **sí** es el tope de fotos y tiene que seguir
llamándose así, y distinguir caso por caso en 21 apariciones agregaba ruido a un diff que ya
era grande.

En el backend el campo multipart se llama `foto` **a propósito** y eso no es deuda: es el
nombre del contrato, y renombrarlo obligaría a versionar el endpoint.

---

## 13. El socket de chat no conoce el perfil activo — Baja

**Qué pasa.** El switch refugio/adoptante (spec 016) separa los chats por perfil en REST:
`GET /chats` y las rutas de sala filtran con la cabecera `X-Ambito`. El socket no: el
handshake no lleva el ámbito, así que `chat:unirse` deja entrar a una sala del otro perfil y
`chat:mensaje-nuevo` llega por todas las conversaciones del usuario.

**Qué la mitiga hoy.** En la app no se ve: el listado solo pinta chats que conoce (los del
perfil activo) y, ante uno desconocido, vuelve a pedir `GET /chats`, que ya viene filtrado. A
una sala del otro perfil no se llega porque el historial (`GET /chats/:id/mensajes`) responde
`403 AMBITO_NO_PERMITIDO`.

**Cómo se arregla.** Mandar el ámbito en el `auth` del handshake y reconectar el socket al
cambiar de vista; `autenticarSocket` lo resuelve con el mismo `resolverAmbito` y
`chat:unirse` aplica `exigirChatDelAmbito`.

**Cuidado: el arreglo no entra solo.** `adquirirSocket(token)`
(`apps/mobile/lib/socketChat.ts`) abre con `if (!socket)`, así que **reusa la conexión
abierta e ignora los parámetros nuevos**. Mandar el ámbito en el `auth` no alcanza: el
segundo llamado, el de después del switch, devuelve el socket viejo con el handshake viejo y
no vuelve a conectarse.

Hoy eso no rompe nada —el único cambio de credencial es `cerrarSesion`, que llama a
`cerrarSocket()` a propósito, y la app no tiene refresh de token— pero el ámbito **sí**
cambia sin pasar por ahí. Por eso no se anota como ítem aparte: es la primera línea del
arreglo de éste. El handshake tiene que rehacerse cuando cambia el ámbito, comparándolo
contra el del socket ya conectado.

---

## Deuda ya registrada en el contrato de su módulo

No se repite acá; el link va al detalle.

| Deuda | Dónde |
|---|---|
| Presencia en memoria: no escala a varias instancias y puede quedar stale al salir de la sala | [`api-chat-sala.md`](./api-chat-sala.md) § «Presencia: dos limitaciones conocidas» |
| `mensaje_leido` quedó obsoleto pero se sigue poblando; ninguna query lo consulta | [`api-chat-sala.md`](./api-chat-sala.md) |
| Desnormalizar el último mensaje en `Chat`: evaluado y descartado, revisitable con cientos de chats por usuario | [`api-chats.md`](./api-chats.md) |
| `chat_tipo` sigue sin definirse y no se escribe | [`api-chats.md`](./api-chats.md) |

---

## 14. Al activar R2, los archivos privados vuelven a quedar públicos — **Alta**

**Qué pasa.** La firma del ítem 1 protege lo que sirve **este** servidor. Los archivos de R2
los sirve Cloudflare directo desde un bucket público, sin pasar por acá, así que
`firmarUrlArchivo` los deja pasar sin tocar — y un adjunto de chat en R2 vuelve a ser un link
permanente que abre cualquiera.

**Hoy no afecta a nadie:** `R2_ENABLED=false` y no hay bucket (ítem 3). Pero es una trampa con
gatillo — el día que alguien active R2 para resolver el ítem 3, reabre el ítem 1 sin enterarse.

**Cómo se arregla.** Firmar también del lado de R2, con `getSignedUrl` de
`@aws-sdk/s3-request-presigner` (dependencia nueva, el proyecto sólo tiene `client-s3`), y que
`firmarUrlArchivo` ramifique por destino igual que hace `storage.ts`. Conviene mantener la
misma ventana de 6 h para no perder el cacheo.

**Orden sugerido: este ítem ANTES que activar R2**, no después.

---

## 15. Nada llama a la sincronización del estado de la publicación — Baja

**Qué pasa.** La publicación tiene estado propio (`Estado_Publicacion` + `Publicacion_Estado`,
ver `MODELO_DATOS.md`), y sus transiciones son automáticas: siguen al estado de la mascota
(`Disponible` → Activa, `En_Transito`/`En_Tratamiento` → Pausada, `Adoptado`/`Fallecido` →
Finalizada). Esa regla corre al **crear** la publicación, pero después nada la vuelve a
aplicar: hoy ninguna pantalla ni endpoint cambia el estado de una mascota después del alta
(HU-6.2 lo deja afuera a propósito, y aprobar una solicitud tampoco lo toca).

`sincronizarConEstadoMascota` (en `publicaciones.service.ts`) ya está escrita y testeada, pero
no tiene quién la llame.

**Cómo se arregla.** Quien implemente el cambio de estado de una mascota (una HU nueva, o
marcarla `Adoptado` al cerrar una adopción) llama a `sincronizarConEstadoMascota` después de
persistir el estado nuevo. La convivencia con las transiciones manuales ya está resuelta
(spec 018): la sincronización solo pausa o finaliza, nunca reactiva, y no toca una
finalizada.

---

## 16. No se puede eliminar una publicación — Baja

**Qué pasa.** Editar, pausar, reactivar y finalizar ya existen (spec 018). Lo que falta de lo
decidido es **eliminar** (baja lógica de la publicación): hoy la única forma de dar de baja
un aviso es eliminar la mascota (HU-6.3), que da de baja sus publicaciones en la misma
transacción. Finalizar cubre casi todo el caso de uso (saca el aviso del feed para siempre),
pero la publicación sigue en «Mis publicaciones».

**Cómo se arregla.** Definir con el equipo si hace falta además de finalizar y, si sí,
`DELETE /publicaciones/:id` con el mismo criterio de permiso (`puedeEditarPublicacion`) y el
mismo bloqueo por solicitudes abiertas que la baja de mascota.

---

## 17. Cualquier miembro del refugio puede editar el perfil del refugio — Media

**Qué pasa.** `PATCH /refugio/perfil` (spec 017) deja editar nombre, dirección, contacto,
descripción y foto del refugio a **cualquier** usuario con `refugio_id`. La idea del equipo
es que solo lo haga quien tenga un rol específico dentro del refugio (por ejemplo, un
responsable), pero ese rol todavía no existe: hoy la pertenencia es solo `usuario.refugio_id`
y el rol global `MIEMBRO_REFUGIO`.

**Qué ya está preparado.** La decisión vive en un único lugar, `puedeEditarPerfil` en
[`perfil-refugio.service.ts`](../src/modules/perfil-refugio/perfil-refugio.service.ts), que
hoy devuelve `true`. `GET /refugio/perfil` informa el resultado en `puedeEditar` y la app
(`app/perfil/refugio.tsx`) ya lo usa para mostrar o no los lápices, la cámara y los botones;
`PATCH` responde `403 SIN_PERMISO_REFUGIO` si da `false`.

**Cómo se arregla.** Definir con el equipo cómo se modela el rol dentro del refugio (es un
cambio de modelo: columna en `Usuario` o tabla de membresía, con su migración y
`MODELO_DATOS.md`), y reemplazar el cuerpo de `puedeEditarPerfil` para que lo consulte. Del
lado del front no hay nada que tocar.

---

## 18. Cualquier miembro del refugio puede editar y cambiar de estado sus publicaciones — Media

**Qué pasa.** Es el mismo hueco que el ítem 17, aplicado a las publicaciones (spec 018): desde
la vista de refugio, **cualquier** miembro edita, pausa, reactiva y finaliza cualquier
publicación del refugio. La idea es que haya miembros que no puedan hacerlo, pero los roles
dentro del refugio todavía no existen.

**Qué ya está preparado.** La decisión vive en un único lugar, `puedeEditarPublicacion` en
[`publicaciones.service.ts`](../src/modules/publicaciones/publicaciones.service.ts). La ficha
devuelve el resultado en `puedeEditar` y la app ya muestra u oculta las acciones con eso;
`PUT` y `PATCH /estado` responden 403 si da `false`.

**Cómo se arregla.** Junto con el ítem 17: una vez modelado el rol dentro del refugio, que
`puedeEditarPublicacion` lo consulte en la rama `REFUGIO`. Del lado del front no hay nada que
tocar.

---

## 19. Pausar o finalizar una publicación no toca sus solicitudes abiertas — Media

**Qué pasa.** Pausar o finalizar a mano (spec 018) saca el aviso del feed y bloquea
solicitudes **nuevas** (`409 PUBLICACION_NO_ACTIVA`), pero las que ya estaban `Pendiente` o
`En_Revision` siguen abiertas: el refugio las puede seguir resolviendo y el solicitante las
sigue viendo como en curso. Si finaliza, nada le avisa al solicitante.

**Cómo se arregla.** Definir con el equipo qué pasa con ellas (¿se cancelan al finalizar?
¿se bloquea finalizar con solicitudes abiertas, como la baja de mascota?) y aplicarlo en
`cambiarEstadoPublicacion`.

**Plan (2026-10-22).** Finalizar o retirar una publicación pasa a cerrar sus solicitudes
abiertas con el estado `Cerrada` y una causa (`docs/ideas/adoption-process-improvements.md`,
F1). **Pausar sigue sin tocarlas**: es reversible, así que solo se avisa. Cuando se implemente
el cierre, esta ficha queda reducida a la pausa.

---

## 20. Las vacunas cargadas antes de la spec 019 no tienen tipo y no dan medalla — Baja

**Qué pasa.** Antes de la spec 019 una vacuna era un registro de historia clínica con el
tilde `vacunacion` y un título libre. Esos registros quedaron con `vacunacion = true` y
`tipoVacuna` nulo: siguen en la historia clínica con la etiqueta genérica «Vacuna», pero no
aparecen como medalla en la ficha de la mascota ni en la publicación. Además, la migración
`20260927120000_vacunas_historia_clinica` descartó el texto de `publicacion_vacunas`, que no
se puede traducir a un tipo con fecha.

**Cómo se arregla.** Si hace falta recuperarlas, volver a cargarlas desde la app (historia
clínica → «Vacuna») o escribir una migración de datos que asigne el tipo por título y
especie (ej. «antirrábica» → `ANTIRRABICA`). En una base de desarrollo alcanza con volver a
correr el seed sobre una base vacía.

---

## 21. El catálogo de Provincia/Localidad vive sólo en el cliente, y la publicación sigue con ubicación en texto libre — Media

> Antes: «La ubicación es texto libre: no hay catálogo de Provincia/Localidad». Se achicó el
> 2026-09-30.

**Qué pasa.** `REQUISITOS.md` y `MODELO_DATOS.md` piden filtrar por ubicación administrativa
(Provincia/Localidad). Desde el Módulo 11 el perfil del usuario y el del refugio la cargan con
selectores de provincia y localidad que salen de un catálogo de georef **embebido en el
cliente** (`apps/mobile/constants/Provincias.ts`), y se guardan como texto. El aviso de animal
perdido (spec 020) pasó al mismo criterio el 2026-09-30 (`animal_perdido_provincia` /
`_localidad`, más una referencia libre), con el filtro del portal armado sólo con los lugares
que tienen avisos. Lo que queda:

- **El backend no conoce el catálogo:** no valida que la provincia y la localidad existan, así
  que otro cliente (o un pedido a mano) puede guardar cualquier texto.
- **La publicación sigue con `publicacion_ubicacion` en texto libre.**
- Los avisos cargados con el primer corte de HU-13.1 quedaron con su texto libre en
  `localidad` y sin provincia (ver el contrato de mascotas perdidas).

**Por qué quedó así.** Decisión de equipo: el catálogo se definió en el cliente para no
depender de la API de georef en cada carga, y se va aplicando en cada lugar que lo necesita.

**Cómo se arregla.** Llevar el catálogo al backend (tablas `Provincia` y `Localidad`
sembradas desde georef, o al menos el mismo archivo compartido) para validar en los DTO, y
pasar la publicación a provincia y localidad como el perfil y el aviso.

---

## 22. Los `limite` de otros listados responden en inglés si vienen fuera de rango — Baja

**Qué pasa.** Los listados paginados de solicitudes, historial del chat y administración de
usuarios validan `limite` con `z.coerce.number().max(...)`: un valor fuera de rango responde
con el mensaje de Zod en inglés ("Number must be less than or equal to 50"). Es un parámetro
que arma el cliente, no el usuario, así que en la práctica no se ve.

**Cómo se arregla.** Usar `limitePaginaSchema` de `shared/validation/schemas.ts` (creado en la
spec 020), que ya da el error en español. `idSchema` tenía el mismo problema cuando faltaba un
id y quedó corregido para todos los módulos en esa misma spec.

---

## 23. Las tarjetas de Inicio no muestran datos de campañas, y el refugio arma sus contadores con cuatro pedidos — Baja

> Numerado 21 en `origin/dev`, que chocó con el 21 y el 22 de otra rama en el merge de la
> spec 020: se renumeró a 23 al resolver el conflicto (los números no se reciclan). Hasta la
> spec 026 se llamaba «Inicio muestra Campañas y Mascotas perdidas como «Muy pronto»».

**Qué pasa.** Campañas (spec 026) y Mascotas perdidas (spec 020) ya tienen módulo y sus
tarjetas de Inicio llevan a sus pantallas (`CampaniasInicio.tsx`, `PerdidasInicio.tsx`), pero
el rediseño de Inicio las dibujaba con datos reales (montos, donantes, reportes cerca) y hoy
muestran un texto fijo. Además, el panel de solicitudes del refugio saca sus contadores
(pendientes, en revisión, aprobadas del mes, llegadas hoy) del `total` de cuatro
`GET /solicitudes/recibidas` con distinto filtro, porque no hay un endpoint de resumen.

**Cómo se arregla.** Pedir la primera campaña del portal (o las del refugio) desde
`useDatosInicio` y pintarla en la tarjeta (el diseño de referencia está en el proyecto
«Pethood - Ideas de inicio» de Claude Design). El «Ver mapa» del prototipo no se implementa:
el proyecto excluye el mapa interactivo. Si los cuatro pedidos del refugio se notan lentos,
sumar un `GET /solicitudes/recibidas/resumen` que devuelva los contadores en una sola
consulta.

---

## 24. Módulo 11 usa GPS, contra el criterio original de "no GPS" — Decisión de equipo

**Qué pasa.** El anteproyecto excluía el GPS y proponía filtrar solo por ubicación
administrativa (Provincia/Localidad). El Módulo 11 (HU-11.3, "filtrar por cercanía") se
implementó **con geolocalización nativa** (`expo-location`), agregando
`publicacion_ubicacion_latitud`/`_longitud` a `Publicacion` y un filtro por distancia
(Haversine) en el backend. Cuando el permiso de GPS se deniega, la app cae a la localidad
parametrizada en el perfil (antes `usuario_ubicacion`; hoy la dirección estructurada del
perfil), que era el mecanismo previsto.

**Por qué.** Decisión explícita del equipo (2026-09-27) al priorizar la HU-11.3 sobre la nota
de alcance del anteproyecto. Sigue **sin haber mapa interactivo** ni SDK de mapas: solo se
capturan coordenadas para calcular distancia.

**Qué falta.** Reflejarlo en la documentación fuente y decidir si las publicaciones creadas
sin permiso de GPS (coordenadas nulas) deben geocodificarse a partir de `publicacion_ubicacion`
—hoy no hay geocodificación— o quedar solo en el filtro por localidad. También actualizar el
diagrama de clases con los dos campos nuevos.

**Actualización (2026-09-28):** el filtro por cercanía ahora toma las coordenadas de dos
fuentes: la capturada al publicar y la extraída del enlace de Google Maps del refugio
(`refugio_mapa_url`). Los links **cortos** (`maps.app.goo.gl`) se resuelven siguiendo la
redirección (`resolverCoordenadasDeMapsUrl`, con caché por URL y tope de 4 s) y se parsean de
la URL final (`@lat,lng`, `!3d..!4d..` o `?q=lat,lng`). El filtro por `localidad` de texto
libre se eliminó.

**Riesgo pendiente.** La resolución del link corto depende de la red y de que Google devuelva
la URL final con coordenadas (algunos links pasan por una pantalla de consentimiento que no
las incluye). Si falla, el refugio no entra en el filtro por distancia pero el feed sigue
funcionando. Para eliminarlo del camino crítico conviene resolver y **persistir** las
coordenadas al guardar el `mapa_url` (no hay UI para cargarlo todavía), o moverlo a un job.

**Actualización (2026-09-29): geocodificación de direcciones.** Se agregó `node-geocoder`
(`src/shared/geocoding.ts`) para que el perfil del usuario y el del refugio carguen una
dirección estructurada (`provincia` + `localidad` + `calle_altura`) y se persistan
`latitud`/`longitud` + `mapa_url` (`https://www.google.com/maps?q=<lat>,<lng>`). Sigue **sin
haber mapa interactivo ni SDK de mapas**. La geocodificación corre al guardar el perfil, en el
camino crítico: si el proveedor no ubica la dirección completa, el endpoint responde
`422 DIRECCION_NO_GEOCODIFICADA`. Proveedor configurable por `GEOCODER_PROVIDER`
(`openstreetmap`, gratis y por defecto, o `google` con `GEOCODER_API_KEY`). El vínculo se puede
**verificar**: el cliente pide un preview (`POST /usuarios/me/ubicacion/preview` y
`/refugio/perfil/ubicacion/preview`) para mostrar el link antes de guardar, y el usuario lo
confirma (queda `usuario_ubicacion_verificada`/`refugio_ubicacion_verificada`) o lo corrige a
mano (`PATCH .../ubicacion`). Se eliminaron `usuario_ubicacion` (barrio/ciudad) y
`refugio_direccion`: el texto de la dirección es la concatenación «calle_altura, localidad -
provincia» (`src/shared/ubicacion.ts`). **Deuda que queda:** no hay caché persistente ni
reintentos para la geocodificación, y las publicaciones creadas sin GPS siguen sin
geocodificarse (el feed usa la dirección del perfil).

---

## 25. Reseña no avisa al recibir una reseña — Baja

**Qué pasa.** El Módulo 10 (spec 022) cubre alta, historial y baja lógica por el admin, y desde
la spec 008 una reseña se puede reportar (`tipo: RESENA`). Lo que sigue sin existir es el aviso
al recibir una reseña (Módulo 4).

**Cómo se arregla.** Cuando se haga el Módulo 4, enganchar el evento de alta de reseña al motor
de notificaciones. Mismo trabajo que la #27.

## 26. Las vacunas son un enum: el admin no puede agregarlas desde el panel — ✅ **CERRADA**

> Cerrada el 2026-10-22 por la spec 029: las vacunas son el catálogo `Vacuna` + `VacunaEspecie`,
> con ABM desde el panel. `historia_clinica.vacuna_id` reemplazó al enum y `tipo` en la API sigue
> siendo el código estable. Los colores de las medallas siguen en mobile (`vacuna_color` quedó
> reservado). Lo que sigue abajo es el registro de cómo estaba.

**Qué pasa.** `TipoVacuna` es un enum de `schema.prisma` y el plan de vacunación vive en
`src/shared/vacunas.ts` (spec 019). Es a propósito: el código ramifica por el valor (qué
especie la admite, color de la medalla en la app). Por eso `GET /admin/catalogos/vacunas` es
solo lectura y `POST`/`PUT`/baja responden `403 OPERACION_NO_PERMITIDA`. Es la única excepción
del ABM de catálogos (`docs/api-admin-catalogos.md`).

**Cuándo migrar a tabla.** Si aparecen otras especies (conejos, aves), vacunas por región, o
alguien que no sea del equipo tiene que gestionarlas. Mientras el plan de perros y gatos siga
igual, agregar una vacuna es una migración y un commit.

**Cómo se arregla.** Tabla `Vacuna` con nombre y descripción, más `VacunaEspecie` (N:M, porque
`ANTIRRABICA` sirve a perros y gatos). Migrar `historia_clinica.tipoVacuna` a `vacunaId`
conservando un código estable, para no romper `tipo` en los endpoints ni las medallas de
mobile (definir color por defecto o campo `color`). Toca historia clínica, alta de mascota,
publicaciones, catálogos y la app: hacerlo como cambio aparte.

## 27. Moderación: las notificaciones no se pueden leer, no hay correo y no se avisa al reportado — Baja

**Qué pasa.** Resolver un reporte (spec 008) crea una fila en `Notificacion` para el
reportante, igual que la baja de publicaciones y mascotas del admin avisa al dueño. Pero no
existe ningún endpoint que lea esa tabla, así que el aviso queda guardado y nadie lo ve. Tampoco
hay envío de correo (no hay mailer en el proyecto), y suspender un usuario o refugio no avisa al
afectado: se entera al intentar loguearse (`USUARIO_SUSPENDIDO`).

Tampoco existe un endpoint para que el reportante vea el estado y la respuesta de sus reportes
(no hay HU que lo pida): hoy solo le queda la `Notificacion`, que no se puede leer.

**Qué falta decidir.** Si la suspensión notifica al afectado, con o sin motivo, y si hace falta
correo además del aviso en la app. El relevamiento de todos los puntos donde iría un
correo está en [`MAIL.md`](MAIL.md).

**Parcialmente resuelto por la spec 004 (Módulo 4, 2026-09-29).** Ya existe la bandeja completa
(`GET /notificaciones`, marcar leída/todas, eliminar) y `suspenderUsuario`/`suspenderRefugio`
de `admin-usuarios` ya llaman a `notificaciones.notificar(...)` con mail + push. Lo que sigue
sin resolver es específico de Moderación (Fase 2, pausada — ver #34): el reportante no tiene
cómo ver el estado/respuesta de SU reporte, y "resolver un reporte" todavía no dispara ningún
aviso (ni al reportante ni al reportado) porque el módulo de Moderación en sí no está hecho.

**Cómo se termina de arreglar.** Cuando se implemente Moderación: enganchar la resolución de un
reporte a `notificaciones.notificar(...)` (ya no hace falta tocar nada de bajo nivel, el
servicio central ya existe) y, si se decide que el reportante necesita ver el detalle, un
endpoint de "mis reportes". Mismo trabajo que la parte pendiente de la #25.

## 28. El dueño de un aviso de mascota perdida no puede retirarlo — ✅ **CERRADA**

> Cerrada el 2026-10-04 por la spec 025 (HU-13.3): quien publicó el aviso lo edita y lo elimina
> desde Mis publicaciones (`PUT` y `DELETE /animales-perdidos/:id`), y lo marca como resuelto
> desde HU-13.2. Lo que sigue abajo es el registro de cómo estaba.

**Qué pasa.** `animales-perdidos` (spec 020) tiene alta y listado. La baja por el **admin** existe
desde la spec 008 (`PATCH /admin/animales-perdidos/:id/baja`), pero quien publicó el aviso no
puede retirarlo ni marcarlo como resuelto (HU-13.3, estados del aviso).

**Cómo se arregla.** Baja lógica y cambio de estado por el dueño, con el patrón de
`publicaciones` (editar y finalizar).

## 29. Campaña: el modelo no tiene alias ni CBU, ni confirmación de donaciones, ni baja — Media

**Qué pasa.** Moderación (spec 008) ya puede reportar una campaña y mostrársela al admin, pero
`Campania` es solo el esqueleto del modelo y el Módulo 12 no existe. Faltan tres cosas, todas de
ese módulo:

- **Alias y CBU** (HU-12.2). No hay columnas en `Campania`, así que `objeto.vista` del reporte
  no los trae, justo lo que más se denuncia en una campaña falsa (la cuenta donde cae la plata).
- **Confirmación manual de donaciones** (HU-12.3, regla transversal 11). `Donacion` no tiene
  estado ni fecha de confirmación, así que `montoActual` de la vista suma todas las donaciones
  activas. El comentario `ponytail:` de `reportes.service.ts` marca el lugar a cambiar.
- **Baja de campaña** (HU-12.5). No hay endpoint: un reporte de campaña se resuelve, pero el
  admin solo puede suspender al refugio. Falta un `PATCH /admin/campanias/:id/baja` como el de
  publicaciones y avisos.

**Cómo se arregla.** Con la spec del Módulo 12: columnas de alias y CBU en `Campania` (con
sus validaciones en `shared/validation/`), estado de confirmación en `Donacion`, y la baja admin
con notificación al refugio. Después, sumar `alias` y `cbu` a la `vista` de `CAMPANIA` y que
`montoActual` cuente solo las confirmadas. Toca `docs/MODELO_DATOS.md`.

## 30. El admin no puede ocultar un mensaje reportado y ve una ventana fija de contexto — Baja

**Qué pasa.** Desde el 2026-10-12 `Mensaje` tiene baja lógica, pero sólo la usa **su autor** al
eliminarlo (ver `api-chat-sala.md`, «Responder y eliminar»). El admin todavía no: un reporte de
mensaje se resuelve y el mensaje sigue visible para quien lo recibió, así que la única acción
posible es suspender al autor (`PATCH /admin/usuarios/:id/suspender`). Además el admin ve los 10
mensajes anteriores y los 10 posteriores (`VENTANA_CONTEXTO_MENSAJES`), sin forma de pedir más.

**Cómo se arregla.** La mitad difícil ya está: el modelo tiene `mensaje_fecha_baja`, el chat
muestra un mensaje dado de baja como "Se eliminó este mensaje" sin su contenido, y existe el
evento `chat:mensaje-eliminado` para que la sala se actualice en vivo. Falta una acción de admin
que dé de baja el mensaje reportado (con `mensaje_usuario_baja` = el admin, y probablemente otro
texto en la sala, "Un moderador eliminó este mensaje"). Para el contexto, un parámetro de
ampliación en `GET /admin/reportes/:id` si en la práctica falta información.

## 31. El perfil público de un refugio cuenta publicaciones que su lista filtrada no muestra — Baja

**Qué pasa.** `GET /refugios/:id` informa `resumen.publicacionesActivas` con todas las
publicaciones activas, pero la lista de ese refugio sale del feed (`GET /publicaciones?refugioId=`),
que excluye las mascotas que el usuario ya guardó en favoritos. Quien guardó una mascota del
refugio la ve contada y no la ve en la lista (spec 023, §9).

**Cómo se arregla.** Un endpoint propio de publicaciones por publicador que no excluya favoritos
(la opción 2 del pedido en `docs/ideas/USER.md`), o contar en el resumen con el mismo criterio
que el feed. Lo mismo vale para `GET /publicaciones?usuarioId=`.

---

## 32. En Render/Railway el log de auditoría en `logs/` se pierde en cada deploy — Media

**Qué pasa.** `CONSTITUTION.md` §4 pide el log de auditoría en un archivo append-only en
`logs/`, pero en Render y Railway el disco del contenedor se recrea en cada deploy y reinicio:
el archivo arranca vacío cada vez. Paliativo actual: con `NODE_ENV=production`,
`registrarAuditoria` repite cada línea por stdout con el prefijo `[auditoria]`, así queda en el
panel de logs de la plataforma. Pero esa retención es limitada y depende del plan.

**Cómo se arregla.** Montar un volumen persistente en `logs/` (Railway lo permite; en Render es
un disk pago), o mandar stdout a un servicio de logs con retención. Pasarlo a una tabla
contradice la constitución: sería una decisión de equipo.

---

## 33. `chat` tiene dos FK de origen y nada en base impide llenar las dos — Baja

**Qué pasa.** Desde HU-13.2 (spec 024), `chat` tiene `solicitud_id` y `animal_perdido_id`: las
dos guardan qué hecho **abrió** la conversación, y sólo se escribe una, la del hecho que creó la
fila. Esa invariante la sostienen las dos funciones que crean salas
—`asegurarChatDeSolicitud` y `asegurarChatDeReclamo`— y **nada más**. Un INSERT a mano, un seed
descuidado o una tercera forma de abrir salas pueden dejar una fila con las dos.

**Qué rompería.** Poco, y menos que antes: la cabecera ya no las lee para decidir nada —el
contexto sale de las **tarjetas** de `mensaje`, no de estas columnas—, así que una fila con las dos
no cambia ninguna pantalla. Queda como un dato inconsistente sobre el origen de la sala.

**Cómo se arregla.** Un `CHECK` en la tabla, en SQL a mano porque Prisma no expresa constraints
de tabla:

```sql
ALTER TABLE "chat" ADD CONSTRAINT "chat_origen_excluyente"
  CHECK ("solicitud_id" IS NULL OR "animal_perdido_id" IS NULL);
```

No se hizo en el PR de la HU para no mezclar un cambio de integridad con la funcionalidad, y
porque conviene decidir antes si el origen de una sala no debería ser **una** columna polimórfica
(`origen_tipo` + `origen_id`, como ya hace `reporte_problema`) en lugar de una FK por tipo. Con
una tercera clase de sala, el patrón actual suma una columna más.

---

## 34. Sin tope de donaciones pendientes por adoptante — Baja

**Qué pasa.** Un adoptante puede declarar donaciones sin límite (spec 026, HU-12.3): cada
«Terminar donación» crea una donación Pendiente que el refugio tiene que revisar a mano.
Alguien malintencionado podría llenar la bandeja de un refugio con donaciones falsas.

**Cómo se arregla.** Si molesta en la práctica, un tope de pendientes por adoptante y por
campaña, con el mismo criterio que el de solicitudes (regla transversal 7). Ningún requisito
lo pide todavía.

## 35. La quota de campañas no es atómica — Baja

**Qué pasa.** El alta de campaña cuenta las Inactiva + Activa + Pausada del refugio y después crea
(spec 026 §6.3). Dos altas simultáneas del mismo refugio pueden pasar las dos el conteo y
dejar 6 campañas vigentes. Es el mismo criterio que el resto de las quotas del proyecto.

**Cómo se arregla.** Contar y crear dentro de una transacción serializable, o con un lock
por refugio, si alguna vez se ve en la práctica.

## 36. «Hoy» depende de la zona horaria del proceso Node, que no está fijada — Media

**Qué pasa.** `parsearFecha`, `inicioDelDia`, `finDelDia`, `esPasada` y `esFutura`
(`src/shared/validation/dates.ts`) trabajan en la hora LOCAL del proceso, y ni `.env.example`
ni `server.ts` ni los jobs fijan `TZ`. Con el servidor en UTC (lo típico en un contenedor o en
Render): a las 22 hs de Argentina una campaña que «empieza hoy» se rechaza por fecha pasada, y
el cron de campañas (spec 026) finaliza unas 3 horas antes las que terminan «hoy». Es un
patrón de todo el proyecto (fecha de nacimiento, visitas médicas); campañas es el primer
módulo donde el cron lo vuelve visible.

**Cómo se arregla.** Fijar `TZ=America/Argentina/Buenos_Aires` en el entorno del servidor y
del cron (y sumarlo a `.env.example` y a la guía de despliegue), o poner
`process.env.TZ` al principio de `server.ts` y de cada entrypoint de `src/jobs/`.

## 37. Sin webhook de Mercado Pago: la confirmación tardía espera al cron — Baja

**Qué pasa.** La spec 027 confirma las donaciones consultando `/v1/payments/search`: en el
momento de «Terminar donación» y después cada 5 minutos con el cron
`conciliar-donaciones-mp`. Si la transferencia se acredita después de que el adoptante tocó
el botón (una transferencia bancaria demorada), la donación se ve Pendiente hasta la próxima
corrida.

**Cómo se arregla.** Suscribir la aplicación al webhook de pagos de Mercado Pago (evento
`payment`, validando la firma `x-signature`) y conciliar el grupo de ese pago al recibirlo. El
cron queda como respaldo. Necesita una URL pública estable.

## 38. Las donaciones desde otro banco o billetera no se confirman solas — Media

**Qué pasa.** En una transferencia desde otro banco o billetera a la cuenta de Mercado Pago del
refugio (Naranja X, por ejemplo), la API de Mercado Pago informa como pagador al dueño de la
cuenta que recibe, no al que transfirió (spec 027 §9, decisión 8). Sin el DNI del que
transfirió no hay match, así que esas donaciones (`origen = OTRO_BANCO`) las confirma el
refugio a mano.

**Cómo se arregla.** Montos con centavos únicos: al elegir «Otro banco», la app le indica al
donante un monto exacto con centavos que ninguna otra donación pendiente de ese refugio esté
usando (por ejemplo, $2.000,37), y un ingreso por ese monto exacto confirma la donación sin
necesitar el DNI. Cambia el flujo de «Donar» (el monto se reserva antes de transferir).

## 39. Notificaciones de Campañas, Mascotas Perdidas, Reputación, Moderación, Historia Clínica y Soporte — pausado a propósito

**Qué pasa.** La spec 004 (Notificaciones) implementa el servicio central `notificar(...)`,
la bandeja y los escenarios de "Fase 1" del documento fuente del módulo (Cuenta, Solicitudes,
Chat, Seguimiento, Refugios/Administración). Los escenarios de "Fase 2" y "Fase 3" —
Campañas, Mascotas Perdidas/Encontradas, Reputación, Moderación (salvo "cuenta suspendida",
que sí está), Historia Clínica y Soporte— quedaron sin implementar, no por olvido: dependen de
módulos que hoy no existen (Campañas, Reputación como endpoints propios) o que el equipo
prefirió no tocar todavía (Mascotas Perdidas ya tiene módulo, pero sus notificaciones quedaron
para cuando el resto de la app esté más completo). Decisión del usuario, 2026-09-29.

**Cómo se retoma.** El servicio central ya existe (`modules/notificaciones/notificaciones.service.ts`,
función `notificar(...)`): agregar estos escenarios es, en cada módulo nuevo, la misma llamada
de 3-6 líneas que ya se usa en `solicitudes`/`seguimiento`/`chats` — no hace falta rediseñar
nada, solo enganchar el módulo dueño cuando exista.

## 40. `usuarios.repository.ts` usa un `PrismaClient` distinto al del resto del proyecto — Media

**Qué pasa.** `src/modules/usuarios/usuarios.repository.ts` importa `prisma` desde
`config/prisma.ts`, un `PrismaClient` propio, en vez de la instancia única de
`shared/prisma.ts` que importan todos los demás `repository.ts`. Son dos pools de conexión
distintos a la misma base — no rompe nada hoy (Postgres soporta varias conexiones sin
problema), pero es la clase de divergencia silenciosa que un día explica un comportamiento
raro (una transacción que no ve lo que la otra acaba de escribir, el límite de conexiones del
plan gratis de Neon agotándose el doble de rápido).

**Cómo se arregla.** Cambiar el import de `usuarios.repository.ts` a `shared/prisma.ts` y
borrar `config/prisma.ts` si ningún otro archivo lo usa.

## 41. Documentos de identidad: archivos huérfanos al reemplazar y expuestos si se activa R2 — Media

**Qué pasa.** Spec 002.1 guarda DNI y selfie en `documentos-identidad/` (namespace privado, URL
firmada). Dos huecos conocidos: (1) al reemplazar un documento el archivo viejo queda huérfano
en storage, no se borra; (2) vale lo del ítem 14: con R2 activado las URLs absolutas no se firman,
y el DNI de la gente quedaría accesible con solo tener el link.

**Cómo se arregla.** Borrar el archivo anterior con `borrarImagen` al reemplazar (o cron de
limpieza), y resolver el ítem 14 **antes** de activar R2 en producción: esto sube la urgencia, ya
no son fotos de mascotas. Con R2 hay que servir `documentos-identidad/` desde un bucket
**privado** y firmar con `getSignedUrl` al leer; `R2_PUBLIC_BASE_URL` es público y permanente.

## 42. `LogAuditoria` es un archivo efímero y ahora respalda el rollback de documentos — Media

**Qué pasa.** La spec 002.1 deja en `LogAuditoria` las rutas del DNI/selfie de cada subida,
revocación y acceso de un admin, para poder revisar un documento viejo (los archivos no se borran
del storage). Pero `logs/auditoria.log` vive en el disco del contenedor, que en Render se pierde en
cada deploy; en producción solo sobrevive el stdout, en el panel de logs de la plataforma, con la
retención del plan. Sin esas rutas, el archivo viejo queda en el bucket sin forma de saber de
quién era.

**Cómo se arregla.** Pasar `LogAuditoria` a una tabla append-only (o retener el stdout fuera de la
plataforma) antes de depender de esto en producción. Alternativa chica: no pisar la columna al
reemplazar/revocar, sino guardar el historial de documentos en una tabla propia (`usuario_id`,
`tipo`, `url`, `fecha_baja`), que además cumple la regla de bajas lógicas del proyecto.

## 43. El seguimiento de un tránsito ignora el período que declaró el adoptante — Media

**Qué pasa.** Desde HU-7.1 `Solicitud` guarda `fechaInicioTransito` y `fechaFinTransito`, y los
avisos de «tránsito por comenzar» y «por vencer» (`solicitudes.service.ts`) ya los usan. Pero
`seguimiento.secuencia.ts` sigue con `DIAS_TRANSITO_POR_DEFECTO = 180` y ningún llamador le pasa
otra duración: un tránsito de 30 días sigue generando pedidos de seguimiento hasta el día 180, y
el «fin del tránsito» que dispara la baja de los pedidos se calcula con esos 180 días. La spec
011 (§9, nota del 2026-09-02) todavía dice que el modelo no tiene fecha de fin: quedó vieja.

**Cómo se arregla.** Calcular la duración con las fechas de la solicitud al sincronizar, dejar los
180 días solo para solicitudes sin período (las anteriores a HU-7.1) y actualizar la spec 011.

## 44. El backend tiene dos configuraciones de ESLint y probablemente solo corre la más corta — Baja

**Qué pasa.** Conviven `eslint.config.js` (CommonJS, ~600 bytes) y `eslint.config.mjs` (~3 KB,
con `globals` y más reglas). El script es `eslint src`. Con la configuración plana de ESLint 9 se
toma la primera que encuentra y `.js` va antes que `.mjs`, así que la más completa quedaría sin
efecto. **Falta confirmarlo** (`npx eslint --debug src` dice qué archivo carga).

**Cómo se arregla.** Quedarse con una sola, borrar la otra y corregir lo que aparezca en
`npm run lint`.

## 45. `apps/mobile/NUL` sin ignorar en el frontend: un nombre reservado de Windows — Baja

**Qué pasa.** En `apps/mobile/` hay un archivo llamado `NUL` (se genera cuando un comando
redirige a `NUL` desde Git Bash en lugar de a `/dev/null`). `git status` lo muestra sin
trackear y no está en `.gitignore`. `NUL` es un nombre reservado de Windows: si alguien lo
commitea por error, el checkout falla en las máquinas Windows del equipo.

**Cómo se arregla.** Borrarlo (en Windows hace falta la ruta extendida, `del \\?\<ruta>\NUL`) y
agregar `NUL` al `.gitignore` del frontend.

## 46. El índice de `docs/specs/README.md` no coincide con el estado real de las specs — Baja

**Qué pasa.** El índice marca la 003 como `BORRADOR` cuando el archivo dice `APROBADA` (y
describe en detalle lo implementado), y llama a la 002 «Publicación de Mascotas — pendiente»
cuando `002-admin-usuarios-refugios.md` existe. El README es lo primero que se lee para saber
qué está aprobado, así que un estado viejo ahí lleva a leer o a ignorar la spec equivocada.

**Cómo se arregla.** Revisar fila por fila contra el encabezado de cada archivo y, de ahí en
más, actualizar el índice en el mismo PR que cambia el estado de una spec.

## 47. Los dashboards cuentan transiciones de estado, no el estado vigente de cada solicitud — Media

**Qué pasa.** `contarSolicitudesPorEstado` (`dashboard-admin.repository.ts` y
`dashboard-refugio.repository.ts`) hace un `groupBy` sobre `Solicitud_Estado`, cuyas filas se
conservan todas (el histórico no se da de baja al cambiar de estado). El comentario dice «estado
vigente = última fila», pero la consulta cuenta **cada fila**: una solicitud aprobada suma en
`Pendiente` y en `Aprobada`. En el del refugio, además, filtra por la fecha de la fila, así que
mide «cuántas entraron a cada estado en el período», que es una métrica válida pero no es la
que dice el comentario ni la que un panel de «solicitudes por estado» sugiere. Con los estados
nuevos (`Revisada`, `Cerrada`) la diferencia se nota más: cada solicitud deja más filas.

**Cómo se arregla.** Decidir qué se quiere mostrar. Si es el estado actual de cada solicitud,
contar la fila vigente (la más nueva por solicitud). Si son entradas por período, renombrar el
panel y el comentario. Con la causa en `solicitud_estado_motivo` ya se pueden armar métricas
claras de rechazos, cancelaciones y cierres.

## 48. Cuentas de Google que ya quedaron con la identidad «verificada» — Media

**Qué pasa.** Hasta el 2026-12-23, entrar o vincular con Google ponía `usuario_verificado = true` sin
revisar DNI ni selfie. Ya no lo hace, pero las cuentas marcadas antes conservan la marca.

**Pendiente (decisión del equipo).** Pasarlas a no verificadas para que suban la documentación. Son
las que tienen `usuario_google_id`, `usuario_verificado = true` y no tienen `usuario_dni_imagen_url`
ni `usuario_selfie_url`.

## 49. El registro no confirma el email — Media

**Qué pasa.** HU-1.1 pide un email de confirmación y la cuenta nace usable sin él. Alguien puede
registrarse con el email de otra persona y dejarle puesta una contraseña; si después el dueño entra
con Google, se vincula a esa misma cuenta y la contraseña ajena sigue sirviendo.

**Arreglo.** Confirmar el email con un código al registrarse o, como mínimo, borrar la contraseña al
vincular Google con una cuenta cuyo email nunca se confirmó.

## 50. Avisos de seguridad pendientes en dependencias — Media

`zod` 3 en el backend (la corrección es zod 4, versión mayor) y las herramientas de Expo en
`apps/mobile`, que está atrasada respecto de lo que pide su SDK (`npx expo install --check`):
actualizarla exige probar en un teléfono.
