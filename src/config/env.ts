import 'dotenv/config';
import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const toBoolean = (value: unknown): boolean => {
  if (value === true || value === false) return value;
  if (typeof value === 'string') {
    const normalizado = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalizado)) return true;
    if (['false', '0', 'no', 'off', ''].includes(normalizado)) return false;
  }
  return false;
};

/** `"https://a.com/, https://b.com"` → `['https://a.com', 'https://b.com']`, como el header Origin. */
const aOrigenes = (valor: string): string[] =>
  valor
    .split(',')
    .map((origen) => origen.trim().replace(/\/+$/, ''))
    .filter(Boolean);

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.coerce.number().default(3000),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET debe tener al menos 16 caracteres'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  // Saltos de proxy delante del server (0 = ninguno). El rate limit por IP lo necesita para ver la IP real.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Solo para desarrollo sin SMTP: los códigos que van por mail también viajan en la respuesta y
  // se escriben en la consola. Apagada por defecto, y en producción se ignora.
  DEVOLVER_CODIGO_RECUPERACION: z.preprocess(toBoolean, z.boolean()),
  GOOGLE_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  GOOGLE_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  GOOGLE_REDIRECT_URI: z.preprocess(emptyToUndefined, z.string().url().optional()),
  // Mercado Pago (spec 027). Sin las cuatro, el módulo queda apagado y todo es manual.
  MP_CLIENT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  MP_CLIENT_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  MP_REDIRECT_URI: z.preprocess(emptyToUndefined, z.string().url().optional()),
  // 32 bytes en base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
  MP_CLAVE_CIFRADO: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // URL del panel. Además de los redirects, es el sitio que CORS deja leer la API.
  FRONTEND_WEB_URL: z.string().url().default('http://localhost:3001'),
  // Otros sitios que pueden leer la API desde el navegador, separados por coma.
  CORS_ORIGENES: z.string().default('').transform(aOrigenes).pipe(z.array(z.string().url())),
  // Cloudflare R2: con R2_ENABLED=false el registro ignora la foto y no usa R2.
  // Con R2_ENABLED=true se exige el resto de keys; la foto se sube y se guarda el link.
  R2_ENABLED: z.preprocess(toBoolean, z.boolean()),
  R2_ACCOUNT_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  R2_ACCESS_KEY_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  R2_SECRET_ACCESS_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  R2_BUCKET_NAME: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // Bucket sin acceso público: adjuntos de chat, historia clínica, seguimiento, DNI y selfie.
  R2_PRIVATE_BUCKET_NAME: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  R2_PUBLIC_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),

  // Cola de notificaciones (spec 004): Redis para BullMQ. En dev apunta al `redis` de
  // docker-compose; en producción, a Upstash (`rediss://...`).
  REDIS_URL: z.string().default('redis://localhost:6379'),

  // SMTP (mail transaccional). Sin usuario/contraseña, el envío de mail queda deshabilitado y
  // solo se loguea — igual que R2, no debe tirar abajo el server en un ambiente sin configurar.
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SMTP_PASS: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  MAIL_FROM: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // Mail al que se indica escribir en los avisos de cuenta (suspensión, baja).
  MAIL_SOPORTE: z.string().email().default('pethood.mdz@gmail.com'),

  // Expo Push. El "access token" solo hace falta si se activa Enhanced Security en el
  // dashboard de Expo; sin él, el envío funciona igual.
  EXPO_ACCESS_TOKEN: z.preprocess(emptyToUndefined, z.string().min(1).optional()),

  // Geocodificación de direcciones (node-geocoder). `openstreetmap` es gratis y no pide key;
  // `google` exige GEOCODER_API_KEY (lo verifica el refine de abajo).
  GEOCODER_PROVIDER: z.enum(['openstreetmap', 'google']).default('openstreetmap'),
  GEOCODER_API_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  // Contacto para Nominatim (OpenStreetMap), que lo pide para uso sostenido. Opcional.
  GEOCODER_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
});

// La key de Google no es opcional si el proveedor elegido es Google: fallar al arrancar es
// mejor que descubrir en la primera geocodificación que falta.
const envSchemaConGeocoder = envSchema.superRefine((valores, ctx) => {
  if (valores.GEOCODER_PROVIDER === 'google' && !valores.GEOCODER_API_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['GEOCODER_API_KEY'],
      message: 'GEOCODER_API_KEY es obligatoria cuando GEOCODER_PROVIDER es "google"',
    });
  }
});

const parsed = envSchemaConGeocoder.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Variables de entorno inválidas:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
