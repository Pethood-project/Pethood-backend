# MODELO_DATOS.md — PetHood

Modelo de datos derivado del diagrama de clases de factibilidad/diseño (Grupo N°09). Es la fuente de verdad para nombres de tablas, campos, PK/FK y cardinalidades. Todas las entidades siguen el patrón de auditoría transversal salvo excepción indicada.

## Convención de auditoría (aplica a TODAS las entidades salvo que se aclare lo contrario)

Todas las tablas incluyen, además de sus campos propios:

```
{entidad}_usuario_alta
{entidad}_fecha_alta
{entidad}_usuario_modificacion
{entidad}_fecha_modificacion
{entidad}_usuario_baja
{entidad}_fecha_baja
```

Por brevedad, estos 6 campos se omiten en el detalle de cada entidad más abajo y solo se listan los campos propios del negocio. Dar por hecho que existen siempre, salvo en las entidades marcadas explícitamente como **solo alta** o **alta/baja sin modificación**.

## Catálogos (tablas de referencia, sin lógica propia)

Estas son tablas simples de tipo catálogo, usadas como FK desde otras entidades. Todas tienen `{nombre}_id PK`, `{nombre}_nombre`, `{nombre}_descripcion` + auditoría.

- **Especie** (`especie_id PK`) — ej. Perro, Gato.
- **Raza** (`raza_id PK`, FK a `especie_id`) — depende de la especie seleccionada (el frontend debe filtrar razas dinámicamente al elegir especie).
- **Vacuna** (`vacuna_id PK`) — plan de vacunación, ABM desde el panel admin. Además de nombre (único) y descripción (obligatoria): `vacuna_codigo` (único, estable: se genera del nombre al crear y no se edita; la API lo expone como `tipo`) y `vacuna_color` (nullable, reservado: hoy siempre nulo). El orden de los selectores es el de creación. **Agregado fuera del diagrama de clases (2026-10-22, spec 029)**: reemplaza al enum `tipo_vacuna`.
- **Vacuna_Especie** (`vacuna_especie_id PK`, FK `vacuna_id`, FK `especie_id`, único `(vacuna_id, especie_id)`) — qué especies admite cada vacuna (N:M: la antirrábica es de perros y gatos). Quitar una especie es baja lógica; volver a agregarla reactiva la fila. Agregado fuera del diagrama (spec 029).
- **Estado_Mascota** (`estado_mascota_id PK`) — valores: Disponible, En_Tratamiento, Adoptado, Fallecido, En_Transito (ver nota de negocio).
- **Estado_Publicacion** (`estado_publicacion_id PK`) — valores: Activa, Pausada, Finalizada. Es el estado del aviso, no el de la mascota (ver `Publicacion_Estado`). **Agregado fuera del diagrama de clases (2026-09-25)**: pendiente reflejarlo en el diagrama del grupo.
- **Estado_Usuario** (`estado_usuario_id PK`).
- **Estado_Refugio** (`estado_refugio_id PK`).
- **Estado_Solicitud** (`estado_solicitud_id PK`): `Pendiente`, `En_Revision`, `Revisada`, `Aprobada`, `Rechazada`, `Cancelada`, `Cerrada` (spec 030). Abiertos: los tres primeros. Finales: los otros cuatro, según quién decidió — el refugio (`Aprobada`, `Rechazada`), el solicitante (`Cancelada`) o nadie (`Cerrada`).
- **Estado_Campaña** (`estado_campaña_id PK`) — valores: Inactiva, Activa, Pausada, Finalizada (spec 028; «Cancelada» quedó dada de baja).
- **Estado_Donacion** (`estado_donacion_id PK`) — valores: Pendiente, Realizada, Cancelada. Agregado fuera del diagrama de clases (spec 026).
- **Estado_Animal_Perdido** (`estado_animal_perdido_id PK`) — incluye "Encontrado/Perdido/Resuelto".
- **Tipo_Solicitud** (`tipo_solicitud_id PK`) — incluye `tipo_solicitud_secuencia_dias` (usado para ventanas de tiempo, ej. la cancelación automática a los 6 meses).
- **Rol** (`rol_id PK`) — Administrador, Refugio, Adoptante.

**Nota de negocio sobre estados de Mascota:** los valores vistos en el diagrama son `disponible`, `En_Tratamiento`, `Adoptado`, `Fallecido`, `En_Transito`. Un refugio solo puede continuar el flujo de publicación ("Continuar: Crear la publicación") si el estado elegido es "Disponible" o "En tránsito"; si elige "En tratamiento" ese botón permanece deshabilitado.

## Entidades principales

### Usuario

`usuario_id PK`, `usuario_nombre`, `usuario_apellido`, `usuario_email`, `usuario_contraseña` (nullable si la cuenta se creó solo con Google), `usuario_telefono` (obligatorio en el registro con email/contraseña; nullable para cuentas Google), `usuario_dni` (nullable — el registro mobile actual y OAuth no lo exigen), `usuario_fecha_nacimiento` (nullable), `usuario_google_id` (nullable, único — id `sub` de Google OAuth 2.0), `usuario_verificado` (identidad revisada por un admin; entrar con Google no la otorga), `usuario_version_sesion` (viaja en el JWT; subirla corta las sesiones abiertas), `usuario_imagen_url`, `usuario_dni_imagen_url` y `usuario_selfie_url` (nullable, privadas — URL firmada; spec 002.1), FK `refugio_id` (nullable — solo aplica si el usuario pertenece a un refugio), FK `estado_id` (→ Estado_Usuario).

**Campos agregados fuera del diagrama de clases (2026-09-29, geolocalización de perfil):** `usuario_provincia`, `usuario_localidad`, `usuario_calle_altura` (texto, nullable — dirección estructurada que carga el usuario), `usuario_mapa_url` (texto, nullable — URL de Google Maps generada al geocodificar), `usuario_latitud` / `usuario_longitud` (`Float`, nullable — coordenadas resultantes) y `usuario_ubicacion_verificada` (boolean — si el usuario confirmó que el link apunta a su dirección). El texto que se muestra es la concatenación «calle_altura, localidad - provincia» (`src/shared/ubicacion.ts`). Las coordenadas se guardan aparte de la URL para calcular la distancia al refugio con Haversine (`distanciaKm`, `src/shared/geo.ts`) sin parsear el link. La geocodificación la hace `src/shared/geocoding.ts` con `node-geocoder` (proveedor `openstreetmap` por defecto o `google`, ver `GEOCODER_PROVIDER`/`GEOCODER_API_KEY`).

**Email confirmado (2026-12-23):** `usuario_email_confirmado` (`Boolean`, por defecto `false`). Sin confirmar no se entra (spec 001). Las cuentas anteriores quedaron en `true`.

> **Campo eliminado (2026-09-29):** `usuario_ubicacion` (barrio/ciudad, GUI-15). Lo reemplaza la dirección estructurada de arriba.

