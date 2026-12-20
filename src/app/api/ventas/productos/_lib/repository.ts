import { withDatabaseTransaction } from "@/app/api/_lib/db";
import { ProductosVentaError } from "./errors";
import type { ConfirmarVenta } from "./service";

export function consultarProductos(actor: string, caja: string, buscar: string, exacto: boolean) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const { rows: [ubicacion] } = await db.query<{ abierta: boolean; almacen: string | null; marca_id: string | null; puede_costo: boolean; puede_precio: boolean }>(`
      SELECT s.cerrada_en IS NULL AS abierta, a.id::text AS almacen, t.marca_id::text,
        tiene_permiso('VER_COSTOS', t.id) AS puede_costo,
        tiene_permiso('GESTIONAR_CATALOGO', t.id) AS puede_precio
      FROM sesion_caja s JOIN tienda t ON t.id = s.tienda_id
      LEFT JOIN almacen a ON a.tienda_id = t.id AND a.activo
      WHERE s.id = $1::bigint AND t.activo AND t.tipo = 'MINORISTA' AND tiene_permiso('VENDER', t.id)
    `, [caja]);
    if (!ubicacion) throw new ProductosVentaError("PERMISO", "Tu cuenta no puede vender desde esta caja minorista.");
    if (!ubicacion.abierta) throw new ProductosVentaError("CAJA", "La caja se cerró. Actualiza su estado antes de seguir.");
    if (!ubicacion.almacen) throw new ProductosVentaError("CAJA", "Esta sucursal necesita un almacén activo para vender.");

    const { rows } = await db.query(`
      SELECT v.id::text, p.id::text AS producto_id, p.nombre, p.codigo_interno, ta.valor AS talla, c.nombre AS color,
        s.disponible::integer, precio.importe::text AS precio, EXISTS (
          SELECT 1 FROM costo_producto cp WHERE cp.producto_id = p.id AND cp.vigente_desde <= fecha_local(now())
        ) AS costo_vigente
      FROM v_stock_disponible s
      JOIN variante v ON v.id = s.variante_id AND v.activo
      JOIN producto p ON p.id = v.producto_id AND p.activo
      JOIN talla ta ON ta.id = v.talla_id JOIN color c ON c.id = v.color_id
      LEFT JOIN LATERAL (
        SELECT pp.importe FROM precio_producto pp JOIN lista_precio lp ON lp.id = pp.lista_id
        WHERE pp.producto_id = p.id AND lp.activo AND lp.codigo = 'MINORISTA' AND pp.vigente_desde <= fecha_local(now())
        ORDER BY pp.vigente_desde DESC LIMIT 1
      ) precio ON true
      WHERE s.almacen_id = $1::bigint AND s.disponible > 0 AND ($4::bigint IS NULL OR p.marca_id = $4::bigint)
        AND (($3::boolean = false AND strpos(lower(concat_ws(' ', p.nombre, p.codigo_interno, ta.valor, c.nombre)), lower($2)) > 0)
          OR EXISTS (SELECT 1 FROM codigo_variante cv WHERE cv.variante_id = v.id AND cv.sustituido_en IS NULL
            AND CASE WHEN $3::boolean THEN cv.codigo = $2 ELSE strpos(lower(cv.codigo), lower($2)) > 0 END))
      ORDER BY p.nombre, c.nombre, ta.orden, v.id LIMIT 30
    `, [ubicacion.almacen, buscar, exacto, ubicacion.marca_id]);
    return { productos: rows.map(producto => ({ ...producto, puede_costo: ubicacion.puede_costo, puede_precio: ubicacion.puede_precio })) };
  });
}

