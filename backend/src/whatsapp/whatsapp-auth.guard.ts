import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { WhatsappAuthService } from './whatsapp-auth.service';

@Injectable()
export class WhatsappAuthGuard implements CanActivate {
  constructor(private readonly auth: WhatsappAuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const cabecera = request.header('authorization') ?? '';
    const acceso = /^Bearer\s+(\S+)$/i.exec(cabecera);
    if (acceso) this.auth.verificarAcceso(acceso[1]);
    else {
      const clave = request.header('x-api-key');
      if (!clave) throw new UnauthorizedException('Se requiere autenticación.');
      this.auth.verificarClave(clave);
    }
    return true;
  }
}