Relaciones: 1 Usuario → N Mascota, N Publicacion, N Solicitud, N Favorito, N Notificacion, N Hogar, N Reseña (como autor), N Donacion, N Campaña, N Usuario_Chat, N Mensaje, N Rol_Usuario, N Animal_Perdido (como reportante).

### Rol_Usuario

Tabla intermedia N:N entre Usuario y Rol. `usuario_id FK NOT NULL`, `rol_id FK NOT NULL` + auditoría propia de la relación.

### Refugio

`refugio_id PK`, `refugio_nombre`, `refugio_telefono`, `refugio_email`, `refugio_descripcion`, `refugio_verificado`, `refugio_imagen_url`, FK `estado_id` (→ Estado_Refugio).

**Campo agregado fuera del diagrama de clases (2026-09-28, Módulo 11):** `refugio_mapa_url` (texto, nullable) — enlace a Google Maps del refugio. Se muestra como ícono de ubicación en el detalle de la mascota y, cuando el link incluye coordenadas, alimenta el filtro por cercanía del feed. La extracción de coordenadas la hace `src/shared/geo.ts`: `coordenadasDeMapsUrl` para links completos y `resolverCoordenadasDeMapsUrl` para links cortos (`maps.app.goo.gl`), que sigue la redirección con caché y tope de tiempo.

**Campos agregados fuera del diagrama de clases (2026-09-29, geolocalización de refugio):** `refugio_provincia`, `refugio_localidad`, `refugio_calle_altura` (texto, nullable — dirección estructurada), `refugio_latitud` / `refugio_longitud` (`Float`, nullable — coordenadas geocodificadas) y `refugio_ubicacion_verificada` (boolean — si el refugio confirmó que el link apunta a su dirección). `refugio_mapa_url` se genera al geocodificar (`https://www.google.com/maps?q=<lat>,<lng>`) y las coordenadas se persisten para no depender de parsear el link en el camino crítico del feed. El texto que se muestra es la concatenación «calle_altura, localidad - provincia» (`src/shared/ubicacion.ts`). Misma utilidad que el usuario: `src/shared/geocoding.ts`.

> **Campo eliminado (2026-09-29):** `refugio_direccion` (texto libre). Lo reemplaza la dirección estructurada de arriba.

Relaciones: 1 Refugio → N Campaña, 1 Refugio → N Reseña (como reportado/ `refugio_reportado_id` en Reseña).

### Mascota

`mascota_id PK`, `mascota_nombre`, `mascota_fecha_nacimiento`, `mascota_genero`, `mascota_peso`, `mascota_tamanio`, `mascota_castrado`, `mascota_desparasitado`, `mascota_descripcion`, `mascota_imagen_url`, FK `raza_id NOT NULL`, FK `refugio_id` (nullable), FK `usuario_id NOT NULL` (dueño/creador).

**Campos agregados fuera del diagrama de clases (2026-08-13, HU-6.1):** `mascota_peso` (`Decimal(4,1)`) y `mascota_tamanio` (enum `PEQUENO`/`MEDIANO`/`GRANDE`) **no figuran en el diagrama de clases original**, pero HU-6.1 AC-12 y AC-13 los pide como campos base obligatorios del formulario de creación. Se agregaron por migración. Pendiente: reflejarlos en el diagrama de clases del grupo para que no vuelvan a divergir.

Ambos son nullables en base, igual que `mascota_nombre` y `mascota_fecha_nacimiento` — que también son obligatorios en HU-6.1 pero nacieron nullables. La obligatoriedad se impone en el DTO Zod del módulo, no en la columna, para no bloquear altas de Mascota desde otros flujos (ej. un animal encontrado sin datos completos, Módulo 13).

Validaciones de negocio (HU-6.1): nombre 2-25 caracteres (con trim); fecha de nacimiento nunca futura; peso numérico con hasta 1 decimal (acepta punto o coma); tamaño = selector cerrado Pequeño/Mediano/Grande; sexo = selector cerrado Macho/Hembra; foto obligatoria (≤5MB, jpg/png/webp/jpeg); especie/raza dependientes en cascada.

**Estado inicial al crear (decisión de equipo, 2026-08-13):** toda Mascota nace con una fila en `Mascota_Estado`. El formulario del refugio (GUI-30) tiene selector de Estado explícito (AC-16). El del adoptante (GUI-16) no lo tiene: se deriva del selector "¿Es tu mascota o es para adopción?" — "para adopción" → `Disponible`, "es mi mascota" → `Adoptado` (ya tiene dueño, no se ofrece publicar).

### Mascota_Estado

Histórico N:1 de estados de una mascota. `mascota_estado_id PK`, FK `mascota_id FK NOT NULL`, FK `estado_mascota_id FK NOT NULL` + auditoría (alta/baja, sin campo de modificación propio distinto del genérico).

### Estado_Mascota

Ver catálogos arriba.

### Publicacion

`publicacion_id PK`, `publicacion_titulo`, `publicacion_descripcion` (máx. 200 caracteres desde el 2026-09-28, antes 50; trim), `publicacion_ubicacion`, `publicacion_requisitos`, `publicacion_imagen_url`, FK `mascota_id FK NOT NULL`, FK `usuario_id FK NOT NULL`.

**Campos agregados fuera del diagrama de clases (2026-08-13, HU-6.1):** `publicacion_ubicacion` (texto libre ≤50 caracteres con trim, AC-27) y `publicacion_requisitos` (`text[]`, los "Requisitos del adoptante" del tag input de AC-26, cada etiqueta ≤20 caracteres desde el 2026-09-28; antes ≤25). Los requisitos se modelan como array plano y no como tabla hija porque cada uno es solo una etiqueta de texto libre sin atributos ni ciclo de vida propio. Pendiente: reflejarlos en el diagrama de clases del grupo.

**Campos agregados por el diseño de GUI-24 (2026-08-17):** tampoco están en el diagrama de clases.

| Campo | Tipo | Para qué |
| --- | --- | --- |
| `publicacion_imagenes` | `text[]` | Hasta 5 fotos. **El orden del array es el orden de la galería**: la primera es la portada. `publicacion_imagen_url` se mantiene sincronizado con esa portada para no romper lo que ya lee ese campo. Si no se suben fotos propias, se hereda la de la mascota. |
| `publicacion_personalidad` | `text[]` | Rasgos elegidos como pastillas (≤25 caracteres cada uno). Hoy las opciones están fijas en el frontend; cuando se definan, deberían pasar a ser un catálogo como Especie o Raza. |

**Vacunas (2026-09-27, spec 019):** `publicacion_vacunas` (texto libre) se eliminó. Las vacunas son de la mascota y viven en `Historia_Clinica` (`vacuna_id`, antes `historia_clinica_tipo_vacuna`); la publicación las muestra leyéndolas de ahí.

