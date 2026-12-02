const { google } = require('googleapis');
const AdmZip = require('adm-zip');
const { pool } = require('../models/db');
const { parsearXMLDIAN } = require('./xmlParser');
const { subirArchivo, GUARDAR_GMAIL } = require('./storageService');

const getOAuth2Client = () => {
  return new google.auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET,
    process.env.GMAIL_REDIRECT_URI
  );
};

const getAuthUrl = () => {
  const oauth2Client = getOAuth2Client();
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/userinfo.email',
    ],
  });
};

const exchangeCodeForTokens = async (code) => {
  const oauth2Client = getOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);
  return tokens;
};

const getAuthenticatedClient = async () => {
  const res = await pool.query(
    "SELECT valor FROM configuracion WHERE clave = 'gmail_refresh_token'"
  );
  const refreshToken = res.rows[0]?.valor;
  if (!refreshToken) throw new Error('Gmail no está conectado');
  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  return oauth2Client;
};

const pausa = (ms) => new Promise(res => setTimeout(res, ms));

// Google limita las llamadas por minuto a Gmail. Si responde "cuota excedida"
// (429 / rateLimitExceeded), se espera un minuto y se reintenta, en vez de fallar.
const esErrorCuota = (err) => {
  const code = err?.code || err?.response?.status;
  const msg = String(err?.message || '');
  return code === 429 || /quota exceeded|rate ?limit|userRateLimitExceeded|rateLimitExceeded/i.test(msg);
};
const conReintento = async (fn, intentos = 4) => {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (err) {
      if (!esErrorCuota(err) || i >= intentos) throw err;
      console.log(`⏳ Gmail pidió bajar el ritmo (cuota por minuto). Esperando 60 s… (intento ${i}/${intentos - 1})`);
      await pausa(60 * 1000);
    }
  }
};

// Correos ya revisados que NO generan factura nueva (sin XML DIAN, duplicados,
// coincidencias con manuales). Se recuerdan para no volver a descargarlos en
// cada sincronización (gastaba cuota de Gmail y ancho de banda).
const asegurarTablaVistos = (() => {
  let lista = null;
  return () => (lista = lista || pool.query(`CREATE TABLE IF NOT EXISTS gmail_mensajes_vistos (
      message_id TEXT PRIMARY KEY, motivo TEXT, visto_en TIMESTAMPTZ DEFAULT NOW())`).catch(e => { lista = null; throw e; }));
})();
const marcarVisto = async (messageId, motivo) => {
  try {
    await asegurarTablaVistos();
    await pool.query(
      'INSERT INTO gmail_mensajes_vistos (message_id, motivo) VALUES ($1, $2) ON CONFLICT (message_id) DO NOTHING',
      [messageId, motivo]);
  } catch (e) { /* no bloquear */ }
};

// Rango para las sincronizaciones automáticas (cron, al despertar, al reconectar):
// solo desde la última sincronización exitosa (con 3 días de margen), no todo el
// rango configurado. "Importar rango" sigue pudiendo traer todo.
const rangoIncremental = async () => {
  const r = await pool.query("SELECT clave, valor FROM configuracion WHERE clave IN ('sync_desde', 'last_sync')");
  const cfg = {}; r.rows.forEach(x => { cfg[x.clave] = x.valor; });
  const hoy = new Date().toISOString().split('T')[0];
  let desde = cfg.sync_desde || null;
  if (cfg.last_sync) {
    const d = new Date(cfg.last_sync); d.setDate(d.getDate() - 3);
    const margen = d.toISOString().split('T')[0];
    if (!desde || margen > desde) desde = margen;
  }
  return { desde, hasta: hoy };
};

