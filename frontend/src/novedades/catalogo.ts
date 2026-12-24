/**
 * Novedades de SIGCOMPRO que se presentan a "administrador app" y
 * "desarrollador" la primera vez que entran tras una actualización.
 *
 * Al subir cambios: agregar una versión NUEVA al final (id único, p. ej. la
 * fecha "2026-11-08"; si hay dos el mismo día, "2026-11-08b"). Cada novedad
 * apunta a una animación de `components/novedades/demos` por su clave `demo`.
 * Los `pasos` de la animación resaltan los `puntos` por índice.
 */

export type DemoNovedad =
  | "fundacion"
  | "validar-cedula"
  | "importar-excel"
  | "replicas"
  | "reenviar-drivin"
  | "menu-perfil"
  | "kilos-comanda"
  | "orden-alternas"
  | "no-gestionado"
  | "sync-direcciones"
  | "cerrar-scroll"
  | "filtro-posteriores"
  | "tipo-factura"
  | "aviso-riesgo"
  | "responsable-auto"
  | "pedido-vs-facturado"
  | "detalle-pedido"
  | "viveres-extras"
  | "validar-guardar"
  | "cliente-no-confiable"
  | "factura-despacho"
  | "registro-incumplimiento"
  | "numero-aprobacion"
  | "pdv-incumplimientos"
  | "validar-solo-nuevos"
  | "cedula-no-existe"
  | "permiso-productos"
  | "boton-extension"
  | "rechazados-historicos"
  | "estado-alerta-despacho"
  | "fecha-ultimas-compras"
  | "permisos-horizontal"
  | "lista-precios-93"
  | "factura-siesa"
  | "co-cia-puntos"
  | "motivo-sin-gestion"
  | "factura-compartida"
  | "factura-manual"
  | "run-errands-cliente-esquema"
  | "run-errands-seguimiento"
  | "run-errands-selectores"
  | "run-errands-sync"
  | "run-errands-posteriores"
  | "api-whatsapp"
  | "api-whatsapp-93"
  | "solo-ver-reimprimir"
  | "kilos-cards"
  | "menu-informes"
  | "columnas-clientes"
  | "referencia-casa"
  | "ruta-drivin";

export interface Novedad {
  id: string;
  modulo: string;
  titulo: string;
  resumen: string;
  puntos: string[];
  nota?: string;
  demo: DemoNovedad;
}

export interface VersionNovedades {
  version: string;
  /** Fecha legible de la actualización. */
  fecha: string;
  novedades: Novedad[];
}

