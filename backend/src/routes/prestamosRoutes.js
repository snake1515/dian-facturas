// backend/src/routes/prestamosRoutes.js
// PostgreSQL — mismo patrón que las demás rutas del proyecto

const express = require('express');
const router  = express.Router();
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const { pool } = require('../models/db');
const storageService = require('../services/storageService');
const { authMiddleware, adminOnly } = require('../middleware/auth');

// ─── Multer en memoria → Supabase Storage ───────────────────────────────────
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Misma tabla de prefijos de código -> categoría/cuenta contable que usa el
// frontend (Prestamos.js, GRUPOS_CONTABLES) — se replica aquí porque
// /sincronizar-categorias corre en el servidor y necesita el mismo criterio
// de respaldo para productos que nunca se dieron de alta en el catálogo
// (prestamo_productos) pero cuyo prefijo de código ya identifica su
// categoría real.
const GRUPOS_CONTABLES = {
  '010101': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010102': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010103': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010104': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010105': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010106': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010107': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010108': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010201': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010202': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010203': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010204': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010205': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010206': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010207': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '010208': { cuenta: '14150501', categoria: 'MEDICAMENTOS' },
  '020101': { cuenta: '14200501', categoria: 'DISPOSITIVOS MEDICOS' },
  '020102': { cuenta: '14200501', categoria: 'DISPOSITIVOS MEDICOS' },
  '020103': { cuenta: '14200501', categoria: 'DISPOSITIVOS MEDICOS' },
  '150101': { cuenta: '14230501', categoria: 'GLOBULOS ROJOS' },
  '150202': { cuenta: '14230502', categoria: 'PLASMA' },
  '150303': { cuenta: '14230503', categoria: 'PLAQUETAS' },
  '150401': { cuenta: '14230504', categoria: 'CRIOPRECIPITADOS' },
  '030101': { cuenta: '14151001', categoria: 'COMPLEMENTOS NUTRICIONALES' },
  '030201': { cuenta: '14151001', categoria: 'COMPLEMENTOS NUTRICIONALES' },
  '070101': { cuenta: '14210101', categoria: 'GASES MEDICINALES' },
  '070202': { cuenta: '14210201', categoria: 'GASES ARTERIALES' },
  '070303': { cuenta: '14210301', categoria: 'LABORATORIO CLINICO' },
};
function getCategoriaFromCodigo(codigo) {
  if (!codigo) return null;
  const cod10 = String(codigo).padStart(10, '0');
  return GRUPOS_CONTABLES[cod10.substring(0, 6)] || null;
}

async function subirPDF(file, carpeta) {
  if (!file) return null;
  const filename = `prestamos/${carpeta}/${Date.now()}_${file.originalname}`;
  await storageService.subirArchivo(file.buffer, filename, file.mimetype);
  return filename; // Retorna solo el filename, no la URL
}

// Servir PDFs e imágenes desde Supabase Storage (usando backend autenticado)
router.get('/soporte/*', async (req, res) => {
  try {
    const filepath = req.params[0]; // prestamos/documentos/1782014160410_pdf_factura_27663.pdf
    // Solo archivos del módulo de préstamos (esta ruta queda pública porque los
    // PDF se abren con enlaces directos, sin encabezado de autorización).
    if (!/^prestamos\//.test(filepath) || filepath.includes('..')) {
      return res.status(404).json({ error: 'Archivo no encontrado' });
    }
    const buffer = await storageService.descargarArchivo(filepath);
    
    // Detectar tipo de archivo por extensión
    const ext = path.extname(filepath).toLowerCase();
    let contentType = 'application/pdf';
    if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
    if (ext === '.png') contentType = 'image/png';
    if (ext === '.gif') contentType = 'image/gif';
    if (ext === '.webp') contentType = 'image/webp';
    
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(filepath)}"`);
    res.send(buffer);
  } catch (e) {
    // Se incluye el detalle real (p. ej. HTTP 402 = Storage restringido por cuota)
    console.error('❌ Soporte préstamos', req.params[0], e.message);
    res.status(404).json({ error: 'Archivo no encontrado', detalle: e.message });
  }
});

// ─── Todo lo que sigue exige sesión iniciada ───────────────────────────────
// Antes, la mayoría de rutas de préstamos respondían sin token: cualquiera con
// la URL del backend podía listar préstamos/cruces, registrar o revertir
// cruces e incluso purgar documentos. Solo /soporte/* (arriba) queda pública.
router.use(authMiddleware);

// ═══════════════════════════════════════════════════════════════════════════
//  CLÍNICAS
// ═══════════════════════════════════════════════════════════════════════════

