-- La persona probó, con un código, que el correo es suyo. Las cuentas que ya existen se dan por
-- confirmadas para no dejar a nadie afuera; las nuevas nacen sin confirmar.
ALTER TABLE "usuario" ADD COLUMN "usuario_email_confirmado" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "usuario" ALTER COLUMN "usuario_email_confirmado" SET DEFAULT false;