export const NOVEDADES: VersionNovedades[] = [
  {
    version: "2026-11-08",
    fecha: "8 de noviembre de 2026",
    novedades: [
      {
        id: "fundacion",
        modulo: "Clientes · Despacho",
        titulo: "Nueva clasificación: Fundación",
        resumen:
          "Los clientes ahora pueden ser Hogar, HORECA o Fundación. Las fundaciones reciben pedidos en sus direcciones alternas desde Despacho.",
        puntos: [
          "En Clientes → Editar, la sección Clasificación tiene la nueva opción «Fundación» (es excluyente con Hogar y HORECA).",
          "Al marcar el código original, TODAS sus direcciones alternas (NIT-1, NIT-2, …) quedan como fundación automáticamente. Si se desmarca, se quita de todas.",
          "En Despacho, el botón «Puntos de envío» ahora solo aparece en pedidos de clientes Fundación.",
        ],
        nota: "Las direcciones alternas que se creen después heredan la clasificación de su código original.",
        demo: "fundacion",
      },
      {
        id: "validar-cedula",
        modulo: "Clientes · Pedidos",
        titulo: "Validar cédula: aviso de posible estafa",
        resumen:
          "Cuando ADRES no encuentra la cédula, la validación ya no se queda cargando: avisa de inmediato y te deja corregirla.",
        puntos: [
          "Si la cédula no existe en ADRES, se muestra en rojo «no existe — posible estafa».",
          "Confirma el número con el cliente antes de continuar con el pedido.",
          "«Corregir la cédula» cierra la validación y vuelve al formulario para escribirla y validar otra vez.",
        ],
        nota: "Si ADRES no responde en 30 segundos, la consulta se cancela sola y puedes reintentar o escribir los datos a mano. Actualiza la extensión a la versión 1.9.0 cuando SIGCOMPRO lo pida.",
        demo: "validar-cedula",
      },
      {
        id: "importar-excel",
        modulo: "Clientes",
        titulo: "Importar Excel ahora sí aplica tus correcciones",
        resumen:
          "Descarga la base de clientes, corrígela en Excel y vuelve a subirla: los cambios se guardan.",
        puntos: [
          "Descarga el archivo con «Descargar Excel».",
          "Corrige lo que necesites: nombres, apellidos, dirección, teléfono, correo, HORECA, Fundación, días de despacho o Lat/Lng.",
          "Súbelo con «Importar DB»: se aplican todas las correcciones, incluso de mayúsculas y tildes.",
          "Si solo cambia el formato se conservan las coordenadas; si cambia la dirección, el cliente queda «sin verificar». El punto de venta no se modifica.",
        ],
        demo: "importar-excel",
      },
      {
        id: "replicas",
        modulo: "Despacho",
        titulo: "Réplicas en orden: una a la vez",
        resumen:
          "Para no acumular réplicas sin asignar en Drivin, la siguiente réplica se libera solo cuando la anterior ya fue asignada.",
        puntos: [
          "Mientras la réplica anterior esté «En espera» en Drivin, el botón de la siguiente queda bloqueado.",
          "Cuando Drivin la asigna (domiciliario o estado de entrega), se libera la siguiente réplica.",
          "Así cada réplica llega a Drivin en orden y nada queda sin asignar.",
        ],
        demo: "replicas",
      },
      {
        id: "reenviar-drivin",
        modulo: "Despacho",
        titulo: "«Reenviar a Drivin» solo para administración",
        resumen:
          "El reenvío manual de un pedido a Drivin quedó reservado para Administrador App y Desarrollador.",
        puntos: [
          "Los demás usuarios de Despacho ya no ven el botón «Reenviar a Drivin».",
          "Administrador App y Desarrollador lo siguen viendo cuando una comanda facturada no aparece en Drivin.",
          "El servidor también bloquea el reenvío si se intenta desde otro rol.",
        ],
        nota: "Los envíos automáticos a Drivin y las réplicas no cambian: siguen funcionando para todos.",
        demo: "reenviar-drivin",
      },
    ],
  },
  {
    version: "2026-11-09",
    fecha: "9 de noviembre de 2026",
    novedades: [
      {
        id: "menu-perfil",
        modulo: "General",
        titulo: "Vuelve a ver las novedades cuando quieras",
        resumen: "El menú de perfil tiene la opción «Novedades» para repasar, por fecha, las funciones nuevas con sus animaciones.",
        puntos: [
          "Haz clic en tu avatar (las iniciales arriba a la derecha).",
          "En el menú que se abre, elige «Novedades»: aparece la lista de actualizaciones por fecha.",
          "Selecciona la fecha que quieres repasar y se muestran solo las novedades de ese día, con su animación.",
        ],
        demo: "menu-perfil",
      },
      {
        id: "kilos-comanda",
        modulo: "Pedidos · Despacho",
        titulo: "Total de kilos en la comanda",
        resumen: "La comanda impresa ahora muestra cuántos kilos lleva el pedido en total, en kilos y en libras.",
        puntos: [
          "Imprime la comanda como siempre.",
          "Debajo del Total en pesos sale la línea «Total kilos».",
          "Suma los productos por kilo y el peso de los de unidad (según su descripción o el peso variable digitado).",
        ],
        nota: "Si el pedido no tiene productos con peso, la línea no se imprime.",
        demo: "kilos-comanda",
      },
      {
        id: "orden-alternas",
        modulo: "Pedidos · Clientes",
        titulo: "Direcciones alternas en orden",
        resumen: "Al buscar por cédula o NIT, el código original y sus direcciones alternas salen en orden numérico.",
        puntos: [
          "Digita la cédula o el NIT en Nuevo pedido o en el menú Clientes.",
          "Primero sale el código original y después sus alternas: -1, -2, -3…",
          "La -10 ya no aparece pegada a la -1: va después de la -9, como debe ser.",
        ],
        nota: "Si buscas por nombre se sigue ordenando por nombre, y dentro del mismo nombre las alternas también van en orden.",
        demo: "orden-alternas",
      },
      {
        id: "no-gestionado",
        modulo: "Despacho · Administración",
        titulo: "Marcar pedidos no gestionados e informe de incumplimientos",
        resumen:
          "Al cierre del turno puedes registrar los pedidos que quedaron sin gestionar, asignarlos al responsable y generar un informe PDF con la evidencia.",
        puntos: [
          "Desde las 8:00 p. m., los pedidos sin finalizar (pendientes, atrasados, retenidos, en producción, alistados, facturados, despachados o en tránsito) muestran la bandera «Marcar no gestionado» en la esquina de la fila.",
          "Eliges a la persona responsable del punto, el motivo y describes lo ocurrido. Se guarda una foto de la fila y una copia fija del pedido.",
          "El pedido queda sellado con la bandera roja «No gestionado» ese día (no se puede marcar dos veces).",
          "En el avatar → «Incumplimientos del personal» eliges a la persona, filtras el periodo y generas el informe PDF para gerencia.",
        ],
        nota: "Solo Administrador App y Desarrollador pueden marcar pedidos y ver los informes.",
        demo: "no-gestionado",
      },
      {
        id: "sync-direcciones",
        modulo: "Direcciones",
        titulo: "Direcciones sincronizadas con Drivin",
        resumen:
          "Importa el Excel exportado de Drivin, corrige en SIGCOMPRO y exporta para volver a cargarlo a Drivin.",
        puntos: [
          "«Importar Excel» con el archivo exportado de Drivin.",
          "Los códigos nuevos entran sin amarillo; los existentes sin corregir se actualizan con lo de Drivin y los corregidos (amarillos) se respetan.",
          "Las direcciones que ya no vienen en Drivin se eliminan, previa confirmación con el conteo.",
          "Al terminar de corregir, «Exportar Excel» genera el archivo con las 66 columnas para cargarlo a Drivin.",
        ],
        nota: "Importa siempre el export COMPLETO de Drivin: si el archivo trae solo una parte, las demás se eliminarían.",
        demo: "sync-direcciones",
      },
      {
        id: "cerrar-scroll",
        modulo: "Despacho · Cuadre de caja",
        titulo: "Las fichas flotantes se cierran solas al hacer scroll",
        resumen:
          "La ficha del cliente en Despacho y el detalle del consecutivo en Cuadre de caja se cierran cuando salen de la pantalla.",
        puntos: [
          "Abre la ficha haciendo clic en el nombre del cliente (o en el consecutivo en Cuadre de caja).",
          "Si haces scroll y la ficha sale por completo de la vista, se cierra automáticamente.",
          "Al volver arriba ya no queda abierta tapando otros pedidos.",
        ],
        demo: "cerrar-scroll",
      },
    ],
  },
  {
    version: "2026-11-11",
    fecha: "11 de noviembre de 2026",
    novedades: [
      {
        id: "responsable-auto",
        modulo: "Despacho · Incumplimientos",
        titulo: "Responsable automático y anular desde el registro",
        resumen:
          "Al marcar un pedido no gestionado, SIGCOMPRO elige solo a la persona responsable y puedes anular el pedido desde la misma ventana.",
        puntos: [
          "Al abrir «Marcar no gestionado» el responsable ya viene seleccionado, con la explicación de por qué.",
          "Reglas: quien asignó el porcionador (en producción/alistado); quien facturó y no asignó en Drivin; si no, la persona del punto con la última actividad del turno.",
          "«Anular pedido» (abajo a la izquierda) pide el motivo y anula el pedido ahí mismo.",
        ],
        nota: "Puedes cambiar la persona si hace falta; el informe indica si fue asignación automática o manual.",
        demo: "responsable-auto",
      },
      {
        id: "filtro-posteriores",
        modulo: "Pedidos",
        titulo: "Filtro de pedidos posteriores",
        resumen: "Un botón junto a «Hoy» muestra solo los pedidos programados para días siguientes.",
        puntos: [
          "El botón «Posteriores» indica cuántos pedidos programados hay en el punto.",
          "Al activarlo la lista muestra solo esos pedidos (la búsqueda sigue funcionando).",
          "Tócalo de nuevo, elige un día o «Limpiar» para volver a la lista normal.",
        ],
        demo: "filtro-posteriores",
      },
      {
        id: "tipo-factura",
        modulo: "Pedidos",
        titulo: "Tipo de factura en la comanda",
        resumen: "En Entrega y pago puedes marcar Factura Electrónica o Consumidor Final y sale impreso en la comanda.",
        puntos: [
          "Debajo de Domicilio / Recoge elige «Factura Electrónica» o «Consumidor Final» (opcional; clic de nuevo para quitarlo).",
          "Los botones del método de pago ahora son más compactos.",
          "La comanda impresa muestra el tipo de factura en OBSERVACIÓN; si no se marca, no sale nada.",
        ],
        demo: "tipo-factura",
      },
      {
        id: "aviso-riesgo",
        modulo: "Despacho",
        titulo: "Puedes ocultar el aviso de pedidos en riesgo",
        resumen: "El aviso flotante de pedidos en riesgo tiene nuevo diseño y una X para ocultarlo.",
        puntos: [
          "El aviso muestra el número de pedidos en riesgo; al tocarlo abre el detalle.",
          "La X lo oculta.",
          "Solo vuelve a aparecer si entra un pedido nuevo en riesgo.",
        ],
        demo: "aviso-riesgo",
      },
    ],
  },
  {
    version: "2026-11-15",
    fecha: "15 de noviembre de 2026",
    novedades: [
      {
        id: "pedido-vs-facturado",
        modulo: "Informes",
        titulo: "Pedido vs facturado (Siesa)",
        resumen:
          "Nueva pestaña en el reporte de productos: cada pedido con su factura de Siesa, el valor del pedido y el valor facturado.",
        puntos: [
          "En el reporte de productos elige la pestaña «Pedido vs facturado».",
          "Una fila por pedido: comanda, cliente, factura de Siesa, valor del pedido, valor facturado, diferencia y resultado (coincide, con diferencia, no encontrada…).",
          "Haz clic en un pedido para ver producto por producto lo pedido contra lo facturado. El Excel trae las dos vistas.",
        ],
        nota: "Las facturas se traen solas de Siesa cada 5 minutos. El reporte de productos por cliente ahora carga el último mes y solo se genera al pulsar «Generar» (más rápido).",
        demo: "pedido-vs-facturado",
      },
      {
        id: "detalle-pedido",
        modulo: "Pedidos · Despacho",
        titulo: "Detalle del pedido más completo",
        resumen: "Al ver un pedido (ojito) salen el vendedor en un solo dato, la nota del pedido y el total de kilos.",
        puntos: [
          "Vendedor: cédula y nombre en un solo dato.",
          "Nota del pedido: la observación y el tipo de factura elegido.",
          "Total de kilos (y libras) junto al total del pedido. En Despacho, la alerta de pedidos vencidos es más ancha y muestra solo el número de comanda.",
        ],
        demo: "detalle-pedido",
      },
      {
        id: "viveres-extras",
        modulo: "Lista de precios",
        titulo: "Víveres ya no salen en Cortes de Res",
        resumen: "En el listado de precios, los productos de Víveres ahora van en la hoja Extras.",
        puntos: [
          "Antes masas, arepas, miel o bollos aparecían en la hoja «Cortes de Res».",
          "Ahora la hoja de Res solo trae cortes de res y los víveres salen en «Extras».",
        ],
        demo: "viveres-extras",
      },
    ],
  },
  {
    version: "2026-11-21",
    fecha: "21 de noviembre de 2026",
    novedades: [
      {
        id: "validar-guardar",
        modulo: "Clientes · Pedidos",
        titulo: "La cédula se valida sola al guardar",
        resumen: "Si no usaron «Validar», al pulsar Guardar se abre la validación de la cédula automáticamente.",
        puntos: [
          "Al guardar un cliente sin haber validado, se abre sola la ventana «Validar cédula».",
          "«Confirmar» pone el nombre validado y guarda. Si es un NIT de empresa, «Cancelar y guardar» guarda sin validar.",
          "Los clientes guardados en MAYÚSCULAS se muestran y guardan con mayúscula inicial al editarlos.",
        ],
        demo: "validar-guardar",
      },
      {
        id: "cliente-no-confiable",
        modulo: "Clientes · Pedidos",
        titulo: "Marca de cliente no confiable",
        resumen: "Si el nombre no corresponde a la cédula, se puede marcar al cliente como no confiable y se avisa al tomarle pedidos.",
        puntos: [
          "La validación avisa cuando el nombre registrado no corresponde a la cédula.",
          "«Marcar cliente no confiable» conserva sus datos y guarda el motivo.",
          "En Nuevo pedido, al digitar la cédula, el cliente sale con la etiqueta roja «No confiable» y el motivo.",
        ],
        nota: "La marca se puede quitar desde Editar cliente con «Quitar marca».",
        demo: "cliente-no-confiable",
      },
      {
        id: "factura-despacho",
        modulo: "Despacho",
        titulo: "Número y valor de factura sin cambios accidentales",
        resumen: "El valor de la factura ya no tiene flechas y el número ya no se cambia solo al pasar al otro campo.",
        puntos: [
          "El N° de factura y el valor se guardan al salir del campo (clic afuera, Tab o Enter).",
          "El valor ya no tiene flechas ni cambia con la rueda del mouse.",
          "«Facturado» sigue funcionando igual: guarda lo escrito y valida.",
        ],
        demo: "factura-despacho",
      },
      {
        id: "registro-incumplimiento",
        modulo: "Despacho · Incumplimientos",
        titulo: "Registro de incumplimiento más claro",
        resumen: "Al anular desde el registro, el motivo se elige a mano y el botón indica qué falta para confirmar.",
        puntos: [
          "Al activar «Anular pedido», el motivo de anulación arranca vacío: hay que elegirlo.",
          "Junto al botón aparece lo que falta (por ejemplo, la descripción de mínimo 10 caracteres).",
          "Con la anulación activada el botón dice «Registrar y anular».",
        ],
        demo: "registro-incumplimiento",
      },
    ],
  },
  {
    version: "2026-11-21b",
    fecha: "21 de noviembre de 2026",
    novedades: [
      {
        id: "numero-aprobacion",
        modulo: "Cuadre de caja",
        titulo: "Nueva columna No. Aprob.",
        resumen: "En el cuadre se digita el número con que se aprobó cada transferencia.",
        puntos: [
          "Junto a «Método de pago» está la columna «No. Aprob.»: se digita y se guarda al salir del campo.",
          "Queda guardado en el pedido y sale también en el reporte impreso del cuadre.",
          "Solo se digita en pagos por transferencia o mixtos; los demás muestran «—».",
        ],
        demo: "numero-aprobacion",
      },
      {
        id: "pdv-incumplimientos",
        modulo: "Incumplimientos",
        titulo: "Punto de venta en el resumen",
        resumen: "En «Personas con más incumplimientos» se ve el punto de venta de cada persona.",
        puntos: [
          "Al lado del nombre aparece el PDV donde ocurrieron sus incumplimientos.",
          "Si fueron en varios puntos, se muestran todos (según el rango de fechas elegido).",
        ],
        demo: "pdv-incumplimientos",
      },
    ],
  },
  {
    version: "2026-11-21c",
    fecha: "21 de noviembre de 2026",
    novedades: [
      {
        id: "validar-solo-nuevos",
        modulo: "Clientes",
        titulo: "Validación automática solo para clientes nuevos",
        resumen: "Al editar un cliente ya no se abre sola la validación de cédula.",
        puntos: [
          "Al entrar a «Editar cliente» ya no arranca la validación.",
          "Guardar un cliente existente guarda directo; la validación al guardar queda solo para clientes nuevos.",
        ],
        nota: "El botón «Validar» sigue disponible para validar a mano cuando se quiera.",
        demo: "validar-solo-nuevos",
      },
      {
        id: "cedula-no-existe",
        modulo: "Clientes · Validar cédula",
        titulo: "Cédula que no existe: aviso y cliente en riesgo",
        resumen: "Si ADRES no encuentra la cédula o no responde, se puede marcar al cliente como no confiable desde la misma ventana.",
        puntos: [
          "La extensión (v1.10.0) detecta mejor cuando ADRES no encuentra la cédula y muestra el aviso rojo.",
          "Nuevo botón «Marcar cliente no confiable» en el aviso, también cuando ADRES no responde.",
          "El cliente queda con la etiqueta «No confiable» y el motivo, y se avisa al tomarle pedidos.",
        ],
        nota: "Actualiza la extensión con «Instalar extensión» para tener la detección nueva.",
        demo: "cedula-no-existe",
      },
    ],
  },
  {
    version: "2026-11-21d",
    fecha: "21 de noviembre de 2026",
    novedades: [
      {
        id: "permiso-productos",
        modulo: "Usuarios · Productos y precios",
        titulo: "Permiso de Productos y precios",
        resumen: "Ya se puede dar acceso a Productos y precios a supervisores y otros roles desde sus permisos.",
        puntos: [
          "En Permisos → Módulos operativos aparece «Productos y precios».",
          "El sub-permiso «Marcar productos agotados / disponibles» habilita los botones Agotado/Disponible.",
          "Quien lo tenga ve «Productos y precios» en su menú; «Sincronizar» solo sale con el permiso de sincronizar lista de precios.",
        ],
        nota: "También: si ADRES no encuentra una cédula se avisa que no aparece (puede ser real sin afiliación a salud), no que es falsa.",
        demo: "permiso-productos",
      },
    ],
  },
  {
    version: "2026-11-21e",
    fecha: "21 de noviembre de 2026",
    novedades: [
      {
        id: "boton-extension",
        modulo: "Clientes · Validar cédula",
        titulo: "Botón para instalar o actualizar la extensión",
        resumen: "Junto a «Validar» aparece «Instalar extensión» o «Actualizar extensión» cuando hace falta.",
        puntos: [
          "Sale si el navegador no tiene la extensión o tiene una versión vieja.",
          "Abre una ventana con la versión instalada y la nueva, la descarga del .zip y los pasos; se cierra sola al detectarla.",
        ],
        demo: "boton-extension",
      },
    ],
  },
  {
    version: "2026-11-22",
    fecha: "22 de noviembre de 2026",
    novedades: [
      {
        id: "rechazados-historicos",
        modulo: "Pedidos",
        titulo: "Los rechazados de días anteriores pasan a Históricos",
        resumen: "Pedidos ya no muestra rechazados viejos: solo los activos y los del día.",
        puntos: [
          "Un pedido «Rechazado» (por Drivin) se trata como finalizado, igual que Entregado o Devolución.",
          "Los rechazados de días anteriores se consultan en Históricos.",
        ],
        demo: "rechazados-historicos",
      },
      {
        id: "estado-alerta-despacho",
        modulo: "Despacho",
        titulo: "Estado del pedido en la Alerta de despacho",
        resumen: "Cada pedido por vencer o vencido muestra en qué estado está.",
        puntos: [
          "Junto al cronómetro sale el estado (Pendiente, En producción, Alistado, Facturado…) con su color.",
          "Así se ve de inmediato qué falta para despachar los pedidos vencidos.",
        ],
        demo: "estado-alerta-despacho",
      },
    ],
  },
  {
    version: "2026-11-27",
    fecha: "27 de noviembre de 2026",
    novedades: [
      {
        id: "factura-siesa",
        modulo: "Despacho",
        titulo: "Facturar con el número: el valor llega de Siesa",
        resumen: "Se digita el número de la factura, Enter, y SIGCOMPRO trae el valor real y factura el pedido.",
        puntos: [
          "En Facturación escribe el número de la factura (933C10585 o solo el consecutivo 10585) y presiona Enter.",
          "SIGCOMPRO la busca en Siesa con la CIA y el C.O. del punto y muestra debajo el «Total Factura».",
          "El pedido pasa solo a Facturado: ya no se digita el valor ni hay botón «Facturado».",
        ],
        nota: "Si la factura no existe, está anulada o ya está en otro pedido, sale el aviso en rojo y no se factura.",
        demo: "factura-siesa",
      },
      {
        id: "co-cia-puntos",
        modulo: "Puntos de venta",
        titulo: "C.O. y CIA de cada punto de venta",
        resumen: "Cada punto guarda su Centro de operación y su Compañía de Siesa.",
        puntos: [
          "Nuevos campos «Centro de operación (C.O.)» y «Compañía (CIA)» al crear o editar un punto.",
          "Ya quedaron cargados los 15 puntos (CIA 4, 6 y 7).",
          "Con estos datos Despacho consulta la factura correcta en Siesa.",
        ],
        demo: "co-cia-puntos",
      },
      {
        id: "motivo-sin-gestion",
        modulo: "Despacho",
        titulo: "«Sin Gestión del Dia» viene seleccionado al anular",
        resumen: "Al anular un pedido no gestionado, el motivo de anulación ya aparece elegido.",
        puntos: [
          "Al activar «Anular pedido», el motivo «Sin Gestión del Dia» queda seleccionado de primero.",
          "Si aplica otro motivo, se puede cambiar en la lista.",
        ],
        demo: "motivo-sin-gestion",
      },
    ],
  },
  {
    version: "2026-11-28",
    fecha: "28 de noviembre de 2026",
    novedades: [
      {
        id: "factura-compartida",
        modulo: "Despacho",
        titulo: "Varias comandas, una sola factura",
        resumen: "Si una factura cubre varias comandas, las demás se facturan con el mismo número y valor $0 usando la clave dinámica.",
        puntos: [
          "Al digitar una factura ya registrada en otro pedido aparece «Misma factura, valor $0 (clave)».",
          "Con la clave dinámica del punto, la comanda pasa a Facturado con el mismo número y valor $0.",
          "La tarjeta muestra «Factura compartida · $0» y el pedido original; los totales no se duplican.",
        ],
        nota: "También funciona desde la lista de facturas con el mismo consecutivo: «Usada en #N · usar en $0».",
        demo: "factura-compartida",
      },
    ],
  },
  {
    version: "2026-12-02",
    fecha: "2 de diciembre de 2026",
    novedades: [
      {
        id: "factura-manual",
        modulo: "Despacho",
        titulo: "Factura otra vez manual",
        resumen: "Se vuelve a digitar el número y el valor de la factura y se pulsa «Facturado», como antes.",
        puntos: [
          "«N° factura» y «Valor factura» se digitan a mano y se guardan al salir del campo.",
          "El botón «Facturado» pasa el pedido a Facturado cuando tiene número y valor.",
          "Ya no se consulta la factura en Siesa al digitarla.",
        ],
        nota: "Para varias comandas con una sola factura sigue el enlace «Factura de otra comanda ($0)» con clave dinámica.",
        demo: "factura-manual",
      },
    ],
  },
  {
    version: "2026-12-02b",
    fecha: "2 de diciembre de 2026",
    novedades: [
      {
        id: "run-errands-cliente-esquema",
        modulo: "Run Errands · Pedidos",
        titulo: "Datos del cliente y esquema por punto",
        resumen: "Al crear un mandado se ven los datos de entrega y se propone el esquema Drivin del punto de venta.",
        puntos: [
          "Al elegir el cliente aparecen su dirección, barrio, ciudad y datos de contacto disponibles.",
          "Al elegir un punto se selecciona su esquema Drivin, diferenciando los puntos con números distintos.",
          "Si no hay una coincidencia única, selecciona el esquema manualmente.",
        ],
        demo: "run-errands-cliente-esquema",
      },
      {
        id: "run-errands-seguimiento",
        modulo: "Run Errands",
        titulo: "Seguimiento y dashboard unificados",
        resumen: "Los mandados y sus cierres de Drivin se consultan en una sola página, con un dashboard más completo.",
        puntos: [
          "Run Errands reúne las acciones y estados que estaban en Despacho.",
          "Con la página visible, los cierres de Drivin se actualizan periódicamente para periodos de hasta 31 días.",
          "El dashboard agrupa cierres, estados, actividad por punto e incidencias.",
        ],
        demo: "run-errands-seguimiento",
      },
    ],
  },
  {
    version: "2026-12-03",
    fecha: "3 de diciembre de 2026",
    novedades: [
      {
        id: "run-errands-selectores",
        modulo: "Run Errands · Pedidos",
        titulo: "Búsqueda y esquema automático por punto",
        resumen: "El formulario de mandados permite buscar sus opciones y seleccionar el esquema Drivin correspondiente al punto.",
        puntos: [
          "La dirección, el barrio y la ciudad aparecen juntos debajo del cliente.",
          "Busca clientes, puntos, domiciliarios y esquemas directamente en sus selectores.",
          "Alameda I y Alameda II seleccionan automáticamente sus esquemas correspondientes.",
        ],
        demo: "run-errands-selectores",
      },
    ],
  },
  {
    version: "2026-12-03b",
    fecha: "3 de diciembre de 2026",
    novedades: [
      {
        id: "run-errands-sync",
        modulo: "Run Errands",
        titulo: "Actualización automática de estados",
        resumen: "La lista consulta los cierres de Drivin al entrar y cada dos minutos y medio mientras está visible.",
        puntos: [
          "El aviso «Actualizando estados de Drivin» aparece durante la consulta.",
          "También se revisan cierres posteriores al día de creación del mandado.",
          "El botón de sincronización manual permanece disponible para reintentar.",
        ],
        nota: "La actualización automática usa el periodo seleccionado de hasta 31 días.",
        demo: "run-errands-sync",
      },
    ],
  },
  {
    version: "2026-12-03c",
    fecha: "3 de diciembre de 2026",
    novedades: [
      {
        id: "run-errands-posteriores",
        modulo: "Run Errands · Pedidos",
        titulo: "Programar mandados posteriores",
        resumen: "Los mandados posteriores quedan en espera y se envían a Drivin en la fecha y hora elegidas.",
        puntos: [
          "Activa «Mandado posterior» y elige cuándo debe salir hacia Drivin.",
          "La lista muestra «En espera» con su fecha y hora programadas.",
          "Un proceso automático los envía cuando llega el momento; puedes cancelar el mandado antes del envío.",
        ],
        nota: "La fecha y hora se interpretan con la hora de Bogotá.",
        demo: "run-errands-posteriores",
      },
    ],
  },
  {
    version: "2026-12-21",
    fecha: "21 de diciembre de 2026",
    novedades: [
      {
        id: "api-whatsapp",
        modulo: "Integraciones · Pedidos",
        titulo: "Integración de pedidos por WhatsApp",
        resumen: "La integración permite consultar clientes y precios y crear pedidos para el punto más cercano.",
        puntos: [
          "La dirección se ubica con Google Maps y se asigna al punto activo más cercano.",
          "Los productos vendidos por kilo requieren una cantidad en peso y usan el precio del punto.",
          "Los pedidos del bot entran en proceso; los pedidos internos no se exponen a la integración.",
        ],
        nota: "La integración requiere configuración y validación antes de activarse en producción.",
        demo: "api-whatsapp",
      },
    ],
  },
  {
    version: "2026-12-21b",
    fecha: "21 de diciembre de 2026",
    novedades: [
      {
        id: "api-whatsapp-93",
        modulo: "Integraciones · Pedidos",
        titulo: "Punto predeterminado para WhatsApp",
        resumen: "Si Google Maps no está configurado, los pedidos de WhatsApp se asignan al punto de la 93.",
        puntos: [
          "La integración devuelve la 93 como punto predeterminado cuando no hay clave de Google Maps.",
          "La tarifa de domicilio es provisional y debe confirmarse porque no se conoce la distancia.",
        ],
        nota: "La integración devuelve una advertencia y no inventa coordenadas para la dirección.",
        demo: "api-whatsapp-93",
      },
    ],
  },
  {
    version: "2026-12-23",
    fecha: "23 de diciembre de 2026",
    novedades: [
      {
        id: "solo-ver-reimprimir",
        modulo: "Pedidos",
        titulo: "En tránsito o entregado: solo ver y reimprimir",
        resumen: "Un pedido que ya va en camino o se entregó ya no se puede anular ni cancelar, ni siquiera un administrador.",
        puntos: [
          "Los pedidos en proceso conservan todas sus acciones.",
          "En «En tránsito» y «Entregado» solo quedan el ojo (ver detalle) y Reimprimir.",
        ],
        nota: "Si Drivin cancela la orden, la sincronización la sigue anulando automáticamente.",
        demo: "solo-ver-reimprimir",
      },
      {
        id: "kilos-cards",
        modulo: "Despacho",
        titulo: "Kilos en cada tarjeta",
        resumen: "Cada tarjeta de Despacho muestra, debajo de la cantidad, el total de kilos de sus pedidos.",
        puntos: [
          "Pendientes, Atrasados, En tránsito… cada una suma los kilos de lo que cuenta.",
          "La foto de la solicitud de extensión también muestra los kilos por tarjeta.",
        ],
        demo: "kilos-cards",
      },
      {
        id: "menu-informes",
        modulo: "Menú",
        titulo: "Informes separados y Planes en Configuración",
        resumen: "Reporte de productos y Liquidación variable son ahora opciones propias del menú, cada una con su permiso.",
        puntos: [
          "«Reporte de productos» la ve quien tenga el permiso «Reporte de productos por cliente».",
          "«Liquidación variable» la ve quien tenga su permiso (también en el panel operativo).",
          "«Planes y esquemas» se movió dentro de Configuración.",
        ],
        nota: "Los permisos se asignan en Configuración → Administración de usuarios.",
        demo: "menu-informes",
      },
      {
        id: "columnas-clientes",
        modulo: "Clientes",
        titulo: "Tipo y validación de cada cliente",
        resumen: "La tabla de Clientes muestra si es Hogar, HORECA o Fundación y el estado de su validación de cédula.",
        puntos: [
          "Columna «Tipo»: Hogar, HORECA o Fundación.",
          "Columna «Validación»: Validado (con la fecha al pasar el mouse) o Sin validar.",
          "«No confiable» en rojo cuando el nombre no corresponde a la cédula.",
        ],
        nota: "La validación se registra desde hoy al validar la cédula y guardar el cliente.",
        demo: "columnas-clientes",
      },
      {
        id: "referencia-casa",
        modulo: "Clientes",
        titulo: "Opción «Casa» en la referencia",
        resumen: "La referencia guiada suma el campo Casa y todos los campos caben en una sola línea.",
        puntos: [
          "Apartamento, Bloque, Torre, Piso y Casa quedan en la misma fila.",
          "La casa se guarda como «Casa 12» (p. ej. «Conjunto Torino - Casa 12»).",
        ],
        demo: "referencia-casa",
      },
      {
        id: "ruta-drivin",
        modulo: "Despacho",
        titulo: "Hora de asignación y tiempo de entrega",
        resumen: "En el Temporizador se ve a qué hora Drivin asignó el domiciliario y cuánto tardó hasta la entrega.",
        puntos: [
          "«Asignado»: hora en que Drivin asignó el domiciliario.",
          "Mientras va en camino se ve «En ruta» con el tiempo que lleva.",
          "Al entregarse, muestra la hora de entrega y el tiempo total desde la asignación.",
        ],
        demo: "ruta-drivin",
      },
    ],
  },
  {
    version: "2026-12-24",
    fecha: "24 de diciembre de 2026",
    novedades: [
      {
        id: "fecha-ultimas-compras",
        modulo: "Pedidos · Nuevo pedido",
        titulo: "Fecha en «Últimas compras»",
        resumen: "Al buscar el cliente, cada punto de sus últimas compras muestra la fecha de la compra más reciente allí.",
        puntos: [
          "Digita la cédula o el nombre del cliente en el paso 1.",
          "Al frente de cada punto sale la fecha (dd/mm/aaaa) de su última compra en ese punto.",
        ],
        demo: "fecha-ultimas-compras",
      },
      {
        id: "permisos-horizontal",
        modulo: "Usuarios",
        titulo: "Permisos en horizontal, sin scroll",
        resumen: "El paso «Permisos» se abre a lo ancho de la pantalla con todos los módulos a la vista.",
        puntos: [
          "La ventana se amplía solo en el paso de permisos.",
          "Los módulos se acomodan en columnas para verlos todos sin desplazarse.",
        ],
        demo: "permisos-horizontal",
      },
      {
        id: "lista-precios-93",
        modulo: "Puntos de venta · Lista de precios",
        titulo: "La 93 vuelve a tener su lista de precios",
        resumen: "La lista de La 93 y la de Olaya compartían el código 013 en Siesa y se mezclaban.",
        puntos: [
          "La 93 queda con su lista «PDV LA 93» (013).",
          "Olaya y San Felipe pasan a «7-013» y «7-012», así ya no se pisan al sincronizar.",
        ],
        demo: "lista-precios-93",
      },
    ],
  },
];

/** Roles que ven las novedades. */
export const ROLES_NOVEDADES = ["administrador app", "desarrollador"];
