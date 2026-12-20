import type { PoolClient } from "@neondatabase/serverless";
import { withDatabaseTransaction } from "@/app/api/_lib/db";
import { CajaError } from "./errors";
import type { ArqueoCaja, FiltrosCierre } from "./service";

export const rolesAdministracionCaja = ["ADMINISTRACION", "DUENA", "SUPERUSUARIO"];

type SesionCaja = { id: string; numero: number; apertura: string; monto: string; anterior: boolean };
type TiendaCaja = { id: string; nombre: string; tipo: string; cajas: number; sesiones: SesionCaja[]; fondos: Record<string, string> };
type CajaAbierta = { id: string; tienda_id: string; tienda: string; numero: number; apertura: string; monto: string; anterior: boolean; abierta_por: string | null };
type ImporteCaja = { sesion_id: string; metodo: string; esperado: string };

const fondosUltimoArqueo = `coalesce((
  SELECT json_object_agg(c.numero_caja, efectivo.importe)
  FROM (
    SELECT DISTINCT ON (s.numero_caja) s.numero_caja, s.arqueo
    FROM sesion_caja s
    WHERE s.tienda_id = t.id AND s.cerrada_en IS NOT NULL
    ORDER BY s.numero_caja, s.cerrada_en DESC, s.id DESC
  ) c
  CROSS JOIN LATERAL (
    SELECT a ->> 'contado' AS importe FROM jsonb_array_elements(c.arqueo) a
    WHERE a ->> 'metodo' = 'EFECTIVO' AND jsonb_typeof(a -> 'contado') = 'number'
    LIMIT 1
  ) efectivo
), '{}'::json) AS fondos`;

async function exigirAdministracion(db: PoolClient, actor: string) {
  const { rows } = await db.query<{ global: boolean; tienda_id: string | null; rol: string }>(`
    SELECT rol_tiene_permiso(r.id, 'VER_TODAS_LAS_TIENDAS') AS global, u.tienda_id::text, r.codigo AS rol
    FROM usuario u JOIN rol r ON r.id = u.rol_id AND r.activo
    WHERE u.id = $1 AND u.activo AND r.codigo = ANY($2::text[])
  `, [actor, rolesAdministracionCaja]);
  if (!rows[0]) throw new CajaError("PERMISO", "Tu cuenta no tiene acceso a la administración de cajas.");
  return rows[0];
}

async function consultarTiendas(db: PoolClient) {
  const { rows } = await db.query<TiendaCaja>(`
    SELECT t.id::text, t.nombre, t.tipo, t.cajas, ${fondosUltimoArqueo}, coalesce((
      SELECT json_agg(json_build_object(
        'id', s.id::text, 'numero', s.numero_caja, 'apertura', s.abierta_en, 'monto', s.monto_apertura::text,
        'anterior', fecha_local(s.abierta_en) < fecha_local(now())
      ) ORDER BY s.numero_caja)
      FROM sesion_caja s WHERE s.tienda_id = t.id AND s.cerrada_en IS NULL
    ), '[]'::json) AS sesiones
    FROM tienda t
    WHERE t.activo AND tiene_permiso('VENDER', t.id)
    ORDER BY t.nombre, t.id
  `);
  return { tiendas: rows };
}

export async function consultarCaja(actor: string) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const estado = await consultarTiendas(db);
    if (!estado.tiendas.length) throw new CajaError("PERMISO", "Tu cuenta no tiene acceso a una caja. Pide a administración que revise tus permisos y la asignación de sucursal.");
    return estado;
  });
}