export function guardarConfiguracionVenta(actor: string, datos: { caja: string; producto: string; precio: string | null; costo: string | null }) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const { rows: [acceso] } = await db.query<{ costo: boolean; precio: boolean }>(`
      SELECT tiene_permiso('VER_COSTOS', t.id) AS costo, tiene_permiso('GESTIONAR_CATALOGO', t.id) AS precio
      FROM sesion_caja s JOIN tienda t ON t.id = s.tienda_id
      JOIN almacen a ON a.tienda_id = t.id AND a.activo
      JOIN producto p ON p.id = $2::bigint AND p.activo AND (t.marca_id IS NULL OR p.marca_id = t.marca_id)
      WHERE s.id = $1::bigint AND s.cerrada_en IS NULL AND t.activo AND t.tipo = 'MINORISTA'
        AND tiene_permiso('VENDER', t.id) AND EXISTS (
          SELECT 1 FROM v_stock_disponible d JOIN variante v ON v.id = d.variante_id AND v.activo
          WHERE d.almacen_id = a.id AND d.disponible > 0 AND v.producto_id = p.id
        )
      FOR UPDATE OF p
    `, [datos.caja, datos.producto]);
    if (!acceso || (datos.costo !== null && !acceso.costo) || (datos.precio !== null && !acceso.precio)) {
      throw new ProductosVentaError("PERMISO", "Tu cuenta no puede registrar esos datos para este producto.");
    }
    if (datos.costo !== null) {
      await db.query(`
        INSERT INTO costo_producto (producto_id, costo_unitario, vigente_desde, registrado_por, motivo)
        SELECT $1::bigint, $2::numeric, fecha_local(now()), app_usuario(), 'Costo inicial para venta'
        WHERE NOT EXISTS (SELECT 1 FROM costo_producto WHERE producto_id = $1::bigint AND vigente_desde <= fecha_local(now()))
        ON CONFLICT (producto_id, vigente_desde) DO NOTHING
      `, [datos.producto, datos.costo]);
    }
    if (datos.precio !== null) {
      const lista = await db.query<{ id: string }>("SELECT id::text FROM lista_precio WHERE codigo = 'MINORISTA' AND activo");
      if (!lista.rows[0]) throw new ProductosVentaError("DATOS", "Activa la lista de precios minorista antes de registrar el precio.");
      await db.query(`
        INSERT INTO precio_producto (producto_id, lista_id, importe, vigente_desde, registrado_por, motivo)
        SELECT $1::bigint, $2::bigint, $3::numeric, fecha_local(now()), app_usuario(), 'Precio minorista inicial'
        WHERE NOT EXISTS (
          SELECT 1 FROM precio_producto WHERE producto_id = $1::bigint AND lista_id = $2::bigint AND vigente_desde <= fecha_local(now())
        )
        ON CONFLICT (producto_id, lista_id, vigente_desde) DO NOTHING
      `, [datos.producto, lista.rows[0].id, datos.precio]);
    }
    const { rows: [configuracion] } = await db.query<{ precio: string | null; costo_vigente: boolean }>(`
      SELECT (SELECT pp.importe::text FROM precio_producto pp JOIN lista_precio lp ON lp.id = pp.lista_id
        WHERE pp.producto_id = $1::bigint AND lp.activo AND lp.codigo = 'MINORISTA' AND pp.vigente_desde <= fecha_local(now())
        ORDER BY pp.vigente_desde DESC LIMIT 1) AS precio,
        EXISTS (SELECT 1 FROM costo_producto WHERE producto_id = $1::bigint AND vigente_desde <= fecha_local(now())) AS costo_vigente
    `, [datos.producto]);
    return configuracion;
  });
}

export function listarClientes(actor: string, caja: string, buscar: string) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const { rows: [acceso] } = await db.query(`
      SELECT 1 FROM sesion_caja s JOIN tienda t ON t.id = s.tienda_id
      WHERE s.id = $1::bigint AND s.cerrada_en IS NULL AND t.activo
        AND t.tipo = 'MINORISTA' AND tiene_permiso('VENDER', t.id)
    `, [caja]);
    if (!acceso) throw new ProductosVentaError("PERMISO", "Tu cuenta no puede consultar clientes desde esta caja.");
    const { rows } = await db.query(`
      SELECT id::text, concat_ws(' ', nombre, apellido) AS nombre, telefono
      FROM cliente
      WHERE strpos(lower(concat_ws(' ', nombre, apellido, telefono, email)), lower($1)) > 0
      ORDER BY nombre, apellido, id LIMIT 20
    `, [buscar]);
    return { clientes: rows };
  });
}