router.get('/clinicas', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM prestamo_clinicas ORDER BY nombre ASC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/clinicas', async (req, res) => {
  try {
    const { nombre, ciudad, contacto } = req.body;
    if (!nombre) return res.status(400).json({ error: 'nombre requerido' });
    const { rows } = await pool.query(
      'INSERT INTO prestamo_clinicas (nombre) VALUES ($1) RETURNING *',
      [nombre]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/clinicas/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM prestamo_clinicas WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  PRODUCTOS
// ═══════════════════════════════════════════════════════════════════════════

router.get('/productos', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM prestamo_productos ORDER BY nombre ASC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Crear o actualizar un solo producto del catálogo (por código) — para dar de
// alta, desde la pestaña Productos, productos que solo existían como ítems
// dentro de documentos de préstamo pero nunca se habían catalogado.
router.post('/productos', async (req, res) => {
  try {
    const { codigo, nombre, unidad, precio_unitario, categoria, cuenta_contable } = req.body;
    if (!codigo) return res.status(400).json({ error: 'codigo requerido' });
    const { rows } = await pool.query(`
      INSERT INTO prestamo_productos (codigo, nombre, unidad, precio_unitario, categoria, cuenta_contable)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (codigo) DO UPDATE SET
        nombre          = COALESCE(EXCLUDED.nombre, prestamo_productos.nombre),
        unidad          = COALESCE(EXCLUDED.unidad, prestamo_productos.unidad),
        precio_unitario = COALESCE(NULLIF(EXCLUDED.precio_unitario, 0), prestamo_productos.precio_unitario),
        categoria       = EXCLUDED.categoria,
        cuenta_contable = COALESCE(EXCLUDED.cuenta_contable, prestamo_productos.cuenta_contable)
      RETURNING *
    `, [codigo, nombre || null, unidad || null, precio_unitario || 0, categoria || null, cuenta_contable || null]);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Carga masiva desde Excel
router.post('/productos/bulk', async (req, res) => {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows) || rows.length === 0)
      return res.status(400).json({ error: 'rows requerido' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const item of rows) {
        await client.query(`
          INSERT INTO prestamo_productos (codigo, nombre, unidad, precio_unitario, categoria, cuenta_contable)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (codigo) DO UPDATE SET
            nombre          = EXCLUDED.nombre,
            unidad          = EXCLUDED.unidad,
            precio_unitario = EXCLUDED.precio_unitario,
            categoria       = EXCLUDED.categoria,
            cuenta_contable = EXCLUDED.cuenta_contable
        `, [item.codigo, item.nombre, item.unidad || null, item.precio_unitario || 0, item.categoria || null, item.cuenta_contable || null]);
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    const { rows: updated } = await pool.query('SELECT * FROM prestamo_productos ORDER BY nombre ASC');
    res.json(updated);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  PRÉSTAMOS
// ═══════════════════════════════════════════════════════════════════════════

router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM prestamos ORDER BY created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/', upload.single('soporte'), async (req, res) => {
  try {
    const {
      tipo, clinica_id, clinica_nombre,
      bodega_codigo, bodega_nombre,
      fecha, documento_contable, observaciones, items,
    } = req.body;

    if (!tipo || !fecha || !documento_contable)
      return res.status(400).json({ error: 'tipo, fecha y documento_contable son requeridos' });

    const soporte_url = req.file ? await subirPDF(req.file, 'documentos') : null;
    const itemsParsed = typeof items === 'string' ? JSON.parse(items) : (items || []);

    const { rows } = await pool.query(`
      INSERT INTO prestamos
        (tipo, clinica_id, clinica_nombre, bodega_codigo, bodega_nombre,
         fecha, documento_contable, observaciones, soporte_url, items, estado)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'abierto')
      RETURNING *
    `, [
      tipo,
      clinica_id || null,
      clinica_nombre || null,
      bodega_codigo || null,
      bodega_nombre || null,
      fecha,
      documento_contable,
      observaciones || null,
      soporte_url,
      JSON.stringify(itemsParsed),
    ]);

    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});


// Actualizar precio de un producto
// Actualizar un producto del catálogo (precio, categoría, cuenta contable)
router.patch('/productos/:id', async (req, res) => {
  try {
    const { precio_unitario, categoria, cuenta_contable } = req.body;
    const { rows: [actual] } = await pool.query('SELECT * FROM prestamo_productos WHERE id = $1', [req.params.id]);
    if (!actual) return res.status(404).json({ error: 'Producto no encontrado' });
    const { rows } = await pool.query(
      'UPDATE prestamo_productos SET precio_unitario = $1, categoria = $2, cuenta_contable = $3 WHERE id = $4 RETURNING *',
      [
        precio_unitario !== undefined ? precio_unitario : actual.precio_unitario,
        categoria !== undefined ? (categoria || null) : actual.categoria,
        cuenta_contable !== undefined ? (cuenta_contable || null) : actual.cuenta_contable,
        req.params.id,
      ]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Sincroniza categoría/cuenta contable del catálogo (prestamo_productos)
// hacia los ítems YA guardados en documentos de préstamo existentes
// (prestamos.items, por código). Es necesario porque cada documento guarda
// su propia copia (congelada) de categoría/cuenta al momento de crearse —
// corregir el catálogo por sí solo no actualiza retroactivamente los
// documentos que ya existen, y por eso "Otro" en el resumen no bajaba
// aunque se corrigiera el catálogo.
router.post('/sincronizar-categorias', authMiddleware, adminOnly, async (req, res) => {
  const client = await pool.connect();
  try {
    const { rows: catalogo } = await client.query('SELECT codigo, categoria, cuenta_contable FROM prestamo_productos');
    const mapaCatalogo = {};
    catalogo.forEach(p => { mapaCatalogo[p.codigo] = { categoria: p.categoria, cuenta_contable: p.cuenta_contable }; });

    const { rows: docs } = await client.query('SELECT id, items FROM prestamos');
    let documentosActualizados = 0;
    let itemsActualizados = 0;

    await client.query('BEGIN');
    for (const doc of docs) {
      let cambio = false;
      const nuevosItems = (doc.items || []).map(it => {
        // Prioridad: catálogo (prestamo_productos) primero; si el código no
        // está catalogado o no tiene categoría propia, se usa la tabla de
        // prefijos como respaldo — así se corrigen también los productos
        // que nunca se dieron de alta en el catálogo.
        const infoCatalogo = mapaCatalogo[it.codigo];
        const infoPrefijo = getCategoriaFromCodigo(it.codigo);
        const catNueva = infoCatalogo?.categoria || infoPrefijo?.categoria || null;
        const cuentaNueva = infoCatalogo?.cuenta_contable || infoPrefijo?.cuenta || null;
        if (!catNueva && !cuentaNueva) return it; // nada que corregir para este código
        if ((it.categoria || null) !== catNueva || (it.cuenta_contable || null) !== cuentaNueva) {
          cambio = true;
          itemsActualizados++;
          return { ...it, categoria: catNueva, cuenta_contable: cuentaNueva };
        }
        return it;
      });
      if (cambio) {
        await client.query('UPDATE prestamos SET items = $1 WHERE id = $2', [JSON.stringify(nuevosItems), doc.id]);
        documentosActualizados++;
      }
    }
    await client.query('COMMIT');
    res.json({ documentos_revisados: docs.length, documentos_actualizados: documentosActualizados, items_actualizados: itemsActualizados });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally { client.release(); }
});

// Limpiar tabla productos
router.delete('/productos/clear', adminOnly, async (req, res) => {
  try {
    await pool.query('DELETE FROM prestamo_productos');
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Edición completa de un movimiento (préstamo/devolución) — solo admin.
// Acepta cualquier subconjunto de los campos editables; solo se actualizan
// los que vienen presentes en el body (permite tanto ediciones parciales,
// como el cambio de estado que ya usaban otras partes del sistema).
const CAMPOS_EDITABLES_PRESTAMO = [
  'tipo', 'clinica_id', 'clinica_nombre', 'bodega_codigo', 'bodega_nombre',
  'fecha', 'documento_contable', 'observaciones', 'estado', 'items',
];

router.patch('/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const sets = [];
    const values = [];
    let i = 1;

    for (const campo of CAMPOS_EDITABLES_PRESTAMO) {
      if (!(campo in req.body)) continue;
      let valor = req.body[campo];
      if (campo === 'items') {
        valor = JSON.stringify(typeof valor === 'string' ? JSON.parse(valor) : (valor || []));
      }
      sets.push(`${campo} = $${i}`);
      values.push(valor);
      i++;
    }

    if (sets.length === 0) {
      return res.status(400).json({ error: 'No se enviaron campos para actualizar' });
    }

    values.push(req.params.id);
    const { rows } = await pool.query(
      `UPDATE prestamos SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
      values
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Movimiento no encontrado' });

    // Si se editaron los items, el saldo cruzado con otros documentos pudo
    // cambiar de sentido (p. ej. se corrige una cantidad mal importada) —
    // recalculamos el estado real de este documento Y de todos los que estén
    // cruzados con él, para que quede consistente con lo que ahora muestra
    // el Kárdex (que sí lee los items en vivo).
    let doc = rows[0];
    if ('items' in req.body) {
      const { rows: relacionados } = await pool.query(
        `SELECT DISTINCT unnest(ARRAY[prestamo_id, devolucion_id]) AS doc_id
         FROM prestamo_cruces WHERE prestamo_id = $1 OR devolucion_id = $1`,
        [req.params.id]
      );
      const idsARecalcular = new Set([Number(req.params.id), ...relacionados.map(r => r.doc_id)]);
      for (const id of idsARecalcular) await recalcularEstadoDocumento(pool, id);
      const { rows: refrescado } = await pool.query('SELECT * FROM prestamos WHERE id = $1', [req.params.id]);
      doc = refrescado[0];
    }
    res.json(doc);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Edición de la descripción (observaciones) de un documento. Solo admin.
// Guarda la fecha/hora y el usuario de la última edición para mostrar
// "Editado el … por …" debajo de la descripción.
router.patch('/:id/descripcion', authMiddleware, adminOnly, async (req, res) => {
  try {
    const texto = String(req.body?.observaciones ?? '').trim();
    if (texto.length > 5000) return res.status(400).json({ error: 'La descripción es demasiado larga (máximo 5000 caracteres)' });
    const quien = (req.user && (req.user.nombre || req.user.email)) || 'admin';
    const { rows } = await pool.query(
      `UPDATE prestamos SET observaciones = $1, observaciones_editado_en = NOW(), observaciones_editado_por = $2
       WHERE id = $3 RETURNING *`, [texto || null, quien, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Movimiento no encontrado' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Corrección de precios unitarios desde el detalle del documento (pestaña
// Movimientos). Solo cambia precio_unitario de cada producto; cantidades,
// códigos y demás campos quedan intactos, por eso no afecta cruces ni estados.
// Lo pueden hacer los mismos roles que editan préstamos en el frontend.
router.patch('/:id/precios', authMiddleware, async (req, res) => {
  try {
    if (!['admin', 'editor', 'regente'].includes(req.user?.rol)) {
      return res.status(403).json({ error: 'No tienes permiso para corregir valores de préstamos' });
    }
    const precios = req.body?.precios;
    if (!Array.isArray(precios) || precios.length === 0) {
      return res.status(400).json({ error: 'No se enviaron precios para actualizar' });
    }
    const { rows } = await pool.query('SELECT items FROM prestamos WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Movimiento no encontrado' });
    const items = typeof rows[0].items === 'string' ? JSON.parse(rows[0].items) : (rows[0].items || []);
    for (const cambio of precios) {
      const idx = Number(cambio.index);
      const valor = Number(cambio.precio_unitario);
      if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
        return res.status(400).json({ error: `Producto inválido (posición ${cambio.index})` });
      }
      if (cambio.codigo != null && String(items[idx].codigo) !== String(cambio.codigo)) {
        return res.status(409).json({ error: 'El documento cambió mientras lo editabas. Recarga e intenta de nuevo.' });
      }
      if (!Number.isFinite(valor) || valor < 0) {
        return res.status(400).json({ error: `Precio inválido para ${items[idx].codigo}` });
      }
      items[idx] = { ...items[idx], precio_unitario: valor };
    }
    const { rows: act } = await pool.query(
      'UPDATE prestamos SET items = $1 WHERE id = $2 RETURNING *',
      [JSON.stringify(items), req.params.id]
    );
    res.json(act[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  DEVOLUCIONES
// ═══════════════════════════════════════════════════════════════════════════

router.get('/devoluciones', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM prestamo_devoluciones ORDER BY fecha DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/devoluciones', upload.single('soporte'), async (req, res) => {
  try {
    const { prestamo_id, fecha, documento_contable, items } = req.body;

    if (!prestamo_id || !fecha || !documento_contable)
      return res.status(400).json({ error: 'prestamo_id, fecha y documento_contable requeridos' });

    const soporte_url  = req.file ? await subirPDF(req.file, 'devoluciones') : null;
    const itemsParsed  = typeof items === 'string' ? JSON.parse(items) : (items || []);

    const { rows } = await pool.query(`
      INSERT INTO prestamo_devoluciones (prestamo_id, fecha, documento_contable, soporte_url, items)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [prestamo_id, fecha, documento_contable, soporte_url, JSON.stringify(itemsParsed)]);

    // Recalcular estado del préstamo padre
    const { rows: [prestamo] } = await pool.query('SELECT items FROM prestamos WHERE id = $1', [prestamo_id]);
    const itemsPrest  = prestamo?.items || [];
    const totalPrest  = itemsPrest.reduce((s, i) => s + Number(i.cantidad), 0);

    const { rows: todasDevs } = await pool.query(
      'SELECT items FROM prestamo_devoluciones WHERE prestamo_id = $1', [prestamo_id]
    );
    const totalDev = todasDevs.flatMap(d => d.items || []).reduce((s, i) => s + Number(i.cantidad), 0);

    const nuevoEstado = totalDev >= totalPrest ? 'cerrado' : 'parcial';
    await pool.query('UPDATE prestamos SET estado = $1 WHERE id = $2', [nuevoEstado, prestamo_id]);

    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});


// ═══════════════════════════════════════════════════════════════════════════
//  PURGA MASIVA
// ═══════════════════════════════════════════════════════════════════════════

router.delete('/purgar', adminOnly, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM prestamo_cruces');
    await client.query('DELETE FROM prestamo_devoluciones');
    await client.query('DELETE FROM prestamos');
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  IMPORTACIÓN MASIVA DESDE EXCEL
// ═══════════════════════════════════════════════════════════════════════════
// Recibe array de documentos pre-procesados desde el frontend
// Cada documento: { tipo, documento_contable, fecha, observaciones,
//                   clinica_nombre, bodega_codigo, bodega_nombre, items[] }
router.post('/importar-masivo', async (req, res) => {
  try {
    const { documentos } = req.body;
    if (!Array.isArray(documentos) || documentos.length === 0)
      return res.status(400).json({ error: 'documentos requerido' });

    const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
    const client = await pool.connect();
    const creados = [];
    const omitidos = [];
    const errores = [];

    try {
      await client.query('BEGIN');

      for (const doc of documentos) {
        // Validar fecha antes de intentar el insert — un documento con fecha
        // inválida se omite y se reporta, en vez de abortar TODA la importación.
        if (!doc.fecha || !FECHA_RE.test(doc.fecha)) {
          errores.push({ documento_contable: doc.documento_contable, motivo: `Fecha inválida: "${doc.fecha}"` });
          continue;
        }

        // Verificar si ya existe
        const { rows: existe } = await client.query(
          'SELECT id FROM prestamos WHERE documento_contable = $1',
          [doc.documento_contable]
        );
        if (existe.length > 0) {
          omitidos.push(doc.documento_contable);
          continue;
        }

        // Auto-crear clínica si no existe
        let clinica_id = null;
        if (doc.clinica_nombre) {
          const { rows: cl } = await client.query(
            'SELECT id FROM prestamo_clinicas WHERE UPPER(nombre) = UPPER($1)',
            [doc.clinica_nombre]
          );
          if (cl.length > 0) {
            clinica_id = cl[0].id;
          } else {
            const { rows: nueva } = await client.query(
              'INSERT INTO prestamo_clinicas (nombre) VALUES ($1) RETURNING id',
              [doc.clinica_nombre]
            );
            clinica_id = nueva[0].id;
          }
        }

        const { rows } = await client.query(`
          INSERT INTO prestamos
            (tipo, clinica_id, clinica_nombre, bodega_codigo, bodega_nombre,
             fecha, documento_contable, observaciones, items, estado)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'abierto')
          RETURNING *
        `, [
          doc.tipo,
          clinica_id,
          doc.clinica_nombre || null,
          doc.bodega_codigo || null,
          doc.bodega_nombre || null,
          doc.fecha,
          doc.documento_contable,
          doc.observaciones || null,
          JSON.stringify(doc.items || []),
        ]);
        creados.push(rows[0]);
      }

      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    res.json({
      creados: creados.length,
      omitidos: omitidos.length,
      omitidos_docs: omitidos,
      errores: errores.length,
      errores_docs: errores,
      documentos: creados,
    });
  } catch (e) { console.error('importar-masivo ERROR:', e.message); res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  REPARAR DOCUMENTOS YA IMPORTADOS (bug histórico: filas con el mismo código
//  repetidas en una misma hoja se perdían en vez de sumarse — ya corregido en
//  procesarExcelMasivo del frontend, pero los documentos importados ANTES de
//  ese arreglo quedaron con cantidades/items incompletos en la base de datos).
//  Recibe el mismo array `documentos` (re-parseado del Excel original con la
//  lógica ya corregida) y, SOLO para los documentos que ya existen, compara
//  el total contra lo guardado: si el nuevo total es mayor (o sea, se estaban
//  perdiendo líneas), reemplaza los items y recalcula el estado. Nunca reduce
//  cantidades — si el archivo re-subido diera un total menor, se omite ese
//  documento como medida de seguridad, para no perder datos por accidente.
// ═══════════════════════════════════════════════════════════════════════════
// Dry run de /reparar-items: compara lo que el Excel dice que debería ser contra
// lo que hay guardado, y devuelve el detalle de las diferencias SIN tocar la base.
// Sirve para dimensionar el daño del bug de precio unitario mal promediado (cuando
// un mismo código venía en varias filas/lotes con costos unitarios distintos y el
// import se quedaba con el precio de la primera fila) antes de decidir reparar.
router.post('/auditar-items', async (req, res) => {
  try {
    const { documentos } = req.body;
    if (!Array.isArray(documentos) || documentos.length === 0)
      return res.status(400).json({ error: 'documentos requerido' });

    const diferencias   = [];
    const sinCambios    = [];
    const noEncontrados = [];

    for (const doc of documentos) {
      const { rows: existentes } = await pool.query(
        'SELECT id, documento_contable, fecha, clinica_nombre, items FROM prestamos WHERE documento_contable = $1',
        [doc.documento_contable]
      );
      if (existentes.length === 0) { noEncontrados.push(doc.documento_contable); continue; }

      const actual        = existentes[0];
      const itemsActuales = actual.items || [];
      const itemsNuevos   = doc.items    || [];

      const sum     = (arr, f) => arr.reduce((s, i) => s + f(i), 0);
      const cantAct = sum(itemsActuales, i => Number(i.cantidad || 0));
      const cantNue = sum(itemsNuevos,   i => Number(i.cantidad || 0));
      const valAct  = sum(itemsActuales, i => Number(i.cantidad || 0) * Number(i.precio_unitario || 0));
      const valNue  = sum(itemsNuevos,   i => Number(i.cantidad || 0) * Number(i.precio_unitario || 0));

      const difCant = cantNue - cantAct;
      const difVal  = valNue  - valAct;

      if (Math.abs(difCant) < 0.001 && Math.abs(difVal) <= 1) {
        sinCambios.push(doc.documento_contable);
        continue;
      }

      // Detalle por código, para saber exactamente qué producto está mal
      const porCodigo = {};
      const slot = (c, nombre) => (porCodigo[c] = porCodigo[c] || {
        codigo: c, nombre: nombre || '',
        cantidad_actual: 0, precio_actual: 0,
        cantidad_excel: 0,  precio_excel: 0,
      });

      itemsActuales.forEach(i => {
        const s = slot(i.codigo, i.nombre);
        s.cantidad_actual = Number(i.cantidad || 0);
        s.precio_actual   = Number(i.precio_unitario || 0);
      });
      itemsNuevos.forEach(i => {
        const s = slot(i.codigo, i.nombre);
        s.nombre         = s.nombre || i.nombre || '';
        s.cantidad_excel = Number(i.cantidad || 0);
        s.precio_excel   = Number(i.precio_unitario || 0);
      });

      const itemsConDiferencia = Object.values(porCodigo)
        .filter(c => Math.abs(c.cantidad_excel - c.cantidad_actual) > 0.001
                  || Math.abs(c.precio_excel   - c.precio_actual)   > 0.01)
        .map(c => ({
          ...c,
          valor_actual: c.cantidad_actual * c.precio_actual,
          valor_excel:  c.cantidad_excel  * c.precio_excel,
        }));

      // reparar-items nunca reduce la cantidad total de un documento: si este
      // Excel trae menos cantidad de la que ya hay guardada (típico cuando el
      // archivo no incluye TODAS las filas del documento — un producto quedó
      // fuera de este export puntual), el documento queda protegido y
      // reparar-items lo deja intacto. Esto se calcula aquí con el mismo
      // criterio exacto que usa reparar-items, para no mostrarle al usuario
      // una advertencia de "se va a corregir" sobre un documento que en
      // realidad no se va a tocar.
      const accion = difCant < -0.001 ? 'protegido_reduccion' : 'corrige';

      diferencias.push({
        id: actual.id,
        documento_contable: doc.documento_contable,
        fecha:   actual.fecha,
        clinica: actual.clinica_nombre,
        cantidad_actual: cantAct, cantidad_excel: cantNue, diferencia_cantidad: difCant,
        valor_actual:    valAct,  valor_excel:    valNue,  diferencia_valor:    difVal,
        accion,
        tipo_problema:
          Math.abs(difCant) > 0.001 && Math.abs(difVal) > 1
            ? 'cantidad y valor'
            : Math.abs(difCant) > 0.001
              ? 'solo cantidad'
              : 'solo valor (precio unitario mal promediado)',
        items: itemsConDiferencia,
      });
    }

    diferencias.sort((a, b) => Math.abs(b.diferencia_valor) - Math.abs(a.diferencia_valor));

    const protegidos = diferencias.filter(d => d.accion === 'protegido_reduccion');
    const seCorrigen = diferencias.filter(d => d.accion === 'corrige');

    res.json({
      con_diferencias: diferencias.length, diferencias,
      se_corrigen: seCorrigen.length,
      protegidos:  protegidos.length,
      sin_cambios: sinCambios.length,
      no_encontrados: noEncontrados.length, no_encontrados_docs: noEncontrados,
      // Impacto neto SOLO de lo que reparar-items realmente va a aplicar —
      // los documentos protegidos no aportan a este número porque no se tocan.
      impacto_total_valor: seCorrigen.reduce((s, d) => s + d.diferencia_valor, 0),
    });
  } catch (e) {
    console.error('auditar-items ERROR:', e.message);
    res.status(500).json({ error: e.message });
  }
});

router.post('/reparar-items', async (req, res) => {
  try {
    const { documentos } = req.body;
    if (!Array.isArray(documentos) || documentos.length === 0)
      return res.status(400).json({ error: 'documentos requerido' });

    const client = await pool.connect();
    const corregidos = [];
    const sinCambios = [];
    const omitidosPorReduccion = [];
    const noEncontrados = [];

    try {
      await client.query('BEGIN');

      for (const doc of documentos) {
        const { rows: existentes } = await client.query(
          'SELECT * FROM prestamos WHERE documento_contable = $1',
          [doc.documento_contable]
        );
        if (existentes.length === 0) {
          noEncontrados.push(doc.documento_contable);
          continue;
        }
        const actual = existentes[0];
        const itemsActuales = actual.items || [];
        const itemsNuevos = doc.items || [];

        const cantidadActual = itemsActuales.reduce((s, i) => s + Number(i.cantidad), 0);
        const cantidadNueva = itemsNuevos.reduce((s, i) => s + Number(i.cantidad), 0);
        const valorActual = itemsActuales.reduce((s, i) => s + Number(i.cantidad) * Number(i.precio_unitario || 0), 0);
        const valorNuevo = itemsNuevos.reduce((s, i) => s + Number(i.cantidad) * Number(i.precio_unitario || 0), 0);

        const mismaCantidad = Math.abs(cantidadNueva - cantidadActual) < 0.001;
        const valorDifiere  = Math.abs(valorNuevo - valorActual) > 1;

        // Protección original: si el archivo re-subido trae MENOS cantidad de la
        // que ya está registrada, no se toca nada.
        if (cantidadNueva < cantidadActual) {
          omitidosPorReduccion.push({
            documento_contable: doc.documento_contable,
            cantidad_actual: cantidadActual, cantidad_en_archivo: cantidadNueva,
          });
          continue;
        }

        // Misma cantidad y mismo valor: no hay nada que corregir.
        if (mismaCantidad && !valorDifiere) {
          sinCambios.push(doc.documento_contable);
          continue;
        }

        // Se llega aquí si la cantidad aumentó, o si la cantidad es la misma pero
        // el valor difiere — el caso del precio unitario mal promediado entre
        // lotes. En ese escenario el valor SÍ puede bajar: esa es la corrección.

        await client.query('UPDATE prestamos SET items = $1 WHERE id = $2', [JSON.stringify(itemsNuevos), actual.id]);
        const nuevoEstado = await recalcularEstadoDocumento(client, actual.id);

        corregidos.push({
          documento_contable: doc.documento_contable,
          cantidad_antes: cantidadActual, cantidad_despues: cantidadNueva,
          valor_antes: valorActual, valor_despues: valorNuevo,
          estado_despues: nuevoEstado,
        });
      }

      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    res.json({
      corregidos: corregidos.length, corregidos_detalle: corregidos,
      sin_cambios: sinCambios.length,
      omitidos_por_reduccion: omitidosPorReduccion.length, omitidos_por_reduccion_detalle: omitidosPorReduccion,
      no_encontrados: noEncontrados.length, no_encontrados_docs: noEncontrados,
    });
  } catch (e) { console.error('reparar-items ERROR:', e.message); res.status(500).json({ error: e.message }); }
});


// ═══════════════════════════════════════════════════════════════════════════
//  CRUCES  (soporta multicruce: un préstamo con varias devoluciones,
//  una devolución con varios préstamos, o combinaciones entre ambos)
// ═══════════════════════════════════════════════════════════════════════════

// Recalcula el estado de un documento (préstamo o devolución) sumando
// TODOS los cruces en los que participa, sin importar si es de un lado u otro
async function recalcularEstadoDocumento(client, documentoId) {
  // Estado real, producto por producto — la MISMA regla que usan Saldos por
  // tercero, el Plan de ajuste y la pestaña Cruces:
  //  · Préstamo (EPO/IPE): por cada código, lo prestado contra lo abonado en
  //    sus cruces (items_cruzados; en cruces manuales cuenta el código del
  //    préstamo al que se aplicó — codigo_prestamo; en cruces viejos sin
  //    detalle (NULL), los ítems de la devolución). Cada código se topa en lo
  //    prestado, así un producto de más no "cierra" otro que falta.
  //  · Devolución (IDP/ED): por cada código, lo devuelto contra lo aplicado en
  //    sus cruces (cruce viejo sin detalle = el documento completo).
  //  cerrado = no queda nada · abierto = no se ha aplicado nada · parcial = el resto.
  const { rows: [doc] } = await client.query('SELECT id, tipo, items FROM prestamos WHERE id = $1', [documentoId]);
  if (!doc) return null;
  const necesito = {};
  (doc.items || []).forEach(i => { necesito[i.codigo] = (necesito[i.codigo] || 0) + Number(i.cantidad || 0); });
  const totalDoc = Object.values(necesito).reduce((a, b) => a + b, 0);
  const aplicado = {};
  const sumar = (cod, q) => { aplicado[cod] = (aplicado[cod] || 0) + Number(q || 0); };
  const esDevolucion = doc.tipo === 'devolucion_ingreso' || doc.tipo === 'devolucion_egreso';

  if (esDevolucion) {
    const { rows } = await client.query('SELECT items_cruzados FROM prestamo_cruces WHERE devolucion_id = $1', [documentoId]);
    rows.forEach(r => {
      const items = r.items_cruzados === null || r.items_cruzados === undefined ? (doc.items || []) : r.items_cruzados;
      items.forEach(it => sumar(it.codigo, it.cantidad));
    });
  } else {
    const { rows: cr } = await client.query(
      `SELECT c.items_cruzados, d.items AS items_devolucion
       FROM prestamo_cruces c JOIN prestamos d ON d.id = c.devolucion_id
       WHERE c.prestamo_id = $1`, [documentoId]);
    cr.forEach(r => {
      const items = r.items_cruzados === null || r.items_cruzados === undefined ? (r.items_devolucion || []) : r.items_cruzados;
      items.forEach(it => sumar(it.codigo_prestamo || it.codigo, it.cantidad));
    });
  }

  const cubierto = Object.entries(necesito).reduce((a, [cod, q]) => a + Math.min(q, aplicado[cod] || 0), 0);
  const nuevoEstado = totalDoc <= 0 ? 'abierto'
    : cubierto >= totalDoc - 1e-6 ? 'cerrado'
    : cubierto > 1e-6 ? 'parcial' : 'abierto';
  await client.query('UPDATE prestamos SET estado = $1 WHERE id = $2', [nuevoEstado, documentoId]);
  return nuevoEstado;
}

// Genera el PDF del cruce con tablas y bordes
async function generarPdfCruce({ numero, fecha, observaciones, documentos }) {
  const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
  const pdfDoc   = await PDFDocument.create();
  const font     = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // ── Paleta de colores ──
  const AZUL      = rgb(0.07, 0.33, 0.65);
  const AZUL_LIGHT= rgb(0.87, 0.93, 0.98);
  const GRIS_HD   = rgb(0.93, 0.93, 0.93);
  const GRIS_LIN  = rgb(0.82, 0.82, 0.82);
  const NEGRO     = rgb(0.08, 0.08, 0.08);
  const BLANCO    = rgb(1, 1, 1);
  const VERDE     = rgb(0.06, 0.55, 0.20);
  const NARANJA   = rgb(0.76, 0.45, 0.05);
  const GRIS_TXT  = rgb(0.45, 0.45, 0.45);

  // El estado real (abierto/parcial/cerrado) de cada documento ya viene
  // calculado por recalcularEstadoDocumento() considerando TODOS sus cruces
  // — no solo los de este PDF — así que es la fuente de verdad correcta,
  // a diferencia de una comparación que solo mire lo incluido en este cruce.
  function colorEstadoDoc(e) {
    return e === 'cerrado' ? VERDE : e === 'parcial' ? NARANJA : GRIS_TXT;
  }
  function labelEstadoDoc(e) {
    return e === 'cerrado' ? 'CERRADO' : e === 'parcial' ? 'PARCIAL' : 'ABIERTO';
  }

  const W = 612, H = 792;
  const ML = 45, MR = 45;  // márgenes izq/der
  const CW = W - ML - MR;  // ancho útil = 522

  let page = pdfDoc.addPage([W, H]);
  let y = H - 48;

  // ── helpers ──────────────────────────────────────────────────────────────
  // Las fuentes estándar (WinAnsi) no pueden codificar cualquier carácter
  // Unicode. Los textos libres (observaciones/descripciones escritas por
  // distintas personas) suelen traer guiones largos, comillas "curvas" o
  // viñetas pegadas desde Word/Excel — sin esto, pdf-lib lanza un error y
  // aborta el PDF completo por un solo carácter. Se normalizan los casos
  // comunes a su equivalente ASCII y se descarta cualquier otro carácter
  // no soportado, en vez de dejar que reviente la generación.
  const MAPA_CARACTERES = {
    '\u2013': '-', '\u2014': '-', '\u2012': '-', '\u2015': '-',   // guiones largos
    '\u2018': "'", '\u2019': "'", '\u201A': "'",                   // comillas simples curvas
    '\u201C': '"', '\u201D': '"', '\u201E': '"',                   // comillas dobles curvas
    '\u2022': '-', '\u25CF': '-', '\u25AA': '-',                   // viñetas
    '\u2026': '...',                                                // puntos suspensivos
    '\u00A0': ' ', '\u2007': ' ', '\u202F': ' ',                    // espacios especiales
    '\u2212': '-',                                                  // signo menos matemático
  };
  function sanearTexto(str) {
    let out = '';
    for (const ch of str) {
      if (MAPA_CARACTERES[ch] !== undefined) { out += MAPA_CARACTERES[ch]; continue; }
      const code = ch.codePointAt(0);
      // WinAnsi cubre de forma segura Latin-1 básico + acentos españoles habituales
      out += (code <= 0xFF) ? ch : '';
    }
    return out;
  }

  function texto(t, x, cy, size, f, color, maxW) {
    if (!t) return;
    const str = sanearTexto(String(t));
    if (!str) return;
    // Truncar si es necesario para no salir del margen
    let s = str;
    if (maxW) {
      while (s.length > 0 && (f || font).widthOfTextAtSize(s, size) > maxW) s = s.slice(0, -1);
      if (s.length < str.length) s = s.slice(0, -1) + '…';
    }
    page.drawText(s, { x, y: cy, size, font: f || font, color: color || NEGRO });
  }

  function rect(x, cy, w, h, fillColor, borderColor, borderWidth) {
    if (fillColor) page.drawRectangle({ x, y: cy, width: w, height: h, color: fillColor });
    if (borderColor) page.drawRectangle({ x, y: cy, width: w, height: h, borderColor, borderWidth: borderWidth || 0.5, color: fillColor || undefined });
  }

  function linH(cy, x1, x2, color) {
    page.drawLine({ start: { x: x1, y: cy }, end: { x: x2, y: cy }, thickness: 0.5, color: color || GRIS_LIN });
  }

  function nuevaPagina() {
    page = pdfDoc.addPage([W, H]);
    y = H - 48;
    // Encabezado mini en páginas adicionales
    rect(ML, y - 2, CW, 18, AZUL_LIGHT);
    texto(`CRUCE DE PRÉSTAMOS  ·  ${numero}`, ML + 6, y + 4, 9, fontBold, AZUL);
    y -= 28;
  }

  function checkY(needed) {
    if (y - needed < 55) { nuevaPagina(); }
  }

  // ── ENCABEZADO ────────────────────────────────────────────────────────────
  // Barra azul título
  rect(ML, y - 4, CW, 28, AZUL);
  texto('CRUCE DE PRÉSTAMOS', ML + 10, y + 6, 16, fontBold, BLANCO);
  y -= 36;

  // Recuadro consecutivo + fecha
  rect(ML, y - 22, CW, 28, AZUL_LIGHT, AZUL, 0.8);
  texto(`Consecutivo: ${numero}`, ML + 10, y - 8, 11, fontBold, AZUL);
  texto(`Fecha: ${fecha}`, ML + 280, y - 8, 10, font, NEGRO);
  y -= 38;

  // Descripción
  if (observaciones && observaciones.trim()) {
    checkY(30);
    rect(ML, y - 4, CW, 16, GRIS_HD);
    texto('Descripción:', ML + 6, y + 4, 9, fontBold, NEGRO);
    y -= 18;
    // Partir en líneas de hasta 95 chars
    const palabras = observaciones.split(' ');
    let renglon = '';
    for (const w of palabras) {
      if ((renglon + w).length > 100) {
        checkY(14);
        texto(renglon.trim(), ML + 6, y, 9, font, NEGRO);
        y -= 13;
        renglon = '';
      }
      renglon += w + ' ';
    }
    if (renglon.trim()) {
      checkY(14);
      texto(renglon.trim(), ML + 6, y, 9, font, NEGRO);
      y -= 13;
    }
    y -= 6;
  }

  // ── Sección "Documentos incluidos" ───────────────────────────────────────
  checkY(20);
  rect(ML, y - 4, CW, 16, AZUL);
  texto('Documentos incluidos en este cruce', ML + 6, y + 4, 9, fontBold, BLANCO);
  y -= 22;

  // Anchos de columnas tabla documentos: Doc | Tipo | Clínica | Fecha | Estado | Valor
  const DC = [0, 76, 136, 318, 380, 432, 522]; // posiciones relativas al ML

  // Cuánto se prestó de cada código en ESTE cruce (sumando solo los documentos
  // de tipo préstamo incluidos aquí) — se usa para no mostrar, en la tabla de
  // cada devolución, productos que en realidad pertenecen a OTRO préstamo no
  // incluido en este cruce (aunque sí formen parte del documento de devolución
  // completo). Antes se mostraba el documento entero, lo cual hacía ver como
  // "cruzado aquí" algo que en realidad se cruzó en otro CRU-xxxxx distinto.
  const tiposSalidaPre     = ['egreso', 'ingreso'];
  const tiposDevolucionPre = ['devolucion_egreso', 'devolucion_ingreso'];
  const prestadoPorCodigoPre = {};
  documentos.filter(d => tiposSalidaPre.includes(d.tipo)).forEach(d => {
    (d.items || []).forEach(i => {
      prestadoPorCodigoPre[i.codigo] = (prestadoPorCodigoPre[i.codigo] || 0) + Number(i.cantidad);
    });
  });

  for (const d of documentos) {
    // Para documentos de devolución, solo se listan (y con la cantidad topada)
    // los códigos que efectivamente corresponden a algún préstamo de este mismo
    // cruce. Los documentos de préstamo siempre muestran su lista completa,
    // porque esos productos sí son, en su totalidad, lo que se prestó.
    let itemsDoc = d.items || [];
    let itemsOcultos = 0;
    if (tiposDevolucionPre.includes(d.tipo)) {
      const original = itemsDoc;
      itemsDoc = [];
      for (const i of original) {
        const disponible = prestadoPorCodigoPre[i.codigo] || 0;
        if (disponible <= 0) { itemsOcultos++; continue; }
        const cant = Math.min(Number(i.cantidad), disponible);
        itemsDoc.push({ ...i, cantidad: cant });
        prestadoPorCodigoPre[i.codigo] = disponible - cant; // no reusar el mismo saldo en otra fila
      }
    }

    const valor = itemsDoc.reduce((s, i) => s + Number(i.cantidad) * Number(i.precio_unitario || 0), 0);
    const fechaDoc = d.fecha ? String(d.fecha).substring(0, 10) : '—';
    const nItems = itemsDoc.length;
    const altoCabDoc = 18;

    // Descripción propia del documento (observaciones de la EPO/IPE/IDP/ED),
    // partida en líneas para que quepa dentro del ancho útil de la página.
    const descLineas = [];
    if (d.observaciones && String(d.observaciones).trim()) {
      const palabras = String(d.observaciones).trim().split(/\s+/);
      let renglon = '';
      for (const w of palabras) {
        if ((renglon + w).length > 110) { descLineas.push(renglon.trim()); renglon = ''; }
        renglon += w + ' ';
      }
      if (renglon.trim()) descLineas.push(renglon.trim());
    }
    const notaOcultos = itemsOcultos > 0
      ? `${itemsOcultos} producto(s) de este documento pertenecen a otro préstamo (no incluido en este cruce) y no se listan aquí.`
      : '';
    const altoDesc  = (descLineas.length > 0 ? 4 + descLineas.length * 11 : 0) + (notaOcultos ? 11 : 0);
    const altoTabla = nItems > 0 ? 16 + nItems * 14 : 0;
    checkY(altoCabDoc + altoDesc + altoTabla + 8);

    // Cabecera del documento — fondo azul claro con borde
    rect(ML, y - altoCabDoc + 4, CW, altoCabDoc, AZUL_LIGHT, AZUL, 0.6);
    texto(d.documento_contable || '', ML + DC[0] + 4, y - 10, 9, fontBold, AZUL, DC[1] - DC[0] - 6);
    texto(d.tipo || '', ML + DC[1] + 4, y - 10, 7.5, font, NEGRO, DC[2] - DC[1] - 6);
    texto(d.clinica_nombre || '', ML + DC[2] + 4, y - 10, 8, font, NEGRO, DC[3] - DC[2] - 6);
    texto(fechaDoc, ML + DC[3] + 4, y - 10, 7.5, font, NEGRO, DC[4] - DC[3] - 6);
    texto(labelEstadoDoc(d.estado), ML + DC[4] + 4, y - 10, 7, fontBold, colorEstadoDoc(d.estado), DC[5] - DC[4] - 4);
    texto('$' + valor.toLocaleString('es-CO'), ML + DC[5] + 4, y - 10, 8, fontBold, NEGRO, DC[6] - DC[5] - 8);
    y -= altoCabDoc + 2;

    // Descripción del documento (si tiene observaciones registradas)
    if (descLineas.length > 0) {
      checkY(11);
      texto('Descripción:', ML + 4, y - 8, 7.5, fontBold, NEGRO, 58);
      texto(descLineas[0], ML + 60, y - 8, 7.5, font, NEGRO, CW - 64);
      y -= 11;
      for (let li = 1; li < descLineas.length; li++) {
        checkY(11);
        texto(descLineas[li], ML + 60, y - 8, 7.5, font, NEGRO, CW - 64);
        y -= 11;
      }
      y -= 3;
    }
    if (notaOcultos) {
      checkY(11);
      texto(notaOcultos, ML + 4, y - 8, 7, font, GRIS_TXT, CW - 8);
      y -= 11;
    }

    // Tabla de items del documento
    if (nItems > 0) {
      // Header columnas items
      rect(ML, y - 14, CW, 14, GRIS_HD, GRIS_LIN, 0.5);
      texto('Código', ML + 4, y - 10, 7.5, fontBold, NEGRO);
      texto('Producto', ML + 90, y - 10, 7.5, fontBold, NEGRO);
      texto('Cant.', ML + CW - 38, y - 10, 7.5, fontBold, NEGRO);
      y -= 14;

      for (const item of itemsDoc) {
        checkY(14);
        // Fila con borde inferior
        rect(ML, y - 12, CW, 13, null, GRIS_LIN, 0.3);
        linH(y - 12, ML, ML + CW, GRIS_LIN);
        texto(String(item.codigo || ''), ML + 4, y - 9, 7.5, font, NEGRO, 82);
        texto(item.nombre || '', ML + 90, y - 9, 7.5, font, NEGRO, 340);
        texto(String(item.cantidad ?? ''), ML + CW - 38, y - 9, 7.5, fontBold, NEGRO);
        y -= 13;
      }
      // Borde exterior de la tabla
      rect(ML, y, CW, nItems * 13 + 14, null, GRIS_LIN, 0.5);
    }
    y -= 10;
  }

  // ── Total general — discriminado: valor prestado vs. valor devuelto ────────
  // (antes se sumaban préstamo + devolución en un solo número, lo cual duplicaba
  // el valor real del cruce; ahora se muestra cada lado por separado, y solo se
  // cuenta como "devuelto" la cantidad de cada código que realmente corresponde
  // a lo prestado en este cruce — así una devolución con productos de otro
  // préstamo no incluido aquí no infla el valor devuelto).
  const tiposSalida     = ['egreso', 'ingreso'];
  const tiposDevolucion = ['devolucion_egreso', 'devolucion_ingreso'];

  const prestadoPorCodigo = {};
  documentos.filter(d => tiposSalida.includes(d.tipo)).forEach(d => {
    (d.items || []).forEach(i => {
      if (!prestadoPorCodigo[i.codigo]) prestadoPorCodigo[i.codigo] = { cantidad: 0, precio: Number(i.precio_unitario || 0) };
      prestadoPorCodigo[i.codigo].cantidad += Number(i.cantidad);
    });
  });

  const devueltoPorCodigo = {};
  documentos.filter(d => tiposDevolucion.includes(d.tipo)).forEach(d => {
    (d.items || []).forEach(i => {
      devueltoPorCodigo[i.codigo] = (devueltoPorCodigo[i.codigo] || 0) + Number(i.cantidad);
    });
  });

  let valorPrestamos = 0, valorDevueltoAplicado = 0, cantPrestada = 0, cantDevueltaAplicada = 0;
  Object.entries(prestadoPorCodigo).forEach(([codigo, info]) => {
    valorPrestamos += info.cantidad * info.precio;
    cantPrestada    += info.cantidad;
    const devuelto = Math.min(devueltoPorCodigo[codigo] || 0, info.cantidad);
    valorDevueltoAplicado += devuelto * info.precio;
    cantDevueltaAplicada  += devuelto;
  });

  const saldoPendienteValor = Math.max(0, valorPrestamos - valorDevueltoAplicado);

  // Estado real de cada lado — se toma del campo `estado` ya calculado en BD
  // para cada documento (recalcularEstadoDocumento), que sí contempla TODOS
  // los cruces del documento y no solo los incluidos en este PDF. Por eso el
  // préstamo puede aparecer CERRADO mientras la devolución que lo cruzó sigue
  // PARCIAL (le queda saldo pendiente con otros préstamos), y viceversa.
  function estadoConjunto(docs) {
    if (docs.length === 0) return null;
    const set = new Set(docs.map(d => d.estado || 'abierto'));
    return set.size === 1 ? [...set][0] : 'parcial';
  }
  const docsPrestamoLado    = documentos.filter(d => tiposSalida.includes(d.tipo));
  const docsDevolucionLado  = documentos.filter(d => tiposDevolucion.includes(d.tipo));
  const estadoPrestamos     = estadoConjunto(docsPrestamoLado);
  const estadoDevoluciones  = estadoConjunto(docsDevolucionLado);

  checkY(80);
  rect(ML, y - 76, CW, 76, GRIS_HD, GRIS_LIN, 0.5);
  texto('Valor préstamo(s) relacionado(s)', ML + 6, y - 12, 9, fontBold, NEGRO);
  texto('$' + valorPrestamos.toLocaleString('es-CO'), ML + CW - 100, y - 12, 10, fontBold, NEGRO);
  texto('Valor devuelto en este cruce', ML + 6, y - 30, 9, fontBold, NEGRO);
  texto('$' + valorDevueltoAplicado.toLocaleString('es-CO'), ML + CW - 100, y - 30, 10, fontBold, NEGRO);
  linH(y - 38, ML + 4, ML + CW - 4, GRIS_LIN);

  // Dos estados independientes — uno por lado — en vez de un único
  // "CRUCE TOTAL/PARCIAL" que antes mezclaba ambos y podía ser engañoso.
  if (estadoPrestamos) {
    texto('Estado préstamo(s):', ML + 6, y - 52, 8.5, fontBold, NEGRO);
    texto(labelEstadoDoc(estadoPrestamos), ML + 118, y - 52, 8.5, fontBold, colorEstadoDoc(estadoPrestamos));
    texto(
      estadoPrestamos === 'cerrado'
        ? 'El préstamo relacionado quedó cubierto por completo.'
        : `Al préstamo le falta por devolver: $${saldoPendienteValor.toLocaleString('es-CO')}`,
      ML + 260, y - 52, 8, font, NEGRO, CW - 264
    );
  }
  if (estadoDevoluciones) {
    texto('Estado devolución(es):', ML + 6, y - 66, 8.5, fontBold, NEGRO);
    texto(labelEstadoDoc(estadoDevoluciones), ML + 118, y - 66, 8.5, fontBold, colorEstadoDoc(estadoDevoluciones));
    texto(
      estadoDevoluciones === 'cerrado'
        ? 'La devolución quedó aplicada por completo.'
        : 'Aún tiene saldo pendiente con otro(s) préstamo(s).',
      ML + 260, y - 66, 8, font, NEGRO, CW - 264
    );
  }
  y -= 86;

  // ── Pie de página en todas las páginas ────────────────────────────────────
  const totalPags = pdfDoc.getPageCount();
  for (let pi = 0; pi < totalPags; pi++) {
    const pg = pdfDoc.getPage(pi);
    pg.drawLine({ start: { x: ML, y: 38 }, end: { x: W - MR, y: 38 }, thickness: 0.5, color: GRIS_LIN });
    pg.drawText(`Documento generado automáticamente — ${numero}`, { x: ML, y: 24, size: 7, font, color: GRIS_LIN });
    pg.drawText(`Página ${pi + 1} de ${totalPags}`, { x: W - MR - 60, y: 24, size: 7, font, color: GRIS_LIN });
  }

  // ── Anexar soportes ───────────────────────────────────────────────────────
  for (const d of documentos) {
    if (!d.soporte_url) continue;
    try {
      const buffer = await storageService.descargarArchivo(d.soporte_url);
      const ext = path.extname(d.soporte_url).toLowerCase();
      if (ext === '.pdf') {
        const donante = await PDFDocument.load(buffer, { ignoreEncryption: true });
        const paginas = await pdfDoc.copyPages(donante, donante.getPageIndices());
        paginas.forEach(pg => pdfDoc.addPage(pg));
      } else if (['.jpg', '.jpeg', '.png'].includes(ext)) {
        const img = ext === '.png' ? await pdfDoc.embedPng(buffer) : await pdfDoc.embedJpg(buffer);
        const pImg = pdfDoc.addPage([W, H]);
        const scale = Math.min((CW) / img.width, (H - 100) / img.height, 1);
        pImg.drawImage(img, { x: ML, y: H - 60 - img.height * scale, width: img.width * scale, height: img.height * scale });
      }
    } catch (e) {
      console.error(`No se pudo anexar el soporte de ${d.documento_contable}:`, e.message);
    }
  }

  return Buffer.from(await pdfDoc.save());
}

// Obtener todos los cruces
router.get('/cruces', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.*,
        p.documento_contable AS prestamo_doc,
        p.tipo               AS prestamo_tipo,
        p.estado              AS estado_prestamo,
        p.soporte_url          AS prestamo_soporte_url,
        p.clinica_nombre,
        p.items              AS prestamo_items,
        d.documento_contable AS devolucion_doc,
        d.estado              AS estado_devolucion,
        d.soporte_url          AS devolucion_soporte_url,
        d.items              AS devolucion_items,
        g.numero              AS grupo_numero,
        g.pdf_url              AS grupo_pdf_url,
        g.observaciones        AS grupo_observaciones,
        g.tiene_sobrante        AS grupo_tiene_sobrante,
        g.sobrante_detalle      AS grupo_sobrante_detalle
      FROM prestamo_cruces c
      JOIN prestamos p ON c.prestamo_id = p.id
      JOIN prestamos d ON c.devolucion_id = d.id
      LEFT JOIN cruce_grupos g ON g.id = c.grupo_id
      ORDER BY c.created_at DESC
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Crear cruce (uno o varios pares préstamo/devolución = multicruce), genera consecutivo + PDF
router.post('/cruces', async (req, res) => {
  try {
    let { pares, observaciones, prestamo_id, devolucion_id, tipo_cruce, tiene_sobrante, sobrante_detalle } = req.body;
    if (!pares) {
      // Compatibilidad con el formato anterior de un solo par
      if (!prestamo_id || !devolucion_id)
        return res.status(400).json({ error: 'prestamo_id y devolucion_id requeridos' });
      pares = [{ prestamo_id, devolucion_id, tipo_cruce: tipo_cruce || 'total' }];
    }
    if (!Array.isArray(pares) || pares.length === 0)
      return res.status(400).json({ error: 'Se requiere al menos un par préstamo/devolución' });

    // No se permite registrar cruces sin productos: cada par debe traer al
    // menos un producto (código) con cantidad mayor a cero. Un cruce sin
    // detalle de productos quedaba guardado vacío (o en NULL, que el resto
    // del sistema interpreta como "todo el documento"), y era la causa de
    // préstamos que figuraban cruzados pero seguían con todo pendiente.
    for (const par of pares) {
      const items = par.items_cruzados;
      const validos = Array.isArray(items) ? items.filter(it => it && it.codigo && Number(it.cantidad) > 0) : [];
      if (validos.length === 0) {
        return res.status(400).json({ error: 'No se puede registrar un cruce sin productos: asigna una cantidad mayor a cero a al menos un producto de cada préstamo/devolución.' });
      }
      if (validos.length !== items.length) {
        return res.status(400).json({ error: 'Hay productos del cruce sin código o con cantidad en cero; revisa las cantidades antes de registrar.' });
      }
    }

    const client = await pool.connect();
    let numero, documentos = [];
    try {
      await client.query('BEGIN');

      const { rows: [{ n }] } = await client.query("SELECT nextval('cruce_consecutivo_seq') AS n");
      numero = `CRU-${String(n).padStart(5, '0')}`;

      const { rows: [grupo] } = await client.query(
        `INSERT INTO cruce_grupos (numero, observaciones, tiene_sobrante, sobrante_detalle) VALUES ($1, $2, $3, $4) RETURNING *`,
        [numero, observaciones || null, !!tiene_sobrante, sobrante_detalle ? JSON.stringify(sobrante_detalle) : null]
      );

      const cruceRows = [];
      for (const par of pares) {
        if (!par.prestamo_id || !par.devolucion_id) continue;

        // ¿Ya existe un cruce registrado para este mismo par préstamo/devolución?
        // La tabla tiene UNIQUE(prestamo_id, devolucion_id), así que un segundo
        // INSERT para el mismo par siempre fallaría (duplicate key). En vez de
        // eso, se fusiona: se suman las cantidades por código de producto sobre
        // la fila existente y se actualiza al grupo/consecutivo más reciente.
        const { rows: existentes } = await client.query(
          `SELECT * FROM prestamo_cruces WHERE prestamo_id = $1 AND devolucion_id = $2`,
          [par.prestamo_id, par.devolucion_id]
        );

        if (existentes.length > 0) {
          const existente = existentes[0];
          const mapaItems = new Map();
          // Llave = código devuelto + código del préstamo al que se aplica
          // (cruce manual ítem por ítem, cuando la devolución entra con un
          // código distinto al que salió en el préstamo). Sin codigo_prestamo
          // la llave es la misma de siempre.
          const llaveItem = it => `${it.codigo}|${it.codigo_prestamo || ''}`;
          (existente.items_cruzados || []).forEach(it => mapaItems.set(llaveItem(it), { ...it }));
          (par.items_cruzados || []).forEach(it => {
            const k = llaveItem(it);
            if (mapaItems.has(k)) {
              const acc = mapaItems.get(k);
              acc.cantidad = Number(acc.cantidad) + Number(it.cantidad);
            } else {
              mapaItems.set(k, { ...it });
            }
          });
          const itemsFusionados = mapaItems.size > 0 ? Array.from(mapaItems.values()) : null;

          const { rows } = await client.query(`
            UPDATE prestamo_cruces
            SET tipo_cruce = $1, observaciones = $2, grupo_id = $3, items_cruzados = $4, created_at = NOW()
            WHERE id = $5
            RETURNING *
          `, [par.tipo_cruce || existente.tipo_cruce || 'total',
              par.observaciones || observaciones || existente.observaciones,
              grupo.id, itemsFusionados ? JSON.stringify(itemsFusionados) : null, existente.id]);
          cruceRows.push(rows[0]);
        } else {
          const { rows } = await client.query(`
            INSERT INTO prestamo_cruces (prestamo_id, devolucion_id, tipo_cruce, observaciones, grupo_id, items_cruzados)
            VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
          `, [par.prestamo_id, par.devolucion_id, par.tipo_cruce || 'total', par.observaciones || observaciones || null, grupo.id,
              par.items_cruzados ? JSON.stringify(par.items_cruzados) : null]);
          cruceRows.push(rows[0]);
        }
      }

      if (cruceRows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Ningún par válido para cruzar' });
      }

      // Validación final: por cada documento (préstamo o devolución) tocado
      // en esta transacción, la suma de items_cruzados de TODOS sus cruces
      // — los que ya existían más los que se acaban de crear/actualizar —
      // no puede superar la cantidad real de cada producto en el documento.
      // Se hace al final, sobre lo ya guardado en esta misma transacción,
      // para cubrir tanto un mismo par vuelto a cruzar (que se fusiona
      // sumando arriba) como un documento repartido entre varios pares
      // dentro de un mismo multicruce. Antes no existía ningún tope acá —
      // solo en el frontend, que se puede saltar llamando la API directo —
      // y eso permitió que un mismo par re-cruzado varias veces fuera
      // sumando cantidades por encima de lo que el documento real tiene.
      const idsAValidar = Array.from(new Set(cruceRows.flatMap(c => [c.prestamo_id, c.devolucion_id])));
      const { rows: docsAValidar } = await client.query(
        `SELECT id, documento_contable, items FROM prestamos WHERE id = ANY($1::int[])`, [idsAValidar]
      );
      for (const doc of docsAValidar) {
        const { rows: crucesDoc } = await client.query(
          `SELECT prestamo_id, devolucion_id, items_cruzados FROM prestamo_cruces WHERE prestamo_id = $1 OR devolucion_id = $1`, [doc.id]
        );
        const asignadoPorCodigo = {};
        const codigosDoc = new Set((doc.items || []).map(i => i.codigo));
        crucesDoc.forEach(c => (c.items_cruzados || []).forEach(it => {
          // Del lado del préstamo cuenta el código del préstamo al que se
          // aplicó (codigo_prestamo en cruces manuales); del lado de la
          // devolución, siempre el código devuelto.
          const cod = c.prestamo_id === doc.id ? (it.codigo_prestamo || it.codigo) : it.codigo;
          if (c.prestamo_id === doc.id && it.codigo_prestamo && !codigosDoc.has(it.codigo_prestamo)) {
            throw new Error(`No se puede registrar: el cruce manual apunta al código ${it.codigo_prestamo}, que no existe en ${doc.documento_contable}.`);
          }
          asignadoPorCodigo[cod] = (asignadoPorCodigo[cod] || 0) + Number(it.cantidad);
        }));
        for (const item of (doc.items || [])) {
          const asignado = asignadoPorCodigo[item.codigo] || 0;
          if (asignado > Number(item.cantidad) + 0.001) {
            throw new Error(
              `No se puede registrar: ${doc.documento_contable} quedaría con ${asignado} unidades cruzadas de ` +
              `"${item.nombre}" (código ${item.codigo}), pero el documento solo tiene ${item.cantidad}.`
            );
          }
        }
      }

      // Recalcular estado de cada documento único involucrado (en ambas direcciones)
      const idsUnicos = Array.from(new Set(cruceRows.flatMap(c => [c.prestamo_id, c.devolucion_id])));
      const estados = {};
      for (const id of idsUnicos) estados[id] = await recalcularEstadoDocumento(client, id);

      const { rows: docs } = await client.query(`SELECT * FROM prestamos WHERE id = ANY($1::int[])`, [idsUnicos]);
      documentos = docs;

      await client.query('COMMIT');

      // Generar y subir el PDF del cruce (fuera de la transacción — no bloquea si falla)
      let pdf_url = null;
      try {
        const pdfBuffer = await generarPdfCruce({
          numero, fecha: new Date().toISOString().substring(0, 10),
          observaciones: observaciones || '', documentos,
        });
        pdf_url = `prestamos/cruces_grupos/${numero}.pdf`;
        await storageService.subirArchivo(pdfBuffer, pdf_url, 'application/pdf');
        await pool.query('UPDATE cruce_grupos SET pdf_url = $1 WHERE id = $2', [pdf_url, grupo.id]);
      } catch (e) {
        console.error('Error generando PDF de cruce:', e.message);
      }

      res.status(201).json({ grupo: { ...grupo, pdf_url }, cruces: cruceRows, estados });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Editar tipo_cruce / observaciones de un cruce — solo admin
// Marcar / desmarcar un cruce sospechoso como revisado (justificado con
// soporte). Solo guarda la nota: no toca cantidades ni estados.
router.patch('/cruces/:id/revision', adminOnly, async (req, res) => {
  try {
    const nota = req.body && req.body.nota != null ? String(req.body.nota).trim() : '';
    const quien = (req.user && (req.user.nombre || req.user.email || req.user.id)) || null;
    const { rows } = nota
      ? await pool.query(
          'UPDATE prestamo_cruces SET revisado_nota = $1, revisado_at = NOW(), revisado_por = $2 WHERE id = $3 RETURNING id, revisado_nota, revisado_at, revisado_por',
          [nota, quien == null ? null : String(quien), req.params.id])
      : await pool.query(
          'UPDATE prestamo_cruces SET revisado_nota = NULL, revisado_at = NULL, revisado_por = NULL WHERE id = $1 RETURNING id',
          [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Cruce no encontrado' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.patch('/cruces/:id', authMiddleware, adminOnly, async (req, res) => {
  const client = await pool.connect();
  try {
    const { tipo_cruce, observaciones, items_cruzados } = req.body;
    if (tipo_cruce && !['total', 'parcial'].includes(tipo_cruce))
      return res.status(400).json({ error: "tipo_cruce debe ser 'total' o 'parcial'" });

    // Si vienen items_cruzados, deben ser un arreglo de {codigo, nombre,
    // cantidad, precio_unitario} con cantidad numérica > 0 — es la corrección
    // manual de "cuánto de cada producto se cruzó realmente" en este par
    // puntual, sin tener que revertir el cruce y volver a crearlo.
    if (items_cruzados !== undefined && items_cruzados !== null) {
      if (!Array.isArray(items_cruzados) || items_cruzados.length === 0)
        return res.status(400).json({ error: 'items_cruzados debe ser un arreglo con al menos un producto' });
      for (const it of items_cruzados) {
        if (!it.codigo || !(Number(it.cantidad) > 0))
          return res.status(400).json({ error: 'Cada producto de items_cruzados necesita código y cantidad mayor a cero' });
      }
    }

    await client.query('BEGIN');
    const { rows: [actual] } = await client.query('SELECT * FROM prestamo_cruces WHERE id = $1', [req.params.id]);
    if (!actual) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Cruce no encontrado' }); }

    const nuevosItems = items_cruzados !== undefined ? items_cruzados : actual.items_cruzados;

    // Misma validación que en POST /cruces: la corrección manual tampoco
    // puede dejar un documento con más unidades cruzadas (sumando TODOS sus
    // cruces, no solo este) de las que realmente tiene. Como este endpoint
    // es justo el que se usa para corregir a mano los casos que marca la
    // auditoría de sobreasignación, este candado evita "corregir" dejándolo
    // igual de mal o peor.
    if (items_cruzados !== undefined) {
      const { rows: docs } = await client.query(
        `SELECT id, documento_contable, items FROM prestamos WHERE id = ANY($1::int[])`,
        [[actual.prestamo_id, actual.devolucion_id]]
      );
      for (const doc of docs) {
        const { rows: crucesDoc } = await client.query(
          `SELECT id, prestamo_id, items_cruzados FROM prestamo_cruces WHERE prestamo_id = $1 OR devolucion_id = $1`, [doc.id]
        );
        const asignadoPorCodigo = {};
        crucesDoc.forEach(c => {
          const items = c.id === actual.id ? nuevosItems : c.items_cruzados; // este cruce ya con el valor propuesto
          (items || []).forEach(it => {
            // Lado préstamo: código del préstamo al que se aplicó (cruce manual)
            const cod = c.prestamo_id === doc.id ? (it.codigo_prestamo || it.codigo) : it.codigo;
            asignadoPorCodigo[cod] = (asignadoPorCodigo[cod] || 0) + Number(it.cantidad);
          });
        });
        for (const item of (doc.items || [])) {
          const asignado = asignadoPorCodigo[item.codigo] || 0;
          if (asignado > Number(item.cantidad) + 0.001) {
            await client.query('ROLLBACK');
            return res.status(400).json({
              error: `${doc.documento_contable} quedaría con ${asignado} unidades cruzadas de "${item.nombre}" ` +
                     `(código ${item.codigo}), pero el documento solo tiene ${item.cantidad}.`
            });
          }
        }
      }
    }

    const { rows } = await client.query(
      'UPDATE prestamo_cruces SET tipo_cruce = $1, observaciones = $2, items_cruzados = $3 WHERE id = $4 RETURNING *',
      [tipo_cruce || actual.tipo_cruce, observaciones !== undefined ? observaciones : actual.observaciones,
       // Si se envió explícitamente un array vacío (admin corrigiendo a
       // mano un cruce mal registrado hasta dejarlo en cero), se guarda tal
       // cual — nunca como NULL, que en todo el resto del sistema significa
       // "cruce viejo sin dato, usa el total del documento" y resucitaría
       // el valor que se acaba de corregir.
       nuevosItems !== null && nuevosItems !== undefined ? JSON.stringify(nuevosItems) : null, req.params.id]
    );

    // Si se editaron las cantidades, el saldo pendiente de AMBOS documentos
    // (préstamo y devolución) puede haber cambiado — se recalcula su estado
    // con la misma lógica que usa el resto del sistema.
    if (items_cruzados !== undefined) {
      await recalcularEstadoDocumento(client, actual.prestamo_id);
      await recalcularEstadoDocumento(client, actual.devolucion_id);
    }

    await client.query('COMMIT');
    res.json(rows[0]);
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// Revertir (eliminar) un cruce individual — el o los documentos vuelven a recalcular su estado
router.delete('/cruces/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [cruce] } = await client.query('SELECT * FROM prestamo_cruces WHERE id = $1', [req.params.id]);
    if (!cruce) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Cruce no encontrado' }); }

    await client.query('DELETE FROM prestamo_cruces WHERE id = $1', [req.params.id]);
    await recalcularEstadoDocumento(client, cruce.prestamo_id);
    await recalcularEstadoDocumento(client, cruce.devolucion_id);

    // Si este era el último cruce de su grupo, el grupo (número CRU-xxxxx + PDF)
    // queda huérfano — sin documentos que mostrar. Se elimina para no dejar
    // basura que luego truena al regenerar PDFs masivamente.
    let grupoBorrado = null;
    if (cruce.grupo_id) {
      const { rows: [{ restantes }] } = await client.query(
        'SELECT COUNT(*)::int AS restantes FROM prestamo_cruces WHERE grupo_id = $1', [cruce.grupo_id]
      );
      if (restantes === 0) {
        const { rows: [grupo] } = await client.query(
          'DELETE FROM cruce_grupos WHERE id = $1 RETURNING *', [cruce.grupo_id]
        );
        grupoBorrado = grupo || null;
      }
    }

    await client.query('COMMIT');

    // Borrar el PDF huérfano del storage — fuera de la transacción, best-effort
    // (si falla no debe revertir la reversión del cruce).
    if (grupoBorrado?.pdf_url) {
      try { await storageService.eliminarArchivo(grupoBorrado.pdf_url); }
      catch (e) { console.error('No se pudo borrar el PDF huérfano', grupoBorrado.pdf_url, e.message); }
    }

    res.json({ ok: true, grupo_eliminado: grupoBorrado?.numero || null });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// Limpieza de grupos de cruce huérfanos (sin ningún prestamo_cruces asociado)
// — quedan así cuando se revierte el único cruce de un grupo con código
// anterior a este arreglo. Borra el registro y su PDF en storage.
router.post('/cruces/limpiar-huerfanos', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { rows: huerfanos } = await pool.query(`
      SELECT g.* FROM cruce_grupos g
      LEFT JOIN prestamo_cruces c ON c.grupo_id = g.id
      WHERE c.id IS NULL
    `);

    const eliminados = [];
    for (const g of huerfanos) {
      if (g.pdf_url) {
        try { await storageService.eliminarArchivo(g.pdf_url); }
        catch (e) { console.error('No se pudo borrar PDF de', g.numero, e.message); }
      }
      await pool.query('DELETE FROM cruce_grupos WHERE id = $1', [g.id]);
      eliminados.push(g.numero);
    }

    res.json({ eliminados: eliminados.length, detalle: eliminados });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Recalcula el estado (abierto/parcial/cerrado) de TODOS los préstamos y
// devoluciones con la lógica vigente de recalcularEstadoDocumento. Necesario
// para corregir de una sola vez los documentos cuyo estado quedó mal
// calculado con una versión anterior de esa lógica (el campo `estado` queda
// guardado en la fila y no se recalcula solo — solo cuando se crea o revierte
// un cruce sobre ESE documento en particular).
router.post('/recalcular-estados', authMiddleware, adminOnly, async (req, res) => {
  const client = await pool.connect();
  try {
    const { rows: docs } = await client.query('SELECT id, estado FROM prestamos');
    let cambiados = 0;
    const detalle = [];
    for (const doc of docs) {
      const nuevo = await recalcularEstadoDocumento(client, doc.id);
      if (nuevo && nuevo !== doc.estado) {
        cambiados++;
        detalle.push({ id: doc.id, antes: doc.estado, ahora: nuevo });
      }
    }
    res.json({ revisados: docs.length, cambiados, detalle });
  } catch (e) { res.status(500).json({ error: e.message }); }
  finally { client.release(); }
});

// Recalcula el sobrante de TODOS los cruces, considerando el histórico
// completo de cada devolución (no solo la acción de registro puntual en la
// que se creó cada cruce). Antes, cada cruce comparaba lo asignado en ESE
// momento contra el total crudo del documento, sin restar lo ya repartido en
// cruces anteriores hechos por separado contra la misma devolución — así que
// una devolución cruzada contra varios préstamos en acciones distintas
// terminaba con TODOS sus cruces marcados como "con sobrante", aunque en
// realidad ya estuviera bien repartida. Este endpoint corrige eso: agrupa
// por devolución+código, suma lo asignado en TODOS los cruces (sin importar
// en qué grupo/acción se hizo), y solo dejar el sobrante genuino (si lo hay)
// en el último grupo cronológico que tocó esa combinación — quitando la
// marca de los demás que habían quedado mal marcados.
router.post('/cruce-grupos/recalcular-sobrantes', authMiddleware, adminOnly, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: filas } = await client.query(`
      SELECT c.id, c.devolucion_id, c.grupo_id, c.items_cruzados, c.created_at,
             d.items AS devolucion_items, d.documento_contable AS devolucion_doc
      FROM prestamo_cruces c
      JOIN prestamos d ON d.id = c.devolucion_id
      WHERE c.grupo_id IS NOT NULL
      ORDER BY c.created_at ASC
    `);

    // Total real de cada devolución+código (una sola vez por devolución, ya
    // que d.items es el documento completo, igual en todas sus filas).
    const totalPorDevCodigo = new Map(); // "devId|codigo" -> {cantidad, nombre}
    // Asignado en TOTAL a lo largo de todos los cruces de esa devolución+código.
    const asignadoPorDevCodigo = new Map(); // "devId|codigo" -> cantidad
    // Último grupo (cronológicamente) que tocó cada devolución+código.
    const ultimoGrupoPorDevCodigo = new Map(); // "devId|codigo" -> { grupoId, devolucion_doc }

    filas.forEach(f => {
      (f.devolucion_items || []).forEach(it => {
        const key = `${f.devolucion_id}|${it.codigo}`;
        if (!totalPorDevCodigo.has(key)) totalPorDevCodigo.set(key, { cantidad: Number(it.cantidad) || 0, nombre: it.nombre });
      });
      (f.items_cruzados || []).forEach(it => {
        const key = `${f.devolucion_id}|${it.codigo}`;
        asignadoPorDevCodigo.set(key, (asignadoPorDevCodigo.get(key) || 0) + (Number(it.cantidad) || 0));
        ultimoGrupoPorDevCodigo.set(key, { grupoId: f.grupo_id, devolucion_doc: f.devolucion_doc });
      });
    });

    // Sobrante real por devolución+código, agrupado por el grupo al que hay
    // que anotárselo (el último cronológico).
    const sobrantePorGrupo = new Map(); // grupoId -> [{ devolucion_id, devolucion_doc, codigo, nombre, cantidad_sobrante }]
    totalPorDevCodigo.forEach((info, key) => {
      const [devIdStr, codigo] = key.split('|');
      const asignado = asignadoPorDevCodigo.get(key) || 0;
      const sobra = info.cantidad - asignado;
      if (sobra <= 0) return;
      const ref = ultimoGrupoPorDevCodigo.get(key);
      if (!ref) return;
      if (!sobrantePorGrupo.has(ref.grupoId)) sobrantePorGrupo.set(ref.grupoId, []);
      sobrantePorGrupo.get(ref.grupoId).push({
        devolucion_id: Number(devIdStr), devolucion_doc: ref.devolucion_doc,
        codigo, nombre: info.nombre, cantidad_sobrante: sobra,
      });
    });

    // Se limpian todos primero y luego se marcan solo los que de verdad
    // tienen sobrante — así los que estaban mal marcados quedan corregidos.
    const { rows: gruposAntes } = await client.query('SELECT id, tiene_sobrante FROM cruce_grupos');
    await client.query('UPDATE cruce_grupos SET tiene_sobrante = false, sobrante_detalle = NULL');

    let gruposConSobrante = 0;
    for (const [grupoId, detalle] of sobrantePorGrupo.entries()) {
      await client.query(
        'UPDATE cruce_grupos SET tiene_sobrante = true, sobrante_detalle = $1 WHERE id = $2',
        [JSON.stringify(detalle), grupoId]
      );
      gruposConSobrante++;
    }

    const teniamSobranteAntes = gruposAntes.filter(g => g.tiene_sobrante).length;
    await client.query('COMMIT');

    res.json({
      grupos_revisados: gruposAntes.length,
      tenian_sobrante_antes: teniamSobranteAntes,
      tienen_sobrante_ahora: gruposConSobrante,
      corregidos: Math.max(teniamSobranteAntes - gruposConSobrante, 0),
    });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally { client.release(); }
});

// ── Corrección de sobreasignación histórica (FIFO por fecha) ────────────────
// Recorre TODOS los cruces (prestamo_cruces) en orden cronológico de
// creación y, para cada producto de cada cruce, lo topa contra lo que
// todavía le cabe tanto al préstamo como a la devolución de ese par —
// llevando un acumulado por documento+código a medida que avanza. Los
// cruces más antiguos se quedan con su cantidad completa (hasta donde
// alcance el documento); lo que un cruce más nuevo pide por encima de lo
// que ya queda disponible se recorta. Es una función pura de cálculo (no
// escribe nada); la usan tanto el preview como el endpoint que aplica.
async function calcularCorreccionSobreasignacion(client) {
  const { rows: docs } = await client.query(`SELECT id, documento_contable, items FROM prestamos`);
  const docsPorId = {};
  docs.forEach(d => { docsPorId[d.id] = d; });
  // OJO: un documento puede traer el mismo código en más de una línea (por
  // ejemplo, dos lotes distintos del mismo producto importados desde Excel
  // sin consolidar) — hay que sumar TODAS las líneas de ese código, no solo
  // quedarse con la primera que aparezca, o se subestima la capacidad real
  // del documento y se generan falsos positivos de sobreasignación.
  function capDe(docId, codigo) {
    const doc = docsPorId[docId];
    if (!doc) return null;
    const items = (doc.items || []).filter(i => i.codigo === codigo);
    if (items.length === 0) return null;
    return items.reduce((s, i) => s + Number(i.cantidad || 0), 0);
  }

  const { rows: filas } = await client.query(
    `SELECT id, prestamo_id, devolucion_id, items_cruzados, created_at
     FROM prestamo_cruces ORDER BY created_at ASC, id ASC`
  );

  const usadoPrestamo = {};   // { [prestamoId]: { [codigo]: cantidadUsada } }
  const usadoDevolucion = {}; // { [devolucionId]: { [codigo]: cantidadUsada } }
  const correcciones = [];    // filas que sí requieren recorte
  const itemsNuevosPorCruce = {}; // { [cruceId]: [{codigo,nombre,cantidad,precio_unitario}] }

  for (const fila of filas) {
    // Igual que en el resto del archivo (itemsPendientesDe,
    // itemsPendientesDeDevolucion, etc.): si el cruce es viejo y no tiene
    // items_cruzados poblado, caer a los items completos de la devolución
    // (ya los tenemos en docsPorId, no hace falta un JOIN aparte). Sin este
    // respaldo, los cruces antiguos se ignoraban por completo en el
    // cálculo — daba la falsa impresión de que no había nada que corregir,
    // cuando justamente ahí es donde estaba la sobreasignación real.
    const devolucionItems = docsPorId[fila.devolucion_id]?.items || [];
    // OJO: se distingue entre NULL (cruce viejo, nunca se guardó nada -> cae
    // al total del documento como respaldo) y un array vacío [] explícito
    // (esta fila ya fue corregida a cero a propósito -> se respeta tal
    // cual, no se vuelve a rellenar con el total). Antes se usaba
    // "items_cruzados && length > 0", que trataba ambos casos igual y
    // deshacía cualquier corrección que dejara una fila en cero.
    const items = (fila.items_cruzados !== null && fila.items_cruzados !== undefined) ? fila.items_cruzados : devolucionItems;
    if (items.length === 0) continue;
    const nuevosItems = [];
    let cambio = false;

    for (const it of items) {
      const codigo = it.codigo;
      // Cruce manual: la devolución entró con otro código; del lado del
      // préstamo se topa contra el código al que realmente se aplicó.
      const codigoP = it.codigo_prestamo || codigo;
      const cantidad = Number(it.cantidad) || 0;
      if (cantidad <= 0) continue;

      if (!usadoPrestamo[fila.prestamo_id]) usadoPrestamo[fila.prestamo_id] = {};
      if (!usadoDevolucion[fila.devolucion_id]) usadoDevolucion[fila.devolucion_id] = {};

      const capP = capDe(fila.prestamo_id, codigoP);
      const capD = capDe(fila.devolucion_id, codigo);
      const usadoP = usadoPrestamo[fila.prestamo_id][codigoP] || 0;
      const usadoD = usadoDevolucion[fila.devolucion_id][codigo] || 0;
      // capP/capD === null significa que ese documento NO TIENE ese código
      // entre sus propios productos — es decir, ese préstamo nunca prestó
      // ese producto, o esa devolución nunca lo devolvió. Antes esto se
      // trataba como "sin límite" (Infinity), lo que dejaba que un préstamo
      // se quedara con parte de un producto que ni siquiera le pertenece,
      // con tal de que hubiera stock disponible del lado de la devolución.
      // Debe ser tope CERO: un préstamo solo puede recibir productos que él
      // mismo prestó.
      const remainingP = capP === null ? 0 : Math.max(0, capP - usadoP);
      const remainingD = capD === null ? 0 : Math.max(0, capD - usadoD);
      const keep = Math.min(cantidad, remainingP, remainingD);
      const exceso = cantidad - keep;

      usadoPrestamo[fila.prestamo_id][codigoP] = usadoP + keep;
      usadoDevolucion[fila.devolucion_id][codigo] = usadoD + keep;

      if (keep > 0) nuevosItems.push({ ...it, cantidad: keep });

      if (exceso > 0.001) {
        cambio = true;
        correcciones.push({
          cruce_id: fila.id,
          prestamo_id: fila.prestamo_id, prestamo_doc: docsPorId[fila.prestamo_id]?.documento_contable || String(fila.prestamo_id),
          devolucion_id: fila.devolucion_id, devolucion_doc: docsPorId[fila.devolucion_id]?.documento_contable || String(fila.devolucion_id),
          codigo, nombre: it.nombre,
          cantidad_original: cantidad, cantidad_nueva: keep, exceso,
        });
      }
    }
    if (cambio) itemsNuevosPorCruce[fila.id] = nuevosItems;
  }

  return { correcciones, itemsNuevosPorCruce };
}

// Vista previa: calcula qué se recortaría, sin escribir nada.
router.get('/cruces/correccion-sobreasignacion/preview', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { correcciones } = await calcularCorreccionSobreasignacion(pool);
    const filasAfectadas = new Set(correcciones.map(c => c.cruce_id)).size;
    const totalExceso = correcciones.reduce((s, c) => s + c.exceso, 0);
    res.json({ filas_afectadas: filasAfectadas, lineas_a_recortar: correcciones.length, total_exceso_unidades: totalExceso, correcciones });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Aplica la corrección calculada por calcularCorreccionSobreasignacion.
// Requiere { confirmar: true } explícito en el body — es una corrección
// masiva de datos ya guardados y no se dispara por accidente.
router.post('/cruces/correccion-sobreasignacion/aplicar', authMiddleware, adminOnly, async (req, res) => {
  if (req.body?.confirmar !== true) {
    return res.status(400).json({ error: 'Falta confirmar: true en el body — esta acción corrige en masa datos ya guardados.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { correcciones, itemsNuevosPorCruce } = await calcularCorreccionSobreasignacion(client);

    const idsCruce = Object.keys(itemsNuevosPorCruce);
    for (const cruceId of idsCruce) {
      const nuevosItems = itemsNuevosPorCruce[cruceId];
      await client.query(
        'UPDATE prestamo_cruces SET items_cruzados = $1 WHERE id = $2',
        // Nunca NULL aquí: si la fila quedó en cero, se guarda un array
        // vacío explícito, no NULL. NULL significa "cruce viejo sin dato,
        // usa el total del documento como respaldo" en todo el resto del
        // sistema — si una fila recortada a cero se guardara como NULL,
        // el siguiente cálculo (o cualquier otra pantalla) la interpretaría
        // de nuevo como "sin dato" y resucitaría el valor crudo original,
        // deshaciendo la corrección que se acaba de aplicar.
        [JSON.stringify(nuevosItems), cruceId]
      );
    }

    // Recalcular estado de todos los documentos tocados por algún recorte.
    const idsDocumentos = Array.from(new Set(correcciones.flatMap(c => [c.prestamo_id, c.devolucion_id])));
    for (const id of idsDocumentos) await recalcularEstadoDocumento(client, id);

    await client.query('COMMIT');
    res.json({
      ok: true,
      cruces_corregidos: idsCruce.length,
      documentos_recalculados: idsDocumentos.length,
      total_exceso_corregido: correcciones.reduce((s, c) => s + c.exceso, 0),
      correcciones,
    });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally { client.release(); }
});


router.post('/cruces/backfill', async (req, res) => {
  try {
    const { rows: sinGrupo } = await pool.query(
      'SELECT * FROM prestamo_cruces WHERE grupo_id IS NULL ORDER BY created_at ASC'
    );

    const resultados = [];
    for (const c of sinGrupo) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const { rows: [{ n }] } = await client.query("SELECT nextval('cruce_consecutivo_seq') AS n");
        const numero = `CRU-${String(n).padStart(5, '0')}`;

        const { rows: [grupo] } = await client.query(
          `INSERT INTO cruce_grupos (numero, observaciones) VALUES ($1, $2) RETURNING *`,
          [numero, c.observaciones || null]
        );
        await client.query('UPDATE prestamo_cruces SET grupo_id = $1 WHERE id = $2', [grupo.id, c.id]);

        await recalcularEstadoDocumento(client, c.prestamo_id);
        await recalcularEstadoDocumento(client, c.devolucion_id);

        const { rows: documentos } = await client.query(
          `SELECT * FROM prestamos WHERE id = ANY($1::int[])`, [[c.prestamo_id, c.devolucion_id]]
        );

        await client.query('COMMIT');

        try {
          const pdfBuffer = await generarPdfCruce({
            numero,
            fecha: (c.created_at ? new Date(c.created_at) : new Date()).toISOString().substring(0, 10),
            observaciones: c.observaciones || '', documentos,
          });
          const pdf_url = `prestamos/cruces_grupos/${numero}.pdf`;
          await storageService.subirArchivo(pdfBuffer, pdf_url, 'application/pdf');
          await pool.query('UPDATE cruce_grupos SET pdf_url = $1 WHERE id = $2', [pdf_url, grupo.id]);
        } catch (e) {
          console.error(`No se pudo generar el PDF de respaldo para ${numero}:`, e.message);
        }

        resultados.push({ cruce_id: c.id, numero });
      } catch (e) {
        await client.query('ROLLBACK');
        console.error('Error reparando cruce', c.id, e.message);
      } finally {
        client.release();
      }
    }

    res.json({ actualizados: resultados.length, detalle: resultados });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Regenera y sobrescribe el PDF de un solo grupo de cruce (mismo path en Storage,
// el consecutivo/link no cambia). Reutilizada por la regeneración individual y
// la masiva.
async function regenerarPdfDeGrupo(grupo) {
  const { rows: cruceRows } = await pool.query(
    'SELECT * FROM prestamo_cruces WHERE grupo_id = $1', [grupo.id]
  );
  if (cruceRows.length === 0) throw new Error('El cruce no tiene documentos asociados');

  const idsUnicos = Array.from(new Set(cruceRows.flatMap(c => [c.prestamo_id, c.devolucion_id])));
  const { rows: documentos } = await pool.query(
    `SELECT * FROM prestamos WHERE id = ANY($1::int[])`, [idsUnicos]
  );

  const pdfBuffer = await generarPdfCruce({
    numero: grupo.numero,
    fecha: (grupo.created_at ? new Date(grupo.created_at) : new Date()).toISOString().substring(0, 10),
    observaciones: grupo.observaciones || '', documentos,
  });
  await storageService.subirArchivo(pdfBuffer, grupo.pdf_url, 'application/pdf');
}

// Regenerar el PDF de UN cruce puntual — útil después de editar un documento
// que ya tiene su PDF emitido (el PDF no se actualiza solo, es un archivo estático).
router.post('/cruces/:id/regenerar-pdf', async (req, res) => {
  try {
    const { rows: [cruce] } = await pool.query('SELECT * FROM prestamo_cruces WHERE id = $1', [req.params.id]);
    if (!cruce) return res.status(404).json({ error: 'Cruce no encontrado' });
    if (!cruce.grupo_id) return res.status(400).json({ error: 'Este cruce no tiene un PDF generado (es anterior a la función de consecutivos — usa "Reparar cruces antiguos" primero)' });

    const { rows: [grupo] } = await pool.query('SELECT * FROM cruce_grupos WHERE id = $1', [cruce.grupo_id]);
    if (!grupo || !grupo.pdf_url) return res.status(400).json({ error: 'Este cruce no tiene un PDF generado todavía' });

    await regenerarPdfDeGrupo(grupo);
    res.json({ ok: true, numero: grupo.numero });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Regenerar el PDF de todos los cruces que ya tienen uno, con el formato actual
// (por ejemplo, cuando se cambia el diseño del PDF y hay que actualizar los ya emitidos).
// Sobrescribe el archivo en el mismo path de Storage, así el link/consecutivo no cambia.
router.post('/cruces/regenerar-pdfs', async (req, res) => {
  try {
    const { rows: grupos } = await pool.query(
      "SELECT * FROM cruce_grupos WHERE pdf_url IS NOT NULL ORDER BY numero ASC"
    );

    const regenerados = [];
    const errores = [];

    for (const grupo of grupos) {
      try {
        await regenerarPdfDeGrupo(grupo);
        regenerados.push(grupo.numero);
      } catch (e) {
        console.error(`No se pudo regenerar el PDF de ${grupo.numero}:`, e.message);
        errores.push({ numero: grupo.numero, motivo: e.message });
      }
    }

    res.json({ regenerados: regenerados.length, errores: errores.length, detalle_errores: errores });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Adjuntar PDF a un cruce (total o por item)
router.patch('/cruces/:id/soporte', upload.single('soporte'), async (req, res) => {
  try {
    const { item_codigo } = req.body;
    const soporte_url = req.file ? await subirPDF(req.file, 'cruces') : null;

    if (item_codigo) {
      // PDF por producto — guardar en soporte_items JSONB
      const { rows: [cruce] } = await pool.query(
        'SELECT soporte_items FROM prestamo_cruces WHERE id = $1', [req.params.id]
      );
      const soporteItems = cruce?.soporte_items || {};
      soporteItems[item_codigo] = soporte_url;
      const { rows } = await pool.query(
        'UPDATE prestamo_cruces SET soporte_items = $1 WHERE id = $2 RETURNING *',
        [JSON.stringify(soporteItems), req.params.id]
      );
      res.json(rows[0]);
    } else {
      // PDF total del cruce
      const { rows } = await pool.query(
        'UPDATE prestamo_cruces SET soporte_url = $1 WHERE id = $2 RETURNING *',
        [soporte_url, req.params.id]
      );
      res.json(rows[0]);
    }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Adjuntar PDF o JPG directamente a un préstamo/devolución
router.patch('/:id/soporte', upload.single('soporte'), async (req, res) => {
  try {
    const soporte_url = req.file ? await subirPDF(req.file, 'documentos') : null;
    const { rows } = await pool.query(
      'UPDATE prestamos SET soporte_url = $1 WHERE id = $2 RETURNING *',
      [soporte_url, req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Eliminar soporte de un préstamo/devolución
router.delete('/:id/soporte', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'UPDATE prestamos SET soporte_url = NULL WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ─── Soportes pendientes (PDFs de carga masiva que no encontraron documento) ─
// Se crea aquí (no en models/db.js) para que quede garantizado que existe
// apenas arranca el servidor, sin depender de otras migraciones del proyecto.
(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS soportes_pendientes (
        id SERIAL PRIMARY KEY,
        nombre_archivo VARCHAR(300) NOT NULL,
        soporte_url VARCHAR(500) NOT NULL,
        fecha_subida TIMESTAMP DEFAULT NOW()
      );
    `);
  } catch (e) { console.error('Error creando tabla soportes_pendientes:', e.message); }
})();

// ─── Ampliar columnas de prestamo_productos que quedaron demasiado cortas ────
// La tabla se creó fuera de este repo (no hay CREATE TABLE rastreable) con
// columnas de texto en VARCHAR(30) — suficiente para códigos/cuentas
// contables, pero no para nombres de producto reales (fácilmente >100
// caracteres) ni para algunas categorías, lo que producía el error
// "value too long for type character varying(30)" al cargar el Excel
// masivo del catálogo. Ampliar un VARCHAR es una operación segura en
// Postgres (no trunca ni pierde datos existentes), así que se ejecuta sola
// al arrancar el servidor, igual que la tabla de soportes_pendientes.
(async () => {
  try {
    await pool.query(`
      ALTER TABLE prestamo_productos ALTER COLUMN nombre TYPE VARCHAR(500);
      ALTER TABLE prestamo_productos ALTER COLUMN categoria TYPE VARCHAR(150);
      ALTER TABLE prestamo_productos ALTER COLUMN unidad TYPE VARCHAR(100);
      ALTER TABLE prestamo_productos ALTER COLUMN cuenta_contable TYPE VARCHAR(50);
    `);
  } catch (e) { console.error('Error ampliando columnas de prestamo_productos:', e.message); }
})();

// Normaliza un texto de código (documento_contable o nombre de archivo)
// dejando solo letras/números en mayúscula — mismo criterio que el frontend,
// para poder comparar "EPO851" (documento) con "EPO-851" (nombre de archivo).
function normalizarCodigoDoc(txt) {
  // "EPO-0001", "EPO001" y "EPO1" son el mismo documento: se quitan los
  // ceros a la izquierda del consecutivo.
  return String(txt || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([A-Z]+)0*(\d+)$/, '$1$2');
}
// Código de documento a partir del nombre de un archivo: toma el prefijo y el
// consecutivo del inicio del nombre ("EPO-0001 soporte.pdf" → "EPO1"); si el
// nombre no empieza así, compara el nombre completo normalizado.
function codigoDocDeArchivo(nombre) {
  const base = String(nombre || '').replace(/\.[a-z0-9]{2,5}$/i, '').toUpperCase();
  const m = base.match(/^\s*([A-Z]+)[\s\-_.#]*0*(\d+)(?!\d)/);
  return m ? m[1] + m[2] : normalizarCodigoDoc(base);
}

// Carga masiva de soportes: cada PDF que SÍ encuentra su documento se adjunta
// de una vez (igual que antes); el que no encuentra pareja ya NO se pierde —
// queda guardado en "soportes_pendientes" para poder revisarlo/descargarlo y
// reintentar más adelante con "Sincronizar soportes".
router.post('/soportes-pendientes', upload.array('soportes', 200), async (req, res) => {
  try {
    const { rows: prestamosTodos } = await pool.query('SELECT id, documento_contable FROM prestamos');
    const adjuntados = [];
    const pendientes = [];

    for (const file of (req.files || [])) {
      const codigoArchivo = codigoDocDeArchivo(file.originalname);
      const match = prestamosTodos.find(p => normalizarCodigoDoc(p.documento_contable) === codigoArchivo);

      if (match) {
        const soporte_url = await subirPDF(file, 'documentos');
        await pool.query('UPDATE prestamos SET soporte_url = $1 WHERE id = $2', [soporte_url, match.id]);
        adjuntados.push({ archivo: file.originalname, documento: match.documento_contable });
      } else {
        const soporte_url = await subirPDF(file, 'pendientes');
        const { rows } = await pool.query(
          'INSERT INTO soportes_pendientes (nombre_archivo, soporte_url) VALUES ($1, $2) RETURNING *',
          [file.originalname, soporte_url]
        );
        pendientes.push(rows[0]);
      }
    }

    res.json({ adjuntados, pendientes });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/soportes-pendientes', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM soportes_pendientes ORDER BY fecha_subida DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Reintenta emparejar cada PDF pendiente contra los documentos que existan
// AHORA (por ejemplo, justo después de subir el Excel masivo de movimientos
// que trae los documentos que antes faltaban). Los que sí encuentran pareja
// se adjuntan y se sacan de la lista de pendientes; los demás se quedan.
router.post('/soportes-pendientes/sincronizar', async (req, res) => {
  try {
    const { rows: pendientes } = await pool.query('SELECT * FROM soportes_pendientes ORDER BY fecha_subida ASC');
    const { rows: prestamosTodos } = await pool.query('SELECT id, documento_contable FROM prestamos');
    const adjuntados = [];

    for (const pend of pendientes) {
      const codigoArchivo = codigoDocDeArchivo(pend.nombre_archivo);
      const match = prestamosTodos.find(p => normalizarCodigoDoc(p.documento_contable) === codigoArchivo);
      if (!match) continue;

      await pool.query('UPDATE prestamos SET soporte_url = $1 WHERE id = $2', [pend.soporte_url, match.id]);
      await pool.query('DELETE FROM soportes_pendientes WHERE id = $1', [pend.id]);
      adjuntados.push({ archivo: pend.nombre_archivo, documento: match.documento_contable });
    }

    const { rows: siguenPendientes } = await pool.query('SELECT * FROM soportes_pendientes ORDER BY fecha_subida DESC');
    res.json({ adjuntados, pendientes: siguenPendientes });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/soportes-pendientes/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM soportes_pendientes WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;










