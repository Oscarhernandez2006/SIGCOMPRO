import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query, UseFilters, UseGuards } from '@nestjs/common';
import { WhatsappAuthGuard } from './whatsapp-auth.guard';
import { WhatsappErrorFilter } from './whatsapp-error.filter';
import { WhatsappPedidosService } from './whatsapp-pedidos.service';

@Controller('whatsapp/v1/pedidos')
@UseGuards(WhatsappAuthGuard)
@UseFilters(WhatsappErrorFilter)
export class WhatsappPedidosController {
  constructor(private readonly pedidos: WhatsappPedidosService) {}

  @Post()
  crear(@Body() datos: unknown) {
    return this.pedidos.crear(datos);
  }

  @Get()
  listar(@Query() filtros: Record<string, string>) {
    return this.pedidos.listar(filtros);
  }

  @Get(':id')
  obtener(@Param('id') id: string) {
    return this.pedidos.obtener(id);
  }

  @Patch(':id')
  actualizar(@Param('id') id: string, @Body() datos: unknown) {
    return this.pedidos.actualizar(id, datos);
  }

  @Put(':id/items')
  reemplazarItems(@Param('id') id: string, @Body() datos: unknown) {
    return this.pedidos.reemplazarItems(id, datos);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  cancelar(@Param('id') id: string, @Body() datos: unknown) {
    return this.pedidos.cancelar(id, datos);
  }
}