export function crearClienteVenta(actor: string, datos: {
  caja: string; nombre: string; apellido: string | null; telefono: string | null; email: string | null;
}) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const { rows: [caja] } = await db.query<{ tienda: string }>(`
      SELECT s.tienda_id::text AS tienda FROM sesion_caja s JOIN tienda t ON t.id = s.tienda_id
      WHERE s.id = $1::bigint AND s.cerrada_en IS NULL AND t.activo
        AND t.tipo = 'MINORISTA' AND tiene_permiso('VENDER', t.id)
      FOR SHARE OF s
    `, [datos.caja]);
    if (!caja) throw new ProductosVentaError("PERMISO", "Necesitas una caja minorista abierta y autorizada para registrar clientes.");

    const digitos = datos.telefono?.replace(/^\+/, "") ?? null;
    const contactos = [digitos && `telefono:${digitos}`, datos.email && `correo:${datos.email}`].filter(Boolean).sort();
    for (const contacto of contactos) {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('cliente:' || $1::text, 0))", [contacto]);
    }
    const duplicado = await db.query(`
      SELECT 1 FROM cliente
      WHERE ($1::text IS NOT NULL AND regexp_replace(telefono, '[^0-9]', '', 'g') = $1)
         OR ($2::text IS NOT NULL AND lower(btrim(email)) = $2)
      LIMIT 1
    `, [digitos, datos.email]);
    if (duplicado.rowCount) throw new ProductosVentaError("DATOS", "Ya existe un cliente con ese teléfono o correo. Búscalo para seleccionarlo.");
    const { rows: [cliente] } = await db.query<{ id: string; nombre: string; telefono: string | null }>(`
      INSERT INTO cliente (nombre, apellido, telefono, email, tienda_registro_id, registrada_por)
      VALUES ($1, $2, $3, $4, $5::bigint, app_usuario())
      ON CONFLICT (telefono) DO NOTHING
      RETURNING id::text, concat_ws(' ', nombre, apellido) AS nombre, telefono
    `, [datos.nombre, datos.apellido, datos.telefono, datos.email, caja.tienda]);
    if (!cliente) throw new ProductosVentaError("DATOS", "Ya existe un cliente con ese teléfono. Búscalo para seleccionarlo.");
    return { cliente };
  });
}

