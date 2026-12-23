# Push Money Sears — implementación y activación

El acceso administrativo está dentro de Ventas Sears: `/admin/sales/sears-push`.
Los supervisores con relación activa a Restonic · Sears tienen acceso al catálogo
en `/supervisor/sales/sears-vendors`, no a los importes ni al archivo bancario.
El formulario existente `/promoter/sales` exige un vendedor activo de la
sucursal elegida, excepto Sears Cuatro Caminos (única excepción configurada).
Una venta sin vendedor en esa sucursal no genera Push Money.
Las demás cadenas mantienen su flujo. No se añadió ninguna
tarjeta al dashboard principal.

## Puesta en producción (orden obligatorio)

1. Verificar la migración y permisos en una base de pruebas. Realizar un respaldo
   de producción. Aplicar la migración aditiva `*_sears_push_money.sql` solo
   en el proyecto correcto. Por compatibilidad, el bloqueo de DB queda inicialmente
   desactivado y los registros históricos se mantienen tal cual.
2. Usar el catálogo administrativo del entorno autorizado para homologar tiendas
   e importar el Excel original (primera hoja con encabezados Nombre Tienda,
   Vendedor, Nombre, Banco, Clabe Interbancaria y Clase). El importador no
   sobrescribe vendedores existentes ni adivina sucursales ambiguas. Admite
   gerentes confirmados explícitamente como referencias no elegibles para venta.
   Excluye clases pendientes y duplicados. El número de cuenta se conserva como
   texto; las CLABE no válidas o con posible pérdida de precisión no se guardan.
   Los vendedores con datos bancarios incompletos pueden estar activos, pero el
   pago queda bloqueado hasta completar la CLABE. La comprobación es de formato;
   no valida titularidad ni existencia bancaria. Revisar datos y vigencia.
   No subir el archivo real o datos personales al repositorio.
3. Identificar sucursales con promotores activos pero sin vendedores activos:

```sql
select distinct s.id, s.name
from public.stores s
join public.employee_store_assignments esa on esa.store_id=s.id and esa.active is true
join public.profiles p on p.id=esa.employee_id and p.active is true and p.role='PROMOTOR'
where s.active is true
  and upper(btrim(s.chain_name))='SEARS'
  and upper(btrim(s.brand_name))='SISTEMAS DE DESCANSO LORD'
  and not exists (select 1 from private.sears_push_settings cfg where cfg.exempt_store_id=s.id)
  and not exists (select 1 from public.sears_sellers v where v.store_id=s.id and v.active and v.seller_role='VENDEDOR')
order by s.name;
```

   Corregir todas las sucursales operativas sin vendedores y verificar también
   su relación activa a Restonic · Sears en account_stores y account_employees.
4. Validar previsualización con un promotor de Sears, otro de una cadena distinta,
   un supervisor y un administrador. El nuevo formulario no deja guardar sin un
   vendedor activo salvo Cuatro Caminos; no desplegarlo a producción antes de completar la cobertura.
5. Publicar el frontend y habilitar el bloqueo del backend de forma coordinada:

```sql
update private.sears_push_settings set require_seller=true where singleton;
```

   Esto también obliga a los clientes antiguos a seleccionar un vendedor, excepto
   en la única sucursal de excepción. Pedir
   a los usuarios actualizar su sesión si están en una versión anterior.
   En caso de rollback, desactivar el flag y volver al anterior frontend; conservar
   las tablas y los incentivos ya registrados.

## Tarifas y pagos

Se precargan las 41 combinaciones no vacías del tabulador autorizado. La vigencia
inicial de producción se ajustó al 1 de diciembre de 2026 por autorización administrativa. Los huecos del cuadro (por ejemplo, BOX King o NÄSTE
Queen/King) no se convierten en cero: quedan sin tarifa. Para ventas
retroactivas fuera de vigencia se requiere revisión. Crear una nueva tarifa con
su fecha efectiva y recalcular únicamente registros pendientes de tarifa.
Los importes ya calculados son instantáneas y no se modifican automáticamente.

Cada venta nueva contemplada genera un registro de incentivo por SKU y ticket,
no por promotor. Las unidades del mismo SKU deben agruparse en cantidad.
Administración revisa, aprueba o cancela con motivo antes del pago; los registros
pagados no pueden cancelarse ni pagarse por segunda vez. Una corrección de venta
vinculada requiere cancelar el incentivo y registrar una nueva venta; el registro
original se conserva. No se ejecutan transferencias: después de hacer el pago,
se registra su referencia. No se backfillan ventas históricas.

### Acumulado por tienda y vendedor

La pestaña Acumulado consulta todas las fechas por defecto. El mes es opcional y
filtra la fecha de venta (no la fecha de transferencia); no hay filtro de
quincena. El filtro de sucursal aplica a todo el resumen, y el de estado solo al
detalle. Cada sucursal agrupa vendedores por ID, muestra por revisar, aprobado
por pagar, pendiente total y pagado, e identifica registros sin tarifa o con
importe inválido. Los cancelados no se suman. El saldo a depositar es únicamente
el aprobado por pagar; nunca incluye registros ya pagados o por revisar.

La migración `*_sears_accumulated_payments.sql` permite una sola referencia de
transferencia para los incentivos aprobados seleccionados de un mismo vendedor
y sucursal, sin exigir que sean del mismo corte. Conserva `period_start` en el
pago como el primer corte incluido, y cada incentivo conserva su fecha y corte
originales. No modifica pagos anteriores. El backend vuelve a comprobar permisos,
IDs, estado, sucursal, vendedor, importe y datos bancarios antes de registrar el
pago en una transacción. Solo registrar después de confirmar la transferencia
externa. Si se selecciona un mes, la liquidación se limita a las ventas aprobadas
de ese mes; quitar el mes para liquidar todos los pendientes.

Excel comienza con Detalle de ventas (una fila por registro de producto, agrupado
por sucursal y vendedor, fecha de venta, ticket, SKU, modelo, tamaño, cantidad,
Push Money unitario/generado, estado, revisión, por depositar, pagado y referencia).
La segunda hoja conserva una fila por vendedor/sucursal con acumulado, cantidad
de piezas y primeras/últimas fechas. Los cancelados no generan saldo; los sin
tarifa aparecen sin monto generado. Las hojas bancarias se conservan. Fechas y
montos son celdas numéricas formateadas, e identificadores/tickets/CLABE son texto.
El archivo considera el mes/sucursal seleccionados (todos por defecto), sin
limitar el detalle por el filtro de estado de pantalla, para cuadrar los totales. Los datos bancarios
completos únicamente están disponibles a administración; el archivo es
confidencial. Los vendedores sin datos bancarios completos deben corregirse
antes de registrar una transferencia.

## Pruebas

`npm run build` valida compilación y TypeScript. La prueba sintética de PostgreSQL
se ejecuta con PGlite instalado y `node scripts/test-sears-push.mjs`
(o con `PGLITE_MODULE` apuntando a su entrada ESM). No conecta a producción.
Valida aislamiento, importación, permisos, tarifas, obligatoriedad, duplicados,
cálculo, revisión/pagos y liquidaciones de varios cortes, sin permitir mezclar
vendedores ni volver a pagar. El resumen se prueba con Node 22.6 o superior:
`node --experimental-strip-types scripts/test-sears-push-summary.mjs`.
El archivo Excel se prueba con `node --experimental-strip-types scripts/test-sears-push-export.mjs`.
Complementar con pruebas funcionales sobre un ambiente
de pruebas real antes de activar.
