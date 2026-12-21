import { Injectable, OnModuleInit, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Inject } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../database/database.module';

const EMISOR = 'sigcompro-whatsapp';
const VIGENCIA_ACCESO = 15 * 60;
const VIGENCIA_RENOVACION = 30 * 24 * 60 * 60;

@Injectable()
export class WhatsappAuthService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool, private readonly config: ConfigService, private readonly jwt: JwtService) {}

  async onModuleInit() {
    await this.pool.query(`CREATE TABLE IF NOT EXISTS whatsapp_tokens_renovacion (
      token_hash text PRIMARY KEY, expira_en timestamptz NOT NULL, usado_en timestamptz NULL
    )`);
    await this.pool.query('CREATE INDEX IF NOT EXISTS whatsapp_tokens_expira_idx ON whatsapp_tokens_renovacion(expira_en)');
  }

  private claveIntegracion(): string {
    const clave = this.config.get<string>('WHATSAPP_API_KEY')?.trim() ?? '';
    if (clave.length < 32) throw new ServiceUnavailableException('Integración de WhatsApp no configurada.');
    return clave;
  }

  private secreto(tipo: 'acceso' | 'renovacion'): string {
    return createHmac('sha256', this.claveIntegracion()).update(`sigcompro-whatsapp:${tipo}`).digest('hex');
  }

  private hash(valor: string): string {
    return createHash('sha256').update(valor).digest('hex');
  }

  async iniciar(clave: unknown) {
    this.verificarClave(clave);
    return this.emitir();
  }

  verificarClave(clave: unknown): void {
    const configurada = this.claveIntegracion();
    const entrada = typeof clave === 'string' ? clave : '';
    const esperado = createHash('sha256').update(configurada).digest();
    const recibido = createHash('sha256').update(entrada).digest();
    if (!timingSafeEqual(esperado, recibido)) throw new UnauthorizedException('Credenciales inválidas.');
  }

  async renovar(token: unknown) {
    if (typeof token !== 'string' || !token) throw new UnauthorizedException('Token de renovación inválido.');
    try {
      const datos = this.jwt.verify<{ tipo: string; jti: string }>(token, { secret: this.secreto('renovacion'), issuer: EMISOR, audience: EMISOR, algorithms: ['HS256'] });
      if (datos.tipo !== 'renovacion' || typeof datos.jti !== 'string') throw new Error('Tipo inválido');
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new UnauthorizedException('Token de renovación inválido o vencido.');
    }
    const conexion = await this.pool.connect();
    try {
      await conexion.query('BEGIN');
      const resultado = await conexion.query(
        `UPDATE whatsapp_tokens_renovacion SET usado_en = now()
          WHERE token_hash = $1 AND usado_en IS NULL AND expira_en > now() RETURNING token_hash`,
        [this.hash(token)],
      );
      if (!resultado.rowCount) throw new UnauthorizedException('Token de renovación inválido o ya utilizado.');
      const nuevaSesion = await this.emitir(conexion);
      await conexion.query('COMMIT');
      return nuevaSesion;
    } catch (error) {
      await conexion.query('ROLLBACK');
      throw error;
    } finally { conexion.release(); }
  }

  verificarAcceso(token: string): void {
    try {
      const datos = this.jwt.verify<{ tipo: string }>(token, { secret: this.secreto('acceso'), issuer: EMISOR, audience: EMISOR, algorithms: ['HS256'] });
      if (datos.tipo !== 'acceso') throw new Error('Tipo inválido');
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new UnauthorizedException('Token de acceso inválido o vencido.');
    }
  }

  private async emitir(conexion: Pool | PoolClient = this.pool) {
    const opciones = { issuer: EMISOR, audience: EMISOR, algorithm: 'HS256' as const };
    const acceso = this.jwt.sign({ tipo: 'acceso', jti: randomBytes(16).toString('hex') }, { ...opciones, secret: this.secreto('acceso'), expiresIn: VIGENCIA_ACCESO });
    const renovacion = this.jwt.sign({ tipo: 'renovacion', jti: randomBytes(32).toString('hex') }, { ...opciones, secret: this.secreto('renovacion'), expiresIn: VIGENCIA_RENOVACION });
    await conexion.query('INSERT INTO whatsapp_tokens_renovacion(token_hash, expira_en) VALUES ($1, now() + ($2 * interval \'1 second\'))', [this.hash(renovacion), VIGENCIA_RENOVACION]);
    return { token_acceso: acceso, tipo: 'Bearer', expira_en: VIGENCIA_ACCESO, token_renovacion: renovacion, renovacion_expira_en: VIGENCIA_RENOVACION };
  }
}