import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { ClientesModule } from './clientes/clientes.module';
import { UbicacionesModule } from './ubicaciones/ubicaciones.module';
import { PuntosVentaModule } from './puntos-venta/puntos-venta.module';
import { ProductosModule } from './productos/productos.module';
import { PedidosModule } from './pedidos/pedidos.module';
import { CotizacionesModule } from './cotizaciones/cotizaciones.module';
import { CongeladosModule } from './congelados/congelados.module';
import { ConfiguracionModule } from './configuracion/configuracion.module';
import { MotivosModule } from './motivos/motivos.module';
import { ProvisioningModule } from './provisioning/provisioning.module';
import { MenuModule } from './menu/menu.module';
import { CreditoEmpleadosModule } from './credito-empleados/credito-empleados.module';
import { TiendaEmpleadosModule } from './tienda-empleados/tienda-empleados.module';
import { LiquidacionVariableModule } from './liquidacion-variable/liquidacion-variable.module';
import { MachineLearningModule } from './machine-learning/machine-learning.module';
import { ChatModule } from './chat/chat.module';
import { RunErrandsModule } from './run-errands/run-errands.module';
import { ExtensionesModule } from './extensiones/extensiones.module';
import { DireccionesModule } from './direcciones/direcciones.module';
import { PlanesModule } from './planes/planes.module';
import { AlmuerzosModule } from './almuerzos/almuerzos.module';
import { NovedadesModule } from './novedades/novedades.module';
import { IncumplimientosModule } from './incumplimientos/incumplimientos.module';
import { SiesaModule } from './siesa/siesa.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    AuthModule,
    ClientesModule,
    UbicacionesModule,
    PuntosVentaModule,
    ProductosModule,
    PedidosModule,
    CotizacionesModule,
    CongeladosModule,
    ConfiguracionModule,
    MotivosModule,
    ProvisioningModule,
    MenuModule,
    CreditoEmpleadosModule,
    TiendaEmpleadosModule,
    LiquidacionVariableModule,
    MachineLearningModule,
    ChatModule,
    RunErrandsModule,
    ExtensionesModule,
    DireccionesModule,
    PlanesModule,
    AlmuerzosModule,
    NovedadesModule,
    IncumplimientosModule,
    SiesaModule,
    WhatsappModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