const sincronizarCorreosInterno = async (desde = null, hasta = null) => {
  console.log(`🔄 Iniciando sincronización de Gmail${desde ? ` desde ${desde} hasta ${hasta}` : ' (todo)'}...`);
  try {
    const auth = await getAuthenticatedClient();
    const gmail = google.gmail({ version: 'v1', auth });

    const cfgRes = await pool.query(
      "SELECT valor FROM configuracion WHERE clave = 'palabras_clave'"
    );
    const palabras = (cfgRes.rows[0]?.valor || 'RV:,factura electronica,DIAN').split(',').map(p => p.trim());
    let query = palabras.map(p => `subject:"${p}"`).join(' OR ');
    query = `(${query}) has:attachment`;

    // Filtro por fechas en formato Gmail
    // El filtro after/before de Gmail es suficientemente preciso,
    // no se necesita verificación adicional por internalDate
    if (desde) {
      const d = new Date(desde + 'T00:00:00');
      query += ` after:${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`;
    }
    if (hasta) {
      const h = new Date(hasta + 'T23:59:59');
      const hNext = new Date(h);
      hNext.setDate(hNext.getDate() + 1);
      query += ` before:${hNext.getFullYear()}/${String(hNext.getMonth()+1).padStart(2,'0')}/${String(hNext.getDate()).padStart(2,'0')}`;
    }

    console.log(`🔍 Query Gmail: ${query}`);

    // Paginar para traer todos los IDs del rango (muy liviano, no baja adjuntos)
    let messages = [];
    let pageToken = null;
    do {
      const listRes = await conReintento(() => gmail.users.messages.list({
        userId: 'me',
        q: query,
        maxResults: 500,
        ...(pageToken ? { pageToken } : {}),
      }));
      const batch = listRes.data.messages || [];
      messages = messages.concat(batch);
      pageToken = listRes.data.nextPageToken || null;
      console.log(`📬 Página: ${batch.length} correos, total acumulado: ${messages.length}`);
    } while (pageToken);

    console.log(`📬 Total correos a procesar: ${messages.length}`);

    await asegurarTablaVistos();
    let nuevas = 0;
    for (const msg of messages) {
      try {
        const resultado = await procesarMensaje(gmail, msg.id);
        if (resultado) nuevas++;
        await pausa(150); // ritmo suave para no superar la cuota por minuto de Gmail
      } catch (err) {
        if (!err.message?.includes('ya procesado')) {
          console.error(`❌ Error procesando mensaje ${msg.id}:`, err.message);
        }
      }
    }

    console.log(`✅ Sincronización completa. ${nuevas} facturas nuevas procesadas.`);

    await pool.query(
      "INSERT INTO configuracion (clave, valor) VALUES ('last_sync', $1) ON CONFLICT (clave) DO UPDATE SET valor = $1",
      [new Date().toISOString()]
    );
    // Sincronización exitosa: se limpia cualquier error anterior
    await pool.query(
      "INSERT INTO configuracion (clave, valor) VALUES ('gmail_ultimo_error', '') ON CONFLICT (clave) DO UPDATE SET valor = ''"
    );

    // Contar coincidencias pendientes de revisión (manual vs gmail)
    const coincRes = await pool.query(
      "SELECT COUNT(*) FROM coincidencias_gmail WHERE revisada = false"
    );
    const coincidenciasPendientes = parseInt(coincRes.rows[0].count);

    return { ok: true, nuevas, coincidenciasPendientes };
  } catch (err) {
    console.error('❌ Error en sincronización:', err.message);
    // Se guarda para que el Dashboard avise (p. ej. invalid_grant = permiso vencido)
    try {
      await pool.query(
        "INSERT INTO configuracion (clave, valor) VALUES ('gmail_ultimo_error', $1) ON CONFLICT (clave) DO UPDATE SET valor = $1",
        [JSON.stringify({ mensaje: err.message, fecha: new Date().toISOString() })]
      );
    } catch (e) { /* no bloquear */ }
    return { ok: false, error: err.message };
  }
};

