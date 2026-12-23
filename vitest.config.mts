import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import { defineConfig } from 'vitest/config';

// Las pruebas corren igual en cualquier PC que en el CI: con los valores de `.env.example`, en
// UTC, y sin base ni Redis. Con el `.env` y los servicios locales, una prueba podía pasar acá y
// fallar en el PR, o dejar avisos y mails falsos en la base y la cola de desarrollo.
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    setupFiles: ['tests/setup.ts'],
    env: {
      ...parse(readFileSync('.env.example')),
      DOTENV_CONFIG_PATH: '.env.example',
      // Puerto sin servicio: lo que no esté simulado falla acá igual que en el CI.
      DATABASE_URL: 'postgresql://sin-base:sin-base@127.0.0.1:1/sin-base',
      REDIS_URL: 'redis://127.0.0.1:1',
    },
  },
});