**Campos agregados por el Módulo 11 (2026-09-27, HU-11.3):**

| Campo | Tipo | Para qué |
| --- | --- | --- |
| `publicacion_ubicacion_latitud` | `Decimal(9,6)` nullable | Coordenada capturada con el GPS al publicar. Habilita el filtro por cercanía del feed. |
| `publicacion_ubicacion_longitud` | `Decimal(9,6)` nullable | Ídem. |

Se guardan **aproximadas**, con dos decimales (~1 km): salen del teléfono de quien publica, que puede ser su casa. La ficha informa un tope («a menos de 5 km», `distanciaAproximada: true`) y no la distancia exacta. Las guardadas antes del 2026-12-23 siguen exactas en la base, pero se redondean al usarlas.

Ambos son nullable: las publicaciones anteriores no las tienen. Cuando faltan, la publicación se sigue pudiendo ubicar por `publicacion_ubicacion` (texto libre), pero no entra en el filtro por distancia. Se agregaron fuera del diagrama de clases; pendiente reflejarlos. La decisión de solicitar GPS (contra el criterio original de "no GPS") es del equipo — ver `DEUDA_TECNICA.md`.

**Desparasitado (2026-10-26):** `publicacion_desparasitado` pasó a `mascota_desparasitado`. Es un dato de la mascota y se pregunta al crearla, igual que castrado; la publicación lo muestra leyéndolo de ahí. La migración copió lo que ya habían declarado las publicaciones vivas.

**Pendiente de definición:** `publicacion_titulo` es NOT NULL en el schema, pero el formulario de GUI-24 (AC-25 a AC-28) no pide un título — solo descripción, requisitos y ubicación. Confirmar con el equipo si el título se deriva del nombre de la mascota o si falta el campo en la pantalla.

Relaciones: 1 Publicacion → N Solicitud, N Favorito (vía Mascota), 1 Publicacion → N Reseña (visibles en contexto de publicación/solicitud).

Regla de negocio: máximo 5 publicaciones activas simultáneas por adoptante particular (quota anti-spam).

Relaciones de estado: 1 Publicacion → N Publicacion_Estado (histórico; una sola fila vigente).

### Publicacion_Estado

Histórico N:1 de estados de una publicación, mismo patrón que `Mascota_Estado`. `publicacion_estado_id PK`, FK `publicacion_id FK NOT NULL`, FK `estado_publicacion_id FK NOT NULL` + auditoría (alta/baja, sin campo de modificación propio). Cambiar de estado es baja de la fila vigente + alta de una nueva, así queda el historial completo. Un índice único **parcial** (`publicacion_estado_activo_uq`, sólo en la migración) garantiza una sola fila vigente por publicación. **Agregado fuera del diagrama de clases (2026-09-25).**

**Toda publicación nace con estado**, según el de su mascota en ese momento:

| Mascota | Publicación | Efecto |
| --- | --- | --- |
| `Disponible` | `Activa` | se ve en el feed y se puede solicitar |
| `En_Transito`, `En_Tratamiento` | `Pausada` | sigue viva, pero fuera del feed |
| `Adoptado`, `Fallecido` | `Finalizada` | aviso cerrado |

Después del alta el estado cambia de dos formas (spec 018):

- **Manual**, por quien gestiona la publicación: pausar (Activa → Pausada), reactivar (Pausada → Activa, con la mascota `Disponible` y dentro de la quota) y finalizar (Activa o Pausada → Finalizada).
- **Automática**, siguiendo a la mascota con la misma tabla, pero **solo para pausar o finalizar**: una mascota que vuelve a `Disponible` no reactiva sola su publicación.

`Finalizada` es terminal: no se edita ni vuelve a cambiar de estado. La mascota sí se puede publicar de nuevo en otra publicación, que reemplaza a la finalizada: al crearla, las finalizadas anteriores de esa mascota se dan de baja (lógica) en la misma transacción. Por eso "la publicación de una mascota" es la **en curso** (Activa o Pausada).

El feed muestra sólo las publicaciones `Activa`, sólo esas reciben solicitudes, y la quota de 5 publicaciones activas cuenta sólo esas. Las publicaciones que existían antes de este cambio recibieron su estado con la misma regla en la migración `20260925125459_estado_publicacion`.

**Pendiente:** eliminar una publicación (baja lógica). Ver `DEUDA_TECNICA.md` ítem 16.

### Favorito

`favorito_id PK`, FK `usuario_id FK NOT NULL`, FK `mascota_id FK NOT NULL`. Relación N:N entre Usuario y Mascota vía esta tabla intermedia.

### Solicitud

`solicitud_id PK`, `solicitud_motivacion`, `solicitud_fecha_respuesta`, `solicitud_comentario`, `solicitud_fecha_inicio_transito`, `solicitud_fecha_fin_transito`, `solicitud_nota_interna`, FK `publicacion_id FK NOT NULL`, FK `usuario_id FK NOT NULL` (solicitante), FK `tipoSolicitud_id FK NOT NULL`, FK `hogar_id` (nullable), FK `mascota_adoptada_id` (nullable).

**Campos agregados (spec 030):**

- `solicitud_motivacion` pasó a ser el **saludo** del solicitante: 20–300 caracteres, y sale como primer mensaje del chat. El nombre de la columna no cambia.
- `solicitud_nota_interna` (nullable, ≤ 1000): una sola nota privada de quien publicó, editable y sin historial. Nunca viaja al solicitante.
- `mascota_adoptada_id` (nullable): la mascota propia que nació al aprobarse una adopción. Nula en tránsito, en las no aprobadas y en las aprobadas antes de esta columna.

**Campos agregados fuera del diagrama de clases (HU-7.1):** `solicitud_fecha_inicio_transito` y `solicitud_fecha_fin_transito`, ambos nullable. Son el período que el solicitante ofrece cuando el tipo es `Transito`; en una adopción quedan nulos. El diagrama original no los tenía y la HU los pide explícitamente ("el sistema le muestra en la misma solicitud de adopción el tiempo de inicio y el tiempo de fin") — ver `REQUISITOS.md` §10.

Van en `Solicitud` y no en `Hogar` porque son de ESA solicitud: el hogar es el perfil del usuario y lo comparten todas.

Reglas de negocio: máximo 5 solicitudes abiertas (`Pendiente`, `En_Revision` o `Revisada`) simultáneas por usuario. Una abierta que lleva 6 meses sin cambiar de estado se cierra sola (`Cerrada`, causa `VENCIDA_SIN_RESPUESTA`, a nombre de "SISTEMA"). Los estados finales no dan de baja la solicitud: se siguen viendo con su estado y su causa. Solo se puede solicitar una publicación viva de otro usuario cuya mascota esté `Disponible`, y no se puede tener más de una solicitud abierta sobre la misma publicación.

### Solicitud_Estado

