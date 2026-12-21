import { Body, Controller, Get, HttpCode, Post, Query, UseFilters, UseGuards } from '@nestjs/common';
import { WhatsappAuthGuard } from './whatsapp-auth.guard';
import { WhatsappCatalogoService } from './whatsapp-catalogo.service';
import { WhatsappErrorFilter } from './whatsapp-error.filter';

@Controller('whatsapp/v1')
@UseGuards(WhatsappAuthGuard)
@UseFilters(WhatsappErrorFilter)
export class WhatsappCatalogoController {
  constructor(private readonly catalogo: WhatsappCatalogoService) {}

  @Get('puntos-venta')
  puntos() { return this.catalogo.listarPuntos(); }

  @Get('puntos-venta/resolver')
  resolver(@Query('direccion') direccion?: string, @Query('ciudad') ciudad?: string) { return this.catalogo.resolver(direccion, ciudad); }

  @Get('productos')
  productos(@Query('punto_venta_id') punto?: string, @Query('q') consulta?: string, @Query('limite') limite?: string) { return this.catalogo.buscarProductos(punto, consulta, limite); }

  @Post('cotizaciones')
  @HttpCode(200)
  cotizar(@Body() body: { punto_venta_id?: string; items?: unknown }) { return this.catalogo.cotizar(body?.punto_venta_id, body?.items); }
}