import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class WhatsappErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(WhatsappErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const estado = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const cuerpo = error instanceof HttpException ? error.getResponse() : null;
    if (typeof cuerpo === 'object' && cuerpo !== null && 'error' in cuerpo && typeof cuerpo.error === 'object') {
      response.status(estado).json(cuerpo);
      return;
    }
    if (estado >= 500) this.logger.error(error instanceof Error ? error.stack : String(error));
    const mensaje = estado >= 500 ? 'No fue posible procesar la solicitud.' : typeof cuerpo === 'object' && cuerpo !== null && 'message' in cuerpo ? cuerpo.message : typeof cuerpo === 'string' ? cuerpo : 'Solicitud inválida.';
    const codigo = estado === 400 ? 'DATOS_INVALIDOS' : estado === 401 ? 'NO_AUTORIZADO' : estado === 403 ? 'PROHIBIDO' : estado === 404 ? 'NO_ENCONTRADO' : estado === 409 ? 'CONFLICTO' : estado === 422 ? 'REGLA_NEGOCIO' : 'ERROR_INTERNO';
    response.status(estado).json({ error: { codigo, mensaje: Array.isArray(mensaje) ? mensaje.join(', ') : mensaje } });
  }
}