const procesarMensaje = async (gmail, messageId) => {
  // Deduplicación por gmail_message_id
  const existe = await pool.query(
    'SELECT id FROM facturas WHERE gmail_message_id = $1', [messageId]
  );
  if (existe.rows.length > 0) throw new Error('ya procesado');
  const visto = await pool.query('SELECT 1 FROM gmail_mensajes_vistos WHERE message_id = $1', [messageId]);
  if (visto.rows.length > 0) throw new Error('ya procesado');

  // Una sola llamada a Gmail con el contenido completo
  const msgRes = await conReintento(() => gmail.users.messages.get({
    userId: 'me', id: messageId, format: 'full',
  }));

  const parts = obtenerPartes(msgRes.data.payload);

  let xmlContent = null;
  let pdfBuffer = null;
  let pdfFilename = null;
  let xmlFilename = null;

  for (const part of parts) {
    const filename = (part.filename || '').toLowerCase();
    const mimeType = part.mimeType || '';
    if (!part.body?.attachmentId) continue;

    const attRes = await conReintento(() => gmail.users.messages.attachments.get({
      userId: 'me', messageId, id: part.body.attachmentId,
    }));
    const data = Buffer.from(attRes.data.data, 'base64');

    if (filename.endsWith('.zip') || mimeType.includes('zip')) {
      console.log(`📦 Descomprimiendo ZIP: ${part.filename}`);
      try {
        const zip = new AdmZip(data);
        for (const entry of zip.getEntries()) {
          const entryName = entry.entryName.toLowerCase();
          const entryData = entry.getData();
          if (entryName.endsWith('.xml') && !xmlContent) {
            xmlContent = entryData.toString('utf-8');
            xmlFilename = `${messageId}_${entry.entryName}`;
            console.log(`📄 XML en ZIP: ${entry.entryName}`);
          }
          if (entryName.endsWith('.pdf') && !pdfBuffer) {
            pdfBuffer = entryData;
            pdfFilename = `${messageId}_${entry.entryName}`;
            console.log(`📄 PDF en ZIP: ${entry.entryName}`);
          }
        }
      } catch (zipErr) {
        console.error(`❌ Error descomprimiendo ZIP:`, zipErr.message);
      }
      continue;
    }

    // FIX: mimeType.includes('xml') hacía falso positivo con .xlsx/.docx
    // (su mimeType real es "...openxmlformats-officedocument..." que contiene "xml").
    // Ahora se exige extensión .xml O mimeType EXACTO de XML (no substring).
    const esXmlReal =
      filename.endsWith('.xml') ||
      mimeType === 'text/xml' ||
      mimeType === 'application/xml';

    // FIX: excluir explícitamente formatos Office (xlsx/docx/pptx) del chequeo de PDF/XML
    const esOfficeFormat =
      mimeType.includes('openxmlformats') ||
      filename.endsWith('.xlsx') ||
      filename.endsWith('.docx') ||
      filename.endsWith('.pptx');

    if (esXmlReal && !esOfficeFormat) {
      xmlContent = data.toString('utf-8');
      xmlFilename = `${messageId}_${part.filename}`;
    }
    if (filename.endsWith('.pdf') || mimeType === 'application/pdf') {
      pdfBuffer = data;
      pdfFilename = `${messageId}_${part.filename}`;
    }
  }

  if (!xmlContent) {
    // FIX: diagnóstico — antes no se sabía qué adjuntos traía un mensaje rechazado,
    // ni a qué correo correspondía. Ahora se incluye el asunto para identificarlo
    // sin tener que cruzar el ID hexadecimal con la URL de Gmail manualmente.
    const resumenAdjuntos = parts
      .map(p => `${p.filename || '(sin nombre)'} [${p.mimeType || 'sin mime'}]`)
      .join(', ') || 'ninguno';
    const headers = msgRes.data.payload?.headers || [];
    const asunto = headers.find(h => h.name === 'Subject')?.value || '(sin asunto)';
    console.log(`⚠️ Mensaje ${messageId} sin XML DIAN válido — asunto: "${asunto}" — adjuntos vistos: ${resumenAdjuntos}`);
    await marcarVisto(messageId, 'sin_xml');
    return false;
  }

  if (pdfBuffer && pdfFilename && GUARDAR_GMAIL) {
    try {
      await subirArchivo(pdfBuffer, pdfFilename, 'application/pdf');
      console.log(`☁️ PDF subido: ${pdfFilename}`);
    } catch (err) {
      console.error(`❌ Error subiendo PDF:`, err.message);
      pdfFilename = null;
    }
  }
  if (xmlContent && xmlFilename && GUARDAR_GMAIL) {
    try {
      await subirArchivo(Buffer.from(xmlContent, 'utf-8'), xmlFilename, 'application/xml');
      console.log(`☁️ XML subido: ${xmlFilename}`);
    } catch (err) {
      console.error(`❌ Error subiendo XML:`, err.message);
      xmlFilename = null;
    }
  }

  const datos = await parsearXMLDIAN(xmlContent);

  // Deduplicación: verificar si ya existe por número + NIT (cualquier origen)
  const existePorNumero = await pool.query(
    'SELECT id, origen FROM facturas WHERE numero = $1 AND proveedor_nit = $2',
    [datos.numero, datos.proveedorNit]
  );

  if (existePorNumero.rows.length > 0) {
    const existente = existePorNumero.rows[0];
    // Si ya existe una de Gmail, omitir (deduplicación normal)
    if (existente.origen === 'gmail') {
      console.log(`⚠️ Factura ${datos.numero} de NIT ${datos.proveedorNit} ya existe — omitida`);
      await marcarVisto(messageId, 'duplicada');
      throw new Error('ya procesado');
    }
    // Si existe una manual: NO se toca todavía. Se sube el XML/PDF a Storage
    // y se registra como "coincidencia pendiente" para que el usuario decida
    // si fusiona los datos (Aceptar) o la deja como está (Ignorar).
    console.log(`ℹ️ Factura ${datos.numero} ya existe como manual — guardando coincidencia pendiente`);
    // Si la coincidencia ya estaba registrada, no se vuelven a subir los archivos
    const yaCoincidencia = await pool.query('SELECT 1 FROM coincidencias_gmail WHERE gmail_message_id = $1', [messageId]);
    if (yaCoincidencia.rows.length > 0) { await marcarVisto(messageId, 'coincidencia'); throw new Error('ya procesado'); }

    if (pdfBuffer && pdfFilename && GUARDAR_GMAIL) {
      try { await subirArchivo(pdfBuffer, pdfFilename, 'application/pdf'); }
      catch (err) { console.error('Error subiendo PDF coincidencia:', err.message); pdfFilename = null; }
    }
    if (xmlContent && xmlFilename && GUARDAR_GMAIL) {
      try { await subirArchivo(Buffer.from(xmlContent, 'utf-8'), xmlFilename, 'application/xml'); }
      catch (err) { console.error('Error subiendo XML coincidencia:', err.message); xmlFilename = null; }
    }

    await pool.query(
      `INSERT INTO coincidencias_gmail
        (factura_manual_id, gmail_message_id, numero, cufe, proveedor_nombre, proveedor_nit,
         fecha_emision, fecha_vencimiento, subtotal, iva, total, pdf_path, xml_path, xml_raw, forma_pago, productos_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (gmail_message_id) DO NOTHING`,
      [
        existente.id, messageId, datos.numero, datos.cufe,
        datos.proveedorNombre, datos.proveedorNit,
        datos.fechaEmision, datos.fechaVence,
        datos.subtotal, datos.iva, datos.total,
        pdfFilename || null, xmlFilename || null, xmlContent,
        datos.formaPago || null, JSON.stringify(datos.productos || []),
      ]
    );
    await marcarVisto(messageId, 'coincidencia');

    throw new Error('ya procesado');
  }

  const facturaRes = await pool.query(
    `INSERT INTO facturas
      (numero, tipo, cufe, proveedor_nombre, proveedor_nit, fecha_emision, fecha_vencimiento,
       subtotal, iva, total, gmail_message_id, pdf_path, xml_path, xml_raw, forma_pago, origen)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'gmail')
     RETURNING id`,
    [
      datos.numero, datos.tipo, datos.cufe,
      datos.proveedorNombre, datos.proveedorNit,
      datos.fechaEmision, datos.fechaVence,
      datos.subtotal, datos.iva, datos.total,
      messageId, pdfFilename || null, xmlFilename || null, xmlContent,
      datos.formaPago || null,
    ]
  );

  const facturaId = facturaRes.rows[0].id;

  // ✅ Insert masivo de productos en una sola query
  // El resultado en la tabla es idéntico al insert individual
  if (datos.productos && datos.productos.length > 0) {
    const placeholders = datos.productos.map((_, i) =>
      `($1, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5}, $${i * 5 + 6})`
    ).join(', ');

    const valores = [
      facturaId,
      ...datos.productos.flatMap(p => [
        p.codigo,
        p.descripcion,
        p.cantidad,
        p.precioUnitario,
        p.total,
      ]),
    ];

    await pool.query(
      `INSERT INTO productos_factura (factura_id, codigo, descripcion, cantidad, precio_unitario, total)
       VALUES ${placeholders}`,
      valores
    );
  }

  console.log(`✅ Factura ${datos.numero} de ${datos.proveedorNombre} guardada con ${datos.productos?.length || 0} productos`);
  return true;
};

