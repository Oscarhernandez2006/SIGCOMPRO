import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseFilters, UseGuards } from '@nestjs/common';
import { WhatsappAuthGuard } from './whatsapp-auth.guard';
import { WhatsappClientesService } from './whatsapp-clientes.service';
import { WhatsappErrorFilter } from './whatsapp-error.filter';

@Controller('whatsapp/v1/clientes')
@UseGuards(WhatsappAuthGuard)
@UseFilters(WhatsappErrorFilter)
export class WhatsappClientesController {
  constructor(private readonly clientes: WhatsappClientesService) {}

  @Get()
  buscar(@Query('telefono') telefono?: string, @Query('tipo_documento') tipo?: string, @Query('numero_documento') documento?: string) { return this.clientes.buscar(telefono, tipo, documento); }

  @Get(':clienteId/direcciones')
  direcciones(@Param('clienteId') id: string) { return this.clientes.listarDirecciones(id); }

  @Post(':clienteId/direcciones')
  crearDireccion(@Param('clienteId') id: string, @Body() body: Parameters<WhatsappClientesService['crearDireccion']>[1]) { return this.clientes.crearDireccion(id, body); }

  @Delete(':clienteId/direcciones/:direccionId')
  desactivarDireccion(@Param('clienteId') id: string, @Param('direccionId') direccionId: string) { return this.clientes.desactivarDireccion(id, direccionId); }

  @Patch(':clienteId/direcciones/:direccionId')
  actualizarDireccion(@Param('clienteId') id: string, @Param('direccionId') direccionId: string, @Body() body: Parameters<WhatsappClientesService['actualizarDireccion']>[2]) { return this.clientes.actualizarDireccion(id, direccionId, body); }

  @Get(':clienteId')
  obtener(@Param('clienteId') id: string) { return this.clientes.obtener(id); }

  @Patch(':clienteId')
  actualizar(@Param('clienteId') id: string, @Body() body: Parameters<WhatsappClientesService['actualizarCliente']>[1]) { return this.clientes.actualizarCliente(id, body); }

  @Post()
  crear(@Body() body: Parameters<WhatsappClientesService['crear']>[0]) { return this.clientes.crear(body); }
}