export function cobrarVenta(actor: string, solicitud: ConfirmarVenta) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const { rows: [caja] } = await db.query<{ tienda: string; almacen: string | null; abierta: boolean; marca_id: string | null }>(`
      SELECT s.tienda_id::text AS tienda, a.id::text AS almacen, s.cerrada_en IS NULL AS abierta, t.marca_id::text
      FROM sesion_caja s JOIN tienda t ON t.id = s.tienda_id
      LEFT JOIN almacen a ON a.tienda_id = s.tienda_id AND a.activo
      WHERE s.id = $1::bigint AND t.activo AND t.tipo = 'MINORISTA' AND tiene_permiso('VENDER', t.id)
    `, [solicitud.caja]);
    if (!caja) throw new ProductosVentaError("PERMISO", "Tu cuenta no puede vender desde esta caja minorista.");
    const { clave, ...datos } = solicitud;
    const contenido = JSON.stringify(datos);
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('venta:' || $1::text, 0))", [clave]);
    const { rows: [previa] } = await db.query<{ id: string; numero: string; coincide: boolean }>(`
      SELECT v.id::text, v.numero, q.usuario_id = app_usuario() AND q.contenido = $2::jsonb AS coincide
      FROM solicitud_venta q JOIN venta v ON v.id = q.venta_id WHERE q.clave = $1::uuid
    `, [clave, contenido]);
    if (previa) {
      if (!previa.coincide) throw new ProductosVentaError("DATOS", "Esta solicitud ya se utilizó para otro cobro.");
      return { id: previa.id, numero: previa.numero };
    }
    if (!caja.abierta) throw new ProductosVentaError("CAJA", "La caja se cerró. Actualiza su estado antes de cobrar.");
    if (!caja.almacen) throw new ProductosVentaError("CAJA", "Esta sucursal necesita un almacén activo para vender.");
    if (solicitud.cliente) {
      const cliente = await db.query("SELECT 1 FROM cliente WHERE id = $1::bigint", [solicitud.cliente]);
      if (!cliente.rowCount) throw new ProductosVentaError("DATOS", "Selecciona un cliente disponible o registra la venta sin cliente.");
    }

    const lineas = JSON.stringify(solicitud.lineas);
    const { rows: [total] } = await db.query<{ completas: boolean; coincide: boolean }>(`
      WITH lineas AS (
        SELECT (x ->> 'variante_id')::bigint AS variante_id, (x ->> 'cantidad')::integer AS cantidad
        FROM jsonb_array_elements($1::jsonb) x
      )
      SELECT count(*) = jsonb_array_length($1::jsonb) AS completas,
        sum(l.cantidad * precio.importe) = $4::numeric AS coincide
      FROM lineas l
      JOIN variante v ON v.id = l.variante_id AND v.activo
      JOIN producto p ON p.id = v.producto_id AND p.activo
      JOIN v_stock_disponible s ON s.variante_id = v.id AND s.almacen_id = $2::bigint
      JOIN LATERAL (
        SELECT pp.importe FROM precio_producto pp JOIN lista_precio lp ON lp.id = pp.lista_id
        WHERE pp.producto_id = p.id AND lp.activo AND lp.codigo = 'MINORISTA' AND pp.vigente_desde <= fecha_local(now())
        ORDER BY pp.vigente_desde DESC LIMIT 1
      ) precio ON true
      WHERE s.disponible >= l.cantidad AND ($3::bigint IS NULL OR p.marca_id = $3::bigint)
        AND EXISTS (SELECT 1 FROM costo_producto cp WHERE cp.producto_id = p.id AND cp.vigente_desde <= fecha_local(now()))
    `, [lineas, caja.almacen, caja.marca_id, solicitud.importe]);
    if (!total.completas) {
      throw new ProductosVentaError("DATOS", "El stock, precio o costo cambió. Revisa el carrito y vuelve a intentar.");
    }
    if (!total.coincide) {
      throw new ProductosVentaError("DATOS", "El total de la venta cambió. Revisa el importe antes de cobrar.");
    }
    const { rows: [{ id }] } = await db.query<{ id: string }>(
      "SELECT crear_venta($1::bigint, 'TIENDA', $2::bigint, $3::bigint, 0, NULL, $4::jsonb)::text AS id",
      [caja.tienda, solicitud.cliente, caja.almacen, lineas],
    );
    await db.query("SELECT registrar_cobro($1::bigint, $2::bigint, $3, $4::numeric, $5)", [
      id, solicitud.caja, solicitud.metodo, solicitud.importe, solicitud.referencia,
    ]);
    await db.query("SELECT entregar_venta($1::bigint)", [id]);
    const { rows: [venta] } = await db.query<{ id: string; numero: string }>(
      "SELECT id::text, numero FROM venta WHERE id = $1::bigint", [id],
    );
    await db.query("INSERT INTO solicitud_venta (clave, usuario_id, contenido, venta_id) VALUES ($1::uuid, app_usuario(), $2::jsonb, $3::bigint)",
      [clave, contenido, id]);
    return venta;
  });
}

export function consultarHistorial(actor: string, tienda: string) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const acceso = await db.query("SELECT 1 FROM tienda WHERE id = $1::bigint AND activo AND tipo = 'MINORISTA' AND tiene_permiso('VENDER', id)", [tienda]);
    if (!acceso.rowCount) throw new ProductosVentaError("PERMISO", "Tu cuenta no puede consultar las ventas de esta sucursal.");
    const { rows } = await db.query(`
      SELECT v.numero, to_json(v.confirmada_en) AS fecha, v.estado, s.neto::text AS total, s.pagado::text,
        coalesce((SELECT string_agg(DISTINCT p.metodo, ', ' ORDER BY p.metodo) FROM pago p
          WHERE p.venta_id = v.id AND p.anulado_en IS NULL), '') AS medios
      FROM venta v JOIN v_venta_saldo s ON s.venta_id = v.id
      WHERE v.tienda_id = $1::bigint AND v.canal = 'TIENDA' AND v.confirmada_en IS NOT NULL
      ORDER BY v.confirmada_en DESC, v.id DESC LIMIT 50
    `, [tienda]);
    return { ventas: rows };
  });
}
