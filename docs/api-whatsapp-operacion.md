# API de WhatsApp de SIGCOMPRO

Base local: `http://localhost:3001/api/whatsapp/v1`. En producción, el dominio público conserva el prefijo `/api`.

## Configuración

Definir en el entorno del backend:

- `WHATSAPP_API_KEY`: secreto de al menos 32 caracteres. No incluirlo en Git, logs, prompts ni código del bot. Cambiarlo invalida los tokens emitidos.
- `GOOGLE_MAPS_API_KEY`: clave de servidor con Geocoding API habilitada; restringirla a la API y a las IP de salida del backend.

No se debe arrancar el backend de desarrollo apuntándolo a la base productiva para probar estas rutas: el módulo crea tablas de renovación de tokens, metadatos de clientes y direcciones.

## Autenticación

`POST /auth/token` recibe `X-API-Key` y entrega un token Bearer de 15 minutos y un token de renovación de 30 días. `POST /auth/refresh` recibe `{ "token_renovacion": "..." }`; cada token de renovación solo se acepta una vez. Los endpoints protegidos aceptan `Authorization: Bearer <token>` o `X-API-Key`.

Para publicar el servicio se requiere configurar el secreto en el gestor de secretos del entorno y aplicar límites de frecuencia en el gateway o proxy, especialmente a `/auth/token` y `/auth/refresh`.

## Rutas

- `POST /auth/token`, `POST /auth/refresh`
- `GET /puntos-venta`, `GET /puntos-venta/resolver?direccion=...&ciudad=...`
- `GET /productos?punto_venta_id=...`, `POST /cotizaciones`
- `GET /clientes?telefono=...` o búsqueda por documento; `GET /clientes/:clienteId`; `POST /clientes`; `PATCH /clientes/:clienteId`
- `GET /clientes/:clienteId/direcciones`; `POST /clientes/:clienteId/direcciones`; `PATCH /clientes/:clienteId/direcciones/:direccionId`; `DELETE /clientes/:clienteId/direcciones/:direccionId`
- `POST /pedidos`; `GET /pedidos`; `GET /pedidos/:id`; `PATCH /pedidos/:id`; `PUT /pedidos/:id/items`; `POST /pedidos/:id/cancelar`

Con Google Maps configurado, la geocodificación usa la dirección y ciudad completas y asigna el punto activo geográficamente más cercano, sin límite de distancia. Sin clave de Maps se asigna el punto activo de la 93, con `coincidencia: "predeterminada"`, coordenadas y distancia nulas, y advertencias `GOOGLE_MAPS_NO_CONFIGURADO` y `DOMICILIO_POR_CONFIRMAR`. Se utiliza la tarifa base como importe provisional, sujeto a las reglas de domicilio gratis; debe confirmarse porque no hay distancia. Si el punto 93 no está activo o es ambiguo se devuelve `PUNTO_PREDETERMINADO_NO_DISPONIBLE`. Un fallo de Google cuando sí hay clave sigue devolviendo error. El listado incluye también puntos inactivos y su estado. Productos vendidos por kilo requieren `kg` o `lb`; nunca se deduce el peso a partir de unidades. Los precios se consultan en la lista asignada al punto y no se aceptan precios del integrador.

Los pedidos se crean en estado `En proceso`. El precio del domicilio usa la tarifa configurada en el punto. Solo son visibles y modificables pedidos creados por la integración con origen `whatsapp_ia`, incluso en `ultimo_pedido` del cliente; los pedidos internos no aparecen. El origen se conserva si el panel edita el pedido. La API solo permite actualizar método de pago y notas; las transiciones de estado y el total facturado quedan reservados para SIGCOMPRO hasta que exista una credencial/perfil separado de televentas. El valor real de factura, si existe, se expone como `total_final`. Los cambios concurrentes se rechazan para evitar sobrescribir ediciones del panel.

Clientes, direcciones, puntos y productos no se restringen a registros del bot. Se incluyen las direcciones alternas existentes que SIGCOMPRO identifica mediante `<NIT>-N`; su edición actualiza la ficha alterna, mientras que desactivarlas desde esta API solo las oculta en WhatsApp. Las direcciones nuevas adicionales se almacenan en la tabla de la integración y no generan una ficha alterna interna. Conviene verificar en pruebas con datos representativos la convención `<NIT>-N`, que puede ser ambigua con dígitos de verificación.

## Diferencias frente a la propuesta

- La resolución es por dirección y ciudad con Google Maps, no por barrio; `ROOFTOP` y `RANGE_INTERPOLATED` se consideran ubicaciones suficientemente precisas. No se aplica límite de distancia.
- Los identificadores son cadenas; horario, precio base del catálogo, imagen y URL de seguimiento pueden ser `null`.
- Una cotización con unidades incompatibles devuelve el ítem sin calcular. Para crear o reemplazar productos de un pedido es obligatorio resolver todas las cantidades; no se crean pedidos con ítems pendientes.
- El estado inicial es `En proceso`, no `pendiente_confirmacion`. Se calcula el domicilio según la tarifa del punto y se incluye en el total.
- `PATCH /pedidos/:id` admite únicamente `metodo_pago` y `notas_cliente`. No admite cambiar dirección, fecha, franja, estado ni total final; reemplazar ítems y cancelar solo es posible antes de que el pedido avance más allá de producción. No se implementó una credencial de televentas con privilegios distintos.
- Las direcciones creadas por la integración no aparecen automáticamente como direcciones alternas en el módulo interno. `ultimo_uso` no se actualiza al crear un pedido.
- El listado de pedidos limita los resultados a 100 y no tiene paginación; la creación no dispone de clave de idempotencia para reintentos.

## Pruebas

`node --test backend/scripts/verificar-whatsapp.js` recorre las 20 rutas en un servidor Nest local con servicios simulados, además de pruebas de lógica, alcance, rollback y conservación de datos con pool simulado. No prueba consultas SQL reales, transacciones PostgreSQL reales ni llamadas reales a Google Maps. Estas verificaciones deben realizarse en un entorno de pruebas con base independiente antes de publicar.

## Estado de publicación

Estas rutas están implementadas en el backend, pero no se han desplegado ni habilitado en Internet. Antes de activarlas, configurar secretos y Google Maps, habilitar límites de frecuencia en el gateway, validar el modelo de direcciones con operaciones y probar en un entorno con base de datos no productiva. El despliegue no forma parte de este cambio.
