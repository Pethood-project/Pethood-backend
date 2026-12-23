-- Pone al día quién participa de las conversaciones de cada refugio. Hasta ahora, sacar a un
-- miembro no lo quitaba de las salas y sumar uno no lo agregaba a las que ya existían.

-- Quienes ya no son del refugio dejan sus salas. Sólo las nacidas de una solicitud, que son las
-- que dicen quién es el adoptante: a él no hay que sacarlo.
UPDATE "usuario_chat" uc
   SET "usuario_chat_fecha_baja" = CURRENT_TIMESTAMP,
       "usuario_chat_usuario_baja" = 1
  FROM "chat" c, "solicitud" s, "usuario" u
 WHERE uc."chat_id" = c."chat_id"
   AND s."solicitud_id" = c."solicitud_id"
   AND u."usuario_id" = uc."usuario_id"
   AND c."refugio_id" IS NOT NULL
   AND uc."usuario_chat_fecha_baja" IS NULL
   AND uc."usuario_id" <> s."usuario_id"
   AND u."refugio_id" IS DISTINCT FROM c."refugio_id";

-- Los miembros actuales entran a las que les faltan, con lo anterior ya leído.
INSERT INTO "usuario_chat"
       ("chat_id", "usuario_id", "usuario_chat_ultima_lectura", "usuario_chat_ultima_entrega", "usuario_chat_usuario_alta")
SELECT c."chat_id", u."usuario_id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1
  FROM "chat" c
  JOIN "usuario" u ON u."refugio_id" = c."refugio_id" AND u."usuario_fecha_baja" IS NULL
 WHERE c."chat_fecha_baja" IS NULL
   AND NOT EXISTS (
         SELECT 1 FROM "usuario_chat" uc
          WHERE uc."chat_id" = c."chat_id"
            AND uc."usuario_id" = u."usuario_id"
            AND uc."usuario_chat_fecha_baja" IS NULL);