Histórico de estados de una solicitud. `solicitud_estado_id PK`, FK `solicitud_id FK NOT NULL`, FK `estado_solicitud_id FK NOT NULL`, `solicitud_estado_motivo` (nullable, enum `motivo_solicitud`).

`solicitud_estado_motivo` es la **causa** de un estado final y vive en la fila del histórico porque pertenece a la transición (junto con quién y cuándo). Cada valor corresponde a un solo estado y el service valida el cruce:

| Estado | Causas |
|---|---|
| `Rechazada` | `NO_CUMPLE_REQUISITOS`, `MASCOTA_CON_HOGAR`, `SIN_CONTACTO`, `OTRO` |
| `Cancelada` | `RETIRADA_POR_SOLICITANTE`, `CUENTA_CERRADA_SOLICITANTE` |
| `Cerrada` | `ADOPTADA_POR_OTRA_PERSONA`, `MASCOTA_FALLECIDA`, `PUBLICACION_RETIRADA`, `PUBLICANTE_CERRO_CUENTA`, `VENCIDA_SIN_RESPUESTA` |

### Pregunta_Adopcion

`pregunta_adopcion_id PK`, FK `refugio_id FK NOT NULL`, FK `especie_id` (nullable: vacío = todas las especies), `pregunta_adopcion_texto` (≤ 200), `pregunta_adopcion_tipo` (enum `tipo_pregunta_adopcion`: `TEXTO` | `SI_NO` | `OPCIONES`), `pregunta_adopcion_opciones` (TEXT[], solo en `OPCIONES`: entre 2 y 6), `pregunta_adopcion_obligatoria`, `pregunta_adopcion_orden`, `pregunta_adopcion_activa`, más la auditoría completa.

Pregunta propia de un refugio que se suma al final del formulario de solicitud (spec 030). Máximo 5 activas por refugio. Se desactiva o se da de baja, nunca se borra.

### Solicitud_Respuesta

`solicitud_respuesta_id PK`, FK `solicitud_id FK NOT NULL`, FK `pregunta_adopcion_id` (nullable), `solicitud_respuesta_pregunta_texto`, `solicitud_respuesta_respuesta` (≤ 300), `solicitud_respuesta_orden`, más la auditoría completa.

`solicitud_respuesta_pregunta_texto` es una **copia** de lo que se le preguntó a la persona: si el refugio edita o desactiva la pregunta después, la solicitud sigue mostrando exactamente lo que esa persona leyó y respondió.

### Tipo_Solicitud

Ver catálogos. Incluye `tipo_solicitud_secuencia_dias` para parametrizar ventanas de tiempo (ej. adopción vs. tránsito pueden tener plazos distintos).

### Historia_Clinica

`historia_clinica_id PK`, `historia_clinica_fecha_visita`, `historia_clinica_fecha_proxima`, `historia_clinica_requiere_revision`, `historia_clinica_vacunacion`, `historia_clinica_titulo`, `historia_clinica_descripcion`, `historia_clinica_documento_url`, FK `mascota_id FK NOT NULL`.

**Campo agregado fuera del diagrama de clases (2026-09-27, spec 019; catálogo desde 2026-10-22, spec 029):** `vacuna_id` (FK a `Vacuna`, nullable, `ON DELETE RESTRICT`) — qué vacuna del plan se aplicó. Va junto con `historia_clinica_vacunacion = true`; nulo en los registros que no son vacuna. Las vacunas de una mascota (sus medallas) son sus registros vigentes con este campo cargado, aunque la vacuna esté de baja o ya no sea de esa especie. Hasta la spec 029 era `historia_clinica_tipo_vacuna` (enum `tipo_vacuna`); la migración `20261022120000_vacunas_catalogo` pasó cada registro a `vacuna_id` usando el valor del enum como `vacuna_codigo`. Pendiente: reflejarlo en el diagrama de clases del grupo.

**Regla de negocio crítica: inmutabilidad.** No existe operación de UPDATE sobre un registro de historia clínica ya persistido. "Modificar" = dar de baja lógica del registro erróneo + crear uno nuevo. El campo de fecha de modificación genérico no debería usarse nunca en la práctica para esta entidad (si aparece poblado, es una señal de bug).

### Seguimiento

`seguimiento_id PK`, `seguimiento_descripcion`, `seguimiento_foto_url`, `seguimiento_plazo`, `seguimiento_es_manual: boolean` (pedido enviado a mano por el refugio, fuera de la secuencia de días), FK `solicitud_id FK NOT NULL`, FK `pregunta_seguimiento_id FK NOT NULL`.

**Regla de negocio crítica: anti-fraude.** La foto de evidencia (`seguimiento_foto_url`) debe originarse exclusivamente desde la API de cámara nativa del dispositivo — el frontend mobile debe bloquear el acceso a la galería para este campo específico.

### Pregunta_Seguimiento

`pregunta_seguimiento_id PK`, `pregunta_seguimiento_texto`, `pregunta_seguimiento_posicion`, `pregunta_seguimiento_es_adopcion: boolean` (distingue si la pregunta aplica a flujo de adopción o de tránsito), `pregunta_seguimiento_es_inicial: boolean` (la pregunta fija del primer pedido), FK `solicitud_id` (nullable).

Con `solicitud_id` null la fila es del **catálogo** que se sortea. Con valor, es una pregunta que el refugio escribió para esa solicitud (spec 011 §6.11) y nunca se sortea.

### Reseña

`reseña_id PK`, `reseña_puntuacion` (1-5), `reseña_comentario`, FK `reseña_usuario_autor FK NOT NULL` (autor), FK `refugio_reportado_id` (nullable), FK `usuario_reportado_id` (nullable), FK `solicitud_id` (nullable — la transacción que la habilita).

**Campo agregado fuera del diagrama de clases (2026-09-27, Módulo 10):** `solicitud_id`. El diagrama solo tenía emisor/receptor, pero HU-10.1 exige que la reseña la habilite una transacción finalizada; sin ese vínculo no hay forma de validar la precondición (que las dos partes hayan cerrado una adopción/tránsito) ni de impedir reseñas entre desconocidos. Es nullable en base por compatibilidad con las reseñas ya sembradas, pero **obligatorio en el DTO** de alta. El flujo reseñado (adoptante→refugio, refugio→adoptante, refugio→hogar de tránsito) se deriva del `tipoSolicitud` de esa solicitud, y el receptor de cuál de los dos FKs (`refugio_reportado_id` o `usuario_reportado_id`) está poblado. Pendiente: reflejarlo en el diagrama de clases del grupo.

**Nota sobre auditoría:** en el diagrama, Reseña tiene alta y modificación pero **no tiene campos de baja separados visibles como el resto** — sin embargo HU-10.6 ("Dar de baja reseñas") indica que sí soporta baja lógica. Tratarla igual que el resto de entidades con baja lógica estándar. Nunca se edita el contenido de una reseña ya creada (solo alta y baja, sin endpoint de update de contenido). Un índice único **parcial** (`resena_solicitud_autor_activo_uq`, solo en la migración) garantiza una sola reseña activa por autor y solicitud.