export async function abrirCaja(actor: string, apertura: { tienda: string; caja: number; monto: string }, administracion = false) {
  try {
    return await withDatabaseTransaction(async db => {
      await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
      if (administracion) {
        const acceso = await exigirAdministracion(db, actor);
        if (!acceso.global && acceso.tienda_id !== apertura.tienda) {
          throw new CajaError("PERMISO", "Tu cuenta necesita acceso a esta sucursal para abrir la caja.");
        }
      }
      const { rows } = await db.query<{ cajas: number }>(`
        SELECT cajas FROM tienda WHERE id = $1::bigint AND activo AND ($2::boolean OR tiene_permiso('VENDER', id)) FOR UPDATE
      `, [apertura.tienda, administracion]);
      const tienda = rows[0];
      if (!tienda) throw new CajaError("PERMISO", "Tu cuenta no puede abrir caja en esta sucursal.");
      if (apertura.caja > tienda.cajas) throw new CajaError("DATOS", "Selecciona una caja habilitada en esta sucursal.");
      await db.query("SELECT abrir_sesion_caja($1::bigint, $2::smallint, $3::numeric)", [apertura.tienda, apertura.caja, apertura.monto]);
      return administracion ? { ok: true } : consultarTiendas(db);
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "23505" &&
      "constraint" in error && error.constraint === "sesion_caja_abierta_uk") {
      throw new CajaError("CONFLICTO", "Esta caja ya tiene una sesión abierta. Actualiza el estado para verla.");
    }
    throw error;
  }
}

async function consultarImportes(db: PoolClient, sesiones: string[]) {
  const { rows } = await db.query<ImporteCaja>(`
    WITH movimientos AS (
      SELECT id AS sesion_id, 'EFECTIVO' AS metodo, monto_apertura AS importe FROM sesion_caja WHERE id = ANY($1::bigint[])
      UNION ALL
      SELECT id, 'QR', 0 FROM sesion_caja WHERE id = ANY($1::bigint[])
      UNION ALL
      SELECT sesion_id, metodo, importe FROM pago WHERE sesion_id = ANY($1::bigint[]) AND anulado_en IS NULL AND metodo <> 'CAMBIO'
      UNION ALL
      SELECT sesion_id, metodo, CASE tipo WHEN 'INGRESO' THEN importe ELSE -importe END
      FROM movimiento_caja WHERE sesion_id = ANY($1::bigint[])
    )
    SELECT sesion_id::text, metodo, round(sum(importe), 2)::text AS esperado
    FROM movimientos GROUP BY sesion_id, metodo ORDER BY sesion_id, metodo
  `, [sesiones]);
  return rows;
}

export function consultarAdministracion(actor: string, filtros: FiltrosCierre) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const acceso = await exigirAdministracion(db, actor);
    const tiendas = await db.query<{ id: string; nombre: string; cajas: number; activo: boolean; fondos: Record<string, string> }>(
      `SELECT t.id::text, t.nombre, t.cajas, t.activo, ${fondosUltimoArqueo} FROM tienda t ORDER BY t.nombre, t.id`,
    );
    const abiertas = await db.query<CajaAbierta>(`
      SELECT s.id::text, t.id::text AS tienda_id, t.nombre AS tienda, s.numero_caja AS numero,
        to_json(s.abierta_en) AS apertura, s.monto_apertura::text AS monto,
        fecha_local(s.abierta_en) < fecha_local(now()) AS anterior, a.name AS abierta_por
      FROM sesion_caja s JOIN tienda t ON t.id = s.tienda_id
      LEFT JOIN neon_auth."user" a ON a.id::text = s.abierta_por
      WHERE s.cerrada_en IS NULL ORDER BY t.nombre, s.numero_caja
    `);
    const importes = abiertas.rows.length ? await consultarImportes(db, abiertas.rows.map(s => s.id)) : [];
    const { rows: [versiones] } = await db.query<{ disponibles: boolean }>(
      "SELECT to_regclass('cierre_caja') IS NOT NULL AS disponibles",
    );
    const origen = versiones.disponibles
      ? "SELECT id::text, sesion_id, cerrado_por, cerrado_en, arqueo, motivo_diferencia FROM cierre_caja"
      : "SELECT id::text, id AS sesion_id, cerrada_por AS cerrado_por, cerrada_en AS cerrado_en, arqueo, motivo_diferencia FROM sesion_caja WHERE cerrada_en IS NOT NULL";
    const historial = await db.query(`
      SELECT c.id, s.id::text AS sesion, t.nombre AS tienda, s.numero_caja AS numero, to_json(c.cerrado_en) AS cierre,
        a.name AS cerrada_por, c.arqueo, c.motivo_diferencia AS motivo,
        ($5::boolean AND ($6::boolean OR t.id = $7::bigint) AND t.activo AND s.numero_caja <= t.cajas
          AND s.cerrada_en = c.cerrado_en AND NOT EXISTS (
            SELECT 1 FROM sesion_caja siguiente WHERE siguiente.tienda_id = t.id AND siguiente.numero_caja = s.numero_caja
              AND (siguiente.id > s.id OR siguiente.cerrada_en IS NULL)
          )) IS TRUE AS puede_reabrir
      FROM (${origen}) c JOIN sesion_caja s ON s.id = c.sesion_id JOIN tienda t ON t.id = s.tienda_id
      LEFT JOIN neon_auth."user" a ON a.id::text = c.cerrado_por
      WHERE ($1::bigint IS NULL OR s.tienda_id = $1::bigint)
        AND ($2::smallint IS NULL OR s.numero_caja = $2::smallint)
        AND ($3::date IS NULL OR c.cerrado_en >= ($3::date::timestamp AT TIME ZONE 'America/La_Paz'))
        AND ($4::date IS NULL OR c.cerrado_en < (($4::date + 1)::timestamp AT TIME ZONE 'America/La_Paz'))
      ORDER BY c.cerrado_en DESC, c.id DESC LIMIT 50
    `, [filtros.tienda, filtros.caja, filtros.desde, filtros.hasta, versiones.disponibles, acceso.global, acceso.tienda_id]);
    return {
      tiendas: tiendas.rows.map(t => ({ ...t, puede_operar: acceso.global || acceso.tienda_id === t.id })),
      abiertas: abiertas.rows.map(s => ({
        ...s,
        puede_operar: acceso.global || acceso.tienda_id === s.tienda_id,
        importes: importes.filter(i => i.sesion_id === s.id).map(({ metodo, esperado }) => ({ metodo, esperado })),
      })),
      historial: historial.rows,
    };
  });
}

