-- Versión de sesión: viaja en el JWT y se compara en cada pedido. Subirla deja sin efecto los
-- tokens ya emitidos (cambio de contraseña, suspensión, baja).
ALTER TABLE "usuario" ADD COLUMN "usuario_version_sesion" INTEGER NOT NULL DEFAULT 0;
