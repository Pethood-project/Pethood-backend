-- Bloquear a un contacto en el chat. Una fila por bloqueo; levantarlo es su baja lógica.
CREATE TABLE "chat_bloqueo" (
    "chat_bloqueo_id" SERIAL NOT NULL,
    "chat_id" INTEGER NOT NULL,
    "chat_bloqueo_por_refugio" BOOLEAN NOT NULL,
    "chat_bloqueo_usuario_alta" INTEGER NOT NULL,
    "chat_bloqueo_fecha_alta" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "chat_bloqueo_usuario_baja" INTEGER,
    "chat_bloqueo_fecha_baja" TIMESTAMP(3),

    CONSTRAINT "chat_bloqueo_pkey" PRIMARY KEY ("chat_bloqueo_id")
);

CREATE INDEX "chat_bloqueo_chat_id_idx" ON "chat_bloqueo"("chat_id");

ALTER TABLE "chat_bloqueo" ADD CONSTRAINT "chat_bloqueo_chat_id_fkey"
    FOREIGN KEY ("chat_id") REFERENCES "chat"("chat_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un solo bloqueo vigente por lado. Prisma no sabe expresar índices parciales.
CREATE UNIQUE INDEX "chat_bloqueo_refugio_vigente_key" ON "chat_bloqueo"("chat_id")
    WHERE "chat_bloqueo_fecha_baja" IS NULL AND "chat_bloqueo_por_refugio";
CREATE UNIQUE INDEX "chat_bloqueo_persona_vigente_key" ON "chat_bloqueo"("chat_id", "chat_bloqueo_usuario_alta")
    WHERE "chat_bloqueo_fecha_baja" IS NULL AND NOT "chat_bloqueo_por_refugio";