export function reabrirCaja(actor: string, reapertura: { sesion: string; cierre: string; motivo: string }) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const acceso = await exigirAdministracion(db, actor);
    const { rows: [tienda] } = await db.query<{ id: string; cajas: number }>(`
      SELECT t.id::text, t.cajas FROM tienda t JOIN sesion_caja s ON s.tienda_id = t.id
      WHERE s.id = $1::bigint AND t.activo FOR UPDATE OF t
    `, [reapertura.sesion]);
    if (!tienda || (!acceso.global && acceso.tienda_id !== tienda.id)) {
      throw new CajaError("PERMISO", "Tu cuenta no puede reabrir cajas en esta sucursal.");
    }
    const { rows: [sesion] } = await db.query<{ numero_caja: number }>(`
      SELECT numero_caja FROM sesion_caja WHERE id = $1::bigint AND cerrada_en = $2::timestamptz FOR UPDATE
    `, [reapertura.sesion, reapertura.cierre]);
    if (!sesion || sesion.numero_caja > tienda.cajas) {
      throw new CajaError("CONFLICTO", "El cierre cambió o la caja está inactiva. Actualiza el historial.");
    }
    const { rows: [estado] } = await db.query<{ posterior: boolean; versionado: boolean }>(`
      SELECT EXISTS (SELECT 1 FROM sesion_caja WHERE tienda_id = $1::bigint AND numero_caja = $2::smallint
                       AND (id > $3::bigint OR cerrada_en IS NULL)) AS posterior,
             to_regclass('cierre_caja') IS NOT NULL AS versionado
    `, [tienda.id, sesion.numero_caja, reapertura.sesion]);
    if (estado.posterior) throw new CajaError("CONFLICTO", "Esta caja ya tiene una sesión posterior o abierta.");
    if (!estado.versionado) throw new CajaError("CONFLICTO", "La reapertura requiere el historial de cierres de la migración 007.");
    if (acceso.rol === "SUPERUSUARIO") {
      // La función 007 acepta Administración y Dueña. El trigger conserva el cierre y registra el motivo.
      await db.query("SELECT set_config('app.motivo', $1, true)", [reapertura.motivo]);
      await db.query(`
        UPDATE sesion_caja SET cerrada_por = NULL, cerrada_en = NULL, arqueo = NULL, motivo_diferencia = NULL,
          diferencia_revisada_por = NULL, diferencia_revisada_en = NULL WHERE id = $1::bigint
      `, [reapertura.sesion]);
    } else {
      await db.query("SELECT reabrir_sesion_caja($1::bigint, $2)", [reapertura.sesion, reapertura.motivo]);
    }
    return { ok: true };
  });
}

export function cerrarCaja(actor: string, arqueo: ArqueoCaja) {
  return withDatabaseTransaction(async db => {
    await db.query("SELECT set_config('app.usuario_id', $1, true)", [actor]);
    const acceso = await exigirAdministracion(db, actor);
    const { rows: [sesion] } = await db.query<{ tienda_id: string; cerrada: boolean }>(`
      SELECT tienda_id::text, cerrada_en IS NOT NULL AS cerrada FROM sesion_caja WHERE id = $1::bigint FOR UPDATE
    `, [arqueo.sesion]);
    if (!sesion || sesion.cerrada) throw new CajaError("CONFLICTO", "Esta caja ya se cerró o la sesión dejó de estar disponible.");
    if (!acceso.global && acceso.tienda_id !== sesion.tienda_id) {
      throw new CajaError("PERMISO", "Tu cuenta necesita acceso a esta sucursal para cerrar la caja.");
    }

    const importes = await consultarImportes(db, [arqueo.sesion]);
    if (importes.length !== arqueo.lineas.length || importes.some(i => !arqueo.lineas.some(l => l.metodo === i.metodo && l.esperado === i.esperado))) {
      throw new CajaError("CONFLICTO", "Los importes de la caja cambiaron. Actualiza el estado y revisa el arqueo antes de cerrar.");
    }
    await db.query("SELECT cerrar_sesion_caja($1::bigint, $2::jsonb, $3)", [
      arqueo.sesion, JSON.stringify(arqueo.lineas.map(({ metodo, contado }) => ({ metodo, contado }))), arqueo.motivo,
    ]);
    return { ok: true };
  });
}