### Chat

`chat_id PK`, `chat_tipo` (probablemente distingue chat adoptante↔refugio vs. chat de coordinación de mascota perdida/encontrada — confirmar con el equipo el enum exacto; **hoy no se escribe**), FK `refugio_id` (nullable), FK `solicitud_id` (nullable), FK `animal_perdido_id` (nullable).

**Dos FK dicen de qué nació la sala** (CONSTITUTION §7: no hay chat sin interacción previa). Las dos guardan el ORIGEN de la conversación, no todo lo que se habló en ella:

- `solicitud_id` — la solicitud de adopción o tránsito que la habilitó. Índice único parcial sobre `(solicitud_id) WHERE solicitud_id IS NOT NULL AND chat_fecha_baja IS NULL`: evita dos salas para la misma solicitud.
- `animal_perdido_id` — el aviso de mascota perdida/encontrada cuyo reclamo la abrió (HU-13.2, spec 024).

Las dos son nullables y en la práctica nunca se llenan juntas, porque sólo se escribe la del hecho que creó la fila. Con las dos en `null` es una sala anterior a HU-5.2. (Nada en base lo impide: anotado en `DEUDA_TECNICA.md`, ítem 33.)

**La sala es siempre entre las partes**, tanto para una solicitud como para un reclamo: una segunda solicitud al mismo refugio, o el reclamo de un aviso de alguien con quien ya se hablaba, caen en la conversación que ya existía. Por eso **lo que se habló vive en `Mensaje`** y no acá: una sala puede acumular dos solicitudes, dos avisos, o una de cada uno. La sala de un reclamo lleva `refugio_id` en `null` — el aviso es de la persona, no de su refugio.

### Usuario_Chat

Tabla intermedia N:N entre Usuario y Chat (participantes de una sala). `chat_id FK NOT NULL`, `usuario_id FK NOT NULL`, `usuario_chat_ultima_lectura` (nullable), `usuario_chat_ultima_entrega` (nullable) + auditoría.

**Las dos marcas de tiempo son el estado de lectura y entrega de la sala, por participante.** Un mensaje ajeno cuenta como no leído si su `mensaje_fecha_alta` es posterior a `usuario_chat_ultima_lectura`; `ultima_entrega` es el mismo hecho un paso antes (le llegó al dispositivo, no lo abrió). Van acá y no en `Mensaje` porque `mensaje_leido` es un booleano **sin dueño**: con tres o más personas en la sala, el primero que abre le baja el contador al resto. Además es una escritura por sala en lugar de un UPDATE masivo sobre `mensaje`.

### Chat_Bloqueo

`chat_bloqueo_id PK`, FK `chat_id NOT NULL`, `chat_bloqueo_por_refugio` (`Boolean`) + alta y baja. Un lado de la sala bloqueó al otro; levantarlo es su baja lógica. El de un refugio es de la institución y lo levanta cualquier miembro; el de una persona, solo quien lo puso (`usuario_alta`). Dos índices únicos parciales garantizan uno vigente por lado.

### Mensaje

`mensaje_id PK`, `mensaje_contenido`, `mensaje_leido`, `mensaje_imagen_url`, `mensaje_imagenes` (TEXT[]), `mensaje_tipo` (enum `tipo_mensaje`: `TEXTO` | `SOLICITUD` | `SOLICITUD_ESTADO` | `ANIMAL_PERDIDO` | `MASCOTA` | `UBICACION_REFUGIO`), FK `chat_id FK NOT NULL`, FK `usuario_id FK NOT NULL` (emisor), FK `solicitud_id` (nullable), FK `animal_perdido_id` (nullable), FK `mascota_id` (nullable), FK `mensaje_respondido_id` (nullable, autorreferencia a `mensaje`), `mensaje_usuario_baja` y `mensaje_fecha_baja` (nullable).

- **`mensaje_leido` quedó obsoleto.** Lo reemplazan las marcas de `Usuario_Chat`. Se sigue poblando para no romper lecturas viejas de la columna, pero ninguna query del backend lo consulta. No usarlo en código nuevo.
- **`mensaje_imagen_url` es la PRIMERA de `mensaje_imagenes`**, desnormalizada para que el preview del listado no tenga que mirar el array. Mismo par que `publicacion_imagen_url` / `publicacion_imagenes`. Un mensaje admite hasta 5 fotos (`LIMITES.mensaje.fotos.maximo`).
- **`mensaje_tipo = SOLICITUD`** es la tarjeta que PetHood inserta en la sala al enviarse una solicitud: la emite el usuario SISTEMA y lleva `solicitud_id`. No es una burbuja de texto y su `mensaje_contenido` va vacío — el texto lo pone la UI.
- **`mensaje_tipo = ANIMAL_PERDIDO`** (HU-13.2) es lo mismo con la tarjeta del aviso reclamado: la emite SISTEMA, lleva `animal_perdido_id` y su contenido va vacío. Índice único parcial sobre `(animal_perdido_id, chat_id) WHERE animal_perdido_id IS NOT NULL`: una tarjeta por aviso y por sala, y es el equivalente del índice de `chat.solicitud_id`.
- **Resolver un aviso no deja ningún mensaje.** Se evaluó una línea de sistema "Volvió con su dueño" en la sala y se descartó junto con el cierre de la conversación (spec 024 §9, decisión 2): la leyenda vive en el portal, que es donde el aviso se mira.

- **`mensaje_tipo = SOLICITUD_ESTADO`** (2026-10-23) lo emite SISTEMA cuando una solicitud pasa a revisada, aceptada o no aceptada: es una línea de aviso, no una tarjeta, y el texto va en `mensaje_contenido` ("La solicitud fue aceptada"). Lleva `solicitud_id` y no manda push: el cambio de estado ya tiene el suyo.
- **`mensaje_tipo = MASCOTA`** y **`UBICACION_REFUGIO`** (2026-10-12) son tarjetas que manda **una persona** de la sala, no SISTEMA: van de su lado y su autor las puede eliminar. `MASCOTA` lleva `mascota_id` (como persona, una mascota que quien la manda tiene en favoritos y que es de la contraparte; como refugio, una mascota publicada del propio refugio); `UBICACION_REFUGIO` no lleva columna propia: es la del refugio de la sala (`chat.refugio_id`), sacada del perfil del refugio. Como las de sistema, sus datos se resuelven en cada pedido y su `mensaje_contenido` va vacío.
- **`mensaje_respondido_id`** es el mensaje que éste cita (deslizar para responder). Siempre de la misma sala y de tipo `TEXTO`: lo valida el service, la base no lo puede expresar.

