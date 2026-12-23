import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../../../src/config/env';
import {
  borrarArchivoPrivado,
  configR2Desde,
  enlaceTemporalR2,
  subirArchivoPrivado,
} from '../../../src/shared/r2';

describe('configR2Desde', () => {
  const completo = {
    R2_ACCOUNT_ID: 'acc',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
    R2_BUCKET_NAME: 'pethood',
    R2_PRIVATE_BUCKET_NAME: 'pethood-privado',
    R2_PUBLIC_BASE_URL: 'https://cdn.pethood.test/',
  };

  it('devuelve undefined si falta alguna key', () => {
    expect(configR2Desde({})).toBeUndefined();
    expect(configR2Desde({ ...completo, R2_BUCKET_NAME: '' })).toBeUndefined();
    expect(configR2Desde({ ...completo, R2_PRIVATE_BUCKET_NAME: '' })).toBeUndefined();
  });

  it('no acepta el mismo bucket para lo público y lo privado', () => {
    expect(configR2Desde({ ...completo, R2_PRIVATE_BUCKET_NAME: 'pethood' })).toBeUndefined();
  });

  it('normaliza la URL pública sin barra final', () => {
    const config = configR2Desde(completo);
    expect(config?.publicBaseUrl).toBe('https://cdn.pethood.test');
    expect(config?.bucket).toBe('pethood');
  });
});

describe('archivos privados', () => {
  const original = { ...env };
  const enviar = vi.spyOn(S3Client.prototype, 'send');

  beforeEach(() => {
    enviar.mockReset().mockResolvedValue({} as never);
    Object.assign(env, {
      R2_ENABLED: true,
      R2_ACCOUNT_ID: 'acc',
      R2_ACCESS_KEY_ID: 'key',
      R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET_NAME: 'pethood',
      R2_PRIVATE_BUCKET_NAME: 'pethood-privado',
      R2_PUBLIC_BASE_URL: 'https://cdn.pethood.test',
    });
  });

  afterEach(() => {
    Object.assign(env, original);
  });

  it('se suben al bucket privado', async () => {
    const foto = { buffer: Buffer.from('dni'), mimetype: 'image/jpeg' };

    await subirArchivoPrivado(foto, 'documentos-identidad/abc.jpg');

    const comando = enviar.mock.calls[0]?.[0] as PutObjectCommand;
    expect(comando).toBeInstanceOf(PutObjectCommand);
    expect(comando.input).toMatchObject({
      Bucket: 'pethood-privado',
      Key: 'documentos-identidad/abc.jpg',
      ContentType: 'image/jpeg',
    });
    expect(comando.input.CacheControl).toContain('private');
  });

  it('se borran del bucket privado, y si falla no lanza', async () => {
    enviar.mockRejectedValue(new Error('sin red') as never);

    await expect(borrarArchivoPrivado('chats/abc.jpg')).resolves.toBeUndefined();

    const comando = enviar.mock.calls[0]?.[0] as DeleteObjectCommand;
    expect(comando.input).toEqual({ Bucket: 'pethood-privado', Key: 'chats/abc.jpg' });
  });

  it('se leen con un enlace firmado que vence', async () => {
    const enlace = new URL(await enlaceTemporalR2('chats/abc.jpg'));

    expect(enlace.host).toContain('acc.r2.cloudflarestorage.com');
    expect(enlace.href).toContain('pethood-privado');
    expect(enlace.pathname).toMatch(/chats\/abc\.jpg$/);
    expect(enlace.searchParams.get('X-Amz-Signature')).toBeTruthy();
    expect(Number(enlace.searchParams.get('X-Amz-Expires'))).toBeLessThanOrEqual(3600);
  });
});
