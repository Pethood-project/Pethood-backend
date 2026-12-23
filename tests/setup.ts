import { vi } from 'vitest';

// Sin conexión: los límites de intentos cuentan en memoria.
vi.mock('../src/shared/redis', () => ({ redis: { status: 'end' } }));

// Sin Redis, encolar un push o un mail espera para siempre y la prueba corta a los 5 segundos.
// Se simula para toda la suite, porque es fácil no notar que un service avisa a alguien. Para
// verificar qué se encoló, la prueba declara su propio `vi.mock` de este módulo.
vi.mock('../src/shared/colaNotificaciones', () => ({
  NOMBRE_COLA_NOTIFICACIONES: 'notificaciones',
  colaNotificaciones: {},
  encolarEnvioPush: vi.fn(() => Promise.resolve()),
  encolarEnvioMail: vi.fn(() => Promise.resolve()),
}));