**Ocultado por un administrador (2026-12-23):** es la misma baja, con `mensaje_usuario_baja` distinto del emisor (spec 008).

**Nota de auditoría — excepción (cambiada el 2026-10-12):** el mensaje tiene **alta y baja lógica, sin modificación**. Hasta esa fecha era "solo alta", siguiendo la nota del documento de requisitos ("El mensaje solo va a tener alta, y el chat va a tener alta y baja"); el equipo decidió que el autor pueda **eliminar un mensaje propio**, para los dos participantes y sin límite de tiempo. La baja es lógica como en el resto del modelo: la fila y sus adjuntos se conservan —moderación los sigue viendo si alguien lo había reportado— y a la sala la API le manda sólo el aviso "Se eliminó este mensaje", sin contenido ni adjuntos. Sólo el autor da de baja (`mensaje_usuario_baja` es siempre él) y nunca un mensaje de sistema. Contrato en `api-chat-sala.md`.

### Notificacion

`notificacion_id PK`, `notificacion_tipo`, `notificacion_mensaje`, `notificacion_leido`, `notificacion_entidad_tipo` (nullable), `notificacion_entidad_id` (nullable), FK `usuario_id FK` (destinatario).

Es la bandeja (spec 004) — fuente de verdad de toda notificación, se envíe o no además por mail/push. `notificacion_tipo` es un código corto (`SOLICITUD_ACEPTADA`, `SEGUIMIENTO_VENCIDO`, etc.) y `notificacion_mensaje` el texto ya armado en voseo, listo para mostrar.

`notificacion_entidad_tipo` / `notificacion_entidad_id` son **polimórficos a propósito** (no una FK real): le dicen al frontend a qué pantalla navegar al tocarla (`SOLICITUD`, `CHAT`, `SEGUIMIENTO`, `PUBLICACION`, `REFUGIO`, según el escenario). Si la entidad referenciada ya no existe, el cliente lo trata como "ya no disponible", no como un error.

La baja lógica existente cumple doble función: "eliminar" una notificación de la bandeja (acción del usuario) y la retención de 30 días (job de sistema, `usuario_baja = SISTEMA`).

Disparada por eventos de: Cuenta (alta, verificación, recuperación, cambio de contraseña, perfil incompleto), Solicitud (nueva, aceptada/rechazada, vencida, mascota adoptada por otro, etc.), Chat/Mensaje (mensaje nuevo, agrupado), Seguimiento (post-adopción, recordatorios, vencimiento, revisión), Refugios/Administración (validación, suspensión, baja). El resto de los escenarios del documento de notificaciones (Campañas, Mascotas Perdidas, Reputación, Moderación, Historia Clínica, Soporte) quedan pausados — ver `DEUDA_TECNICA.md`.

### Dispositivo_Push

`dispositivo_push_id PK`, `dispositivo_push_expo_push_token`, `dispositivo_push_plataforma` (`ios` | `android`), FK `usuario_id FK`.

Un dispositivo físico puede tener push registrado para varios usuarios a la vez (ej. un dispositivo familiar compartido en distintos momentos): la unicidad es `(usuario_id, dispositivo_push_expo_push_token)`, no el token solo. Volver a loguearse con el mismo usuario en el mismo dispositivo actualiza la fila existente en vez de duplicarla.

Baja lógica al cerrar sesión en ese dispositivo (regla 10 del documento de notificaciones) y también cuando Expo devuelve `DeviceNotRegistered` al intentar enviarle un push. El envío filtra siempre `dispositivo_push_fecha_baja IS NULL`.

### Hogar

`hogar_id PK`, `hogar_direccion`, `hogar_tiene_patio`, `hogar_tiene_mascotas`, `hogar_descripcion`, `hogar_tipo_vivienda`, `hogar_inicio_disponibilidad`, `hogar_fin_disponibilidad`, `hogar_imagen_url`, FK `usuario_id FK NOT NULL`.

Representa el hogar de tránsito de un usuario/adoptante — no es una entidad de rol separada, es un atributo/perfil extendido del Usuario para cuando ofrece tránsito temporal. Ver `ROADMAP.md` sobre por qué no es módulo autónomo.

**Un solo hogar VIGENTE por usuario**, garantizado por el índice parcial `hogar_usuario_activo_uq (usuario_id) WHERE hogar_fecha_baja IS NULL` (mismo criterio que los índices de `Favorito`: parcial y no único plano, porque con baja lógica un único total impediría volver a cargar un hogar después de darlo de baja). El paso 2 del formulario de solicitud (GUI-7.1.1) actualiza el hogar existente en vez de crear otro, así la segunda solicitud del usuario arranca con las respuestas ya puestas.

**Campos agregados fuera del diagrama de clases (HU-7.1)** — el formulario de solicitud pregunta cosas que el diagrama no contemplaba; ver `REQUISITOS.md` §10:

| Campo | Tipo | Qué responde |
| --- | --- | --- |
| `hogar_espacio_exterior` | texto: `Balcon` \| `Patio` \| `Jardin` \| `Ninguno` | "¿Tenés espacios al aire libre?" |
| `hogar_detalle_mascotas` | texto, nullable | "¿Cuáles?", solo si `hogar_tiene_mascotas` |
| `hogar_tiene_ninios` | boolean | "¿Vive algún niño en tu casa?" |
| `hogar_experiencia_previa` | boolean | "¿Tuviste mascotas antes?" |
| `hogar_horas_solo` | entero: 4, 8 o 12 | "¿Cuántas horas por día quedaría sola?" (es el TOPE del rango elegido, no una cantidad exacta) |

`hogar_tipo_vivienda` estaba en el diagrama sin valores definidos; HU-7.1 los fija en `Casa` / `Departamento` / `Otro`.

**`hogar_tiene_patio` pasa a ser un derivado.** Ya no se pregunta: el formulario pide `hogar_espacio_exterior` y el servicio calcula el booleano (`Patio` o `Jardin` → verdadero). La columna se conserva porque está en el diagrama de clases, pero la respuesta real del usuario es la otra — no escribirla a mano.

### Campaña

`campaña_id PK`, `campaña_titulo`, `campaña_descripcion`, `campaña_objetivo`, `campaña_fechaInicio`, `campaña_fechaFin`, `campaña_imagen_url`, `campaña_alias`, `campaña_cbu`, FK `refugio_id FK NOT NULL`, FK `estado_campaña_id FK NOT NULL`.

**Campos agregados fuera del diagrama de clases (2026-09-30, spec 026):** `campaña_alias` y `campaña_cbu`, nullables: los datos para transferir. La campaña exige al menos uno (lo impone el DTO). Índice `(refugio_id, estado_campaña_id)` para la quota y el listado del refugio.