const obtenerPartes = (payload, partes = []) => {
  if (!payload) return partes;
  if (payload.filename && payload.body) partes.push(payload);
  if (payload.parts) payload.parts.forEach(p => obtenerPartes(p, partes));
  return partes;
};

// ── Recuperación de PDF desde Gmail ──────────────────────────────────────────
// Se usa cuando una factura de origen Gmail quedó sin pdf_path (p. ej. falló la
// subida a Storage durante la sincronización) o el archivo ya no está en el bucket.
// Vuelve a leer el correo original, extrae el PDF (adjunto directo, dentro de ZIP
// o de un ZIP anidado), lo sube a Storage y devuelve el nombre guardado.
const extraerPdfDeZip = (buffer, profundidad = 0) => {
  if (profundidad > 2) return null;
  try {
    const zip = new AdmZip(buffer);
    for (const entry of zip.getEntries()) {
      const nombre = entry.entryName.toLowerCase();
      if (nombre.endsWith('.pdf')) return { data: entry.getData(), nombre: entry.entryName };
    }
    for (const entry of zip.getEntries()) {
      if (entry.entryName.toLowerCase().endsWith('.zip')) {
        const r = extraerPdfDeZip(entry.getData(), profundidad + 1);
        if (r) return r;
      }
    }
  } catch (e) {
    console.error('❌ Error leyendo ZIP en recuperación de PDF:', e.message);
  }
  return null;
};

