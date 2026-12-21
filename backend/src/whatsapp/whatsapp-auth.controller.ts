import { Body, Controller, Headers, HttpCode, Post, UseFilters } from '@nestjs/common';
import { WhatsappAuthService } from './whatsapp-auth.service';
import { WhatsappErrorFilter } from './whatsapp-error.filter';

@Controller('whatsapp/v1/auth')
@UseFilters(WhatsappErrorFilter)
export class WhatsappAuthController {
  constructor(private readonly auth: WhatsappAuthService) {}

  @Post('token')
  @HttpCode(200)
  token(@Headers('x-api-key') clave: string) {
    return this.auth.iniciar(clave);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() body: { token_renovacion?: string }) {
    return this.auth.renovar(body?.token_renovacion);
  }
}