Validaciones (HU-12.1): descripción ≤300 caracteres; objetivo numérico entre $10.000 y $2.500.000; fecha_inicio ≥ hoy; fecha_fin > fecha_inicio; imagen jpg/png/webp; máximo 5 campañas activas por refugio.

Transiciones automáticas (cron, usuario "SISTEMA"): Inactiva→Activa al llegar fecha_inicio; Activa o Pausada→Finalizada al llegar fecha_fin o alcanzar el monto objetivo acumulado.

Edición y baja (spec 028): se editan título, descripción, imagen, objetivo (nunca por debajo de lo recaudado) y fecha_fin (posterior a hoy); alias, CBU y fecha_inicio quedan fijos. «Eliminar» es baja lógica (`campaña_fecha_baja`) y sólo vale si la campaña no tiene ninguna donación.

### Estado_Campaña

Ver catálogos. Valores: Inactiva, Activa, Pausada, Finalizada. «Pausada» (spec 028) no se muestra en el portal ni recibe donaciones. «Cancelada» quedó dada de baja: la migración `20261015120000_campania_estado_pausada` pasó esas campañas a Finalizada.

### Estado_Donacion

Catálogo nuevo (spec 026). Valores: Pendiente, Realizada, Cancelada.

### Donacion

`donacion_id PK`, `donacion_monto`, `donacion_motivo_rechazo` (nullable: `NO_RECIBIDA` | `MONTO_NO_COINCIDE`), FK `campaña_id FK NOT NULL`, FK `usuario_id FK NOT NULL` (donante), FK `estado_donacion_id FK NOT NULL`.

**Regla de negocio crítica:** el monto declarado nace en «Pendiente» y NO impacta el progreso. Solo suman las «Realizada»: el refugio verifica el ingreso real en su cuenta y la aplica (HU-12.3). Si la rechaza, queda «Cancelada» con motivo. Quién y cuándo la revisó sale de la auditoría (`donacion_usuario_modificacion`, `donacion_fecha_modificacion`). Las donaciones anteriores a la spec 026 quedaron «Realizada». Índice `(campaña_id, estado_donacion_id)`.

`donacion_origen` (texto, nullable, spec 027): `MERCADO_PAGO` | `OTRO_BANCO`, desde dónde dijo el donante que transfirió. Sólo las de Mercado Pago se confirman solas. Nulo en las donaciones anteriores al campo.

`donacion_mp_pago_id` (texto, nullable, **único**, spec 027): id del pago de Mercado Pago que la confirmó sola. Nulo en las confirmadas a mano y en las Pendientes; único para que una transferencia no confirme dos donaciones.

### Conexion_MercadoPago

**Agregada fuera del diagrama de clases (2026-09-30, spec 027).** Conexión OAuth de un refugio con su cuenta de Mercado Pago, para confirmar donaciones solas.

`conexion_mp_id PK`, FK `refugio_id FK NOT NULL` **único** (1 Refugio → 0..1 Conexion_MercadoPago), `conexion_mp_user_id`, `conexion_mp_access_token` y `conexion_mp_refresh_token` (**cifrados** con AES-256-GCM; la clave vive en `.env`, nunca en la base), `conexion_mp_vence`, `conexion_mp_estado` (`VINCULADA` | `REVINCULAR`), más los seis campos de auditoría. Desvincular es baja lógica y además borra los dos tokens; revincular reactiva la misma fila.

### Animal_Perdido

`animal_perdido_id PK`, `animal_perdido_nombre` (nullable), `animal_perdido_descripcion`, `animal_perdido_imagen_url`, `animal_perdido_imagenes` (TEXT[]), `animal_perdido_provincia` (nullable), `animal_perdido_localidad` (nullable), `animal_perdido_referencia` (nullable), `animal_perdido_lugar_latitud` (nullable), `animal_perdido_lugar_longitud` (nullable), `animal_perdido_fecha_suceso` (nullable), `animal_perdido_latitud`, `animal_perdido_longitud`, `animal_perdido_fecha_resuelto`, FK `usuario_reportante_id FK NOT NULL`, FK `mascota_id` (nullable — puede reportarse un animal encontrado que no está registrado como Mascota propia de nadie en el sistema), FK `especie_id` (nullable), FK `animal_perdido_estado_animal_perdido FK NOT NULL`.

**Campos agregados fuera del diagrama de clases (2026-09-29 y 2026-09-30, HU-13.1, spec 020):** `animal_perdido_nombre`, las columnas del lugar y `especie_id` **no figuran en el diagrama de clases original**, pero los pide la HU: el nombre de hasta 30 caracteres y los filtros del portal por lugar y por especie. Son nullables en base, igual que los campos que HU-6.1 le sumó a Mascota, y la obligatoriedad la imponen el DTO y el servicio:

- `animal_perdido_nombre`: obligatorio en un aviso "Perdido"; en uno "Encontrado" puede faltar, porque quien encuentra un animal no sabe cómo se llama.
- `animal_perdido_provincia` / `animal_perdido_localidad`: dónde se perdió o se encontró, con el mismo criterio que `usuario_provincia` / `usuario_localidad`: texto que sale del catálogo de georef embebido en el cliente (no hay tablas de provincias ni localidades, ver `DEUDA_TECNICA.md` ítem 21). Obligatorias en el alta. Índice `(provincia, localidad)` para el filtro del portal. Reemplazaron el 2026-09-30 a `animal_perdido_ubicacion` (texto libre del primer corte), cuyo contenido la migración pasó a `localidad`.
- `animal_perdido_referencia`: aclaración libre y opcional del lugar ("frente a la plaza"), hasta 120 caracteres. Hace el papel de `calle_altura` en la dirección del perfil.
- `animal_perdido_lugar_latitud` / `animal_perdido_lugar_longitud`: el lugar geocodificado al publicar (`node-geocoder`, primero con la referencia y después sin ella). `NULL` si el geocoder no lo encontró. Alimentan la distancia, el filtro por cercanía y el link a Google Maps del aviso. **No confundir** con `animal_perdido_latitud` / `_longitud`, que son las del teléfono de quien reportó.
- `especie_id`: FK directa y no derivada de `mascota_id` → raza → especie, porque un animal encontrado no tiene Mascota asociada.
- `animal_perdido_fecha_suceso`: día en que se perdió o se encontró (campo "Fecha" del formulario, pantalla 26 del diseño). No es la fecha de publicación, que sigue siendo `animal_perdido_fecha_alta`. Obligatoria en el alta y no futura.
- `animal_perdido_imagenes`: de 1 a 5 fotos. **El orden del array es el de la galería del detalle.** Mismo par que `publicacion_imagen_url` / `publicacion_imagenes`: `animal_perdido_imagen_url` es la PRIMERA, la portada de la tarjeta del portal.

Pendiente: reflejarlos en el diagrama de clases del grupo.

