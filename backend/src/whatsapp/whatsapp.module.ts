import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ProductosModule } from '../productos/productos.module';
import { PuntosVentaModule } from '../puntos-venta/puntos-venta.module';
import { PedidosModule } from '../pedidos/pedidos.module';
import { WhatsappAuthController } from './whatsapp-auth.controller';
import { WhatsappAuthGuard } from './whatsapp-auth.guard';
import { WhatsappAuthService } from './whatsapp-auth.service';
import { WhatsappCatalogoController } from './whatsapp-catalogo.controller';
import { WhatsappCatalogoService } from './whatsapp-catalogo.service';
import { WhatsappClientesController } from './whatsapp-clientes.controller';
import { WhatsappClientesService } from './whatsapp-clientes.service';
import { WhatsappPedidosController } from './whatsapp-pedidos.controller';
import { WhatsappPedidosService } from './whatsapp-pedidos.service';

@Module({
  imports: [ProductosModule, PuntosVentaModule, PedidosModule, JwtModule.register({})],
  controllers: [WhatsappAuthController, WhatsappCatalogoController, WhatsappClientesController, WhatsappPedidosController],
  providers: [WhatsappAuthService, WhatsappAuthGuard, WhatsappCatalogoService, WhatsappClientesService, WhatsappPedidosService],
})
export class WhatsappModule {}