const recuperarPdfDesdeGmail = async (messageId) => {
  const auth = await getAuthenticatedClient();
  const gmail = google.gmail({ version: 'v1', auth });
  const msgRes = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'full' });
  const parts = obtenerPartes(msgRes.data.payload);

  let encontrado = null;
  for (const part of parts) {
    const filename = (part.filename || '').toLowerCase();
    const mimeType = part.mimeType || '';
    const esPdf = filename.endsWith('.pdf') || mimeType === 'application/pdf';
    const esZip = filename.endsWith('.zip') || mimeType.includes('zip');
    if (!esPdf && !esZip) continue;

    let data;
    if (part.body?.attachmentId) {
      const attRes = await gmail.users.messages.attachments.get({
        userId: 'me', messageId, id: part.body.attachmentId,
      });
      data = Buffer.from(attRes.data.data, 'base64');
    } else if (part.body?.data) {
      data = Buffer.from(part.body.data, 'base64');
    } else continue;

    if (esPdf) { encontrado = { data, nombre: part.filename }; break; }
    const r = extraerPdfDeZip(data);
    if (r) { encontrado = r; break; }
  }

  if (!encontrado) return null;
  const nombreBase = encontrado.nombre.split('/').pop();
  const pdfFilename = `${messageId}_${nombreBase}`;
  // Si Storage falla (p. ej. cuota excedida), igual se devuelve el PDF para
  // entregarlo al usuario; solo no queda guardado (filename = null).
  if (!GUARDAR_GMAIL) return { filename: pdfFilename, buffer: encontrado.data }; // se lee del correo, no se guarda
  try {
    await subirArchivo(encontrado.data, pdfFilename, 'application/pdf');
    console.log(`☁️ PDF recuperado desde Gmail: ${pdfFilename}`);
    return { filename: pdfFilename, buffer: encontrado.data };
  } catch (err) {
    console.error(`⚠️ PDF recuperado de Gmail pero no se pudo guardar en Storage: ${err.message}`);
    return { filename: null, buffer: encontrado.data };
  }
};

// Solo una sincronización a la vez (cron, recuperación al despertar, reconexión
// o importación manual). Si ya hay una en curso, se espera su resultado en vez
// de lanzar otra en paralelo que podría procesar los mismos correos dos veces.
let sincronizacionEnCurso = null;
const sincronizarCorreos = async (desde, hasta) => {
  if (sincronizacionEnCurso) {
    console.log('⏳ Ya hay una sincronización en curso; se espera su resultado');
    return sincronizacionEnCurso;
  }
  sincronizacionEnCurso = sincronizarCorreosInterno(desde, hasta);
  try { return await sincronizacionEnCurso; }
  finally { sincronizacionEnCurso = null; }
};

module.exports = { getAuthUrl, exchangeCodeForTokens, sincronizarCorreos, recuperarPdfDesdeGmail, rangoIncremental };






