**`animal_perdido_fecha_resuelto` la escribe HU-13.2** (spec 024). Hasta entonces sólo la llenaba el seed. Se completa cuando el reportante marca el caso resuelto, junto con el paso del estado a "Resuelto"; es el dato de **cuándo volvió**, independiente de `fecha_modificacion`, que cambia con cualquier edición.

Hoy "Resuelto" es un **estado terminal**: no hay reapertura ni histórico de estados (si HU-13.3 los pide, corresponde una tabla `AnimalPerdidoEstado` con el patrón de `PublicacionEstado`).

**Resolver el aviso no toca los chats.** REQUISITOS §13 pedía cerrar "el chat asociado"; se descartó por decisión del equipo del 2026-10-01 (spec 024 §9, decisión 2), porque la conversación es compartida con esa persona y cerrarla silenciaría charlas ajenas al aviso.

**Resuelto:** `animal_perdido_latitud` / `animal_perdido_longitud` se mantienen — sí se captura la coordenada al reportar un animal perdido/encontrado (ej. desde el GPS del dispositivo al momento del reporte). Lo que **no existe** es un mapa interactivo en la UI: el usuario busca y visualiza por ubicación administrativa (Provincia/Localidad), no por un mapa con pines. No quitar estos campos del modelo ni reemplazarlos por FK a Provincia/Localidad — conviven ambos: lat/long como dato del reporte, Provincia/Localidad como criterio de filtro para el usuario. Las del teléfono **nunca se exponen** en la API: sólo sirven de respaldo del filtro por cercanía cuando el lugar no se pudo geocodificar (2026-09-30).

### Estado_Animal_Perdido

Ver catálogos.

### Reporte_Problema

`reporte_problema_id`, `reporte_problema_motivo`, `reporte_problema_respuesta`, `reporte_problema_resuelto`, `reporte_problema_mensaje_sistema`, `reporte_problema_tipo` (enum `tipo_reporte`: `PUBLICACION`, `USUARIO`, `REFUGIO`, `RESENA`, `ANIMAL_PERDIDO`, `CAMPANIA`, `MENSAJE`), `reporte_problema_objeto_id` y sus datos de auditoría. Vínculo **polimórfico sin FK**: `objeto_id` es el id de la tabla que indica `tipo` (no queda colgado porque no hay DELETE físico). El reportante es `usuario_alta`. Un solo reporte pendiente por (reportante, tipo, objeto). Ver spec 008.

### Consulta_Soporte

`consulta_soporte_id PK`, `consulta_soporte_nombre_completo`, `consulta_soporte_email`, `consulta_soporte_asunto`, `consulta_soporte_mensaje`, `consulta_soporte_resuelta` (boolean, default `false`) + auditoría. Mensajes del formulario de contacto (HU-15.2), enviados por cualquier persona sin sesión. El admin los lee y los marca como resueltos en web-admin. Sin relación con ninguna tabla: al no haber usuario autenticado, `usuario_alta` es el usuario SISTEMA. No confundir con `Reporte_Problema` (moderación, HU-3).

### Faq_Categoria

`faq_categoria_id PK`, `faq_categoria_nombre`, `faq_categoria_descripcion` + auditoría. Catálogo de agrupación de preguntas frecuentes (ej. Adopciones, Refugios, Cuenta).

### Faq

`faq_id PK`, `faq_pregunta`, `faq_respuesta`, `faq_orden`, FK `faq_categoria_id FK NOT NULL` + auditoría.

**HU-15.3:** contenido administrable por web-admin, sin tocar código. Ver spec 015.

## Entidades cuya existencia formal hay que confirmar

- **Reporte_Problema**: aparece nombrada explícitamente en la matriz de trazabilidad del documento de requisitos (HU-3.1 a HU-3.7, "Moderación y Reportes") asociada a Usuario, Publicacion y Reseña, pero **no aparece dibujada como entidad propia en las capturas del diagrama de clases** revisadas. Se modeló con `tipo` + `objeto_id` polimórfico (spec 008, 2026-10-01); **a confirmar con el equipo** contra el diagrama.

## Resumen de cardinalidades clave (para no perderlas al migrar)

- Raza
  -> Especie

- Vacuna_Especie
  -> Vacuna
  -> Especie

- Usuario
  -> Refugio (opcional)
  -> Estado_Usuario

- Rol_Usuario
  -> Usuario
  -> Rol

- Refugio
  -> Estado_Refugio

- Mascota
  -> Usuario (dueño/creador)
  -> Refugio (opcional)
  -> Raza

- Mascota_Estado
  -> Mascota
  -> Estado_Mascota

- Publicacion
  -> Mascota
  -> Usuario (creador)

- Publicacion_Estado
  -> Publicacion
  -> Estado_Publicacion

- Favorito
  -> Usuario
  -> Mascota

- Solicitud
  -> Publicacion
  -> Usuario (solicitante)
  -> Tipo_Solicitud

- Solicitud_Estado
  -> Solicitud
  -> Estado_Solicitud

- Historia_Clinica
  -> Mascota
  -> Vacuna (opcional)

- Seguimiento
  -> Solicitud
  -> Pregunta_Seguimiento

- Pregunta_Seguimiento
  -> Solicitud (opcional: solo las preguntas escritas por el refugio)

- Reseña
  -> Usuario (autor, vía `reseña_usuario_autor`)
  -> Refugio (reportado, opcional)
  -> Usuario (reportado, opcional)
  -> Solicitud (transacción que la habilita)

- Chat
  -> Refugio (opcional)

- Usuario_Chat
  -> Usuario
  -> Chat

- Mensaje
  -> Chat
  -> Usuario (emisor)

- Notificacion
  -> Usuario (destinatario)
  -> (entidad_tipo/entidad_id: referencia polimórfica de navegación, sin FK)

- Dispositivo_Push
  -> Usuario

- Hogar
  -> Usuario

- Campaña
  -> Refugio
  -> Estado_Campaña

- Donacion
  -> Usuario (donante)
  -> Campaña

- Animal_Perdido
  -> Usuario (reportante)
  -> Mascota (opcional)
  -> Especie (opcional en base, obligatoria en el alta — spec 020)
  -> Estado_Animal_Perdido

- Faq
  -> Faq_Categoria

## Cómo usar este documento desde Claude Code

- Al generar migraciones/modelos ORM, copiar los nombres de campo tal cual (`snake_case` con el prefijo de la entidad), porque así están en el diagrama fuente y así los va a buscar el resto del equipo.
- Si una tarea requiere un campo que no está listado acá, no inventarlo: marcar la duda y preguntar, especialmente en la entidad señalada arriba como pendiente de confirmar (Reporte_Problema).
- Los catálogos (Estado_*, Tipo_Solicitud, Especie, Raza, Rol) deberían poder gestionarse desde el panel admin, aunque no tengan HU propia detallada — son configuración base del sistema (ver módulo transversal "Configuración y parámetros" en `docs/REQUISITOS.md`).
