import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import * as XLSX from 'xlsx';
import SaldosTerceros from './prestamos/SaldosTerceros';
import PlanAjuste from './prestamos/PlanAjuste';

// ─── Constantes ────────────────────────────────────────────────────────────────

const BODEGAS = [
  { codigo: 'ST', nombre: 'SERVICIO TRANSFUSIONAL' },
  { codigo: '99', nombre: 'OXIGENO UCI' },
  { codigo: 'AF', nombre: 'ACTIVOS FIJOS' },
  { codigo: 'AG', nombre: 'ALMACÉN GENERAL' },
  { codigo: 'AP', nombre: 'FARMACIA AA' },
  { codigo: 'BN', nombre: 'NEFROLOGÍA' },
  { codigo: 'BO', nombre: 'BODEGA OBRA SANTANDER' },
  { codigo: 'LB', nombre: 'LABORATORIO' },
  { codigo: 'BV', nombre: 'BODEGA OBRA BOLÍVAR' },
  { codigo: 'CU', nombre: 'CUARENTENA' },
  { codigo: 'EF', nombre: 'SERVICIO DIAGNÓSTICO' },
  { codigo: 'FP', nombre: 'FARMACIA UCIS' },
  { codigo: 'NP', nombre: 'CME (CENTRAL DE MEZCLAS DE EGRESO)' },
  { codigo: 'RV', nombre: 'REMISIONES VARIAS' },
  { codigo: 'SO', nombre: 'SERVICIO AMBULATORIO' },
  { codigo: 'UP', nombre: 'MANTENIMIENTO' },
];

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

const CATEGORIAS_COLORES = {
  'MEDICAMENTOS':               { bg: '#E6F1FB', color: '#0C447C' },
  'DISPOSITIVOS MEDICOS':       { bg: '#E1F5EE', color: '#085041' },
  'GLOBULOS ROJOS':             { bg: '#FBEAF0', color: '#72243E' },
  'PLASMA':                     { bg: '#FBEAF0', color: '#72243E' },
  'PLAQUETAS':                  { bg: '#FBEAF0', color: '#72243E' },
  'CRIOPRECIPITADOS':           { bg: '#FBEAF0', color: '#72243E' },
  'COMPLEMENTOS NUTRICIONALES': { bg: '#FAEEDA', color: '#633806' },
  'GASES MEDICINALES':          { bg: '#EEEDFE', color: '#3C3489' },
  'GASES ARTERIALES':           { bg: '#EEEDFE', color: '#3C3489' },
  'LABORATORIO CLINICO':        { bg: '#F1EFE8', color: '#444441' },
};

// Sube PDFs a /prestamos/soportes-pendientes en tandas (para cargas grandes,
// p. ej. recuperar cientos de soportes) y junta los resultados.
async function subirSoportesEnTandas(files, onProgreso) {
  const TANDA = 20;
  const adjuntados = [], pendientes = [];
  for (let i = 0; i < files.length; i += TANDA) {
    const formData = new FormData();
    files.slice(i, i + TANDA).forEach(f => formData.append('soportes', f));
    const data = await apiFetch('/prestamos/soportes-pendientes', { method: 'POST', body: formData, headers: {} });
    adjuntados.push(...(data.adjuntados || []));
    pendientes.push(...(data.pendientes || []));
    if (onProgreso) onProgreso(Math.min(files.length, i + TANDA), files.length);
  }
  return { adjuntados, pendientes };
}

function getCategoriaFromCodigo(codigo) {
  if (!codigo) return null;
  const cod10 = String(codigo).padStart(10, '0');
  const grupo = cod10.substring(0, 6);
  return GRUPOS_CONTABLES[grupo] || null;
}

function fmt(n) {
  return '$' + Number(n || 0).toLocaleString('es-CO');
}

// ─── API helper — mismo patrón que Facturas.js ─────────────────────────────────

const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';

async function apiFetch(path, options = {}) {
  const token = localStorage.getItem('token');
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${token}`,
      ...options.headers,
    },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `Error ${res.status}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Para subir archivos con FormData (PDF)
function fmtFecha(f) {
  if (!f) return '—';
  return String(f).substring(0, 10);
}

// Número de consecutivo del documento (ej. "EPO921" -> 921, "IPE1038" -> 1038),
// para poder ordenar de menor a mayor o viceversa independientemente del texto.
// A nivel de módulo porque lo usan varios componentes (TabCruces, TabPendientesCierre).
function numeroConsecutivo(p) {
  const m = (p.documento_contable || p.documento || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

// ─── Generador del reporte HTML descargable del Dashboard de Préstamos ────────
// Recibe datos ya agregados/calculados desde TabDashboard (Prestamos.js) y
// devuelve un documento HTML autocontenido (sin dependencias externas) listo
// para descargar y abrir en cualquier navegador.
function generarHTMLDashboardPrestamos(datos, devDatos, tipoLabel, tipoDevLabel, eficienciaPorClinica, tendenciaMensual, topProductosPendientes, modo) {
  const esCantidad = modo === 'cantidad';
  const fmtVal = (v) => esCantidad
    ? `${Math.round(Number(v || 0)).toLocaleString('es-CO')} u.`
    : `$${Math.round(Number(v || 0)).toLocaleString('es-CO')}`;

  const totalPrestadoVal = datos.reduce((s, d) => s + Number(d.valor || 0), 0);
  const totalPrestadoCant = datos.reduce((s, d) => s + Number(d.cantidad || 0), 0);
  const totalDevueltoVal = devDatos.reduce((s, d) => s + Number(d.valor || 0), 0);
  const totalDevueltoCant = devDatos.reduce((s, d) => s + Number(d.cantidad || 0), 0);
  const totalPrestado = esCantidad ? totalPrestadoCant : totalPrestadoVal;
  const totalDevuelto = esCantidad ? totalDevueltoCant : totalDevueltoVal;
  const saldoPendiente = totalPrestado - totalDevuelto;

  const escapeHtml = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const filaEficiencia = (e) => {
    const pct = e.prestado > 0 ? Math.round((e.devuelto / e.prestado) * 100) : 0;
    return `<tr>
      <td>${escapeHtml(e.label)}</td>
      <td class="num">${fmt(e.prestado)}</td>
      <td class="num">${fmt(e.devuelto)}</td>
      <td class="num">${pct}%</td>
    </tr>`;
  };

  const filaTendencia = (t) => `<tr>
    <td>${escapeHtml(t.label)}</td>
    <td class="num">${fmt(t.prestamos)}</td>
    <td class="num">${fmt(t.devoluciones)}</td>
  </tr>`;

  const filaProducto = (p) => `<tr>
    <td>${escapeHtml(p.codigo)}</td>
    <td>${escapeHtml(p.nombre)}</td>
    <td class="num">${Number(p.cantidad || 0).toLocaleString('es-CO')}</td>
    <td class="num">${fmt(p.valor)}</td>
  </tr>`;

  const filaDocumento = (d, esDev) => `<tr>
    <td>${escapeHtml(d.documento)}</td>
    <td>${escapeHtml(d.clinica)}</td>
    ${esDev ? '' : `<td>${escapeHtml(d.bodega)}</td><td>${escapeHtml(d.estado)}</td>`}
    <td>${fmtFecha(d.fecha)}</td>
    <td class="num">${Number(d.cantidad || 0).toLocaleString('es-CO')}</td>
    <td class="num">${fmt(d.valor)}</td>
  </tr>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Dashboard de Préstamos — ${escapeHtml(tipoLabel)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; margin: 24px; color: #1e293b; background: #f8fafc; }
  h1 { font-size: 20px; margin-bottom: 4px; }
  h2 { font-size: 15px; margin: 28px 0 8px; border-bottom: 2px solid #2563eb; padding-bottom: 4px; }
  .subt { color: #64748b; font-size: 12px; margin-bottom: 20px; }
  .kpis { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
  .kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 18px; min-width: 160px; }
  .kpi .lbl { font-size: 11px; color: #64748b; text-transform: uppercase; }
  .kpi .val { font-size: 18px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; margin-bottom: 8px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  td.num, th.num { text-align: right; }
  tr:hover td { background: #f8fafc; }
</style>
</head>
<body>
  <h1>Dashboard de Préstamos — ${escapeHtml(tipoLabel)}</h1>
  <div class="subt">Generado el ${new Date().toLocaleString('es-CO')} · Documentos de devolución: ${escapeHtml(tipoDevLabel)}</div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">Total prestado</div><div class="val">${fmtVal(totalPrestado)}</div></div>
    <div class="kpi"><div class="lbl">Total devuelto</div><div class="val">${fmtVal(totalDevuelto)}</div></div>
    <div class="kpi"><div class="lbl">Saldo pendiente</div><div class="val">${fmtVal(saldoPendiente)}</div></div>
    <div class="kpi"><div class="lbl">Documentos préstamo</div><div class="val">${datos.length}</div></div>
    <div class="kpi"><div class="lbl">Documentos devolución</div><div class="val">${devDatos.length}</div></div>
  </div>

  <h2>Eficiencia por clínica</h2>
  <table>
    <thead><tr><th>Clínica</th><th class="num">Prestado</th><th class="num">Devuelto</th><th class="num">% devuelto</th></tr></thead>
    <tbody>${eficienciaPorClinica.map(filaEficiencia).join('') || '<tr><td colspan="4">Sin datos</td></tr>'}</tbody>
  </table>

  <h2>Tendencia mensual (préstamos vs. devoluciones)</h2>
  <table>
    <thead><tr><th>Mes</th><th class="num">Préstamos</th><th class="num">Devoluciones</th></tr></thead>
    <tbody>${tendenciaMensual.map(filaTendencia).join('') || '<tr><td colspan="3">Sin datos</td></tr>'}</tbody>
  </table>

  <h2>Top productos con saldo pendiente</h2>
  <table>
    <thead><tr><th>Código</th><th>Nombre</th><th class="num">Cantidad</th><th class="num">Valor</th></tr></thead>
    <tbody>${topProductosPendientes.map(filaProducto).join('') || '<tr><td colspan="4">Sin datos</td></tr>'}</tbody>
  </table>

  <h2>Documentos de préstamo (${escapeHtml(tipoLabel)})</h2>
  <table>
    <thead><tr><th>Documento</th><th>Clínica</th><th>Bodega</th><th>Estado</th><th>Fecha</th><th class="num">Cantidad</th><th class="num">Valor</th></tr></thead>
    <tbody>${datos.map(d => filaDocumento(d, false)).join('') || '<tr><td colspan="7">Sin datos</td></tr>'}</tbody>
  </table>

  <h2>Documentos de devolución (${escapeHtml(tipoDevLabel)})</h2>
  <table>
    <thead><tr><th>Documento</th><th>Clínica</th><th>Fecha</th><th class="num">Cantidad</th><th class="num">Valor</th></tr></thead>
    <tbody>${devDatos.map(d => filaDocumento(d, true)).join('') || '<tr><td colspan="5">Sin datos</td></tr>'}</tbody>
  </table>
</body>
</html>`;
}

async function apiUpload(path, formData) {
  const token = localStorage.getItem('token');
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `Error ${res.status}`);
  }
  return res.json();
}

// ─── Badges ───────────────────────────────────────────────────────────────────

function Badge({ tipo }) {
  const estilos = {
    ingreso:    { bg: '#E6F1FB', color: '#185FA5', label: 'Ingreso' },
    egreso:     { bg: '#FBEAF0', color: '#993556', label: 'Egreso' },
    // Antes no existían estas dos claves, así que cualquier documento IDP/ED
    // (tipo 'devolucion_ingreso'/'devolucion_egreso') caía en el fallback
    // `estilos.abierto` de más abajo y mostraba "Abierto" en el campo Tipo,
    // sin relación alguna con su estado real.
    devolucion_ingreso: { bg: '#E6F1FB', color: '#185FA5', label: 'Devolución (IDP)' },
    devolucion_egreso:  { bg: '#FBEAF0', color: '#993556', label: 'Devolución (ED)' },
    abierto:    { bg: '#FAEEDA', color: '#854F0B', label: 'Abierto' },
    parcial:    { bg: '#FAECE7', color: '#993C1D', label: 'Parcial' },
    cerrado:    { bg: '#EAF3DE', color: '#3B6D11', label: 'Cerrado' },
    devolucion: { bg: '#F1EFE8', color: '#444441', label: 'Devolución' },
  };
  const e = estilos[tipo] || estilos.abierto;
  return (
    <span style={{
      display: 'inline-block', padding: '2px 9px', borderRadius: 20,
      fontSize: 11, fontWeight: 500, background: e.bg, color: e.color,
    }}>{e.label}</span>
  );
}

function CatTag({ categoria }) {
  const c = CATEGORIAS_COLORES[categoria] || { bg: '#F1EFE8', color: '#444441' };
  return (
    <span style={{
      fontSize: 11, padding: '2px 8px', borderRadius: 20, fontWeight: 500,
      background: c.bg, color: c.color,
    }}>{categoria || '—'}</span>
  );
}

// Muestra el/los soporte(s) de un cruce. Para cruces totales hay un único PDF
// (soporte_url); para cruces parciales puede haber un PDF por producto
// (soporte_items, guardado como { [codigo]: soporte_url }).
function CruceSoportes({ cruce }) {
  const linkS = { color: 'var(--t-accent)', fontSize: 11, textDecoration: 'none', display: 'block' };

  if (cruce.tipo_cruce === 'parcial' && cruce.soporte_items && Object.keys(cruce.soporte_items).length > 0) {
    const entradas = Object.entries(cruce.soporte_items).filter(([, url]) => url);
    if (entradas.length === 0) return <span style={{ color: 'var(--t-text-muted)', fontSize: 11 }}>—</span>;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {entradas.map(([codigo, url]) => {
          const item = (cruce.devolucion_items || []).find(i => i.codigo === codigo);
          const nombre = item?.nombre || codigo;
          return (
            <a key={codigo} href={`${API_BASE}/prestamos/soporte/${url}`} target="_blank" rel="noreferrer"
              title={nombre} style={linkS}>
              📄 {nombre.length > 22 ? nombre.substring(0, 22) + '…' : nombre}
            </a>
          );
        })}
      </div>
    );
  }

  if (cruce.soporte_url) {
    return (
      <a href={`${API_BASE}/prestamos/soporte/${cruce.soporte_url}`} target="_blank" rel="noreferrer" style={linkS}>
        📄 Ver
      </a>
    );
  }

  // Fallback: mostrar los soportes originales del préstamo (IPE/EPO) y de la devolución (IDP/ED)
  const enlaces = [];
  if (cruce.prestamo_soporte_url) {
    enlaces.push(
      <a key="prestamo" href={`${API_BASE}/prestamos/soporte/${cruce.prestamo_soporte_url}`} target="_blank" rel="noreferrer" style={linkS}>
        📄 {cruce.prestamo_doc}
      </a>
    );
  }
  if (cruce.devolucion_soporte_url) {
    enlaces.push(
      <a key="devolucion" href={`${API_BASE}/prestamos/soporte/${cruce.devolucion_soporte_url}`} target="_blank" rel="noreferrer" style={linkS}>
        📄 {cruce.devolucion_doc}
      </a>
    );
  }
  if (enlaces.length > 0) {
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>{enlaces}</div>;
  }

  return <span style={{ color: 'var(--t-text-muted)', fontSize: 11 }}>—</span>;
}

// ─── Componente principal ───────────────────────────────────────────────────────

export default function Prestamos() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('resumen');

  const [prestamos,   setPrestamos]   = useState([]);
  const [devoluciones, setDevoluciones] = useState([]);
  const [productos,   setProductos]   = useState([]);
  const [clinicas,    setClinicas]    = useState([]);
  const [cruces,      setCruces]      = useState([]);
  const [loading,     setLoading]     = useState(true);

  useEffect(() => { cargarDatos(); }, []);

  async function cargarDatos() {
    setLoading(true);
    try {
      const [p, d, prod, cl, cr] = await Promise.all([
        apiFetch('/prestamos'),
        apiFetch('/prestamos/devoluciones'),
        apiFetch('/prestamos/productos'),
        apiFetch('/prestamos/clinicas'),
        apiFetch('/prestamos/cruces'),
      ]);
      setPrestamos(p   || []);
      setDevoluciones(d || []);
      setProductos(prod || []);
      setClinicas(cl    || []);
      setCruces(cr      || []);
    } catch (e) {
      console.error('Error cargando datos de préstamos:', e);
    }
    setLoading(false);
  }

  const tabs = [
    { id: 'resumen',     label: 'Resumen' },
    { id: 'movimientos', label: 'Movimientos' },
    { id: 'nuevo',       label: 'Nuevo préstamo' },
    { id: 'cruces',      label: 'Cruces' },
    { id: 'historial_cruces', label: 'Historial de Cruces' },
    { id: 'kardex',      label: 'Kárdex' },
    { id: 'soportes_pendientes', label: 'Soportes pendientes' },
    { id: 'productos',   label: 'Productos' },
    { id: 'reportes',    label: 'Reportes' },
    { id: 'dashboard',   label: 'Dashboard' },
    { id: 'saldos_terceros', label: 'Saldos por tercero' },
    { id: 'plan_ajuste', label: 'Plan de ajuste' },
    { id: 'pendientes_cierre', label: 'Pendientes de cierre' },
  ];

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto' }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--t-text-primary)' }}>Préstamos</h1>
        <p style={{ fontSize: 13, color: 'var(--t-text-muted)', marginTop: 2 }}>
          Ingreso y egreso de medicamentos, dispositivos médicos y hemocomponentes
        </p>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--t-border)', marginBottom: 20, gap: 0 }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
            padding: '9px 16px', fontSize: 13, cursor: 'pointer', background: 'none', border: 'none',
            borderBottom: activeTab === t.id ? '2px solid var(--t-accent)' : '2px solid transparent',
            color: activeTab === t.id ? 'var(--t-text-primary)' : 'var(--t-text-muted)',
            fontWeight: activeTab === t.id ? 600 : 400, whiteSpace: 'nowrap',
          }}>{t.label}</button>
        ))}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60, color: 'var(--t-text-muted)', fontSize: 13 }}>
          Cargando…
        </div>
      ) : (
        <>
          {activeTab === 'resumen'     && <TabResumen prestamos={prestamos} cruces={cruces} onRefresh={cargarDatos} />}
          {activeTab === 'movimientos' && <TabMovimientos prestamos={prestamos} devoluciones={devoluciones} clinicas={clinicas} productos={productos} cruces={cruces} onRefresh={cargarDatos} />}
          {activeTab === 'nuevo'       && <TabNuevo clinicas={clinicas} productos={productos} onSaved={() => { cargarDatos(); setActiveTab('movimientos'); }} onRefreshClinicas={cargarDatos} />}
          {activeTab === 'productos'   && <TabProductos productos={productos} prestamos={prestamos} onRefresh={cargarDatos} />}
          {activeTab === 'cruces'      && <TabCruces prestamos={prestamos} cruces={cruces} productos={productos} clinicas={clinicas} onRefresh={cargarDatos} />}
          {activeTab === 'historial_cruces' && <TabHistorialCruces prestamos={prestamos} cruces={cruces} productos={productos} clinicas={clinicas} onRefresh={cargarDatos} />}
          {activeTab === 'kardex'      && <TabKardex prestamos={prestamos} productos={productos} clinicas={clinicas} />}
          {activeTab === 'soportes_pendientes' && <TabSoportesPendientes onRefresh={cargarDatos} />}
          {activeTab === 'reportes'    && <TabReportes prestamos={prestamos} devoluciones={devoluciones} cruces={cruces} clinicas={clinicas} />}
          {activeTab === 'saldos_terceros' && <SaldosTerceros prestamos={prestamos} clinicas={clinicas} cruces={cruces} />}
          {activeTab === 'plan_ajuste' && <PlanAjuste prestamos={prestamos} cruces={cruces} onRefresh={cargarDatos} />}
          {activeTab === 'dashboard'   && (
            <div style={{ maxWidth: 1100, margin: '0 auto' }}>
              <DashboardPrestamosInteractivo prestamos={prestamos} devoluciones={devoluciones} cruces={cruces} clinicas={clinicas} productos={productos} onRefresh={cargarDatos} />
            </div>
          )}
          {activeTab === 'pendientes_cierre' && <TabPendientesCierre prestamos={prestamos} devoluciones={devoluciones} cruces={cruces} clinicas={clinicas} />}
        </>
      )}
    </div>
  );
}

// ─── TAB RESUMEN ────────────────────────────────────────────────────────────────

function TabResumen({ prestamos, cruces, onRefresh }) {
  const [confirmPurga, setConfirmPurga] = React.useState(false);
  const [purgando,     setPurgando]     = React.useState(false);

  async function purgarTodo() {
    if (!confirmPurga) { setConfirmPurga(true); return; }
    setPurgando(true);
    try {
      await apiFetch('/prestamos/purgar', { method: 'DELETE' });
      onRefresh();
      setConfirmPurga(false);
    } catch (e) { alert('Error: ' + e.message); }
    setPurgando(false);
  }

  // Devoluciones reales (sistema de cruces actual) — antes esta pestaña
  // usaba una tabla vieja (prestamo_devoluciones) desconectada del sistema
  // de cruces real, que estaba prácticamente vacía: por eso "pendiente"
  // nunca restaba nada y terminaba siendo igual al valor completo del
  // documento. Se recalcula aquí igual que en el resto del archivo.
  const devolucionesReales = prestamos.filter(p => ['devolucion_ingreso', 'devolucion_egreso'].includes(p.tipo));

  // Valor pendiente REAL de un documento: solo lo que falta por devolver de
  // cada producto puntual (usa los cruces ya registrados), no el valor
  // completo del documento — así un préstamo "parcial" no cuenta como si
  // nada se hubiera devuelto.
  function saldoPendiente(p) {
    return itemsPendientesDe(p, devolucionesReales, cruces)
      .reduce((s, i) => s + Number(i.pendiente || 0) * Number(i.precio_unitario || 0), 0);
  }

  // Valor bruto de un documento (todos sus productos, cantidad original
  // completa) — para las tarjetas "Prestado a clínicas" / "Recibido de
  // clínicas", que muestran cuánto hay actualmente en préstamos abiertos o
  // parciales en total, sin descontar lo ya devuelto.
  function valorBruto(p) {
    return (p.items || []).reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.precio_unitario || 0), 0);
  }

  const abiertos     = prestamos.filter(p => p.estado !== 'cerrado');
  const egresos      = abiertos.filter(p => p.tipo === 'egreso');
  const ingresos     = abiertos.filter(p => p.tipo === 'ingreso');
  const totalEgresoBruto  = egresos.reduce((s, p) => s + valorBruto(p), 0);
  const totalIngresoBruto = ingresos.reduce((s, p) => s + valorBruto(p), 0);
  const totalEgresoPendiente  = egresos.reduce((s, p) => s + saldoPendiente(p), 0);
  const totalIngresoPendiente = ingresos.reduce((s, p) => s + saldoPendiente(p), 0);

  const porCategoria = {};
  egresos.forEach(p => {
    (p.items || []).forEach(item => {
      // Respaldo: si el ítem no trae categoría propia ni existe en el
      // catálogo de Productos, se consulta la tabla de prefijos de código
      // (misma que usa la pestaña Productos) antes de caer en "Otro" —
      // muchos productos nunca se dieron de alta en el catálogo pero su
      // prefijo de código ya identifica su categoría igual.
      const cat = item.categoria || getCategoriaFromCodigo(item.codigo)?.categoria || 'Otro';
      if (!porCategoria[cat]) porCategoria[cat] = { valor: 0, cuenta: item.cuenta_contable || getCategoriaFromCodigo(item.codigo)?.cuenta, productos: {} };
      porCategoria[cat].valor += item.cantidad * item.precio_unitario;
      // Se guarda también el detalle por producto (agrupado por código) para
      // poder ver, sobre todo en "Otro", cuáles productos concretos no
      // tienen categoría asignada en el catálogo.
      const key = item.codigo || item.nombre || '—';
      if (!porCategoria[cat].productos[key]) {
        porCategoria[cat].productos[key] = { codigo: item.codigo, nombre: item.nombre, cantidad: 0, valor: 0 };
      }
      porCategoria[cat].productos[key].cantidad += Number(item.cantidad || 0);
      porCategoria[cat].productos[key].valor += Number(item.cantidad || 0) * Number(item.precio_unitario || 0);
    });
  });
  const [categoriaExpandida, setCategoriaExpandida] = React.useState(null);

  const statStyle = {
    background: 'var(--t-bg-card)', borderRadius: 10, padding: '14px 16px', border: '1px solid var(--t-border)',
  };

  return (
    <div>
      {/* Botón purga */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
        {!confirmPurga ? (
          <button onClick={purgarTodo} style={{ padding: '6px 14px', fontSize: 12, borderRadius: 6, border: '1px solid #ef4444', background: 'transparent', color: '#ef4444', cursor: 'pointer' }}>
            🗑 Purgar todos los documentos
          </button>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: '#ef4444' }}>⚠️ ¿Confirmas? Se borrarán TODOS los préstamos, devoluciones y cruces.</span>
            <button onClick={purgarTodo} disabled={purgando} style={{ padding: '6px 14px', fontSize: 12, borderRadius: 6, border: 'none', background: '#ef4444', color: '#fff', cursor: 'pointer', fontWeight: 600 }}>
              {purgando ? 'Borrando…' : 'Sí, purgar todo'}
            </button>
            <button onClick={() => setConfirmPurga(false)} style={{ padding: '6px 14px', fontSize: 12, borderRadius: 6, border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', cursor: 'pointer' }}>
              Cancelar
            </button>
          </div>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 24 }}>
        <div style={statStyle}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Prestado a clínicas (egreso)</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: '#BA7517' }}>{fmt(totalEgresoBruto)}</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 3 }}>{egresos.length} abierto{egresos.length !== 1 ? 's' : ''}</div>
        </div>
        <div style={statStyle}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Pendiente de recibir</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: '#BA7517' }}>{fmt(totalEgresoPendiente)}</div>
        </div>
        <div style={statStyle}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Recibido de clínicas (ingreso)</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: '#185FA5' }}>{fmt(totalIngresoBruto)}</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 3 }}>{ingresos.length} abierto{ingresos.length !== 1 ? 's' : ''}</div>
        </div>
        <div style={statStyle}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Pendiente de devolver</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: '#185FA5' }}>{fmt(totalIngresoPendiente)}</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10 }}>
            Por categoría — egreso abierto
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>{['Categoría','Cuenta contable','Valor'].map(h => (
                <th key={h} style={{ textAlign: 'left', padding: '7px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{h}</th>
              ))}</tr>
            </thead>
            <tbody>
              {Object.entries(porCategoria).map(([cat, info]) => {
                const abierta = categoriaExpandida === cat;
                const productos = Object.values(info.productos).sort((a, b) => b.valor - a.valor);
                return (
                  <React.Fragment key={cat}>
                    <tr onClick={() => setCategoriaExpandida(abierta ? null : cat)} style={{ cursor: 'pointer' }}>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                        <span style={{ fontSize: 10, color: 'var(--t-text-muted)', marginRight: 6 }}>{abierta ? '▾' : '▸'}</span>
                        <CatTag categoria={cat} />
                      </td>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 12, color: 'var(--t-text-muted)' }}>{info.cuenta}</td>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{fmt(info.valor)}</td>
                    </tr>
                    {abierta && (
                      <tr>
                        <td colSpan={3} style={{ padding: '10px 10px 14px 30px', borderBottom: '1px solid var(--t-border)', background: 'var(--t-bg-inner)' }}>
                          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                            {productos.length} producto{productos.length !== 1 ? 's' : ''} en esta categoría
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 260, overflowY: 'auto' }}>
                            {productos.map((prod, i) => (
                              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, padding: '4px 0' }}>
                                <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)', minWidth: 90 }}>{prod.codigo || '—'}</span>
                                <span style={{ flex: 1, color: 'var(--t-text-primary)' }}>{prod.nombre || 'Sin nombre'}</span>
                                <span style={{ color: 'var(--t-text-muted)' }}>x{prod.cantidad}</span>
                                <span style={{ fontWeight: 500, minWidth: 100, textAlign: 'right' }}>{fmt(prod.valor)}</span>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {Object.keys(porCategoria).length === 0 && (
                <tr><td colSpan={3} style={{ padding: '20px 10px', color: 'var(--t-text-muted)', fontSize: 12, textAlign: 'center' }}>Sin egresos abiertos</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10 }}>
            Últimos movimientos
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>{['Fecha','Clínica','Tipo','Estado'].map(h => (
                <th key={h} style={{ textAlign: 'left', padding: '7px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{h}</th>
              ))}</tr>
            </thead>
            <tbody>
              {prestamos.slice(0, 6).map(p => (
                <tr key={p.id}>
                  <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 12 }}>{fmtFecha(p.fecha)}</td>
                  <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>{p.clinica_nombre}</td>
                  <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}><Badge tipo={p.tipo} /></td>
                  <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}><Badge tipo={p.estado} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── TAB MOVIMIENTOS ────────────────────────────────────────────────────────────

function TabMovimientos({ prestamos, devoluciones, clinicas, productos = [], cruces = [], onRefresh }) {
  const { isAdmin } = useAuth();

  function saldoPend(p) {
    const totalPrestado = (p.items || []).reduce((s, i) => s + i.cantidad * i.precio_unitario, 0);
    const totalDevuelto = devoluciones
      .filter(d => d.prestamo_id === p.id)
      .flatMap(d => d.items || [])
      .reduce((s, i) => s + i.cantidad * i.precio_unitario, 0);
    return Math.max(0, totalPrestado - totalDevuelto);
  }

  // Un documento puede participar en un cruce como el préstamo original o
  // como la devolución que lo cierra — se busca en ambos lados.
  function crucesDe(p) {
    if (!p) return [];
    return cruces.filter(c => c.prestamo_id === p.id || c.devolucion_id === p.id);
  }

  async function borrarMovimiento(p, e) {
    e.stopPropagation();
    if (!window.confirm(`¿Borrar el movimiento ${p.documento_contable}? Esta acción es irreversible.`)) return;
    try {
      await apiFetch(`/prestamos/${p.id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      alert('Error: ' + err.message);
    }
  }

  async function subirSoportePrestamo(prestamo_id, file) {
    if (!file) return;
    try {
      const formData = new FormData();
      formData.append('soporte', file);
      await apiFetch(`/prestamos/${prestamo_id}/soporte`, {
        method: 'PATCH',
        body: formData,
        headers: {},
      });
      onRefresh();
    } catch (err) {
      alert('Error al subir soporte: ' + err.message);
    }
  }

  async function eliminarSoporte(prestamo_id) {
    if (!window.confirm('¿Eliminar el soporte?')) return;
    try {
      await apiFetch(`/prestamos/${prestamo_id}/soporte`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      alert('Error al eliminar soporte: ' + err.message);
    }
  }

  const [subiendoLote, setSubiendoLote] = useState(false);
  const [resultadoLote, setResultadoLote] = useState(null); // { subidos: [], noEncontrados: [] }

  async function subirSoportesLote(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (files.length === 0) return;

    setSubiendoLote(true);
    setResultadoLote(null);

    try {
      const data = await subirSoportesEnTandas(files);

      const subidos = (data.adjuntados || []).map(a => `${a.archivo} → ${a.documento}`);
      const noEncontrados = (data.pendientes || []).map(p => `${p.nombre_archivo} (guardado en "Soportes pendientes")`);

      setResultadoLote({ subidos, noEncontrados });

      // Aviso nativo del navegador — no depende de estilos ni de que el modal
      // se renderice correctamente, siempre se ve.
      let resumen = `Carga de PDFs terminada.\n\n✓ Adjuntados correctamente: ${subidos.length}`;
      if (subidos.length > 0) resumen += `\n${subidos.slice(0, 40).map(s => '  • ' + s).join('\n')}${subidos.length > 40 ? `\n  … y ${subidos.length - 40} más` : ''}`;
      resumen += `\n\n📥 Sin coincidencia (guardados en "Soportes pendientes"): ${noEncontrados.length}`;
      if (noEncontrados.length > 0) resumen += `\n${(data.pendientes || []).slice(0, 40).map(p => '  • ' + p.nombre_archivo).join('\n')}${noEncontrados.length > 40 ? `\n  … y ${noEncontrados.length - 40} más` : ''}`;
      window.alert(resumen);

      onRefresh();
    } catch (err) {
      window.alert('Error al subir los PDFs: ' + err.message);
    }
    setSubiendoLote(false);
  }

  const [busqueda,    setBusqueda]    = useState('');
  const [filtroTipo,  setFiltroTipo]  = useState('');
  const [filtroEstado,setFiltroEstado]= useState('');
  const [filtroBodega,setFiltroBodega]= useState('');
  const [filtroMes,   setFiltroMes]   = useState('');
  const [filtroAnio,  setFiltroAnio]  = useState('');
  const [detalle,     setDetalle]     = useState(null);
  const [devModal,    setDevModal]    = useState(null);
  const [crucesModal, setCrucesModal] = useState(null); // array de cruces del documento clickeado
  const [editModal,   setEditModal]   = useState(null); // movimiento en edición (solo admin)

  const MESES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
  ];

  const aniosDisponibles = [...new Set(
    prestamos.map(p => p.fecha && p.fecha.substring(0, 4)).filter(Boolean)
  )].sort((a, b) => b - a);

  const filtrados = prestamos.filter(p => {
    const q = busqueda.toLowerCase();
    const matchQ      = !q           || p.documento_contable?.toLowerCase().includes(q) || p.clinica_nombre?.toLowerCase().includes(q);
    const matchTipo   = !filtroTipo   || p.tipo          === filtroTipo;
    const matchEstado = !filtroEstado || p.estado         === filtroEstado;
    const matchBodega = !filtroBodega || p.bodega_codigo  === filtroBodega;
    const matchMes    = !filtroMes    || p.fecha?.substring(5, 7) === filtroMes;
    const matchAnio   = !filtroAnio   || p.fecha?.substring(0, 4) === filtroAnio;
    return matchQ && matchTipo && matchEstado && matchBodega && matchMes && matchAnio;
  });

  async function exportar() {
    const rows = filtrados.map(p => ({
      Documento: p.documento_contable,
      Fecha:     p.fecha,
      Clínica:   p.clinica_nombre,
      Bodega:    p.bodega_nombre,
      Tipo:      p.tipo,
      Estado:    p.estado,
      'Valor total': (p.items || []).reduce((s, i) => s + i.cantidad * i.precio_unitario, 0),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Prestamos');
    XLSX.writeFile(wb, 'prestamos.xlsx');
  }

  const thStyle = { textAlign: 'left', padding: '8px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' };
  const tdStyle = { padding: '9px 10px', borderBottom: '1px solid var(--t-border)', verticalAlign: 'middle', fontSize: 13 };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <input value={busqueda} onChange={e => setBusqueda(e.target.value)}
          placeholder="Buscar por documento o clínica…"
          style={{ flex: 1, minWidth: 180, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
        <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          <option value=''>Todos los tipos</option>
          <option value='ingreso'>Ingreso</option>
          <option value='egreso'>Egreso</option>
        </select>
        <select value={filtroBodega} onChange={e => setFiltroBodega(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          <option value=''>Todas las bodegas</option>
          {BODEGAS.map(b => <option key={b.codigo} value={b.codigo}>{b.nombre} ({b.codigo})</option>)}
        </select>
        <select value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          <option value=''>Todos los estados</option>
          <option value='abierto'>Abierto</option>
          <option value='parcial'>Parcial</option>
          <option value='cerrado'>Cerrado</option>
        </select>
        <select value={filtroMes} onChange={e => setFiltroMes(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          <option value=''>Todos los meses</option>
          {MESES.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>
          ))}
        </select>
        <select value={filtroAnio} onChange={e => setFiltroAnio(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          <option value=''>Todos los años</option>
          {aniosDisponibles.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <button onClick={exportar} style={{ padding: '7px 13px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          ↓ Exportar
        </button>
        <input id="lote-soporte-input" type="file" accept=".pdf" multiple style={{ display: 'none' }}
          onChange={e => { subirSoportesLote(e.target.files); e.target.value = ''; }} />
        <button onClick={() => document.getElementById('lote-soporte-input').click()}
          disabled={subiendoLote}
          style={{ padding: '7px 13px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: subiendoLote ? 'default' : 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', opacity: subiendoLote ? 0.6 : 1 }}>
          {subiendoLote ? 'Subiendo…' : '📎 Subir PDFs por lote'}
        </button>
      </div>

      {resultadoLote && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
          onClick={() => setResultadoLote(null)}>
          <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10, padding: 20, width: 460, maxWidth: '90vw', maxHeight: '80vh', overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,0.4)' }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <strong style={{ fontSize: 15, color: 'var(--t-text-primary)' }}>
                {resultadoLote.noEncontrados.length === 0 ? '✅ Carga de PDFs completa' : '📥 Carga de PDFs — algunos quedaron pendientes'}
              </strong>
              <span onClick={() => setResultadoLote(null)} style={{ cursor: 'pointer', color: 'var(--t-text-muted)', fontSize: 16 }}>✕</span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--t-text-primary)', marginBottom: 12 }}>
              {resultadoLote.subidos.length} archivo(s) adjuntado(s) correctamente · {resultadoLote.noEncontrados.length} sin coincidencia (guardados en "Soportes pendientes")
            </div>
            {resultadoLote.subidos.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#22c55e', marginBottom: 6 }}>✓ Adjuntados correctamente</div>
                {resultadoLote.subidos.map((s, i) => (
                  <div key={i} style={{ fontSize: 12, color: 'var(--t-text-primary)', padding: '3px 0', borderBottom: '1px solid var(--t-border)' }}>{s}</div>
                ))}
              </div>
            )}
            {resultadoLote.noEncontrados.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#f59e0b', marginBottom: 6 }}>📥 Guardados en "Soportes pendientes"</div>
                <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                  No se perdieron: ve a la pestaña "Soportes pendientes" y usa "Sincronizar" cuando ya exista el documento correspondiente.
                </div>
                {resultadoLote.noEncontrados.map((s, i) => (
                  <div key={i} style={{ fontSize: 12, color: 'var(--t-text-primary)', padding: '3px 0', borderBottom: '1px solid var(--t-border)' }}>{s}</div>
                ))}
              </div>
            )}
            <button onClick={() => setResultadoLote(null)}
              style={{ marginTop: 16, width: '100%', padding: '8px 0', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
              Cerrar
            </button>
          </div>
        </div>
      )}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>

          <thead>
            <tr>
              {['Documento','Fecha','Clínica','Bodega','Tipo','Valor total','Saldo pend.','Soporte','Estado',''].map(h => (
                <th key={h} style={thStyle}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtrados.map(p => {
              const total = (p.items || []).reduce((s, i) => s + i.cantidad * i.precio_unitario, 0);
              const devs  = devoluciones.filter(d => d.prestamo_id === p.id);
              return (
                <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => setDetalle(p)}>
                  <td style={{ ...tdStyle, fontWeight: 500 }}>{p.documento_contable}</td>
                  <td style={tdStyle}>{fmtFecha(p.fecha)}</td>
                  <td style={tdStyle}>{p.clinica_nombre}</td>
                  <td style={{ ...tdStyle, fontSize: 12, color: 'var(--t-text-muted)' }}>{p.bodega_nombre} ({p.bodega_codigo})</td>
                  <td style={tdStyle}><Badge tipo={p.tipo} /></td>
                  <td style={{ ...tdStyle, fontWeight: 500 }}>{fmt(total)}</td>
                  <td style={{ ...tdStyle, fontWeight: 500, color: saldoPend(p) > 0 ? '#BA7517' : '#22c55e' }}>{fmt(saldoPend(p))}</td>
                  <td style={{ ...tdStyle, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
                    {p.soporte_url ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                        <span style={{ fontSize: 14 }}>
                          {p.soporte_url.includes('.jpg') || p.soporte_url.includes('.jpeg') ? '🖼️' : '📄'}
                        </span>
                        <a href={`${API_BASE}/prestamos/soporte/${p.soporte_url}`} target='_blank' rel='noreferrer'
                          style={{ color: 'var(--t-accent)', fontSize: 11, textDecoration: 'none' }}>Ver</a>
                        <button onClick={() => eliminarSoporte(p.id)}
                          title='Eliminar soporte'
                          style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: '#ef4444' }}>
                          ✕
                        </button>
                      </div>
                    ) : (
                      <div>
                        <input id={`file-soporte-${p.id}`} type='file' accept='.pdf,.jpg,.jpeg' 
                          onChange={e => subirSoportePrestamo(p.id, e.target.files[0])}
                          style={{ display: 'none' }} />
                        <button onClick={() => document.getElementById(`file-soporte-${p.id}`).click()}
                          style={{ color: 'var(--t-accent)', fontSize: 12, background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                          + Soporte
                        </button>
                      </div>
                    )}
                  </td>
                  <td style={tdStyle}><Badge tipo={p.estado} /></td>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
                    {p.estado !== 'cerrado' && (
                      <button onClick={() => setDevModal(p)}
                        title='Registrar devolución'
                        style={{ padding: '4px 10px', fontSize: 12, border: '1px solid var(--t-border)', borderRadius: 6, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
                        ↩ Devolución
                      </button>
                    )}
                    {isAdmin && (
                      <button onClick={e => { e.stopPropagation(); setEditModal(p); }}
                        title='Editar movimiento (solo admin)'
                        style={{ marginLeft: 6, padding: '4px 10px', fontSize: 12, border: '1px solid var(--t-border)', borderRadius: 6, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
                        ✏️ Editar
                      </button>
                    )}
                    {devs.length > 0 && (
                      <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--t-text-muted)' }}>{devs.length} dev.</span>
                    )}
                    {crucesDe(p).length > 0 && (
                      <button onClick={e => { e.stopPropagation(); setCrucesModal(crucesDe(p)); }}
                        title='Ver detalle del cruce'
                        style={{ marginLeft: 6, padding: '4px 8px', fontSize: 11, border: '1px solid var(--t-accent)', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: 'var(--t-accent)' }}>
                        🔗 Cruce{crucesDe(p).length > 1 ? ` (${crucesDe(p).length})` : ''}
                      </button>
                    )}
                    <button onClick={e => borrarMovimiento(p, e)}
                      title='Borrar movimiento'
                      style={{ marginLeft: 6, padding: '4px 8px', fontSize: 12, border: '1px solid #ef444455', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: '#ef4444' }}>
                      🗑
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtrados.length === 0 && (
              <tr><td colSpan={9} style={{ padding: '30px 10px', textAlign: 'center', color: 'var(--t-text-muted)', fontSize: 13 }}>Sin resultados</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {detalle && (
        <Modal onClose={() => setDetalle(null)} titulo={`Préstamo ${detalle.documento_contable}`}>
          <DetallePrestamoModal prestamo={detalle} devoluciones={devoluciones.filter(d => d.prestamo_id === detalle.id)} cruces={crucesDe(detalle)} prestamos={prestamos}
            onSaved={doc => { if (doc) setDetalle(doc); onRefresh(); }} />
        </Modal>
      )}

      {crucesModal && (
        <Modal onClose={() => setCrucesModal(null)} titulo="Detalle del cruce">
          {crucesModal.map((c, idx) => (
            <div key={c.id} style={{ marginBottom: idx < crucesModal.length - 1 ? 20 : 0, paddingBottom: idx < crucesModal.length - 1 ? 20 : 0, borderBottom: idx < crucesModal.length - 1 ? '1px solid var(--t-border)' : 'none' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--t-text-primary)', marginBottom: 8 }}>
                {c.prestamo_doc} <span style={{ color: 'var(--t-text-muted)', fontWeight: 400 }}>↔</span> {c.devolucion_doc}
                <span style={{ marginLeft: 8, padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(c.estado_prestamo).bg, color: badgeEstado(c.estado_prestamo).color }}>
                  préstamo: {badgeEstado(c.estado_prestamo).label}
                </span>
                <span style={{ marginLeft: 4, padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(c.estado_devolucion).bg, color: badgeEstado(c.estado_devolucion).color }}>
                  devolución: {badgeEstado(c.estado_devolucion).label}
                </span>
              </div>
              {c.grupo_numero && (
                <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                  <span style={{ fontWeight: 600, color: 'var(--t-text-primary)' }}>Cruce: </span>
                  {c.grupo_numero}
                  {c.grupo_pdf_url && (
                    <a href={`${API_BASE}/prestamos/soporte/${c.grupo_pdf_url}`} target="_blank" rel="noreferrer"
                      style={{ marginLeft: 8, color: 'var(--t-accent)' }}>📄 Ver PDF del cruce</a>
                  )}
                </div>
              )}
              <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginBottom: 10 }}>
                <span style={{ fontWeight: 600, color: 'var(--t-text-primary)' }}>Descripción: </span>
                {c.observaciones || c.grupo_observaciones || 'Sin descripción'}
              </div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                Items cruzados
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    {['Código','Producto','Cantidad'].map(h => (
                      <th key={h} style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--t-text-muted)', fontWeight: 600, borderBottom: '1px solid var(--t-border)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(c.devolucion_items || []).length === 0 ? (
                    <tr><td colSpan={3} style={{ padding: '6px 8px', color: 'var(--t-text-muted)' }}>Sin items registrados</td></tr>
                  ) : (c.devolucion_items || []).map(item => (
                    <tr key={item.codigo}>
                      <td style={{ padding: '4px 8px', color: 'var(--t-text-primary)', fontFamily: 'monospace' }}>{item.codigo}</td>
                      <td style={{ padding: '4px 8px', color: 'var(--t-text-primary)' }}>{item.nombre}</td>
                      <td style={{ padding: '4px 8px', color: 'var(--t-text-muted)' }}>{item.cantidad}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Modal>
      )}

      {devModal && (
        <Modal onClose={() => setDevModal(null)} titulo={`Registrar devolución — ${devModal.documento_contable}`}>
          <FormDevolucion
            prestamo={devModal}
            devoluciones={devoluciones.filter(d => d.prestamo_id === devModal.id)}
            onSaved={() => { setDevModal(null); onRefresh(); }}
          />
        </Modal>
      )}

      {editModal && (
        <Modal onClose={() => setEditModal(null)} titulo={`Editar movimiento — ${editModal.documento_contable}`}>
          <FormEditarMovimiento
            movimiento={editModal}
            clinicas={clinicas}
            productos={productos}
            onSaved={() => { setEditModal(null); onRefresh(); }}
            onCancel={() => setEditModal(null)}
          />
        </Modal>
      )}
    </div>
  );
}

// ─── DETALLE PRÉSTAMO ───────────────────────────────────────────────────────────

function DetallePrestamoModal({ prestamo, devoluciones, cruces = [], prestamos = [], onSaved }) {
  const [expandido, setExpandido] = React.useState(null);
  // Corrección de precios unitarios (solo si quien abre el modal pasa onSaved
  // y el usuario puede editar préstamos).
  const { puede, isAdmin } = useAuth();
  const puedeCorregir = !!onSaved && !!puede?.editarPrestamos;
  // Descripción editable solo por el administrador; se muestra la última edición
  const [desc, setDesc] = React.useState({ texto: prestamo.observaciones || '', en: prestamo.observaciones_editado_en, por: prestamo.observaciones_editado_por });
  const [editDesc, setEditDesc] = React.useState(false);
  const [borradorDesc, setBorradorDesc] = React.useState('');
  const [guardandoDesc, setGuardandoDesc] = React.useState(false);
  React.useEffect(() => {
    setDesc({ texto: prestamo.observaciones || '', en: prestamo.observaciones_editado_en, por: prestamo.observaciones_editado_por });
    setEditDesc(false);
  }, [prestamo.id, prestamo.observaciones, prestamo.observaciones_editado_en, prestamo.observaciones_editado_por]);
  async function guardarDescripcion() {
    setGuardandoDesc(true);
    try {
      const doc = await apiFetch(`/prestamos/${prestamo.id}/descripcion`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observaciones: borradorDesc }),
      });
      setDesc({ texto: doc.observaciones || '', en: doc.observaciones_editado_en, por: doc.observaciones_editado_por });
      setEditDesc(false);
      // Mantener al día la copia en memoria (listas de Cruces/Movimientos) hasta el próximo refresco
      prestamo.observaciones = doc.observaciones;
      prestamo.observaciones_editado_en = doc.observaciones_editado_en;
      prestamo.observaciones_editado_por = doc.observaciones_editado_por;
    } catch (e) {
      let msg = e.message;
      try { msg = JSON.parse(msg).error || msg; } catch (_) { /* texto plano */ }
      alert('No se pudo guardar la descripción: ' + msg);
    }
    setGuardandoDesc(false);
  }
  const fmtEditado = (iso) => {
    try { return new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }); }
    catch (_) { return iso; }
  };
  const [editPrecios, setEditPrecios] = React.useState(false);
  const [precios, setPrecios] = React.useState({});
  const [guardandoP, setGuardandoP] = React.useState(false);
  const [errorP, setErrorP] = React.useState('');
  function iniciarCorreccion() {
    const m = {};
    (prestamo.items || []).forEach((it, i) => { m[i] = String(it.precio_unitario ?? ''); });
    setPrecios(m); setErrorP(''); setEditPrecios(true);
  }
  const precioDe = (item, i) => (editPrecios ? Number(String(precios[i] ?? '').replace(',', '.')) || 0 : Number(item.precio_unitario || 0));
  async function guardarPrecios() {
    setErrorP('');
    const cambios = [];
    for (const [i, item] of (prestamo.items || []).entries()) {
      const txt = String(precios[i] ?? '').trim().replace(',', '.');
      const v = Number(txt);
      if (txt === '' || !Number.isFinite(v) || v < 0) return setErrorP(`Precio inválido para ${item.codigo}`);
      if (v !== Number(item.precio_unitario || 0)) cambios.push({ index: i, codigo: item.codigo, precio_unitario: v });
    }
    if (cambios.length === 0) { setEditPrecios(false); return; }
    setGuardandoP(true);
    try {
      const doc = await apiFetch(`/prestamos/${prestamo.id}/precios`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ precios: cambios }),
      });
      setEditPrecios(false);
      onSaved(doc);
    } catch (e) {
      let msg = e.message;
      try { msg = JSON.parse(msg).error || msg; } catch (_) { /* texto plano */ }
      setErrorP('No se pudo guardar: ' + msg);
    }
    setGuardandoP(false);
  }
  const totalDoc = (prestamo.items || []).reduce((s, it, i) => s + Number(it.cantidad || 0) * precioDe(it, i), 0);
  const thS = { textAlign: 'left', padding: '7px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500 };
  const tdS = { padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 13 };

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 16, fontSize: 13 }}>
        <div><span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>Clínica: </span>{prestamo.clinica_nombre}</div>
        <div><span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>Bodega: </span>{prestamo.bodega_nombre} ({prestamo.bodega_codigo})</div>
        <div><span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>Fecha: </span>{fmtFecha(prestamo.fecha)}</div>
        <div><span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>Tipo: </span><Badge tipo={prestamo.tipo} /></div>
        <div><span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>Estado: </span><Badge tipo={prestamo.estado} /></div>
        {prestamo.soporte_url && <div><a href={`${API_BASE}/prestamos/soporte/${prestamo.soporte_url}`} target='_blank' rel='noreferrer' style={{ color: 'var(--t-accent)', fontSize: 12 }}>Ver PDF soporte</a></div>}
        {(desc.texto || isAdmin) && (
          <div style={{ gridColumn: '1 / -1', marginTop: 4, padding: '8px 10px', background: 'var(--t-bg-card)', borderRadius: 7, fontSize: 12, color: 'var(--t-text-secondary)', lineHeight: 1.5 }}>
            {editDesc ? (
              <>
                <div style={{ color: 'var(--t-text-muted)', fontWeight: 500, marginBottom: 4 }}>Descripción:</div>
                <textarea value={borradorDesc} onChange={e => setBorradorDesc(e.target.value)} rows={5} autoFocus
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', fontSize: 12, lineHeight: 1.5, borderRadius: 7, border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', resize: 'vertical', fontFamily: 'inherit' }} />
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
                  <button type='button' onClick={() => setEditDesc(false)} disabled={guardandoDesc}
                    style={{ padding: '5px 12px', fontSize: 12, borderRadius: 7, cursor: 'pointer', border: '1px solid var(--t-border)', background: 'transparent', color: 'var(--t-text-secondary)' }}>Cancelar</button>
                  <button type='button' onClick={guardarDescripcion} disabled={guardandoDesc}
                    style={{ padding: '5px 12px', fontSize: 12, borderRadius: 7, cursor: 'pointer', border: 'none', background: 'var(--t-accent)', color: '#fff', fontWeight: 600 }}>{guardandoDesc ? 'Guardando…' : 'Guardar'}</button>
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>
                  <span style={{ color: 'var(--t-text-muted)', fontWeight: 500 }}>Descripción: </span>{desc.texto || <em style={{ color: 'var(--t-text-muted)' }}>Sin descripción</em>}
                </div>
                {isAdmin && (
                  <button type='button' onClick={() => { setBorradorDesc(desc.texto); setEditDesc(true); }} title='Editar descripción (solo administrador)'
                    style={{ padding: '3px 9px', fontSize: 11, borderRadius: 6, cursor: 'pointer', border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', flexShrink: 0 }}>✏️ Editar</button>
                )}
              </div>
            )}
            {desc.en && !editDesc && (
              <div style={{ marginTop: 6, fontSize: 11, color: 'var(--t-text-muted)', fontStyle: 'italic' }}>
                Editado el {fmtEditado(desc.en)}{desc.por ? ` por ${desc.por}` : ''}
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Productos prestados</div>
        {puedeCorregir && !editPrecios && (
          <button type='button' onClick={iniciarCorreccion} style={{ padding: '5px 12px', fontSize: 12, borderRadius: 7, cursor: 'pointer', border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
            ✏️ Corregir valores
          </button>
        )}
        {editPrecios && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type='button' onClick={() => { setEditPrecios(false); setErrorP(''); }} disabled={guardandoP}
              style={{ padding: '5px 12px', fontSize: 12, borderRadius: 7, cursor: 'pointer', border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>Cancelar</button>
            <button type='button' onClick={guardarPrecios} disabled={guardandoP}
              style={{ padding: '5px 14px', fontSize: 12, borderRadius: 7, cursor: 'pointer', border: 'none', background: 'var(--t-accent)', color: '#fff', fontWeight: 600 }}>{guardandoP ? 'Guardando…' : 'Guardar valores'}</button>
          </div>
        )}
      </div>
      {editPrecios && (
        <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginBottom: 8 }}>
          Escribe el precio unitario correcto de cada producto. Solo cambia el valor; las cantidades y los cruces no se modifican.
        </div>
      )}
      {errorP && <div style={{ fontSize: 12, color: '#e5484d', marginBottom: 8 }}>{errorP}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 20 }}>
        <thead><tr>{['Código','Categoría','Nombre','Cant.','Precio unit.','Total'].map(h => <th key={h} style={thS}>{h}</th>)}</tr></thead>
        <tbody>
          {(prestamo.items || []).map((item, i) => (
            <tr key={i}>
              <td style={{ ...tdS, fontFamily: 'monospace', fontSize: 12 }}>{item.codigo}</td>
              <td style={tdS}><CatTag categoria={item.categoria} /></td>
              <td style={tdS}>{item.nombre}</td>
              <td style={tdS}>{item.cantidad}</td>
              <td style={tdS}>
                {editPrecios ? (
                  <input type='number' min='0' step='any' value={precios[i] ?? ''} autoFocus={i === 0}
                    onChange={e => setPrecios(prev => ({ ...prev, [i]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') guardarPrecios(); if (e.key === 'Escape') setEditPrecios(false); }}
                    style={{ width: 110, padding: '5px 8px', fontSize: 13, border: '1px solid var(--t-accent)', borderRadius: 6, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
                ) : fmt(item.precio_unitario)}
                {editPrecios && Number(String(precios[i] ?? '').replace(',', '.')) !== Number(item.precio_unitario || 0) && (
                  <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 2 }}>antes {fmt(item.precio_unitario)}</div>
                )}
              </td>
              <td style={{ ...tdS, fontWeight: 500 }}>{fmt(item.cantidad * precioDe(item, i))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5} style={{ ...tdS, textAlign: 'right', color: 'var(--t-text-muted)', fontSize: 12, borderBottom: 'none' }}>Total del documento</td>
            <td style={{ ...tdS, fontWeight: 700, borderBottom: 'none' }}>{fmt(totalDoc)}</td>
          </tr>
        </tfoot>
      </table>

      {devoluciones.length > 0 && (
        <>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>Devoluciones</div>
          {devoluciones.map((d, idx) => (
            <div key={d.id} style={{ border: '1px solid var(--t-border)', borderRadius: 8, marginBottom: 10, overflow: 'hidden' }}>
              <div style={{ background: 'var(--t-bg-card)', padding: '8px 12px', display: 'flex', gap: 12, alignItems: 'center', fontSize: 13 }}>
                <span style={{ fontWeight: 500 }}>Dev. #{idx + 1}</span>
                <span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>{fmtFecha(d.fecha)}</span>
                <span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>{d.documento_contable}</span>
                {d.soporte_url && <a href={`${API_BASE}/prestamos/soporte/${d.soporte_url}`} target='_blank' rel='noreferrer' style={{ color: 'var(--t-accent)', fontSize: 12, marginLeft: 'auto' }}>PDF</a>}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {(d.items || []).map((item, j) => (
                    <tr key={j}>
                      <td style={{ padding: '6px 12px', fontSize: 12, fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{item.codigo}</td>
                      <td style={{ padding: '6px 12px', fontSize: 13 }}>{item.nombre}</td>
                      <td style={{ padding: '6px 12px', fontSize: 13 }}>{item.cantidad} unid.</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </>
      )}

      {cruces.length > 0 && (
        <>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8, marginTop: 20 }}>Cruces</div>
          {cruces.map(c => {
            const esDevolucion = c.devolucion_id === prestamo.id;
            const docContraparte = esDevolucion ? c.prestamo_doc : c.devolucion_doc;
            // Productos realmente cruzados: la asignación exacta
            // (items_cruzados) cuando existe. Si es un cruce viejo sin eso,
            // se aproxima topando cada código del documento de devolución
            // por lo que el PRÉSTAMO de este par puntual realmente necesita
            // de ese producto — igual criterio que en el resto de la app —
            // en vez de mostrar el documento de devolución completo sin
            // filtrar (que antes hacía ver el mismo listado repetido en
            // todos los cruces de esa devolución, sin importar con cuál
            // préstamo se estuviera cruzando en cada caso).
            let productosCruzados;
            if (c.items_cruzados !== null && c.items_cruzados !== undefined) {
              productosCruzados = c.items_cruzados;
            } else {
              const prestamoDoc = esDevolucion ? prestamos.find(p => p.id === c.prestamo_id) : prestamo;
              const cantidadesPrestamo = {};
              (prestamoDoc?.items || []).forEach(i => {
                cantidadesPrestamo[i.codigo] = (cantidadesPrestamo[i.codigo] || 0) + Number(i.cantidad);
              });
              productosCruzados = (c.devolucion_items || [])
                .filter(i => cantidadesPrestamo[i.codigo] !== undefined)
                .map(i => ({ ...i, cantidad: Math.min(Number(i.cantidad), cantidadesPrestamo[i.codigo]) }));
            }
            const abierto = expandido === c.id;
            return (
              <div key={c.id} style={{ border: '1px solid var(--t-border)', borderRadius: 8, marginBottom: 10, overflow: 'hidden' }}>
                <div onClick={() => setExpandido(abierto ? null : c.id)}
                  style={{ background: 'var(--t-bg-card)', padding: '8px 12px', display: 'flex', gap: 12, alignItems: 'center', fontSize: 13, flexWrap: 'wrap', cursor: 'pointer' }}>
                  <span style={{ color: 'var(--t-accent)', fontSize: 11 }}>{abierto ? '▾' : '▸'}</span>
                  <span style={{ fontWeight: 500 }}>🔗 {esDevolucion ? 'Cruce con préstamo' : 'Cruce con devolución'} {docContraparte}</span>
                  <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(c.estado_prestamo).bg, color: badgeEstado(c.estado_prestamo).color }}>
                    préstamo: {badgeEstado(c.estado_prestamo).label}
                  </span>
                  <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(c.estado_devolucion).bg, color: badgeEstado(c.estado_devolucion).color }}>
                    devolución: {badgeEstado(c.estado_devolucion).label}
                  </span>
                  <span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>{c.created_at?.substring(0, 10)}</span>
                </div>
                {abierto && (
                  <div style={{ padding: '10px 12px' }}>
                    {productosCruzados.length > 0 && (
                      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 10 }}>
                        <thead>
                          <tr>
                            <th style={{ ...thS, padding: '4px 8px' }}>Código</th>
                            <th style={{ ...thS, padding: '4px 8px' }}>Producto cruzado</th>
                            <th style={{ ...thS, padding: '4px 8px', textAlign: 'right' }}>Cantidad</th>
                          </tr>
                        </thead>
                        <tbody>
                          {productosCruzados.map((it, i) => (
                            <tr key={i}>
                              <td style={{ padding: '4px 8px', fontSize: 12, fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{it.codigo}</td>
                              <td style={{ padding: '4px 8px', fontSize: 12 }}>
                                {it.nombre}
                                {etiquetaCruceManual(it) && <div style={{ fontSize: 11, color: '#3b82f6' }}>{etiquetaCruceManual(it)}</div>}
                              </td>
                              <td style={{ padding: '4px 8px', fontSize: 12, textAlign: 'right' }}>{it.cantidad}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {c.observaciones && (
                      <div style={{ fontSize: 12, color: 'var(--t-text-secondary)', marginBottom: 8, lineHeight: 1.5 }}>
                        <span style={{ color: 'var(--t-text-muted)', fontWeight: 500 }}>Notas: </span>{c.observaciones}
                      </div>
                    )}
                    <CruceSoportes cruce={c} />
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

// ─── FORM DEVOLUCIÓN ────────────────────────────────────────────────────────────

function FormDevolucion({ prestamo, devoluciones, onSaved }) {
  const [fecha,       setFecha]       = useState(new Date().toISOString().split('T')[0]);
  const [docContable, setDocContable] = useState('');
  const [soporteFile, setSoporteFile] = useState(null);
  const [cantidades,  setCantidades]  = useState({});
  const [saving,      setSaving]      = useState(false);
  const [error,       setError]       = useState('');

  const saldos = (prestamo.items || []).map(item => {
    const devuelto = devoluciones.flatMap(d => d.items || [])
      .filter(i => i.codigo === item.codigo)
      .reduce((s, i) => s + i.cantidad, 0);
    return { ...item, pendiente: item.cantidad - devuelto };
  }).filter(i => i.pendiente > 0);

  async function guardar() {
    setError('');
    if (!fecha)       return setError('La fecha es requerida');
    if (!docContable) return setError('El documento contable es requerido');
    const items = saldos.filter(i => cantidades[i.codigo] > 0).map(i => ({
      codigo: i.codigo, nombre: i.nombre, cantidad: Number(cantidades[i.codigo]),
      precio_unitario: i.precio_unitario, categoria: i.categoria,
    }));
    if (items.length === 0) return setError('Debes ingresar al menos una cantidad a devolver');

    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('prestamo_id',       prestamo.id);
      fd.append('fecha',             fecha);
      fd.append('documento_contable', docContable);
      fd.append('items',             JSON.stringify(items));
      if (soporteFile) fd.append('soporte', soporteFile);

      await apiUpload('/prestamos/devoluciones', fd);
      onSaved();
    } catch (e) {
      setError('Error guardando: ' + e.message);
    }
    setSaving(false);
  }

  return (
    <div>
      <p style={{ fontSize: 13, color: 'var(--t-text-muted)', marginBottom: 16 }}>
        Registra la devolución parcial o total. Cada devolución tiene su propio PDF de soporte.
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
        <div>
          <label style={{ fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500 }}>Fecha de devolución</label>
          <input type='date' value={fecha} onChange={e => setFecha(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: 5, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500 }}>Documento contable de devolución</label>
          <input value={docContable} onChange={e => setDocContable(e.target.value)}
            placeholder='Ej: DEV-2026-001'
            style={{ display: 'block', width: '100%', marginTop: 5, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
        </div>
      </div>

      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10 }}>
        Cantidades a devolver (saldo pendiente)
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 16 }}>
        <thead>
          <tr>{['Código','Nombre','Pendiente','Cantidad a devolver'].map(h => (
            <th key={h} style={{ textAlign: 'left', padding: '7px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{h}</th>
          ))}</tr>
        </thead>
        <tbody>
          {saldos.map(item => (
            <tr key={item.codigo}>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontFamily: 'monospace', fontSize: 12 }}>{item.codigo}</td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 13 }}>{item.nombre}</td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 13 }}>{item.pendiente}</td>
              <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                <input type='number' min={0} max={item.pendiente}
                  value={cantidades[item.codigo] || ''}
                  onChange={e => setCantidades(prev => ({ ...prev, [item.codigo]: e.target.value }))}
                  style={{ width: 80, padding: '5px 8px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ marginBottom: 16 }}>
        <label style={{ fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500, display: 'block', marginBottom: 6 }}>PDF soporte de devolución</label>
        <input type='file' accept='.pdf' onChange={e => setSoporteFile(e.target.files[0])}
          style={{ fontSize: 13, color: 'var(--t-text-primary)' }} />
        {soporteFile && <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginTop: 4 }}>✓ {soporteFile.name}</div>}
      </div>

      {error && <div style={{ color: '#c0392b', fontSize: 13, marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onSaved} style={{ padding: '8px 16px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-primary)' }}>
          Cancelar
        </button>
        <button onClick={guardar} disabled={saving}
          style={{ padding: '8px 16px', border: 'none', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-accent)', color: '#fff', fontWeight: 500 }}>
          {saving ? 'Guardando…' : 'Guardar devolución'}
        </button>
      </div>
    </div>
  );
}

// ─── EDITAR MOVIMIENTO (solo admin) ─────────────────────────────────────────────
// Permite modificar todos los campos de un movimiento ya registrado: tipo,
// clínica, bodega, fecha, documento contable, observaciones, y los productos
// (agregar, quitar, cambiar cantidad/precio). El backend valida que solo un
// usuario con rol admin pueda invocar este PATCH.

const TIPOS_MOVIMIENTO = [
  { value: 'ingreso',            label: 'Ingreso (IPE) — recibimos préstamo' },
  { value: 'egreso',             label: 'Egreso (EPO) — damos préstamo' },
  { value: 'devolucion_ingreso', label: 'Devolución de ingreso (IDP)' },
  { value: 'devolucion_egreso',  label: 'Devolución de egreso (ED)' },
];

function FormEditarMovimiento({ movimiento, clinicas, productos, onSaved, onCancel }) {
  const [tipo,          setTipo]          = useState(movimiento.tipo || 'ingreso');
  const [clinicaId,     setClinicaId]     = useState(movimiento.clinica_id != null ? String(movimiento.clinica_id) : '');
  const [bodega,        setBodega]        = useState(movimiento.bodega_codigo || '');
  const [fecha,         setFecha]         = useState(movimiento.fecha ? String(movimiento.fecha).substring(0, 10) : '');
  const [docContable,   setDocContable]   = useState(movimiento.documento_contable || '');
  const [observaciones, setObs]           = useState(movimiento.observaciones || '');
  const [items,         setItems]         = useState((movimiento.items || []).map(i => ({ ...i })));
  const [busqProd,      setBusqProd]      = useState('');
  const [saving,        setSaving]        = useState(false);
  const [error,         setError]         = useState('');

  const prodsFiltrados = productos.filter(p => {
    const q = busqProd.toLowerCase();
    return !q || p.codigo?.toLowerCase().includes(q) || p.nombre?.toLowerCase().includes(q);
  }).slice(0, 8);

  function agregarProducto(prod) {
    if (items.find(i => i.codigo === prod.codigo)) return;
    const grupo = getCategoriaFromCodigo(prod.codigo);
    setItems(prev => [...prev, {
      codigo: prod.codigo, nombre: prod.nombre,
      cantidad: 1, precio_unitario: prod.precio_unitario,
      categoria:       grupo?.categoria || prod.categoria || '',
      cuenta_contable: grupo?.cuenta || '',
    }]);
    setBusqProd('');
  }

  // Cantidad y precio se guardan como texto mientras se escriben (para poder
  // dejar el campo vacío y usar coma o punto decimal); se convierten a número
  // al calcular el total y al guardar.
  function actualizarItem(codigo, campo, val) {
    setItems(prev => prev.map(i => i.codigo === codigo ? { ...i, [campo]: val } : i));
  }
  const aNumero = v => {
    const t = String(v ?? '').trim().replace(/\s/g, '');
    if (t === '') return NaN;
    // "36.589,69" o "36589,69" → coma decimal; "36589.69" → punto decimal;
    // "1.829.484" (varios puntos, sin coma) → puntos de miles
    const norm = t.includes(',') ? t.replace(/\./g, '').replace(',', '.')
      : ((t.match(/\./g) || []).length > 1 ? t.replace(/\./g, '') : t);
    return Number(norm);
  };

  function quitarItem(codigo) {
    setItems(prev => prev.filter(i => i.codigo !== codigo));
  }

  const total = items.reduce((s, i) => s + (aNumero(i.cantidad) || 0) * (aNumero(i.precio_unitario) || 0), 0);

  async function guardar() {
    setError('');
    if (!fecha)       return setError('La fecha es requerida');
    if (!docContable) return setError('El documento contable es requerido');
    if (items.length === 0) return setError('Debe haber al menos un producto');
    for (const it of items) {
      const c = aNumero(it.cantidad), pu = aNumero(it.precio_unitario);
      if (!Number.isFinite(c) || c <= 0) return setError(`Cantidad inválida en ${it.codigo}`);
      if (!Number.isFinite(pu) || pu < 0) return setError(`Precio unitario inválido en ${it.codigo}`);
    }
    const itemsNum = items.map(it => ({ ...it, cantidad: aNumero(it.cantidad), precio_unitario: aNumero(it.precio_unitario) }));

    setSaving(true);
    try {
      const clinica = clinicas.find(c => String(c.id) === String(clinicaId));
      const bod     = BODEGAS.find(b => b.codigo === bodega);

      await apiFetch(`/prestamos/${movimiento.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo,
          clinica_id:         clinicaId || null,
          clinica_nombre:     clinica?.nombre || movimiento.clinica_nombre || '',
          bodega_codigo:      bodega,
          bodega_nombre:      bod?.nombre || movimiento.bodega_nombre || '',
          fecha,
          documento_contable: docContable,
          observaciones,
          items: itemsNum,
        }),
      });
      onSaved();
    } catch (e) {
      setError('Error guardando: ' + e.message);
    }
    setSaving(false);
  }

  const inputS = { display: 'block', width: '100%', marginTop: 5, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', boxSizing: 'border-box' };
  const labelS = { fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500 };

  return (
    <div style={{ minWidth: 640, maxWidth: 820 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={labelS}>Tipo de movimiento</label>
          <select value={tipo} onChange={e => setTipo(e.target.value)} style={inputS}>
            {TIPOS_MOVIMIENTO.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <label style={labelS}>Clínica</label>
          <select value={clinicaId} onChange={e => setClinicaId(e.target.value)} style={inputS}>
            <option value=''>— seleccionar —</option>
            {clinicas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
        <div>
          <label style={labelS}>Bodega</label>
          <select value={bodega} onChange={e => setBodega(e.target.value)} style={inputS}>
            <option value=''>— seleccionar —</option>
            {BODEGAS.map(b => <option key={b.codigo} value={b.codigo}>{b.nombre} ({b.codigo})</option>)}
          </select>
        </div>
        <div>
          <label style={labelS}>Fecha</label>
          <input type='date' value={fecha} onChange={e => setFecha(e.target.value)} style={inputS} />
        </div>
        <div>
          <label style={labelS}>Documento contable</label>
          <input value={docContable} onChange={e => setDocContable(e.target.value)} style={inputS} />
        </div>
        <div style={{ gridColumn: '2 / -1' }}>
          <label style={labelS}>Observaciones</label>
          <input value={observaciones} onChange={e => setObs(e.target.value)} placeholder='Opcional' style={inputS} />
        </div>
      </div>

      {/* Buscador de productos para agregar nuevos items */}
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>Productos</div>
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <input value={busqProd} onChange={e => setBusqProd(e.target.value)}
          placeholder='Buscar por código (10 dígitos) o nombre para agregar…'
          style={{ ...inputS, marginTop: 0 }} />
        {busqProd && prodsFiltrados.length > 0 && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, zIndex: 50, maxHeight: 220, overflowY: 'auto', boxShadow: '0 4px 20px rgba(0,0,0,.3)' }}>
            {prodsFiltrados.map(p => (
              <div key={p.codigo} onClick={() => agregarProducto(p)}
                style={{ padding: '9px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--t-border)', display: 'flex', gap: 10, alignItems: 'center' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--t-bg-inner)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <span style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--t-text-muted)' }}>{p.codigo}</span>
                <span style={{ flex: 1 }}>{p.nombre}</span>
                <CatTag categoria={getCategoriaFromCodigo(p.codigo)?.categoria || p.categoria} />
                <span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>{fmt(p.precio_unitario)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tabla de items — cantidad, precio y nombre editables directamente */}
      <div style={{ border: '1px solid var(--t-border)', borderRadius: 9, overflow: 'hidden', marginBottom: 10 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ background: 'var(--t-bg-card)' }}>
            <tr>{['Código','Categoría','Nombre','Cant.','Precio unit.','Total',''].map(h => (
              <th key={h} style={{ textAlign: 'left', padding: '8px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{h}</th>
            ))}</tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.codigo}>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontFamily: 'monospace', fontSize: 12 }}>{item.codigo}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}><CatTag categoria={item.categoria} /></td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                  <input value={item.nombre} onChange={e => actualizarItem(item.codigo, 'nombre', e.target.value)}
                    style={{ width: '100%', padding: '4px 7px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
                </td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                  <input type='text' inputMode='decimal' value={item.cantidad ?? ''} onChange={e => actualizarItem(item.codigo, 'cantidad', e.target.value)}
                    style={{ width: 65, padding: '4px 7px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
                </td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                  <input type='text' inputMode='decimal' value={item.precio_unitario ?? ''} onChange={e => actualizarItem(item.codigo, 'precio_unitario', e.target.value)}
                    style={{ width: 90, padding: '4px 7px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
                </td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{fmt((aNumero(item.cantidad) || 0) * (aNumero(item.precio_unitario) || 0))}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                  <button onClick={() => quitarItem(item.codigo)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t-text-muted)', fontSize: 16 }}>✕</button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={7} style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--t-text-muted)', fontSize: 13 }}>Sin productos — busca arriba para agregar</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ textAlign: 'right', fontSize: 13, marginBottom: 16 }}>
        Total: <span style={{ fontWeight: 600, fontSize: 15 }}>{fmt(total)}</span>
      </div>

      {error && <div style={{ color: '#c0392b', fontSize: 13, marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onCancel} style={{ padding: '8px 16px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-primary)' }}>
          Cancelar
        </button>
        <button onClick={guardar} disabled={saving}
          style={{ padding: '8px 18px', border: 'none', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-accent)', color: '#fff', fontWeight: 500 }}>
          {saving ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </div>
    </div>
  );
}

// ─── TAB NUEVO PRÉSTAMO ─────────────────────────────────────────────────────────

function TabNuevo({ clinicas, productos, onSaved, onRefreshClinicas }) {
  const [tipo,        setTipo]        = useState('ingreso');
  const [clinicaId,   setClinicaId]   = useState('');
  const [bodega,      setBodega]      = useState('');
  const [fecha,       setFecha]       = useState(new Date().toISOString().split('T')[0]);
  const [docContable, setDocContable] = useState('');
  const [observaciones, setObs]       = useState('');
  const [items,       setItems]       = useState([]);
  const [soporteFile, setSoporteFile] = useState(null);
  const [busqProd,    setBusqProd]    = useState('');
  const [excelData,   setExcelData]   = useState(null);
  const [saving,      setSaving]      = useState(false);
  const [error,       setError]       = useState('');
  const [importando,  setImportando]  = useState(false);
  const [importResult,setImportResult]= useState(null);
  const [reparando,   setReparando]   = useState(false);
  const [repararResult, setRepararResult] = useState(null);
  const [auditando,   setAuditando]   = useState(false);
  const [auditResult, setAuditResult] = useState(null);

  // Nueva clínica rápida
  const [nuevaClinica, setNuevaClinica] = useState('');
  const [guardandoCl,  setGuardandoCl]  = useState(false);

  async function crearClinica() {
    if (!nuevaClinica.trim()) return;
    setGuardandoCl(true);
    try {
      await apiFetch('/prestamos/clinicas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nuevaClinica.trim() }),
      });
      setNuevaClinica('');
      onRefreshClinicas();
    } catch (e) { alert('Error creando clínica: ' + e.message); }
    setGuardandoCl(false);
  }

  // Convierte una celda de fecha de Excel a 'YYYY-MM-DD'. Las fechas pueden venir
  // como texto ('2020-12-09') o como número serial de Excel (días desde 1899-12-30,
  // ej. 46142) cuando la celda tiene formato de fecha nativo — sin esta conversión
  // el serial se guardaba tal cual y Postgres rechazaba el insert.
  function parseFechaExcel(val) {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number') {
      const ms = Math.round((val - 25569) * 86400 * 1000);
      const d = new Date(ms);
      if (isNaN(d.getTime())) return '';
      return d.toISOString().substring(0, 10);
    }
    const s = String(val).trim();
    // Algunas celdas numéricas llegan como texto ("46142")
    if (/^\d{4,6}$/.test(s)) return parseFechaExcel(Number(s));
    return s.substring(0, 10);
  }

  function cargarExcel(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const wb   = XLSX.read(ev.target.result, { type: 'array' });
      const ws   = wb.Sheets[wb.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
      setExcelData(data);
    };
    reader.readAsArrayBuffer(file);
  }

  function procesarExcelMasivo(data) {
    const documentos = {};
    const codigosNuevos = new Set();
    for (const r of data.slice(1)) {
      const prefijo = String(r[0] || '').trim().toUpperCase();
      const numero  = String(r[2] || '').trim();
      if (!prefijo || !numero) continue;
      const docKey = `${prefijo}${numero}`;
      const tipoMap = { IPE: 'ingreso', EPO: 'egreso', IDP: 'devolucion_ingreso', ED: 'devolucion_egreso' };
      const tipo = tipoMap[prefijo];
      if (!tipo) continue;
      if (!documentos[docKey]) {
        const fechaVal = parseFechaExcel(r[1]);
        const bodegaExcel = String(r[12] || '').trim().toUpperCase();
        const bodegaMatch = BODEGAS.find(b => bodegaExcel.includes(b.nombre.toUpperCase()) || bodegaExcel.includes(b.codigo));
        documentos[docKey] = {
          documento_contable: docKey, tipo, fecha: fechaVal,
          observaciones: String(r[3] || '').trim(),
          clinica_nombre: String(r[4] || '').trim(),
          bodega_codigo: bodegaMatch?.codigo || '',
          bodega_nombre: bodegaMatch?.nombre || String(r[12] || '').trim(),
          items: [],
        };
      }
      const codigoRaw = String(r[5] || '').trim();
      if (!codigoRaw) continue;
      const codigo    = codigoRaw.padStart(10, '0');
      const cantidad  = Number(r[6]) || 0;
      const totalCosto = Math.abs(Number(String(r[7]).replace(/[^0-9.-]/g, '')) || 0);
      const precioUnit = cantidad > 0 ? totalCosto / cantidad : 0;
      const nombre    = String(r[11] || '').trim();
      const lote      = String(r[19] || '').trim();
      const fechaVenc = parseFechaExcel(r[20]);
      const prodMaestro = productos.find(p => p.codigo === codigo);
      if (!prodMaestro) codigosNuevos.add(codigo);
      // Actualizar precio en maestro si difiere (igual que en buscarEnExcel)
      if (prodMaestro && precioUnit > 0 &&
          Math.abs(prodMaestro.precio_unitario - precioUnit) > 1) {
        apiFetch(`/prestamos/productos/${prodMaestro.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ precio_unitario: precioUnit }),
        }).catch(() => {});
      }
      // Un mismo código puede repetirse en varias filas cuando llega en distintos
      // lotes — sumamos la cantidad en vez de descartar las filas siguientes,
      // que antes se perdían silenciosamente.
      //
      // Cada lote puede tener un costo unitario DISTINTO, así que además de sumar
      // la cantidad hay que acumular el costo total y recalcular el precio
      // unitario como promedio ponderado. Quedarse con el precio de la primera
      // fila (como se hacía antes) inflaba o desinflaba el valor del documento
      // completo — p. ej. IPE293: 600 u. valoradas a 35.390,29 (precio del lote
      // de 500) daban 21.234.174 en vez de los 20.014.908 reales.
      const itemExistente = documentos[docKey].items.find(i => i.codigo === codigo);
      if (itemExistente) {
        itemExistente.cantidad    += cantidad;
        itemExistente._totalCosto  = Number(itemExistente._totalCosto || 0) + totalCosto;
        if (itemExistente.cantidad > 0 && itemExistente._totalCosto > 0) {
          itemExistente.precio_unitario = itemExistente._totalCosto / itemExistente.cantidad;
        }
      } else {
        // OJO: si el documento trae costo real en 0 (p. ej. un EGRESO por
        // préstamo que SIIS registra sin valorizar), NO se debe rellenar con
        // el precio histórico del catálogo maestro — eso inventa un valor que
        // el documento nunca tuvo. Cero en el origen se importa como cero.
        documentos[docKey].items.push({
          codigo, nombre: nombre || prodMaestro?.nombre || '',
          cantidad,
          _totalCosto: totalCosto,
          precio_unitario: precioUnit,
          categoria: prodMaestro?.categoria || '', cuenta_contable: prodMaestro?.cuenta_contable || '',
          lote, fecha_vencimiento: fechaVenc,
        });
      }
    }
    // _totalCosto es solo un acumulador de trabajo — no debe viajar al backend
    // ni guardarse dentro de prestamos.items.
    const docsFinal = Object.values(documentos);
    docsFinal.forEach(d => d.items.forEach(i => { delete i._totalCosto; }));
    return { documentos: docsFinal, codigosNuevos: [...codigosNuevos] };
  }

  async function importarMasivo() {
    if (!excelData) return;
    setImportando(true); setError('');
    try {
      const { documentos, codigosNuevos } = procesarExcelMasivo(excelData);
      if (documentos.length === 0) { setError('No se encontraron documentos válidos'); setImportando(false); return; }
      console.log('Documentos a importar:', documentos.length);
      if (documentos[0]) console.log('Primer doc:', JSON.stringify(documentos[0]).substring(0, 300));
      const result = await apiFetch('/prestamos/importar-masivo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentos }),
      });
      setImportResult({ creados: result.creados, omitidos: result.omitidos, omitidos_docs: result.omitidos_docs || [], errores: result.errores || 0, errores_docs: result.errores_docs || [], codigosNuevos });
      onSaved();
    } catch (e) { setError('Error importando: ' + e.message); }
    setImportando(false);
  }

  async function repararMasivo() {
    if (!excelData) return;
    setReparando(true); setError('');
    try {
      const { documentos } = procesarExcelMasivo(excelData);
      if (documentos.length === 0) { setError('No se encontraron documentos válidos'); setReparando(false); return; }
      const result = await apiFetch('/prestamos/reparar-items', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentos }),
      });
      setRepararResult(result);
      onSaved();
    } catch (e) { setError('Error reparando: ' + e.message); }
    setReparando(false);
  }

  // Dry run de la reparación: compara este Excel contra lo que hay guardado y
  // reporta las diferencias de cantidad y valor SIN modificar nada. Sirve para
  // dimensionar el daño del bug de precio unitario mal promediado antes de
  // decidir reparar.
  async function auditarMasivo() {
    if (!excelData) return;
    setAuditando(true); setError(''); setAuditResult(null);
    try {
      const { documentos } = procesarExcelMasivo(excelData);
      if (documentos.length === 0) { setError('No se encontraron documentos válidos'); setAuditando(false); return; }
      const result = await apiFetch('/prestamos/auditar-items', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentos }),
      });
      setAuditResult(result);
    } catch (e) { setError('Error auditando: ' + e.message); }
    setAuditando(false);
  }

  function exportarAuditoria() {
    if (!auditResult || !auditResult.diferencias?.length) return;
    const filas = [];
    auditResult.diferencias.forEach(d => {
      const base = {
        Documento: d.documento_contable,
        Fecha: String(d.fecha || '').substring(0, 10),
        'Clínica': d.clinica || '',
        Problema: d.tipo_problema,
        'Cant. documento (actual)': d.cantidad_actual,
        'Cant. documento (Excel)': d.cantidad_excel,
        'Valor documento (actual)': Math.round(d.valor_actual),
        'Valor documento (Excel)': Math.round(d.valor_excel),
        'Diferencia valor': Math.round(d.diferencia_valor),
      };
      if (!d.items || d.items.length === 0) { filas.push(base); return; }
      d.items.forEach(i => filas.push({
        ...base,
        'Código': i.codigo,
        Producto: i.nombre,
        'Cant. item (actual)': i.cantidad_actual,
        'Cant. item (Excel)': i.cantidad_excel,
        'Precio unit. (actual)': Math.round(Number(i.precio_actual || 0) * 100) / 100,
        'Precio unit. (Excel)': Math.round(Number(i.precio_excel || 0) * 100) / 100,
        'Valor item (actual)': Math.round(i.valor_actual),
        'Valor item (Excel)': Math.round(i.valor_excel),
      }));
    });
    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Auditoria');
    XLSX.writeFile(wb, `auditoria_prestamos_${new Date().toISOString().substring(0, 10)}.xlsx`);
  }

  async function buscarEnExcel() {
    if (!excelData || !docContable) return;
    const docBuscar = docContable.trim().toUpperCase();

    // Columnas (0-indexed): A=0 Prefijo, B=1 Fecha, C=2 Número, D=3 Descripción,
    // E=4 Tercero, F=5 Código, G=6 Cantidad, H=7 Total costo,
    // L=11 Producto, M=12 Bodega, T=19 Lote, U=20 Fecha venc,
    // AA=26 NIT préstamo, AD=29 NIT devolución
    const filas = excelData.slice(1).filter(r => {
      const prefijo = String(r[0] || '').trim().toUpperCase();
      const numero  = String(r[2] || '').trim();
      return `${prefijo}${numero}` === docBuscar;
    });

    console.log('Filas encontradas:', filas.length, 'Doc buscado:', docBuscar);
    if (filas.length > 0) console.log('Primera fila:', filas[0]);
    if (filas.length === 0) { setError('Documento no encontrado (ej: EPO958, IPE958, ED550, IDP467)'); return; }
    setError('');

    const prefijo = String(filas[0][0] || '').trim().toUpperCase();
    if (prefijo === 'IPE') setTipo('ingreso');
    if (prefijo === 'EPO') setTipo('egreso');

    // Auto-llenar fecha y observaciones
    const primeraFila = filas[0];
    const fechaRaw = String(primeraFila[1] || '').substring(0, 10);
    if (fechaRaw) setFecha(fechaRaw);
    setObs(String(primeraFila[3] || '').trim());

    // Auto-llenar clínica
    const terceroNombre = String(primeraFila[4] || '').trim();
    const terceroNit    = String(primeraFila[26] || primeraFila[29] || '').trim();
    const clinicaExist  = clinicas.find(c => c.nombre.toUpperCase() === terceroNombre.toUpperCase());
    if (clinicaExist) {
      setClinicaId(String(clinicaExist.id));
    } else if (terceroNombre) {
      try {
        const nueva = await apiFetch('/prestamos/clinicas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nombre: terceroNombre }),
        });
        onRefreshClinicas();
        setClinicaId(String(nueva.id));
      } catch(e) { /* silenciar */ }
    }

    // Auto-llenar bodega
    const bodegaExcel = String(primeraFila[12] || '').trim().toUpperCase();
    const bodegaMatch = BODEGAS.find(b =>
      bodegaExcel.includes(b.nombre.toUpperCase()) || bodegaExcel.includes(b.codigo)
    );
    if (bodegaMatch) setBodega(bodegaMatch.codigo);

    // Procesar productos
    const codigosNuevos = [];
    const nuevosItemsPorCodigo = {};

    console.log('Procesando', filas.length, 'filas para productos');
    for (const r of filas) {
      const codigoRaw = String(r[5] || '').trim();
      if (!codigoRaw) continue;
      const codigo = codigoRaw.padStart(10, '0');

      const cantidad   = Number(r[6]) || 0;
      const totalCosto = Math.abs(Number(String(r[7]).replace(/[^0-9.-]/g, '')) || 0);
      const precioUnit = cantidad > 0 ? totalCosto / cantidad : 0;
      const nombre     = String(r[11] || '').trim();
      const lote       = String(r[19] || '').trim();
      const fechaVenc  = r[20] ? String(r[20]).substring(0, 10) : '';

      const prodMaestro = productos.find(p => p.codigo === codigo);
      if (!prodMaestro && !nuevosItemsPorCodigo[codigo]) codigosNuevos.push(codigo);

      // Actualizar precio en maestro si difiere
      if (prodMaestro && precioUnit > 0 &&
          Math.abs(prodMaestro.precio_unitario - precioUnit) > 1) {
        apiFetch(`/prestamos/productos/${prodMaestro.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ precio_unitario: precioUnit }),
        }).catch(() => {});
      }

      // Un mismo código puede repetirse en varias filas (distintos lotes) —
      // sumamos la cantidad y promediamos el precio unitario de forma ponderada
      // por el costo total de cada fila (ver nota extendida en procesarExcelMasivo).
      if (nuevosItemsPorCodigo[codigo]) {
        const it = nuevosItemsPorCodigo[codigo];
        it.cantidad    += cantidad;
        it._totalCosto  = Number(it._totalCosto || 0) + totalCosto;
        if (it.cantidad > 0 && it._totalCosto > 0) {
          it.precio_unitario = it._totalCosto / it.cantidad;
        }
      } else {
        // Mismo criterio que en procesarExcelMasivo: costo real 0 se importa
        // como 0, sin rellenar con el precio histórico del catálogo maestro.
        nuevosItemsPorCodigo[codigo] = {
          codigo,
          nombre:            nombre || prodMaestro?.nombre || '',
          cantidad,
          _totalCosto:       totalCosto,
          precio_unitario:   precioUnit,
          categoria:         prodMaestro?.categoria || '',
          cuenta_contable:   prodMaestro?.cuenta_contable || '',
          lote,
          fecha_vencimiento: fechaVenc,
        };
      }
    }
    Object.values(nuevosItemsPorCodigo).forEach(i => { delete i._totalCosto; });
    const nuevosItems = Object.values(nuevosItemsPorCodigo);

    if (codigosNuevos.length > 0) {
      setError(`⚠️ Códigos no registrados en maestro (asignar categoría/cuenta): ${codigosNuevos.join(', ')}`);
    }

    setItems(prev => {
      const existentes = new Set(prev.map(i => i.codigo));
      return [...prev, ...nuevosItems.filter(i => !existentes.has(i.codigo))];
    });
  }

  const prodsFiltrados = productos.filter(p => {
    const q = busqProd.toLowerCase();
    return !q || p.codigo?.toLowerCase().includes(q) || p.nombre?.toLowerCase().includes(q);
  }).slice(0, 8);

  function agregarProducto(prod) {
    if (items.find(i => i.codigo === prod.codigo)) return;
    const grupo = getCategoriaFromCodigo(prod.codigo);
    setItems(prev => [...prev, {
      codigo: prod.codigo, nombre: prod.nombre,
      cantidad: 1, precio_unitario: prod.precio_unitario,
      categoria:       grupo?.categoria || prod.categoria || '',
      cuenta_contable: grupo?.cuenta || '',
    }]);
    setBusqProd('');
  }

  function actualizarCantidad(codigo, val) {
    setItems(prev => prev.map(i => i.codigo === codigo ? { ...i, cantidad: Number(val) } : i));
  }

  function quitarItem(codigo) {
    setItems(prev => prev.filter(i => i.codigo !== codigo));
  }

  const total = items.reduce((s, i) => s + i.cantidad * i.precio_unitario, 0);

  async function guardar() {
    setError('');
    if (!clinicaId)    return setError('Selecciona una clínica');
    if (!bodega)       return setError('Selecciona una bodega');
    if (!fecha)        return setError('Ingresa la fecha');
    if (!docContable)  return setError('Ingresa el documento contable');
    if (items.length === 0) return setError('Agrega al menos un producto');

    setSaving(true);
    try {
      const clinica = clinicas.find(c => c.id === clinicaId || String(c.id) === String(clinicaId));
      const bod     = BODEGAS.find(b => b.codigo === bodega);

      const fd = new FormData();
      fd.append('tipo',               tipo);
      fd.append('clinica_id',         clinicaId);
      fd.append('clinica_nombre',     clinica?.nombre || '');
      fd.append('bodega_codigo',      bodega);
      fd.append('bodega_nombre',      bod?.nombre || '');
      fd.append('fecha',              fecha);
      fd.append('documento_contable', docContable);
      fd.append('observaciones',      observaciones);
      fd.append('items',              JSON.stringify(items));
      if (soporteFile) fd.append('soporte', soporteFile);

      await apiUpload('/prestamos', fd);
      onSaved();
    } catch (e) {
      setError('Error guardando: ' + e.message);
    }
    setSaving(false);
  }

  const inputS = { display: 'block', width: '100%', marginTop: 5, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', boxSizing: 'border-box' };
  const labelS = { fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500 };

  return (
    <div style={{ maxWidth: 820 }}>
      {/* Tipo */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 20 }}>
        {['ingreso','egreso'].map(t => (
          <div key={t} onClick={() => setTipo(t)} style={{
            border: `${tipo === t ? '2px' : '1px'} solid ${tipo === t ? 'var(--t-accent)' : 'var(--t-border)'}`,
            borderRadius: 9, padding: '12px 16px', cursor: 'pointer',
            background: tipo === t ? 'var(--t-bg-card)' : 'transparent',
          }}>
            <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 3 }}>
              <Badge tipo={t} /> {t === 'ingreso' ? 'Recibimos préstamo' : 'Damos préstamo'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>
              {t === 'ingreso' ? 'Una clínica nos presta a nosotros' : 'Nosotros prestamos a una clínica'}
            </div>
          </div>
        ))}
      </div>

      {/* Autocomplete por Excel */}
      <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 9, padding: '12px 16px', marginBottom: 16 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
          Cargar productos desde Excel maestro
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={labelS}>Subir Excel de préstamos</label>
            <input type='file' accept='.xlsx,.csv,.xlsm' onChange={cargarExcel}
              style={{ display: 'block', marginTop: 5, fontSize: 12, color: 'var(--t-text-primary)' }} />
          </div>
          <div style={{ flex: 1, minWidth: 180 }}>
            <label style={labelS}>Documento contable a buscar</label>
            <input value={docContable} onChange={e => setDocContable(e.target.value)}
              placeholder='Ej: 0010101026000123' style={{ ...inputS }} />
          </div>
          <button onClick={buscarEnExcel} style={{ padding: '7px 14px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', whiteSpace: 'nowrap' }}>
            🔍 Buscar y cargar
          </button>
        </div>
        {excelData && (
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>✓ Excel cargado — {excelData.length - 1} filas</span>
            <button onClick={importarMasivo} disabled={importando} style={{
              padding: '5px 14px', fontSize: 12, cursor: 'pointer', borderRadius: 6,
              background: 'var(--t-accent)', color: '#fff', border: 'none', fontWeight: 600,
            }}>
              {importando ? 'Importando…' : '⚡ Importar todo'}
            </button>
            <button onClick={repararMasivo} disabled={reparando} title="Para documentos que ya existen: si este Excel trae más cantidad de la que quedó guardada (p. ej. filas repetidas que antes se perdían), corrige el total. Nunca reduce cantidades."
              style={{
                padding: '5px 14px', fontSize: 12, cursor: 'pointer', borderRadius: 6,
                background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', border: '1px solid var(--t-border)', fontWeight: 600,
              }}>
              {reparando ? 'Reparando…' : '🩹 Reparar documentos existentes'}
            </button>
            <button onClick={auditarMasivo} disabled={auditando} title="Solo lectura: compara este Excel contra lo guardado y reporta diferencias de cantidad y valor por documento y por producto. No modifica nada."
              style={{
                padding: '5px 14px', fontSize: 12, cursor: 'pointer', borderRadius: 6,
                background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', border: '1px solid var(--t-border)', fontWeight: 600,
              }}>
              {auditando ? 'Auditando…' : '🔍 Auditar (sin modificar)'}
            </button>
          </div>
        )}
        {auditResult && (() => {
          const protegidos = auditResult.diferencias.filter(d => d.accion === 'protegido_reduccion');
          const seCorrigen = auditResult.diferencias.filter(d => d.accion !== 'protegido_reduccion');
          const renderTabla = (lista) => (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
              <thead>
                <tr style={{ color: 'var(--t-text-muted)', textAlign: 'left' }}>
                  <th style={{ padding: '4px 8px', fontWeight: 500 }}>Documento</th>
                  <th style={{ padding: '4px 8px', fontWeight: 500 }}>Problema</th>
                  <th style={{ padding: '4px 8px', fontWeight: 500, textAlign: 'right' }}>Guardado</th>
                  <th style={{ padding: '4px 8px', fontWeight: 500, textAlign: 'right' }}>Excel</th>
                  <th style={{ padding: '4px 8px', fontWeight: 500, textAlign: 'right' }}>Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, 60).map(d => (
                  <tr key={d.id} style={{ borderTop: '1px solid var(--t-border)' }}>
                    <td style={{ padding: '4px 8px', fontWeight: 600 }}>{d.documento_contable}</td>
                    <td style={{ padding: '4px 8px', color: 'var(--t-text-muted)' }}>{d.tipo_problema}</td>
                    <td style={{ padding: '4px 8px', textAlign: 'right' }}>{fmt(d.valor_actual)}</td>
                    <td style={{ padding: '4px 8px', textAlign: 'right' }}>{fmt(d.valor_excel)}</td>
                    <td style={{ padding: '4px 8px', textAlign: 'right', color: d.diferencia_valor < 0 ? '#ef4444' : '#22c55e' }}>
                      {fmt(d.diferencia_valor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
          return (
            <div style={{ marginTop: 8, fontSize: 12, padding: '10px 12px', borderRadius: 6, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    🔍 {auditResult.con_diferencias} documento(s) con diferencias
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 2 }}>
                    {auditResult.sin_cambios} sin cambios · {auditResult.no_encontrados} no existen todavía · impacto neto de lo que SÍ se corregiría{' '}
                    <b style={{ color: auditResult.impacto_total_valor < 0 ? '#ef4444' : '#22c55e' }}>
                      {fmt(auditResult.impacto_total_valor)}
                    </b>
                  </div>
                </div>
                {auditResult.con_diferencias > 0 && (
                  <button onClick={exportarAuditoria}
                    style={{ padding: '5px 12px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
                    ↓ Exportar a Excel
                  </button>
                )}
              </div>
              {auditResult.con_diferencias === 0 ? (
                <span style={{ color: 'var(--t-text-muted)' }}>Todos los documentos de este Excel coinciden con lo guardado.</span>
              ) : (
                <>
                  {seCorrigen.length > 0 && (
                    <div style={{ marginBottom: protegidos.length > 0 ? 14 : 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4, color: '#22c55e' }}>
                        ✓ {seCorrigen.length} se corregirán al pulsar "Reparar documentos existentes"
                      </div>
                      {renderTabla(seCorrigen)}
                      {seCorrigen.length > 60 && (
                        <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 6 }}>
                          Mostrando 60 de {seCorrigen.length} — exporta a Excel para ver el resto.
                        </div>
                      )}
                    </div>
                  )}
                  {protegidos.length > 0 && (
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4, color: '#f59e0b' }}>
                        🛡️ {protegidos.length} protegidos — NO se van a tocar
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                        Este Excel trae menos cantidad de la que ya está guardada para estos documentos —
                        seguramente porque el archivo no incluye todas sus filas (un producto quedó fuera
                        de este export puntual). Por seguridad, reparar-items nunca reduce cantidades: estos
                        documentos van a quedar exactamente como están, sin ningún cambio.
                      </div>
                      {renderTabla(protegidos)}
                      {protegidos.length > 60 && (
                        <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 6 }}>
                          Mostrando 60 de {protegidos.length} — exporta a Excel para ver el resto.
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}
        {importResult && (
          <div style={{ marginTop: 8, fontSize: 12, padding: '8px 12px', borderRadius: 6, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)' }}>
            ✅ <b>{importResult.creados}</b> documentos creados
            {importResult.omitidos > 0 && <span style={{ color: 'var(--t-text-muted)' }}> · {importResult.omitidos} ya existían ({importResult.omitidos_docs.join(', ')})</span>}
            {importResult.codigosNuevos?.length > 0 && <div style={{ color: '#f59e0b', marginTop: 4 }}>⚠️ Códigos sin categoría: {importResult.codigosNuevos.join(', ')}</div>}
            {importResult.errores > 0 && (
              <div style={{ color: '#ef4444', marginTop: 4 }}>
                ⚠️ {importResult.errores} documento(s) con datos inválidos, omitidos:
                <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {importResult.errores_docs.map(err => (
                    <li key={err.documento_contable}>{err.documento_contable}: {err.motivo}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {repararResult && (
          <div style={{ marginTop: 8, fontSize: 12, padding: '8px 12px', borderRadius: 6, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)' }}>
            {repararResult.corregidos > 0 ? (
              <>
                🩹 <b>{repararResult.corregidos}</b> documento(s) corregido(s):
                <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {repararResult.corregidos_detalle.map(c => (
                    <li key={c.documento_contable}>
                      {c.documento_contable}: {c.cantidad_antes} → <b>{c.cantidad_despues}</b> unidades
                      {' '}({fmt(c.valor_antes)} → <b>{fmt(c.valor_despues)}</b>) · estado: {c.estado_despues}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <span style={{ color: 'var(--t-text-muted)' }}>Sin correcciones — los documentos de este Excel ya coinciden con lo guardado.</span>
            )}
            {repararResult.sin_cambios > 0 && (
              <div style={{ color: 'var(--t-text-muted)', marginTop: 4 }}>{repararResult.sin_cambios} documento(s) ya estaban correctos.</div>
            )}
            {repararResult.omitidos_por_reduccion > 0 && (
              <div style={{ color: '#f59e0b', marginTop: 4 }}>
                ⚠️ {repararResult.omitidos_por_reduccion} documento(s) omitidos porque este Excel trae MENOS cantidad de la que ya está guardada (no se tocaron, por seguridad):
                <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {repararResult.omitidos_por_reduccion_detalle.map(o => (
                    <li key={o.documento_contable}>{o.documento_contable}: guardado {o.cantidad_actual} vs. archivo {o.cantidad_en_archivo}</li>
                  ))}
                </ul>
              </div>
            )}
            {repararResult.no_encontrados > 0 && (
              <div style={{ color: 'var(--t-text-muted)', marginTop: 4 }}>{repararResult.no_encontrados} documento(s) del Excel no existen todavía en el sistema (usa "Importar todo" para esos).</div>
            )}
          </div>
        )}
      </div>

      {/* Datos generales */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
        <div>
          <label style={labelS}>Clínica</label>
          <select value={clinicaId} onChange={e => setClinicaId(e.target.value)} style={inputS}>
            <option value=''>— seleccionar —</option>
            {clinicas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          {/* Crear clínica rápida */}
          <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
            <input value={nuevaClinica} onChange={e => setNuevaClinica(e.target.value)}
              placeholder='Nueva clínica…'
              style={{ flex: 1, padding: '5px 8px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
            <button onClick={crearClinica} disabled={guardandoCl || !nuevaClinica.trim()}
              style={{ padding: '5px 9px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
              {guardandoCl ? '…' : '+ Agregar'}
            </button>
          </div>
        </div>
        <div>
          <label style={labelS}>Bodega</label>
          <select value={bodega} onChange={e => setBodega(e.target.value)} style={inputS}>
            <option value=''>— seleccionar —</option>
            {BODEGAS.map(b => <option key={b.codigo} value={b.codigo}>{b.nombre} ({b.codigo})</option>)}
          </select>
        </div>
        <div>
          <label style={labelS}>Fecha</label>
          <input type='date' value={fecha} onChange={e => setFecha(e.target.value)} style={inputS} />
        </div>
        <div>
          <label style={labelS}>Documento contable</label>
          <input value={docContable} onChange={e => setDocContable(e.target.value)} placeholder='0010101026000123' style={inputS} />
        </div>
        <div style={{ gridColumn: '2 / -1' }}>
          <label style={labelS}>Observaciones</label>
          <input value={observaciones} onChange={e => setObs(e.target.value)} placeholder='Opcional' style={inputS} />
        </div>
      </div>

      {/* Buscador de productos */}
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>Productos</div>
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <input value={busqProd} onChange={e => setBusqProd(e.target.value)}
          placeholder='Buscar por código (10 dígitos) o nombre…'
          style={{ ...inputS, paddingRight: 10 }} />
        {busqProd && prodsFiltrados.length > 0 && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, zIndex: 50, maxHeight: 220, overflowY: 'auto', boxShadow: '0 4px 20px rgba(0,0,0,.3)' }}>
            {prodsFiltrados.map(p => (
              <div key={p.codigo} onClick={() => agregarProducto(p)}
                style={{ padding: '9px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--t-border)', display: 'flex', gap: 10, alignItems: 'center' }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--t-bg-inner)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <span style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--t-text-muted)' }}>{p.codigo}</span>
                <span style={{ flex: 1 }}>{p.nombre}</span>
                <CatTag categoria={getCategoriaFromCodigo(p.codigo)?.categoria || p.categoria} />
                <span style={{ color: 'var(--t-text-muted)', fontSize: 12 }}>{fmt(p.precio_unitario)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tabla de items */}
      <div style={{ border: '1px solid var(--t-border)', borderRadius: 9, overflow: 'hidden', marginBottom: 10 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead style={{ background: 'var(--t-bg-card)' }}>
            <tr>{['Código','Grupo','Categoría','Nombre','Cant.','Precio unit.','Total',''].map(h => (
              <th key={h} style={{ textAlign: 'left', padding: '8px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{h}</th>
            ))}</tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.codigo}>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontFamily: 'monospace', fontSize: 12 }}>{item.codigo}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 11, color: 'var(--t-text-muted)' }}>{String(item.codigo).substring(0, 6)}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}><CatTag categoria={item.categoria} /></td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>{item.nombre}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                  <input type='number' min={1} value={item.cantidad} onChange={e => actualizarCantidad(item.codigo, e.target.value)}
                    style={{ width: 65, padding: '4px 7px', border: '1px solid var(--t-border)', borderRadius: 6, fontSize: 12, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
                </td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>{fmt(item.precio_unitario)}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{fmt(item.cantidad * item.precio_unitario)}</td>
                <td style={{ padding: '8px 10px', borderBottom: '1px solid var(--t-border)' }}>
                  <button onClick={() => quitarItem(item.codigo)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t-text-muted)', fontSize: 16 }}>✕</button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={8} style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--t-text-muted)', fontSize: 13 }}>Sin productos — busca arriba o carga desde Excel</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div style={{ textAlign: 'right', fontSize: 13, marginBottom: 16 }}>
        Total: <span style={{ fontWeight: 600, fontSize: 15 }}>{fmt(total)}</span>
      </div>

      {/* PDF soporte */}
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>Soporte (oficio PDF)</div>
      <div style={{ border: '1px dashed var(--t-border)', borderRadius: 9, padding: 16, textAlign: 'center', marginBottom: 20, cursor: 'pointer' }}
        onClick={() => document.getElementById('pdf-input').click()}>
        <div style={{ fontSize: 20, marginBottom: 5 }}>📄</div>
        <div style={{ fontSize: 13, color: 'var(--t-text-muted)' }}>
          {soporteFile ? `✓ ${soporteFile.name}` : 'Arrastra el PDF del oficio aquí o haz clic'}
        </div>
        <input id='pdf-input' type='file' accept='.pdf' style={{ display: 'none' }} onChange={e => setSoporteFile(e.target.files[0])} />
      </div>

      {error && <div style={{ color: '#c0392b', fontSize: 13, marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onSaved} style={{ padding: '8px 16px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-primary)' }}>
          Cancelar
        </button>
        <button onClick={guardar} disabled={saving}
          style={{ padding: '8px 18px', border: 'none', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-accent)', color: '#fff', fontWeight: 500 }}>
          {saving ? 'Guardando…' : 'Guardar préstamo'}
        </button>
      </div>
    </div>
  );
}


// ─── TAB CRUCES ──────────────────────────────────────────────────────────────

// Badge de color/label reutilizable para el estado real (abierto/parcial/cerrado)
// de un documento — reemplaza al viejo tipo_cruce manual, que no reflejaba el
// estado real de cada documento en un multicruce.
function badgeEstado(estado) {
  const mapa = {
    cerrado: { bg: '#22c55e22', color: '#22c55e', label: 'cerrado' },
    parcial: { bg: '#f59e0b22', color: '#f59e0b', label: 'parcial' },
    abierto: { bg: '#94a3b822', color: '#64748b', label: 'abierto' },
  };
  return mapa[estado] || { bg: '#94a3b822', color: '#64748b', label: estado || '—' };
}

// Dropdown de selección múltiple para el filtro de Estado (abierto/parcial/cerrado),
// usado a lado y lado en Préstamos y Devoluciones dentro de la pestaña Cruces.
function FiltroEstadoMultiple({ value, onChange, style }) {
  const [abierto, setAbierto] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    function onClickFuera(e) { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); }
    document.addEventListener('mousedown', onClickFuera);
    return () => document.removeEventListener('mousedown', onClickFuera);
  }, []);
  const OPCIONES = [
    { v: 'abierto', n: 'Abierto' },
    { v: 'parcial', n: 'Parcial' },
    { v: 'cerrado', n: 'Cerrado' },
  ];
  function toggle(v) {
    onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v]);
  }
  const label = value.length === 0
    ? 'Estado: todos'
    : `Estado: ${value.map(v => OPCIONES.find(o => o.v === v)?.n).join(', ')}`;
  return (
    <div ref={ref} style={{ position: 'relative', ...style }}>
      <button type="button" onClick={() => setAbierto(o => !o)} title="Filtrar por estado (selección múltiple)"
        style={{ width: '100%', textAlign: 'left', padding: '6px 6px', fontSize: 12, borderRadius: 6,
          border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)',
          cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {label} ▾
      </button>
      {abierto && (
        <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, marginTop: 2,
          background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 6,
          minWidth: 140, boxShadow: '0 4px 10px rgba(0,0,0,0.3)' }}>
          {OPCIONES.map(o => (
            <label key={o.v} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px',
              fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <input type="checkbox" checked={value.includes(o.v)} onChange={() => toggle(o.v)} />
              {o.n}
            </label>
          ))}
          {value.length > 0 && (
            <div onClick={() => onChange([])}
              style={{ padding: '6px 10px', fontSize: 11, color: 'var(--t-text-muted)', cursor: 'pointer',
                borderTop: '1px solid var(--t-border)' }}>
              Limpiar
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TabCruces({ prestamos, cruces, productos, clinicas, onRefresh }) {
  const [selPrestamos,  setSelPrestamos]  = React.useState([]);
  const [selDevoluciones,setSelDevoluciones]= React.useState([]);
  const [obs,          setObs]          = React.useState('');
  const [saving,       setSaving]       = React.useState(false);
  const [error,        setError]        = React.useState('');
  const [soporteFile,  setSoporteFile]  = React.useState(null);

  // Asignación item por item: una fila por cada (devolución, código,
  // repetición) — cada fila indica cuánto de ese producto se paga a cuál
  // préstamo. Con un solo préstamo seleccionado no hace falta elegir destino
  // (es implícito); con varios (multicruce) aparece el desplegable para
  // decidir a cuál EPO/IPE va cada cantidad, y se puede repartir un mismo
  // producto en varias filas hacia distintos préstamos.
  const [filasAsignacion, setFilasAsignacion] = React.useState([]);

  // Se reconstruyen las filas por defecto cada vez que cambia el conjunto de
  // devoluciones elegidas (una fila por cada producto de cada devolución). No
  // se reconstruye solo por cambiar los préstamos elegidos, para no perder lo
  // que el usuario ya haya llenado si simplemente suma/quita un préstamo al
  // multicruce a mitad de camino.
  const idsDevolSeleccionadas = selDevoluciones.map(d => d.id).join(',');
  const idsPrestSeleccionados = selPrestamos.map(p => p.id).join(',');
  React.useEffect(() => {
    setFilasAsignacion(prev => {
      const idsDevolPrevias = new Set(prev.map(f => f.devolucion_id));
      const idsDevolActuales = new Set(selDevoluciones.map(d => d.id));
      const mismasDevoluciones = idsDevolPrevias.size === idsDevolActuales.size
        && [...idsDevolActuales].every(id => idsDevolPrevias.has(id));

      if (!mismasDevoluciones) {
        // Cambió el conjunto de devoluciones elegidas -> se reconstruyen las
        // filas desde cero (una por cada producto de cada devolución).
        // Solo se auto-asigna al préstamo único elegido cuando ese código
        // realmente está pendiente en ese préstamo — si no, se deja sin
        // asignar (en vez de precargar la cantidad completa a un préstamo
        // que ni siquiera tiene ese producto), para no registrar por error
        // un cruce de un producto que no le pertenece a ese préstamo.
        const codigosPendientesUnico = selPrestamos.length === 1
          ? new Set(itemsPendientesDe(selPrestamos[0], devoluciones, cruces).map(i => i.codigo))
          : null;
        const pendientePrestamoUnico = selPrestamos.length === 1
          ? Object.fromEntries(itemsPendientesDe(selPrestamos[0], devoluciones, cruces).map(i => [i.codigo, i.pendiente]))
          : null;
        const nuevas = [];
        selDevoluciones.forEach(d => {
          // Lo que de verdad sigue disponible en ESTA devolución para cada
          // producto — descontando lo que ya se le asignó en cruces
          // anteriores (histórico). Nunca la cantidad total del documento:
          // un IDP/ED puede ya estar parcial o totalmente comprometido con
          // otro préstamo, y precargar el total lleva a asignar de más
          // (duplicidad) sin que nada lo impida.
          const disponibleDevolPorCodigo = Object.fromEntries(
            itemsPendientesDeDevolucion(d, cruces).map(i => [i.codigo, i.pendiente])
          );
          (d.items || []).forEach(item => {
            const perteneceUnico = codigosPendientesUnico && codigosPendientesUnico.has(item.codigo);
            const disponibleDevol = disponibleDevolPorCodigo[item.codigo] ?? 0;
            const disponible = perteneceUnico
              ? Math.min(disponibleDevol, pendientePrestamoUnico[item.codigo] ?? 0)
              : 0;
            nuevas.push({
              id: `${d.id}_${item.codigo}`,
              devolucion_id: d.id,
              devolucion_doc: d.documento_contable,
              codigo: item.codigo,
              nombre: item.nombre,
              precio_unitario: item.precio_unitario,
              cantidad_item: disponibleDevol, // lo que de verdad hay disponible para asignar, no el total del documento
              prestamo_id: perteneceUnico ? selPrestamos[0].id : '',
              cantidad: disponible,
            });
          });
        });
        return nuevas;
      }

      // Las devoluciones no cambiaron (lo que cambió fue la selección de
      // préstamos, o no cambió nada). Si ahora queda exactamente un préstamo
      // elegido, se le asigna automáticamente a cualquier fila que todavía no
      // tenga destino Y cuyo código esté realmente pendiente en ese
      // préstamo — sin importar si el préstamo se eligió antes o después de
      // la devolución, y sin pisar cantidades que el usuario ya haya editado
      // a mano.
      if (selPrestamos.length === 1) {
        const unico = selPrestamos[0].id;
        const pendientePrestamo = Object.fromEntries(itemsPendientesDe(selPrestamos[0], devoluciones, cruces).map(i => [i.codigo, i.pendiente]));
        const codigosPendientes = new Set(Object.keys(pendientePrestamo));
        return prev.map(f => {
          if (f.prestamo_id || !codigosPendientes.has(f.codigo)) return f;
          const disponible = Math.min(f.cantidad_item, pendientePrestamo[f.codigo] ?? 0);
          return { ...f, prestamo_id: unico, cantidad: f.cantidad || disponible };
        });
      }
      return prev;
    });
  }, [idsDevolSeleccionadas, idsPrestSeleccionados]);

  function actualizarFila(id, campo, valor) {
    setFilasAsignacion(prev => prev.map(f => f.id === id ? { ...f, [campo]: valor } : f));
  }
  // Aplicar una línea "huérfana" de un cruce ya registrado (código devuelto
  // que no existe en el préstamo) a un ítem del préstamo. Se edita ese cruce
  // (PATCH, mismo endpoint que "Editar cruce") guardando codigo_prestamo; si
  // el ítem del préstamo tiene menos pendiente que la línea, el resto se deja
  // tal cual en una línea aparte.
  // Completar un cruce ya registrado con los productos que le faltaron
  // (ver crucesSinAplicarDe). Se suma a lo que el cruce ya tenga.
  async function aplicarCruceSinAplicar(grupo) {
    const c = grupo.cruce;
    const items = (c.items_cruzados || []).map(it => ({ ...it }));
    grupo.lineas.forEach(l => {
      const ex = items.find(it => it.codigo === l.codigo && !it.codigo_prestamo);
      if (ex) ex.cantidad = Number(ex.cantidad) + l.cantidad;
      else items.push({ ...l });
    });
    setAplicandoHuerfano('c' + c.id); setError('');
    try {
      await apiFetch(`/prestamos/cruces/${c.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items_cruzados: items }),
      });
      onRefresh();
    } catch (e) { setError('Error aplicando cruce: ' + e.message); }
    setAplicandoHuerfano('');
  }

  const [huerfanoSel, setHuerfanoSel] = React.useState({});
  const [aplicandoHuerfano, setAplicandoHuerfano] = React.useState('');
  async function aplicarHuerfano(h, p) {
    const codP = huerfanoSel[h.key];
    if (!codP) return;
    const c = h.cruce;
    let items;
    if (h.esNull) {
      // Cruce viejo sin detalle: se materializa igual que en "Editar cruce"
      const cantP = {};
      (p.items || []).forEach(i => { cantP[i.codigo] = (cantP[i.codigo] || 0) + Number(i.cantidad); });
      items = (c.devolucion_items || []).map(it => ({
        codigo: it.codigo, nombre: it.nombre, precio_unitario: it.precio_unitario,
        cantidad: cantP[it.codigo] !== undefined ? Math.min(Number(it.cantidad), cantP[it.codigo]) : Number(it.cantidad),
      }));
    } else {
      items = c.items_cruzados.map(it => ({ ...it }));
    }
    const linea = items[h.idx];
    const itemP = itemsPendientesDe(p, devoluciones, cruces).find(i => i.codigo === codP);
    if (!linea || !itemP) { setError('Ese ítem del préstamo ya no tiene saldo pendiente.'); return; }
    const cant = Math.min(Number(linea.cantidad), itemP.pendiente);
    if (!(cant > 0)) { setError('Ese ítem del préstamo ya no tiene saldo pendiente.'); return; }
    const resto = Number(linea.cantidad) - cant;
    const aplicado = { ...linea, cantidad: cant, codigo_prestamo: codP, nombre_prestamo: itemP.nombre };
    items.splice(h.idx, 1, aplicado, ...(resto > 0 ? [{ ...linea, cantidad: resto }] : []));
    setAplicandoHuerfano(h.key); setError('');
    try {
      await apiFetch(`/prestamos/cruces/${c.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items_cruzados: items }),
      });
      setHuerfanoSel(prev => { const n = { ...prev }; delete n[h.key]; return n; });
      onRefresh();
    } catch (e) { setError('Error aplicando cruce manual: ' + e.message); }
    setAplicandoHuerfano('');
  }

  function agregarFilaExtra(filaBase) {
    setFilasAsignacion(prev => [...prev, { ...filaBase, id: `${filaBase.id}_${Date.now()}`, prestamo_id: '', cantidad: 0, codigo_prestamo: '', nombre_prestamo: '' }]);
  }

  // Cruce manual ítem por ítem: SOLO para los productos de la devolución que
  // no están pendientes en ninguno de los préstamos elegidos (las ED/IDP a
  // veces ingresan con un código distinto al que salió en el EPO/IPE). Se
  // elige contra qué ítem pendiente del préstamo se aplica esa cantidad; se
  // guarda en items_cruzados como codigo_prestamo/nombre_prestamo, y el
  // saldo del préstamo se descuenta de ese código.
  // valor = '' (quitar) o `${prestamo_id}|${codigo}`.
  function asignarCruceManual(fila, valor, disponibleDevol) {
    setFilasAsignacion(prev => {
      if (!valor) {
        return prev.map(f => f.id === fila.id ? { ...f, prestamo_id: '', codigo_prestamo: '', nombre_prestamo: '', cantidad: 0 } : f);
      }
      const sep = valor.indexOf('|');
      const pid = Number(valor.substring(0, sep));
      const codP = valor.substring(sep + 1);
      const prest = selPrestamos.find(p => p.id === pid);
      const itemP = prest ? itemsPendientesDe(prest, devoluciones, cruces).find(i => i.codigo === codP) : null;
      if (!itemP) return prev;
      // Lo que ese ítem del préstamo todavía puede recibir, descontando lo
      // que otras líneas de ESTE cruce ya le están asignando.
      const yaAsignadoAlItem = prev
        .filter(f => f.id !== fila.id && Number(f.prestamo_id) === pid && (f.codigo_prestamo || f.codigo) === codP)
        .reduce((a, f) => a + (Number(f.cantidad) || 0), 0);
      // Y lo que queda de este producto de la devolución sin repartir en otras líneas.
      const yaUsadoDevol = prev
        .filter(f => f.id !== fila.id && f.devolucion_id === fila.devolucion_id && f.codigo === fila.codigo)
        .reduce((a, f) => a + (Number(f.cantidad) || 0), 0);
      const cant = Math.max(0, Math.min(itemP.pendiente - yaAsignadoAlItem, disponibleDevol - yaUsadoDevol));
      return prev.map(f => f.id === fila.id
        ? { ...f, prestamo_id: pid, codigo_prestamo: codP, nombre_prestamo: itemP.nombre, cantidad: cant }
        : f);
    });
  }
  function quitarFila(id) {
    setFilasAsignacion(prev => prev.filter(f => f.id !== id));
  }

  const [filtroPrest,  setFiltroPrest]  = React.useState('');
  const [filtroDevol,  setFiltroDevol]  = React.useState('');
  const [tipoPrest,    setTipoPrest]    = React.useState(''); // '' | 'egreso' (EPO) | 'ingreso' (IPE)
  const [anioPrest,    setAnioPrest]    = React.useState('');
  const [mesPrest,     setMesPrest]     = React.useState(''); // '' | '01'..'12'
  const [fDesdePrest,  setFDesdePrest]  = React.useState('');
  const [fHastaPrest,  setFHastaPrest]  = React.useState('');
  const [estadoPrest,  setEstadoPrest]  = React.useState([]); // array de: abierto | parcial | cerrado (vacío = todos)
  const [ordenPrest,   setOrdenPrest]   = React.useState(''); // '' | 'asc' | 'desc' — por consecutivo del documento
  const [tipoDevol,    setTipoDevol]    = React.useState(''); // '' | 'devolucion_egreso' (ED) | 'devolucion_ingreso' (IDP)
  const [anioDevol,    setAnioDevol]    = React.useState('');
  const [mesDevol,     setMesDevol]     = React.useState(''); // '' | '01'..'12'
  const [fDesdeDevol,  setFDesdeDevol]  = React.useState('');
  const [fHastaDevol,  setFHastaDevol]  = React.useState('');
  const [estadoDevol,  setEstadoDevol]  = React.useState([]); // array de: abierto | parcial | cerrado (vacío = todos)
  const [ordenDevol,   setOrdenDevol]   = React.useState(''); // '' | 'asc' | 'desc' — por consecutivo del documento
  const [detalleCruce, setDetalleCruce] = React.useState(null);
  const [detalleCard,  setDetalleCard]  = React.useState(null);

  const MESES = [
    { v: '01', n: 'Enero' }, { v: '02', n: 'Febrero' }, { v: '03', n: 'Marzo' },
    { v: '04', n: 'Abril' }, { v: '05', n: 'Mayo' }, { v: '06', n: 'Junio' },
    { v: '07', n: 'Julio' }, { v: '08', n: 'Agosto' }, { v: '09', n: 'Septiembre' },
    { v: '10', n: 'Octubre' }, { v: '11', n: 'Noviembre' }, { v: '12', n: 'Diciembre' },
  ];
  // Separar por tipo
  const prestamosBase  = prestamos.filter(p => ['ingreso','egreso'].includes(p.tipo));
  const devoluciones   = prestamos.filter(p => ['devolucion_ingreso','devolucion_egreso'].includes(p.tipo));

  // Códigos que sí están pendientes en AL MENOS UNO de los préstamos
  // seleccionados en este momento — se usa para marcar con advertencia
  // cualquier producto de la devolución que no pertenezca a ninguno de
  // ellos (evita cruzar por error un producto que en realidad es de otro
  // préstamo distinto, como en el caso donde una devolución trae varios
  // productos pero el préstamo elegido solo tiene pendiente uno de ellos).
  const codigosPendientesSeleccionados = React.useMemo(() => {
    const set = new Set();
    selPrestamos.forEach(p => {
      itemsPendientesDe(p, devoluciones, cruces).forEach(i => set.add(i.codigo));
    });
    return set;
  }, [selPrestamos, devoluciones, cruces]);

  // Años disponibles (para el selector rápido de año)
  const aniosDisponibles = React.useMemo(() => {
    const set = new Set();
    [...prestamosBase, ...devoluciones].forEach(p => {
      if (p.fecha) set.add(String(p.fecha).substring(0, 4));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [prestamosBase, devoluciones]);

  // Cruces ya realizados por prestamo_id
  const crucesPorPrestamo = React.useMemo(() => {
    const m = {};
    cruces.forEach(c => {
      if (!m[c.prestamo_id]) m[c.prestamo_id] = [];
      m[c.prestamo_id].push(c);
    });
    return m;
  }, [cruces]);

  // Cruces ya realizados por devolucion_id — igual que arriba pero desde el
  // lado de la devolución, para mostrar el mismo listado expandible ahí.
  const crucesPorDevolucion = React.useMemo(() => {
    const m = {};
    cruces.forEach(c => {
      if (!m[c.devolucion_id]) m[c.devolucion_id] = [];
      m[c.devolucion_id].push(c);
    });
    return m;
  }, [cruces]);

  // Texto corto de qué productos de la devolución se cruzaron en un cruce
  // puntual — usa items_cruzados (la asignación exacta) cuando existe; si es
  // un cruce viejo sin eso, cae de vuelta a los ítems crudos de la
  // devolución como mejor aproximación disponible.
  function resumenProductosCruzados(c) {
    const items = (c.items_cruzados !== null && c.items_cruzados !== undefined) ? c.items_cruzados : (c.devolucion_items || []);
    if (items.length === 0) return null;
    const MAX = 2;
    const texto = items.slice(0, MAX).map(it => `${it.nombre} (${it.cantidad})`).join(', ');
    return items.length > MAX ? `${texto} +${items.length - MAX} más` : texto;
  }

  function matchDoc(p, q) {
    if (!q) return true;
    const doc = (p.documento_contable || '').toLowerCase();
    const cli = (p.clinica_nombre || '').toLowerCase();
    const obs = (p.observaciones || '').toLowerCase();
    // Buscar en items: nombre y código de producto
    const itemsText = (p.items || []).map(i => 
      `${i.codigo || ''} ${i.nombre || ''}`.toLowerCase()
    ).join(' ');
    // Normalizar quitando guiones para buscar "IPE620" en "IPE-620"
    const obsNorm = obs.replace(/-/g, '');
    return doc.includes(q) || cli.includes(q) || obs.includes(q) ||
      obsNorm.includes(q.replace(/-/g, '')) ||
      itemsText.includes(q) ||
      doc.replace(/[^0-9]/g, '').includes(q) ||
      doc.replace(/[0-9]/g, '').includes(q) ||
      obs.replace(/[^0-9]/g, '').includes(q);  // número solo en observaciones
  }

  function matchFecha(p, anio, mes, desde, hasta) {
    if (!anio && !mes && !desde && !hasta) return true;
    const f = p.fecha ? String(p.fecha).substring(0, 10) : '';
    if (!f) return false;
    if (anio && f.substring(0, 4) !== anio) return false;
    if (mes && f.substring(5, 7) !== mes) return false;
    if (desde && f < desde) return false;
    if (hasta && f > hasta) return false;
    return true;
  }

  // Documentos que todavía tienen algo por cruzar: préstamos con unidades
  // pendientes y devoluciones con unidades sin aplicar. Los que ya no tienen
  // saldo no se ofrecen para cruzar (salvo que se pida verlos o estén elegidos).
  const [verSinSaldo, setVerSinSaldo] = useState(false);
  const idsConSaldo = React.useMemo(() => {
    const set = new Set();
    prestamosBase.forEach(p => { if (itemsPendientesDe(p, devoluciones, cruces).some(i => i.pendiente > 0)) set.add(p.id); });
    devoluciones.forEach(d => { if (!d.prestamo_id && itemsPendientesDeDevolucion(d, cruces).some(i => i.pendiente > 0)) set.add(d.id); });
    return set;
  }, [prestamos, cruces]);
  const visiblePorSaldo = (doc, seleccionados) => verSinSaldo || idsConSaldo.has(doc.id) || seleccionados.some(x => x.id === doc.id);

  const prestFiltrados = prestamosBase.filter(p =>
    visiblePorSaldo(p, selPrestamos) &&
    matchDoc(p, filtroPrest.toLowerCase()) && matchFecha(p, anioPrest, mesPrest, fDesdePrest, fHastaPrest) &&
    (estadoPrest.length === 0 || estadoPrest.includes(p.estado)) &&
    (!tipoPrest || p.tipo === tipoPrest)
  ).sort((a, b) => ordenPrest ? (ordenPrest === 'asc' ? numeroConsecutivo(a) - numeroConsecutivo(b) : numeroConsecutivo(b) - numeroConsecutivo(a)) : 0);

  function toggleSelPrestamo(p) {
    setSelPrestamos(prev => prev.some(x => x.id === p.id) ? prev.filter(x => x.id !== p.id) : [...prev, p]);
  }
  function toggleSelDevolucion(d) {
    setSelDevoluciones(prev => prev.some(x => x.id === d.id) ? prev.filter(x => x.id !== d.id) : [...prev, d]);
  }

  const devolFiltradas = devoluciones.filter(p => {
    if (selPrestamos.length > 0) {
      const tiposRequeridos = new Set(selPrestamos.map(sp =>
        sp.tipo === 'egreso' ? 'devolucion_ingreso' : 'devolucion_egreso'));
      if (!tiposRequeridos.has(p.tipo)) return false;
    }
    if (!visiblePorSaldo(p, selDevoluciones)) return false;
    return matchDoc(p, filtroDevol.toLowerCase()) && matchFecha(p, anioDevol, mesDevol, fDesdeDevol, fHastaDevol) &&
      (estadoDevol.length === 0 || estadoDevol.includes(p.estado)) &&
      (!tipoDevol || p.tipo === tipoDevol);
  }).sort((a, b) => ordenDevol ? (ordenDevol === 'asc' ? numeroConsecutivo(a) - numeroConsecutivo(b) : numeroConsecutivo(b) - numeroConsecutivo(a)) : 0);

  function totalItems(p) {
    return (p.items || []).reduce((s, i) => s + Number(i.cantidad), 0);
  }

  function estadoColor(e) {
    return e === 'cerrado' ? '#22c55e' : e === 'parcial' ? '#f59e0b' : 'var(--t-text-muted)';
  }

  // Tercero de un documento (mismo criterio que Saldos por tercero).
  const terceroDe = p => (p.clinica_id != null ? 'id:' + p.clinica_id : 'n:' + String(p.clinica_nombre || '').trim().toUpperCase());
  const tercerosPrestSel = new Set(selPrestamos.map(terceroDe));
  // Devoluciones seleccionadas que son de un tercero distinto al de los préstamos elegidos
  const devolucionesOtroTercero = selPrestamos.length > 0 ? selDevoluciones.filter(d => !tercerosPrestSel.has(terceroDe(d))) : [];
  // Devoluciones con fecha anterior (más de 15 días) a algún préstamo elegido: no pueden pagarlo
  const diasEntre = (a, b) => (Date.parse(String(a).substring(0, 10)) - Date.parse(String(b).substring(0, 10))) / 86400000;
  const devolucionesAnteriores = selDevoluciones.filter(d => selPrestamos.some(p => diasEntre(p.fecha, d.fecha) > 15));

  async function cruzar() {
    if (selPrestamos.length === 0 || selDevoluciones.length === 0) {
      setError('Selecciona al menos un préstamo y una devolución'); return;
    }

    // Candado final: por cada préstamo involucrado, la suma de lo que se le
    // está asignando ahora (para cada código) no puede superar lo que ese
    // préstamo todavía tiene pendiente de ese producto. Sin este chequeo, un
    // valor precargado o editado a mano por encima de lo real (por ejemplo,
    // el total de una devolución que ya estaba parcialmente comprometida con
    // otro préstamo) se registraba igual, generando unidades "de más" que no
    // quedaban ni pendientes ni marcadas como sobrante — se perdían del
    // sistema. Esto bloquea el registro ANTES de tocar el backend.
    const excesos = [];
    selPrestamos.forEach(p => {
      const pendientePorCodigo = Object.fromEntries(itemsPendientesDe(p, devoluciones, cruces).map(i => [i.codigo, i.pendiente]));
      const asignadoPorCodigo = {};
      filasAsignacion
        .filter(f => Number(f.prestamo_id) === p.id && (Number(f.cantidad) || 0) > 0)
        .forEach(f => { const cod = f.codigo_prestamo || f.codigo; asignadoPorCodigo[cod] = (asignadoPorCodigo[cod] || 0) + Number(f.cantidad); });
      Object.entries(asignadoPorCodigo).forEach(([codigo, cant]) => {
        const disponible = pendientePorCodigo[codigo] || 0;
        if (cant > disponible) {
          const nombre = (p.items || []).find(i => i.codigo === codigo)?.nombre || filasAsignacion.find(f => f.codigo === codigo)?.nombre || codigo;
          excesos.push(`${p.documento_contable} — ${nombre}: intentas asignar ${cant} uds pero solo tiene ${disponible} pendiente(s)`);
        }
      });
    });
    if (excesos.length > 0) {
      setError('No se puede registrar, hay cantidades por encima de lo pendiente: ' + excesos.join(' · '));
      return;
    }

    // Una línea con cantidad pero sin préstamo destino (multicruce) se
    // ignoraba en silencio: ahora se avisa para que no quede sin cruzar.
    const sinDestino = filasAsignacion.filter(f => (Number(f.cantidad) || 0) > 0 && !f.prestamo_id);
    if (sinDestino.length > 0) {
      setError('Elige a qué préstamo va cada producto con cantidad: ' + sinDestino.map(f => `${f.devolucion_doc} — ${f.nombre}`).join(' · '));
      return;
    }

    // Agrupar filas válidas (con préstamo destino y cantidad > 0) en pares
    // préstamo↔devolución, cada uno con exactamente los productos/cantidades
    // que el usuario asignó ahí — así un mismo producto puede terminar
    // repartido en varios pares distintos (multicruce item por item).
    const gruposMap = {};
    for (const f of filasAsignacion) {
      const cant = Number(f.cantidad) || 0;
      if (!f.prestamo_id || cant <= 0) continue;
      const key = `${f.prestamo_id}_${f.devolucion_id}`;
      if (!gruposMap[key]) gruposMap[key] = { prestamo_id: f.prestamo_id, devolucion_id: f.devolucion_id, items_cruzados: [] };
      const itemCruce = { codigo: f.codigo, nombre: f.nombre, cantidad: cant, precio_unitario: f.precio_unitario };
      // Cruce manual: se guarda a qué ítem del préstamo se aplicó
      if (f.codigo_prestamo && f.codigo_prestamo !== f.codigo) {
        itemCruce.codigo_prestamo = f.codigo_prestamo;
        itemCruce.nombre_prestamo = f.nombre_prestamo || '';
      }
      gruposMap[key].items_cruzados.push(itemCruce);
    }
    const pares = Object.values(gruposMap);
    if (pares.length === 0) {
      setError('No has seleccionado ningún producto: asigna una cantidad mayor a cero a al menos un producto antes de registrar el cruce.'); return;
    }

    // Sobrante: por cada devolución, cuánto de cada producto quedó sin
    // asignar a NINGÚN préstamo en total — no solo en esta acción puntual.
    // Una misma devolución se puede cruzar contra varios préstamos en
    // acciones separadas (días distintos), así que hay que restar primero lo
    // que YA se había asignado en cruces anteriores (histórico, vía la prop
    // `cruces`) antes de comparar contra el total del documento; si no, cada
    // cruce nuevo vuelve a compararse contra el total crudo sin descontar lo
    // ya repartido antes, y todos terminan marcados con sobrante aunque en
    // realidad la devolución ya se haya repartido correctamente entre varios
    // préstamos sin sobrar nada de verdad.
    //
    // OJO: solo se evalúa como candidato a sobrante un producto que
    // realmente pertenece (está pendiente) en alguno de los préstamos
    // seleccionados en ESTA acción. Antes se recorrían TODOS los productos
    // de la devolución sin filtrar: si la devolución traía otro producto que
    // no tenía nada que ver con el préstamo elegido (por ejemplo, cruzando
    // IPE435↔ED230 donde ED230 también devuelve sodio cloruro, que no le
    // pertenece a IPE435), ese producto quedaba marcado como "sobrante"
    // (excedente sin destino) aunque en realidad solo estaba esperando un
    // cruce futuro con OTRO préstamo distinto. Eso lo sacaba, en la
    // práctica, de circulación por error.
    const sobranteDetalle = [];
    selDevoluciones.forEach(d => {
      (d.items || []).forEach(item => {
        const tieneCruceManual = filasAsignacion.some(f => f.devolucion_id === d.id && f.codigo === item.codigo && f.codigo_prestamo);
        if (!codigosPendientesSeleccionados.has(item.codigo) && !tieneCruceManual) return; // no le pertenece a ningún préstamo de esta acción: se deja pendiente, no es sobrante
        const asignadoAntes = cruces
          .filter(c => c.devolucion_id === d.id)
          .flatMap(c => c.items_cruzados || [])
          .filter(it => it.codigo === item.codigo)
          .reduce((s, it) => s + (Number(it.cantidad) || 0), 0);
        const asignadoAhora = filasAsignacion
          .filter(f => f.devolucion_id === d.id && f.codigo === item.codigo)
          .reduce((s, f) => s + (Number(f.cantidad) || 0), 0);
        const sobra = Number(item.cantidad) - asignadoAntes - asignadoAhora;
        if (sobra > 0) {
          sobranteDetalle.push({ devolucion_id: d.id, devolucion_doc: d.documento_contable, codigo: item.codigo, nombre: item.nombre, cantidad_sobrante: sobra });
        }
      });
    });

    // Cruce entre terceros distintos: casi siempre es un error al elegir la
    // devolución (deja el saldo de los dos terceros descuadrado). Se pide
    // confirmación explícita antes de registrarlo.
    const paresOtroTercero = pares.filter(par => {
      const p = selPrestamos.find(x => x.id === Number(par.prestamo_id));
      const d = selDevoluciones.find(x => x.id === Number(par.devolucion_id));
      return p && d && terceroDe(p) !== terceroDe(d);
    });
    const paresFecha = pares.filter(par => {
      const p = selPrestamos.find(x => x.id === Number(par.prestamo_id));
      const d = selDevoluciones.find(x => x.id === Number(par.devolucion_id));
      return p && d && diasEntre(p.fecha, d.fecha) > 15;
    });
    if (paresFecha.length > 0 && !window.confirm('ATENCIÓN: hay devoluciones con fecha ANTERIOR al préstamo que pagarían (' + paresFecha.length + ' par(es)). Una devolución no puede pagar un préstamo hecho después. ¿Registrar de todos modos?')) return;
    if (paresOtroTercero.length > 0) {
      const txt = paresOtroTercero.map(par => {
        const p = selPrestamos.find(x => x.id === Number(par.prestamo_id));
        const d = selDevoluciones.find(x => x.id === Number(par.devolucion_id));
        return `• ${p.documento_contable} (${p.clinica_nombre || 'sin tercero'}) ↔ ${d.documento_contable} (${d.clinica_nombre || 'sin tercero'})`;
      }).join('\n');
      if (!window.confirm(`ATENCIÓN: vas a cruzar documentos de TERCEROS DISTINTOS:\n\n${txt}\n\nEsto descuadra el saldo de ambos terceros. Solo continúa si es un acuerdo real entre las partes. ¿Registrar de todos modos?`)) return;
    }

    setSaving(true); setError('');
    try {
      const result = await apiFetch('/prestamos/cruces', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pares, observaciones: obs,
          tiene_sobrante: sobranteDetalle.length > 0,
          sobrante_detalle: sobranteDetalle.length > 0 ? sobranteDetalle : null,
        }),
      });

      // El soporte manual solo aplica cuando es un cruce simple 1 a 1
      // (para multicruce, el PDF generado ya anexa los soportes de cada documento)
      const cruceId = result?.cruces?.[0]?.id;
      if (cruceId && pares.length === 1 && soporteFile) {
        const fd = new FormData();
        fd.append('soporte', soporteFile);
        await apiUpload(`/prestamos/cruces/${cruceId}/soporte`, fd);
      }

      onRefresh();
      setSelPrestamos([]); setSelDevoluciones([]);
      setObs(''); setSoporteFile(null); setFilasAsignacion([]);
    } catch (e) { setError('Error: ' + e.message); }
    setSaving(false);
  }

  const cardS  = { background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, padding: 12, cursor: 'pointer', marginBottom: 8 };
  const selS   = { ...cardS, border: '2px solid var(--t-accent)', background: 'var(--t-bg-inner)' };
  const inputS = { width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', fontSize: 13, boxSizing: 'border-box' };

  return (
    <div>
      {/* Los listados de préstamos y devoluciones quedan siempre visibles;
          ya no se contraen a un resumen al preseleccionar ambos lados. */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 24 }}>
        {/* Izquierda — préstamos */}
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>
            Préstamos (EPO / IPE)
            <label style={{ marginLeft: 10, fontWeight: 400, fontSize: 11, textTransform: 'none', letterSpacing: 0, cursor: 'pointer', color: 'var(--t-text-muted)' }}
              title="Por defecto solo se muestran préstamos y devoluciones que todavía tienen unidades por cruzar">
              <input type="checkbox" checked={verSinSaldo} onChange={e => setVerSinSaldo(e.target.checked)} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              mostrar también los que ya no tienen saldo por cruzar
            </label>
          </div>
          <input value={filtroPrest} onChange={e => setFiltroPrest(e.target.value)}
            placeholder="Buscar documento, clínica, producto o código…" style={{ ...inputS, marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 6, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={anioPrest} onChange={e => setAnioPrest(e.target.value)}
              style={{ ...inputS, flex: '0 0 84px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Año</option>
              {aniosDisponibles.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <select value={mesPrest} onChange={e => setMesPrest(e.target.value)}
              title="Filtrar por mes" style={{ ...inputS, flex: '0 0 100px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Mes: todos</option>
              {MESES.map(m => <option key={m.v} value={m.v}>{m.n}</option>)}
            </select>
            <select value={tipoPrest} onChange={e => setTipoPrest(e.target.value)}
              title="Filtrar por tipo de documento" style={{ ...inputS, flex: '0 0 90px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Tipo: todos</option>
              <option value="egreso">EPO</option>
              <option value="ingreso">IPE</option>
            </select>
            <FiltroEstadoMultiple value={estadoPrest} onChange={setEstadoPrest} style={{ flex: '0 0 130px' }} />
            <select value={ordenPrest} onChange={e => setOrdenPrest(e.target.value)}
              title="Ordenar por consecutivo del documento" style={{ ...inputS, flex: '0 0 130px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Sin ordenar</option>
              <option value="asc">Consecutivo ↑</option>
              <option value="desc">Consecutivo ↓</option>
            </select>
            <input type="date" value={fDesdePrest} onChange={e => setFDesdePrest(e.target.value)}
              title="Desde" style={{ ...inputS, padding: '6px 6px', fontSize: 12 }} />
            <input type="date" value={fHastaPrest} onChange={e => setFHastaPrest(e.target.value)}
              title="Hasta" style={{ ...inputS, padding: '6px 6px', fontSize: 12 }} />
            {(anioPrest || mesPrest || fDesdePrest || fHastaPrest || estadoPrest.length > 0 || ordenPrest || tipoPrest) && (
              <span onClick={() => { setAnioPrest(''); setMesPrest(''); setFDesdePrest(''); setFHastaPrest(''); setEstadoPrest([]); setOrdenPrest(''); setTipoPrest(''); }}
                title="Limpiar filtros"
                style={{ cursor: 'pointer', fontSize: 13, color: 'var(--t-text-muted)', padding: '0 4px', flex: '0 0 auto' }}>✕</span>
            )}
          </div>
          <div style={{ maxHeight: 400, overflowY: 'auto' }}>
            {prestFiltrados.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)', textAlign: 'center', padding: 20 }}>Sin préstamos</div>}
            {prestFiltrados.map(p => (
              <div key={p.id} onClick={() => toggleSelPrestamo(p)}
                style={selPrestamos.some(x => x.id === p.id) ? selS : cardS}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <input type="checkbox" checked={selPrestamos.some(x => x.id === p.id)} readOnly
                      style={{ marginRight: 6 }} />
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--t-text-primary)' }}>{p.documento_contable}</span>
                    <span style={{ marginLeft: 8, fontSize: 11, padding: '2px 7px', borderRadius: 10, background: p.tipo === 'egreso' ? '#ef4444' : '#3b82f6', color: '#fff' }}>
                      {p.tipo === 'egreso' ? 'EPO' : 'IPE'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: estadoColor(p.estado), fontWeight: 600 }}>{p.estado}</span>
                    <span onClick={e => { e.stopPropagation(); setDetalleCard(p); }}
                      title="Ver detalle" style={{ cursor: 'pointer', fontSize: 14, opacity: 0.6, lineHeight: 1 }}>🔍</span>
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 4 }}>
                  {p.clinica_nombre} · {fmtFecha(p.fecha)} · {totalItems(p)} uds
                </div>
                {p.observaciones && (
                  <div style={{ fontSize: 10, color: 'var(--t-text-muted)', marginTop: 2, opacity: 0.7, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical' }}>
                    {p.observaciones}
                  </div>
                )}
                {crucesPorPrestamo[p.id]?.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    <div
                      onClick={e => { e.stopPropagation(); setDetalleCruce(detalleCruce === p.id ? null : p.id); }}
                      style={{ fontSize: 10, color: 'var(--t-accent)', cursor: 'pointer', userSelect: 'none' }}>
                      {detalleCruce === p.id ? '▾' : '▸'} {crucesPorPrestamo[p.id].length} cruce(s) registrado(s)
                    </div>
                    {detalleCruce === p.id && (
                      <div style={{ marginTop: 4, paddingLeft: 8, borderLeft: '2px solid var(--t-accent)' }}>
                        {crucesPorPrestamo[p.id].map(c => (
                          <div key={c.id} style={{ fontSize: 10, color: 'var(--t-text-muted)', marginBottom: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>
                              <span style={{ color: 'var(--t-text-primary)', fontWeight: 600 }}>{c.devolucion_doc}</span>
                              {' · '}<span style={{ color: badgeEstado(c.estado_prestamo).color, fontWeight: 600 }}>{badgeEstado(c.estado_prestamo).label}</span>
                              {resumenProductosCruzados(c) && <span style={{ opacity: 0.7 }}> · {resumenProductosCruzados(c)}</span>}
                            </span>
                            <span style={{ color: c.soporte_url ? 'var(--t-accent)' : 'var(--t-text-muted)', marginLeft: 6 }}>
                              {c.soporte_url
                                ? <a href={`${API_BASE}/prestamos/soporte/${c.soporte_url}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ color: 'var(--t-accent)' }}>📄</a>
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Derecha — devoluciones */}
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>
            Devoluciones (IDP / ED) {selPrestamos.length > 0 && <span style={{ color: 'var(--t-accent)' }}>— compatibles con {selPrestamos.map(p => p.documento_contable).join(', ')}</span>}
          </div>
          <input value={filtroDevol} onChange={e => setFiltroDevol(e.target.value)}
            placeholder="Buscar documento, clínica, producto o código…" style={{ ...inputS, marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 6, marginBottom: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={anioDevol} onChange={e => setAnioDevol(e.target.value)}
              style={{ ...inputS, flex: '0 0 84px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Año</option>
              {aniosDisponibles.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <select value={mesDevol} onChange={e => setMesDevol(e.target.value)}
              title="Filtrar por mes" style={{ ...inputS, flex: '0 0 100px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Mes: todos</option>
              {MESES.map(m => <option key={m.v} value={m.v}>{m.n}</option>)}
            </select>
            <select value={tipoDevol} onChange={e => setTipoDevol(e.target.value)}
              title="Filtrar por tipo de documento" style={{ ...inputS, flex: '0 0 90px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Tipo: todos</option>
              <option value="devolucion_egreso">ED</option>
              <option value="devolucion_ingreso">IDP</option>
            </select>
            <FiltroEstadoMultiple value={estadoDevol} onChange={setEstadoDevol} style={{ flex: '0 0 130px' }} />
            <select value={ordenDevol} onChange={e => setOrdenDevol(e.target.value)}
              title="Ordenar por consecutivo del documento" style={{ ...inputS, flex: '0 0 130px', padding: '6px 6px', fontSize: 12 }}>
              <option value="">Sin ordenar</option>
              <option value="asc">Consecutivo ↑</option>
              <option value="desc">Consecutivo ↓</option>
            </select>
            <input type="date" value={fDesdeDevol} onChange={e => setFDesdeDevol(e.target.value)}
              title="Desde" style={{ ...inputS, padding: '6px 6px', fontSize: 12 }} />
            <input type="date" value={fHastaDevol} onChange={e => setFHastaDevol(e.target.value)}
              title="Hasta" style={{ ...inputS, padding: '6px 6px', fontSize: 12 }} />
            {(anioDevol || mesDevol || fDesdeDevol || fHastaDevol || estadoDevol.length > 0 || ordenDevol || tipoDevol) && (
              <span onClick={() => { setAnioDevol(''); setMesDevol(''); setFDesdeDevol(''); setFHastaDevol(''); setEstadoDevol([]); setOrdenDevol(''); setTipoDevol(''); }}
                title="Limpiar filtros"
                style={{ cursor: 'pointer', fontSize: 13, color: 'var(--t-text-muted)', padding: '0 4px', flex: '0 0 auto' }}>✕</span>
            )}
          </div>
          <div style={{ maxHeight: 400, overflowY: 'auto' }}>
            {devolFiltradas.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)', textAlign: 'center', padding: 20 }}>
              {selPrestamos.length > 0 ? 'Sin devoluciones compatibles' : 'Selecciona un préstamo para filtrar'}
            </div>}
            {devolFiltradas.map(d => (
              <div key={d.id} onClick={() => toggleSelDevolucion(d)}
                style={selDevoluciones.some(x => x.id === d.id) ? selS : cardS}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <input type="checkbox" checked={selDevoluciones.some(x => x.id === d.id)} readOnly
                      style={{ marginRight: 6 }} />
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--t-text-primary)' }}>{d.documento_contable}</span>
                    <span style={{ marginLeft: 8, fontSize: 11, padding: '2px 7px', borderRadius: 10, background: d.tipo === 'devolucion_ingreso' ? '#3b82f6' : '#ef4444', color: '#fff' }}>
                      {d.tipo === 'devolucion_ingreso' ? 'IDP' : 'ED'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: estadoColor(d.estado), fontWeight: 600 }}>{d.estado}</span>
                    <span onClick={e => { e.stopPropagation(); setDetalleCard(d); }}
                      title="Ver detalle" style={{ cursor: 'pointer', fontSize: 14, opacity: 0.6, lineHeight: 1 }}>🔍</span>
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 4 }}>
                  {d.clinica_nombre} · {fmtFecha(d.fecha)} · {totalItems(d)} uds
                  {selPrestamos.length > 0 && !tercerosPrestSel.has(terceroDe(d)) && (
                    <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: '#ef4444' }}>⚠ otro tercero</span>
                  )}
                </div>
                {d.observaciones && (
                  <div style={{ fontSize: 10, color: 'var(--t-text-muted)', marginTop: 2, opacity: 0.7, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical' }}>
                    {d.observaciones}
                  </div>
                )}
                {crucesPorDevolucion[d.id]?.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    <div
                      onClick={e => { e.stopPropagation(); setDetalleCruce(detalleCruce === d.id ? null : d.id); }}
                      style={{ fontSize: 10, color: 'var(--t-accent)', cursor: 'pointer', userSelect: 'none' }}>
                      {detalleCruce === d.id ? '▾' : '▸'} {crucesPorDevolucion[d.id].length} cruce(s) registrado(s)
                    </div>
                    {detalleCruce === d.id && (
                      <div style={{ marginTop: 4, paddingLeft: 8, borderLeft: '2px solid var(--t-accent)' }}>
                        {crucesPorDevolucion[d.id].map(c => (
                          <div key={c.id} style={{ fontSize: 10, color: 'var(--t-text-muted)', marginBottom: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>
                              <span style={{ color: 'var(--t-text-primary)', fontWeight: 600 }}>{c.prestamo_doc}</span>
                              {' · '}<span style={{ color: badgeEstado(c.estado_devolucion).color, fontWeight: 600 }}>{badgeEstado(c.estado_devolucion).label}</span>
                              {resumenProductosCruzados(c) && <span style={{ opacity: 0.7 }}> · {resumenProductosCruzados(c)}</span>}
                            </span>
                            <span style={{ color: c.soporte_url ? 'var(--t-accent)' : 'var(--t-text-muted)', marginLeft: 6 }}>
                              {c.soporte_url
                                ? <a href={`${API_BASE}/prestamos/soporte/${c.soporte_url}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ color: 'var(--t-accent)' }}>📄</a>
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Resumen de la selección actual + panel de acción. Queda fijo (sticky)
          al fondo de la pantalla para que "Registrar cruce" esté siempre
          visible sin necesidad de hacer scroll, incluso con los listados de
          préstamos/devoluciones abiertos arriba. */}
      {selPrestamos.length > 0 && selDevoluciones.length > 0 && (
        <div style={{
          position: 'sticky', bottom: 0, zIndex: 30,
          background: 'var(--t-bg-card)', border: '1px solid var(--t-accent)', borderRadius: 10, padding: 16, marginBottom: 24,
          boxShadow: '0 -6px 20px rgba(0,0,0,.45)',
        }}>
          <button onClick={() => { setSelPrestamos([]); setSelDevoluciones([]); }}
            title="Cerrar — quita la selección de préstamos y devoluciones"
            style={{
              position: 'absolute', top: 10, right: 10, width: 26, height: 26, lineHeight: '24px', textAlign: 'center',
              borderRadius: '50%', border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)',
              color: 'var(--t-text-muted)', cursor: 'pointer', fontSize: 14, padding: 0,
            }}>✕</button>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 8, paddingRight: 30 }}>
            <span>Préstamo(s): </span>
            <b style={{ color: 'var(--t-text-primary)' }}>{selPrestamos.map(p => p.documento_contable).join(', ')}</b>
            <span style={{ margin: '0 8px' }}>↔</span>
            <span>Devolución(es): </span>
            <b style={{ color: 'var(--t-text-primary)' }}>{selDevoluciones.map(d => d.documento_contable).join(', ')}</b>
          </div>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12, color: 'var(--t-text-primary)', paddingRight: 30 }}>
            {selPrestamos.length === 1 && selDevoluciones.length === 1 ? (
              <>Cruzar <b>{selPrestamos[0].documento_contable}</b> con <b>{selDevoluciones[0].documento_contable}</b></>
            ) : (
              <>Multicruce: <b>{selPrestamos.map(p => p.documento_contable).join(', ')}</b> ↔ <b>{selDevoluciones.map(d => d.documento_contable).join(', ')}</b>
                <span style={{ marginLeft: 8, fontSize: 11, color: 'var(--t-text-muted)', fontWeight: 400 }}>
                  ({selPrestamos.length * selDevoluciones.length} par{selPrestamos.length * selDevoluciones.length > 1 ? 'es' : ''} de cruce)
                </span>
              </>
            )}
          </div>

          {devolucionesAnteriores.length > 0 && (
            <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, border: '1px solid #ef4444', background: 'rgba(239,68,68,0.08)', fontSize: 12, color: '#ef4444' }}>
              <b>⚠ Fecha:</b> {devolucionesAnteriores.map(d => `${d.documento_contable} (${fmtFecha(d.fecha)})`).join(', ')} es anterior al préstamo seleccionado ({selPrestamos.map(p => `${p.documento_contable} ${fmtFecha(p.fecha)}`).join(', ')}). Una devolución no puede pagar un préstamo que se hizo después; verifica que sea la devolución correcta.
            </div>
          )}
          {devolucionesOtroTercero.length > 0 && (
            <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, border: '1px solid #ef4444', background: 'rgba(239,68,68,0.08)', fontSize: 12, color: '#ef4444' }}>
              <b>⚠ Tercero distinto:</b> {devolucionesOtroTercero.map(d => `${d.documento_contable} es de ${d.clinica_nombre || 'sin tercero'}`).join(' · ')}
              {', pero el préstamo seleccionado es de '}{[...new Set(selPrestamos.map(p => p.clinica_nombre || 'sin tercero'))].join(', ')}.
              <div style={{ color: 'var(--t-text-muted)', marginTop: 4 }}>
                Cruzar documentos de terceros distintos descuadra el saldo de ambos. Verifica que hayas elegido la devolución correcta; solo continúa si es un acuerdo real entre las partes.
              </div>
            </div>
          )}

          {/* Productos de los préstamos seleccionados — referencia visual
              mientras se asigna, para ver de un vistazo qué código/nombre
              tiene cada EPO/IPE (y su pendiente) sin salir de este panel, en
              paralelo a los productos de la devolución de abajo. Es solo
              informativo: la asignación real se sigue haciendo en el bloque
              de devoluciones, donde se decide cuánto se le paga a cada uno. */}
          <div style={{ marginBottom: 14 }}>
            {selPrestamos.map(p => {
              const pendientes = itemsPendientesDe(p, devoluciones, cruces);
              const huerfanos = lineasHuerfanasDe(p, cruces);
              const sinAplicar = crucesSinAplicarDe(p, devoluciones, cruces);
              // Lo que se le está asignando a cada ítem en ESTE cruce (aún sin
              // registrar), para mostrar el pendiente que quedaría.
              const ahoraPorCodigo = {};
              filasAsignacion
                .filter(f => Number(f.prestamo_id) === p.id && (Number(f.cantidad) || 0) > 0)
                .forEach(f => { const cod = f.codigo_prestamo || f.codigo; ahoraPorCodigo[cod] = (ahoraPorCodigo[cod] || 0) + Number(f.cantidad); });
              return (
                <div key={p.id} style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#f59e0b', marginBottom: 6 }}>
                    {p.documento_contable} tiene pendiente:
                  </div>
                  {pendientes.length === 0 && (
                    <div style={{ fontSize: 11, color: 'var(--t-text-muted)', paddingLeft: 4 }}>
                      Sin saldo pendiente registrado para este préstamo (según los cruces ya hechos).
                    </div>
                  )}
                  {pendientes.map(item => {
                    const ahora = ahoraPorCodigo[item.codigo] || 0;
                    const quedaria = Math.max(0, item.pendiente - ahora);
                    return (
                    <div key={item.codigo} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '6px 10px', marginBottom: 4, background: 'var(--t-bg-inner)', borderRadius: 6 }}>
                      <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)', minWidth: 90 }}>{item.codigo}</span>
                      <span style={{ flex: 1, color: 'var(--t-text-primary)' }}>{item.nombre}</span>
                      <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>prestado: {item.cantidad}</span>
                      {ahora > 0 && (
                        <span style={{ fontSize: 11, color: '#3b82f6', fontWeight: 600 }}>en este cruce: {ahora}</span>
                      )}
                      {quedaria > 0
                        ? <span style={{ fontSize: 11, color: '#f59e0b', fontWeight: 600 }}>pendiente: {quedaria}</span>
                        : <span style={{ fontSize: 11, color: '#22c55e', fontWeight: 600 }}>✓ queda saldado</span>}
                    </div>
                    );
                  })}
                  {sinAplicar.length > 0 && (
                    <div style={{ marginTop: 6, padding: '8px 10px', border: '1px solid #22c55e', borderRadius: 6 }}>
                      <div style={{ fontSize: 11, color: '#22c55e', fontWeight: 600, marginBottom: 2 }}>
                        Ya cruzado, pero sin aplicar a {p.documento_contable}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                        Estos cruces existen pero quedaron guardados sin estos productos, por eso siguen saliendo como pendientes. Pulsa Aplicar para abonarlos.
                      </div>
                      {sinAplicar.map(g => (
                        <div key={g.cruce.id} style={{ marginBottom: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 2 }}>
                            <span style={{ fontWeight: 600 }}>Cruce con {g.devolucion.documento_contable}{g.cruce.grupo_numero ? ` (${g.cruce.grupo_numero})` : ''}</span>
                            <button onClick={() => aplicarCruceSinAplicar(g)} disabled={aplicandoHuerfano === 'c' + g.cruce.id}
                              style={{ padding: '3px 10px', fontSize: 11, borderRadius: 5, border: 'none', background: '#22c55e', color: '#fff', cursor: 'pointer' }}>
                              {aplicandoHuerfano === 'c' + g.cruce.id ? 'Aplicando…' : 'Aplicar'}
                            </button>
                          </div>
                          {g.lineas.map(l => (
                            <div key={l.codigo} style={{ display: 'flex', gap: 8, fontSize: 11, paddingLeft: 10, color: 'var(--t-text-primary)' }}>
                              <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)', minWidth: 90 }}>{l.codigo}</span>
                              <span style={{ flex: 1 }}>{l.nombre}</span>
                              <span style={{ fontWeight: 600 }}>{l.cantidad} uds</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                  {huerfanos.length > 0 && (
                    <div style={{ marginTop: 6, padding: '8px 10px', border: '1px solid #3b82f6', borderRadius: 6 }}>
                      <div style={{ fontSize: 11, color: '#3b82f6', fontWeight: 600, marginBottom: 2 }}>
                        Ya cruzado con un código que no existe en {p.documento_contable}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                        La devolución ya descontó estas unidades, pero el préstamo no las ha abonado a ningún ítem (por eso sigue saliendo pendiente). Elige a qué ítem del préstamo corresponden y pulsa Aplicar.
                      </div>
                      {huerfanos.map(h => (
                        <div key={h.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, marginBottom: 4, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600, minWidth: 60 }}>{h.cruce.devolucion_doc}</span>
                          <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{h.item.codigo}</span>
                          <span style={{ flex: '1 1 200px', color: 'var(--t-text-primary)' }}>{h.item.nombre}</span>
                          <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>{h.item.cantidad} uds</span>
                          <select value={huerfanoSel[h.key] || ''}
                            onChange={e => setHuerfanoSel(prev => ({ ...prev, [h.key]: e.target.value }))}
                            style={{ padding: '4px 6px', fontSize: 11, borderRadius: 5, border: '1px solid var(--t-border)', background: 'var(--t-bg-card)', color: 'var(--t-text-primary)', maxWidth: 360 }}>
                            <option value="">— aplicar a ítem del préstamo —</option>
                            {pendientes.map(ip => (
                              <option key={ip.codigo} value={ip.codigo}>{ip.codigo} — {ip.nombre} (pendiente: {ip.pendiente})</option>
                            ))}
                          </select>
                          <button onClick={() => aplicarHuerfano(h, p)} disabled={!huerfanoSel[h.key] || aplicandoHuerfano === h.key}
                            style={{ padding: '4px 10px', fontSize: 11, borderRadius: 5, border: 'none', background: huerfanoSel[h.key] ? '#3b82f6' : 'var(--t-border)', color: '#fff', cursor: huerfanoSel[h.key] ? 'pointer' : 'default' }}>
                            {aplicandoHuerfano === h.key ? 'Aplicando…' : 'Aplicar'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Asignación item por item: por cada devolución seleccionada se listan
              sus productos; cada uno tiene una cantidad a pagar y, si hay más de
              un préstamo elegido (multicruce), un desplegable para decidir a
              cuál EPO/IPE va esa cantidad — con la opción de repartir el mismo
              producto en varias líneas hacia distintos préstamos. Con un solo
              préstamo elegido no hace falta el desplegable (es implícito), y
              basta con ajustar la cantidad si el pago es parcial. */}
          <div style={{ marginBottom: 12, maxHeight: 320, overflowY: 'auto' }}>
            {selDevoluciones.map(d => {
              // Disponible real por producto en esta devolución (total menos
              // lo ya asignado en cruces anteriores) — la misma cuenta que ya
              // usa "Pendientes de cierre", para que el tope y la advertencia
              // de sobrante de esta pantalla no contradigan el resto del sistema.
              const disponibleDevolPorCodigo = Object.fromEntries(
                itemsPendientesDeDevolucion(d, cruces).map(i => [i.codigo, i.pendiente])
              );
              return (
              <div key={d.id} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-accent)', marginBottom: 6 }}>
                  {d.documento_contable} devuelve:
                  {(() => {
                    // Productos ya cruzados por completo: no se muestran (no hay nada que asignar)
                    const ocultos = (d.items || []).filter(it => (disponibleDevolPorCodigo[it.codigo] ?? 0) <= 0).length;
                    return ocultos > 0 ? (
                      <span style={{ fontWeight: 400, fontSize: 11, color: 'var(--t-text-muted)', marginLeft: 8 }}>
                        ({ocultos} producto{ocultos === 1 ? '' : 's'} ya cruzado{ocultos === 1 ? '' : 's'} por completo, no se muestra{ocultos === 1 ? '' : 'n'})
                      </span>
                    ) : null;
                  })()}
                </div>
                {!(d.items || []).some(it => (disponibleDevolPorCodigo[it.codigo] ?? 0) > 0) && (
                  <div style={{ fontSize: 12, color: 'var(--t-text-muted)', padding: '8px 10px', background: 'var(--t-bg-inner)', borderRadius: 6, marginBottom: 8 }}>
                    ✓ Esta devolución ya no tiene unidades disponibles para cruzar: todo está aplicado a sus préstamos.
                  </div>
                )}
                {(d.items || []).filter(item => (disponibleDevolPorCodigo[item.codigo] ?? 0) > 0).map(item => {
                  const disponible = disponibleDevolPorCodigo[item.codigo] ?? 0;
                  const filasItem = filasAsignacion.filter(f => f.devolucion_id === d.id && f.codigo === item.codigo);
                  const asignado = filasItem.reduce((s, f) => s + (Number(f.cantidad) || 0), 0);
                  const sobra = disponible - asignado;
                  // Si ya no queda nada disponible de este producto, no hay nada que
                  // asignar: no se muestra el aviso rojo ni el selector manual.
                  const noPerteneceASeleccion = selPrestamos.length > 0 && !codigosPendientesSeleccionados.has(item.codigo) && disponible > 0;
                  const conCruceManual = noPerteneceASeleccion && filasItem.some(f => f.codigo_prestamo);
                  return (
                    <div key={item.codigo} style={{ marginBottom: 8, padding: '8px 10px', background: 'var(--t-bg-inner)', borderRadius: 6, border: conCruceManual ? '1px solid #3b82f6' : noPerteneceASeleccion ? '1px solid #ef4444' : 'none' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 6 }}>
                        <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)', minWidth: 90 }}>{item.codigo}</span>
                        <span style={{ flex: 1, color: 'var(--t-text-primary)' }}>{item.nombre}</span>
                        <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>
                          disponible: {disponible}{disponible !== Number(item.cantidad) ? ` de ${item.cantidad}` : ''}
                        </span>
                      </div>
                      {noPerteneceASeleccion && !conCruceManual && (
                        <div style={{ fontSize: 11, color: '#ef4444', marginBottom: 6 }}>
                          ⚠ Ninguno de los préstamos seleccionados tiene este producto pendiente — probablemente pertenezca a otro préstamo. Verifica antes de asignarle cantidad.
                          <div style={{ color: 'var(--t-text-muted)', marginTop: 2 }}>
                            Si la devolución ingresó con un código distinto al del préstamo, elige abajo contra qué ítem del préstamo se cruza.
                          </div>
                        </div>
                      )}
                      {conCruceManual && (
                        <div style={{ fontSize: 11, color: '#3b82f6', marginBottom: 6 }}>
                          ↔ Cruce manual: el código devuelto es distinto, se aplicará contra el ítem del préstamo elegido.
                        </div>
                      )}
                      {noPerteneceASeleccion && filasItem.map((fila, idx) => (
                        <div key={fila.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4, marginLeft: 14, flexWrap: 'wrap' }}>
                          <select value={fila.codigo_prestamo ? `${fila.prestamo_id}|${fila.codigo_prestamo}` : ''}
                            onChange={e => asignarCruceManual(fila, e.target.value, disponible)}
                            style={{ padding: '4px 6px', fontSize: 11, borderRadius: 5, border: '1px solid ' + (fila.codigo_prestamo ? '#3b82f6' : 'var(--t-border)'), background: 'var(--t-bg-card)', color: 'var(--t-text-primary)', maxWidth: 520, flex: '1 1 320px' }}>
                            <option value="">— cruzar manualmente contra ítem del préstamo —</option>
                            {selPrestamos.map(p => (
                              <optgroup key={p.id} label={p.documento_contable}>
                                {itemsPendientesDe(p, devoluciones, cruces).map(ip => (
                                  <option key={ip.codigo} value={`${p.id}|${ip.codigo}`}>
                                    {ip.codigo} — {ip.nombre} (pendiente: {ip.pendiente})
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          <input type="number" min={0} max={disponible} value={fila.cantidad}
                            disabled={!fila.codigo_prestamo}
                            onChange={e => actualizarFila(fila.id, 'cantidad', Number(e.target.value))}
                            style={{ width: 64, padding: '4px 6px', fontSize: 11, borderRadius: 5, border: '1px solid var(--t-border)', background: 'var(--t-bg-card)', color: 'var(--t-text-primary)', opacity: fila.codigo_prestamo ? 1 : 0.5 }} />
                          <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>uds</span>
                          {filasItem.length > 1 && (
                            <button onClick={() => quitarFila(fila.id)} title="Quitar esta línea"
                              style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: 13 }}>✕</button>
                          )}
                          {idx === filasItem.length - 1 && fila.codigo_prestamo && sobra > 0 && (
                            <button onClick={() => agregarFilaExtra(fila)}
                              style={{ fontSize: 11, color: 'var(--t-accent)', background: 'none', border: 'none', cursor: 'pointer' }}>
                              + repartir a otro ítem
                            </button>
                          )}
                        </div>
                      ))}
                      {!noPerteneceASeleccion && filasItem.map((fila, idx) => (
                        <div key={fila.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4, marginLeft: 14, flexWrap: 'wrap' }}>
                          {selPrestamos.length > 1 && (
                            <select value={fila.prestamo_id}
                              onChange={e => actualizarFila(fila.id, 'prestamo_id', e.target.value ? Number(e.target.value) : '')}
                              style={{ padding: '4px 6px', fontSize: 11, borderRadius: 5, border: '1px solid var(--t-border)', background: 'var(--t-bg-card)', color: 'var(--t-text-primary)', minWidth: 150 }}>
                              <option value="">— elegir préstamo —</option>
                              {selPrestamos.map(p => <option key={p.id} value={p.id}>{p.documento_contable}</option>)}
                            </select>
                          )}
                          <input type="number" min={0} max={disponible} value={fila.cantidad}
                            onChange={e => actualizarFila(fila.id, 'cantidad', Number(e.target.value))}
                            style={{ width: 64, padding: '4px 6px', fontSize: 11, borderRadius: 5, border: '1px solid var(--t-border)', background: 'var(--t-bg-card)', color: 'var(--t-text-primary)' }} />
                          <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>uds</span>
                          {filasItem.length > 1 && (
                            <button onClick={() => quitarFila(fila.id)} title="Quitar esta línea"
                              style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: 13 }}>✕</button>
                          )}
                          {selPrestamos.length > 1 && idx === filasItem.length - 1 && (
                            <button onClick={() => agregarFilaExtra(fila)}
                              style={{ fontSize: 11, color: 'var(--t-accent)', background: 'none', border: 'none', cursor: 'pointer' }}>
                              + repartir a otro préstamo
                            </button>
                          )}
                        </div>
                      ))}
                      {sobra > 0 && (!noPerteneceASeleccion || conCruceManual) && (
                        <div style={{ marginLeft: 14, marginTop: 4, fontSize: 11, color: '#f59e0b' }}>
                          ⚠ {sobra} unidad(es) de {item.nombre} sin asignar — quedará marcado como sobrante
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              );
            })}
          </div>

          {/* PDF soporte adicional — solo aplica en cruce simple 1 a 1; en
              multicruce el PDF generado ya anexa los soportes de cada documento */}
          {selPrestamos.length === 1 && selDevoluciones.length === 1 && (
            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 12, color: 'var(--t-text-muted)', display: 'block', marginBottom: 4 }}>PDF soporte adicional (opcional)</label>
              <input type="file" accept=".pdf" onChange={e => setSoporteFile(e.target.files[0])}
                style={{ fontSize: 12, color: 'var(--t-text-primary)' }} />
            </div>
          )}

          {selPrestamos.length * selDevoluciones.length > 1 && (
            <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 12, background: 'var(--t-bg-inner)', padding: '6px 10px', borderRadius: 6 }}>
              ℹ️ El PDF del cruce se genera automáticamente con un consecutivo y anexa el soporte ya cargado en cada uno de los documentos seleccionados.
            </div>
          )}

          <input value={obs} onChange={e => setObs(e.target.value)} placeholder="Descripción del cruce (opcional)" style={{ ...inputS, marginBottom: 12 }} />

          {error && <div style={{ color: '#ef4444', fontSize: 12, marginBottom: 8 }}>{error}</div>}

          {(() => {
            const hayProductos = filasAsignacion.some(f => (Number(f.cantidad) || 0) > 0);
            return (
              <>
                <button onClick={cruzar} disabled={saving || !hayProductos}
                  title={hayProductos ? '' : 'Asigna una cantidad mayor a cero a al menos un producto'}
                  style={{
                    padding: '8px 20px', background: hayProductos ? 'var(--t-accent)' : 'var(--t-border)', color: '#fff',
                    border: 'none', borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: hayProductos ? 'pointer' : 'not-allowed',
                  }}>
                  {saving ? 'Guardando…' : '🔗 Registrar cruce'}
                </button>
                {!hayProductos && (
                  <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--t-text-muted)' }}>
                    Asigna una cantidad a al menos un producto para poder registrar el cruce.
                  </span>
                )}
              </>
            );
          })()}
        </div>
      )}

      {detalleCard && (
        <Modal onClose={() => setDetalleCard(null)} titulo={`Detalle ${detalleCard.documento_contable}`}>
          <DetallePrestamoModal prestamo={detalleCard} devoluciones={[]} prestamos={prestamos}
            cruces={cruces.filter(c => c.prestamo_id === detalleCard.id || c.devolucion_id === detalleCard.id)} />
        </Modal>
      )}
    </div>
  );
}


function TabHistorialCruces({ prestamos, cruces, productos, clinicas, onRefresh }) {
  const { isAdmin } = useAuth();
  const inputS = { width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', fontSize: 13, boxSizing: 'border-box' };

  async function revertirCruce(cruce, e) {
    e.stopPropagation();
    if (!window.confirm(`¿Revertir el cruce entre ${cruce.prestamo_doc} y ${cruce.devolucion_doc}? El préstamo volverá a estado abierto.`)) return;
    try {
      await apiFetch(`/prestamos/cruces/${cruce.id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      alert('Error revirtiendo cruce: ' + err.message);
    }
  }

  const [expandedCruce,    setExpandedCruce]    = React.useState(null);
  const [reparando,        setReparando]        = React.useState(false);
  const [regenerandoPdfs,  setRegenerandoPdfs]   = React.useState(false);
  const [limpiandoHuerfanos, setLimpiandoHuerfanos] = React.useState(false);
  const [regenerandoPdfId, setRegenerandoPdfId]  = React.useState(null);
  async function regenerarPdfIndividual(c, e) {
    e.stopPropagation();
    setRegenerandoPdfId(c.id);
    try {
      await apiFetch(`/prestamos/cruces/${c.id}/regenerar-pdf`, { method: 'POST' });
      onRefresh();
    } catch (err) {
      alert('Error regenerando el PDF: ' + err.message);
    }
    setRegenerandoPdfId(null);
  }

  async function repararCrucesAntiguos() {
    setReparando(true);
    try {
      const r = await apiFetch('/prestamos/cruces/backfill', { method: 'POST' });
      alert(`Se repararon ${r.actualizados} cruce(s) antiguo(s): ahora tienen consecutivo, estado y PDF.`);
      onRefresh();
    } catch (e) {
      alert('Error reparando cruces: ' + e.message);
    }
    setReparando(false);
  }

  async function regenerarPdfs() {
    if (!window.confirm('¿Regenerar el PDF de todos los cruces ya emitidos con el formato actual? Los archivos existentes se sobrescriben (el enlace no cambia).')) return;
    setRegenerandoPdfs(true);
    try {
      const r = await apiFetch('/prestamos/cruces/regenerar-pdfs', { method: 'POST' });
      let msg = `Se regeneraron ${r.regenerados} PDF(s).`;
      if (r.errores > 0) {
        msg += ` ${r.errores} con error:\n\n`;
        // Mostrar el motivo real de cada falla (agrupado, para no repetir el mismo
        // mensaje 25 veces si todos comparten la misma causa raíz).
        const porMotivo = {};
        (r.detalle_errores || []).forEach(d => {
          if (!porMotivo[d.motivo]) porMotivo[d.motivo] = [];
          porMotivo[d.motivo].push(d.numero);
        });
        Object.entries(porMotivo).forEach(([motivo, numeros]) => {
          msg += `• ${motivo}\n  (${numeros.length}): ${numeros.slice(0, 10).join(', ')}${numeros.length > 10 ? '…' : ''}\n\n`;
        });
      }
      alert(msg);
      onRefresh();
    } catch (e) {
      alert('Error regenerando PDFs: ' + e.message);
    }
    setRegenerandoPdfs(false);
  }

  async function limpiarHuerfanos() {
    if (!window.confirm('¿Eliminar los grupos de cruce que quedaron sin documentos asociados (por ejemplo, tras revertir el único cruce de ese grupo)? Se borra el número CRU-xxxxx y su PDF; no afecta los préstamos ni devoluciones en sí.')) return;
    setLimpiandoHuerfanos(true);
    try {
      const r = await apiFetch('/prestamos/cruces/limpiar-huerfanos', { method: 'POST' });
      alert(r.eliminados > 0
        ? `Se eliminaron ${r.eliminados} cruce(s) huérfano(s): ${r.detalle.slice(0, 15).join(', ')}${r.detalle.length > 15 ? '…' : ''}`
        : 'No había cruces huérfanos.');
      onRefresh();
    } catch (e) {
      alert('Error limpiando huérfanos: ' + e.message);
    }
    setLimpiandoHuerfanos(false);
  }
  const [recalculandoEstados, setRecalculandoEstados] = React.useState(false);
  async function recalcularEstados() {
    if (!window.confirm('¿Recalcular el estado (abierto/parcial/cerrado) de todos los préstamos y devoluciones con la lógica actual? Solo corrige el campo de estado, no toca cruces ni cantidades.')) return;
    setRecalculandoEstados(true);
    try {
      const r = await apiFetch('/prestamos/recalcular-estados', { method: 'POST' });
      let msg = `Revisados: ${r.revisados}. Cambiaron: ${r.cambiados}.`;
      if (r.cambiados > 0) {
        msg += '\n\n' + r.detalle.slice(0, 20).map(d => `#${d.id}: ${d.antes} → ${d.ahora}`).join('\n');
        if (r.detalle.length > 20) msg += `\n… y ${r.detalle.length - 20} más`;
      }
      alert(msg);
      onRefresh();
    } catch (e) {
      alert('Error recalculando estados: ' + e.message);
    }
    setRecalculandoEstados(false);
  }
  const [recalculandoSobrantes, setRecalculandoSobrantes] = React.useState(false);
  async function recalcularSobrantes() {
    if (!window.confirm('¿Recalcular el sobrante de todos los cruces, considerando el histórico completo de cada devolución? Corrige los casos donde una misma devolución cruzada contra varios préstamos en acciones separadas quedó marcada con sobrante en todos, sin restar lo ya repartido antes.')) return;
    setRecalculandoSobrantes(true);
    try {
      const r = await apiFetch('/prestamos/cruce-grupos/recalcular-sobrantes', { method: 'POST' });
      alert(`Grupos revisados: ${r.grupos_revisados}.\nTenían sobrante antes: ${r.tenian_sobrante_antes}.\nTienen sobrante real ahora: ${r.tienen_sobrante_ahora}.\nCorregidos (se les quitó la marca incorrecta): ${r.corregidos}.`);
      onRefresh();
    } catch (e) {
      alert('Error recalculando sobrantes: ' + e.message);
    }
    setRecalculandoSobrantes(false);
  }
  const [filtroCruces, setFiltroCruces] = React.useState('');
  const [editandoCruce, setEditandoCruce] = React.useState(null);
  const [editObs,        setEditObs]       = React.useState('');
  const [editItems,      setEditItems]     = React.useState([]);
  const [guardandoEdicion, setGuardandoEdicion] = React.useState(false);
  const [editandoDocumento, setEditandoDocumento] = React.useState(null);
  function abrirEditarDocumento(id, e) {
    e.stopPropagation();
    const doc = (prestamos || []).find(p => p.id === id);
    if (doc) setEditandoDocumento(doc);
  }

  function abrirEdicionCruce(c, e) {
    e.stopPropagation();
    setEditandoCruce(c);
    setEditObs(c.observaciones || c.grupo_observaciones || '');
    // Si el cruce ya tiene items_cruzados (la asignación exacta por
    // producto), se parte de ahí. Si es un cruce viejo (items_cruzados en
    // NULL), se arma un punto de partida razonable a partir de lo devuelto,
    // topado por lo que el préstamo realmente tiene de ese código — así el
    // admin puede corregirlo aquí mismo y de paso queda guardado el dato
    // exacto para adelante.
    if (c.items_cruzados !== null && c.items_cruzados !== undefined) {
      setEditItems(c.items_cruzados.map(it => ({ ...it })));
    } else {
      const cantidadesPrestamo = {};
      (c.prestamo_items || []).forEach(i => { cantidadesPrestamo[i.codigo] = Number(i.cantidad); });
      const items = (c.devolucion_items || []).map(it => ({
        codigo: it.codigo,
        nombre: it.nombre,
        precio_unitario: it.precio_unitario,
        cantidad: cantidadesPrestamo[it.codigo] !== undefined
          ? Math.min(Number(it.cantidad), cantidadesPrestamo[it.codigo])
          : Number(it.cantidad),
      }));
      setEditItems(items);
    }
  }

  // Por posición (no por código): con el cruce manual un mismo código
  // devuelto puede aparecer en varias líneas aplicadas a ítems distintos.
  function actualizarCantidadEditItem(idx, valor) {
    setEditItems(prev => prev.map((it, i) => i === idx ? { ...it, cantidad: valor } : it));
  }

  function quitarEditItem(idx) {
    setEditItems(prev => prev.filter((_, i) => i !== idx));
  }

  async function guardarEdicionCruce() {
    const itemsValidos = editItems
      .map(it => ({ ...it, cantidad: Number(it.cantidad) || 0 }))
      .filter(it => it.cantidad > 0);
    if (itemsValidos.length === 0) {
      alert('Debe quedar al menos un producto con cantidad mayor a cero.');
      return;
    }
    setGuardandoEdicion(true);
    try {
      await apiFetch(`/prestamos/cruces/${editandoCruce.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observaciones: editObs, items_cruzados: itemsValidos }),
      });
      setEditandoCruce(null);
      onRefresh();
    } catch (err) {
      alert('Error editando cruce: ' + err.message);
    }
    setGuardandoEdicion(false);
  }

  function matchCruce(c, texto) {
    if (!texto) return true;
    const t = texto.toLowerCase().trim();
    const campos = [c.grupo_numero, c.prestamo_doc, c.devolucion_doc, c.clinica_nombre, c.observaciones, c.grupo_observaciones]
      .filter(Boolean).map(x => String(x).toLowerCase());
    if (campos.some(x => x.includes(t))) return true;
    const items = [...(c.prestamo_items || []), ...(c.devolucion_items || [])];
    return items.some(i => (i.nombre || '').toLowerCase().includes(t) || (i.codigo || '').toLowerCase().includes(t));
  }

  // Devoluciones con sobrante: cruces cuyo grupo quedó marcado porque, al
  // repartir los productos de la devolución entre los préstamos elegidos, no
  // se asignó todo. Se deduplica por grupo (un multicruce puede tener varios
  // pares con el mismo grupo_numero) y se usa el detalle exacto guardado.
  const crucesConSobrante = React.useMemo(() => {
    const vistos = new Set();
    const resultado = [];
    cruces.forEach(c => {
      if (!c.grupo_tiene_sobrante || !c.grupo_numero || vistos.has(c.grupo_numero)) return;
      vistos.add(c.grupo_numero);
      resultado.push({
        grupo_numero: c.grupo_numero,
        grupo_pdf_url: c.grupo_pdf_url,
        created_at: c.created_at,
        detalle: c.grupo_sobrante_detalle || [],
      });
    });
    return resultado.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }, [cruces]);
  const [verSobrantes, setVerSobrantes] = React.useState(false);

  // ── Auditoría de sobreasignación ──────────────────────────────────────
  // Solo lectura: no corrige nada, solo detecta. Compara, para cada
  // documento y producto, cuánto se le ha asignado alguna vez en cruces
  // (items_cruzados, el dato real guardado) contra la cantidad total del
  // documento. Si lo asignado supera el total, esas unidades de más quedaron
  // "duplicadas" en algún cruce ya registrado — huella del bug de
  // sobreasignación que existía antes de este fix. Como el bug ya está
  // corregido en el código (ver itemsPendientesDe/itemsPendientesDeDevolucion),
  // esto solo puede encontrar cruces que ya se guardaron mal en el pasado.
  const auditoriaSobreasignacion = React.useMemo(() => {
    const resultados = [];

    // Consolida por código las líneas de un documento (un mismo código puede
    // venir repetido en varios lotes/filas) antes de comparar — si no, cada
    // línea se compara contra el acumulado total y se subestima la
    // capacidad real del documento, generando falsos positivos y además
    // duplicando la misma alerta una vez por cada línea.
    function totalesPorCodigo(items) {
      const m = {};
      (items || []).forEach(i => {
        if (!m[i.codigo]) m[i.codigo] = { codigo: i.codigo, nombre: i.nombre, cantidad: 0 };
        m[i.codigo].cantidad += Number(i.cantidad || 0);
      });
      return Object.values(m);
    }

    // Lado devolución (IDP/ED): suma de TODO lo asignado alguna vez desde
    // esta devolución, por producto, contra lo que ese producto trae en total.
    (prestamos || []).filter(d => d.tipo === 'devolucion_ingreso' || d.tipo === 'devolucion_egreso').forEach(d => {
      const asignadoPorCodigo = {};
      (cruces || []).filter(c => c.devolucion_id === d.id).forEach(c => {
        const items = (c.items_cruzados !== null && c.items_cruzados !== undefined) ? c.items_cruzados : (c.devolucion_items || []);
        items.forEach(it => { asignadoPorCodigo[it.codigo] = (asignadoPorCodigo[it.codigo] || 0) + Number(it.cantidad); });
      });
      totalesPorCodigo(d.items).forEach(item => {
        const asignado = asignadoPorCodigo[item.codigo] || 0;
        const exceso = asignado - item.cantidad;
        if (exceso > 0) {
          resultados.push({
            lado: 'Devolución', documento: d.documento_contable, clinica: d.clinica_nombre,
            codigo: item.codigo, nombre: item.nombre,
            total: item.cantidad, asignado, exceso,
          });
        }
      });
    });

    // Lado préstamo (EPO/IPE): suma de TODO lo que el sistema le atribuye
    // como devuelto (vía items_cruzados de cada cruce donde este préstamo es
    // el destino) contra lo que realmente se prestó.
    (prestamos || []).filter(p => p.tipo === 'egreso' || p.tipo === 'ingreso').forEach(p => {
      const devueltoPorCodigo = {};
      (cruces || []).filter(c => c.prestamo_id === p.id).forEach(c => {
        const items = (c.items_cruzados !== null && c.items_cruzados !== undefined) ? c.items_cruzados : (c.devolucion_items || []);
        items.forEach(it => { const cod = it.codigo_prestamo || it.codigo; devueltoPorCodigo[cod] = (devueltoPorCodigo[cod] || 0) + Number(it.cantidad); });
      });
      totalesPorCodigo(p.items).forEach(item => {
        const devuelto = devueltoPorCodigo[item.codigo] || 0;
        const exceso = devuelto - item.cantidad;
        if (exceso > 0) {
          resultados.push({
            lado: 'Préstamo', documento: p.documento_contable, clinica: p.clinica_nombre,
            codigo: item.codigo, nombre: item.nombre,
            total: item.cantidad, asignado: devuelto, exceso,
          });
        }
      });
    });

    return resultados.sort((a, b) => b.exceso - a.exceso);
  }, [prestamos, cruces]);
  const [verAuditoria, setVerAuditoria] = React.useState(false);
  const [previewCorreccion, setPreviewCorreccion] = React.useState(null);
  const [cargandoPreview, setCargandoPreview] = React.useState(false);
  const [aplicandoCorreccion, setAplicandoCorreccion] = React.useState(false);

  async function verVistaPreviaCorreccion() {
    setCargandoPreview(true);
    try {
      const r = await apiFetch('/prestamos/cruces/correccion-sobreasignacion/preview');
      setPreviewCorreccion(r);
    } catch (e) {
      alert('Error calculando la vista previa: ' + e.message);
    }
    setCargandoPreview(false);
  }

  async function aplicarCorreccionSobreasignacion() {
    if (!previewCorreccion) return;
    if (!window.confirm(
      `Esto va a recortar ${previewCorreccion.lineas_a_recortar} línea(s) en ${previewCorreccion.filas_afectadas} cruce(s), ` +
      `quitando en total ${previewCorreccion.total_exceso_unidades} unidad(es) que estaban sumadas de más. ` +
      `Se conservan los cruces más antiguos y se recorta lo que sobrepase el total real de cada documento. Esta acción escribe en la base de datos. ¿Continuar?`
    )) return;
    setAplicandoCorreccion(true);
    try {
      const r = await apiFetch('/prestamos/cruces/correccion-sobreasignacion/aplicar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmar: true }),
      });
      alert(`Corregidos ${r.cruces_corregidos} cruce(s) en ${r.documentos_recalculados} documento(s). Total de unidades recortadas: ${r.total_exceso_corregido}.`);
      setPreviewCorreccion(null);
      onRefresh();
    } catch (e) {
      alert('Error aplicando la corrección: ' + e.message);
    }
    setAplicandoCorreccion(false);
  }

  return (
    <div>
    {cruces.length > 0 && (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ flex: '0 0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--t-text-primary)' }}>Cruces registrados</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {crucesConSobrante.length > 0 && (
                <button onClick={() => setVerSobrantes(v => !v)}
                  title="Devoluciones donde, al repartir los productos entre los préstamos, quedaron unidades sin asignar"
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid #f59e0b', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: '#f59e0b', fontWeight: 600 }}>
                  ⚠ Devoluciones con sobrante ({crucesConSobrante.length})
                </button>
              )}
              {isAdmin && (
                <button onClick={regenerarPdfs} disabled={regenerandoPdfs}
                  title="Regenera el PDF de todos los cruces ya emitidos con el formato actual (código, cantidad y fecha por producto)"
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid var(--t-accent)', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: 'var(--t-accent)' }}>
                  {regenerandoPdfs ? 'Regenerando…' : '🔄 Actualizar PDFs al nuevo formato'}
                </button>
              )}
              {isAdmin && (
                <button onClick={limpiarHuerfanos} disabled={limpiandoHuerfanos}
                  title="Elimina cruces (número + PDF) que quedaron sin ningún documento asociado, normalmente tras revertir el único cruce de ese grupo"
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid #c0392b', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: '#c0392b' }}>
                  {limpiandoHuerfanos ? 'Limpiando…' : '🧹 Limpiar cruces huérfanos'}
                </button>
              )}
              {isAdmin && (
                <button onClick={recalcularEstados} disabled={recalculandoEstados}
                  title="Recalcula abierto/parcial/cerrado de todos los préstamos y devoluciones con la lógica actual (útil tras corregir un bug de cálculo de estado)"
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid #16a34a', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: '#16a34a' }}>
                  {recalculandoEstados ? 'Recalculando…' : '🔁 Recalcular estados'}
                </button>
              )}
              {isAdmin && (
                <button onClick={recalcularSobrantes} disabled={recalculandoSobrantes}
                  title="Recalcula el sobrante de todos los cruces considerando el histórico completo de cada devolución (corrige cruces marcados con sobrante por error cuando se repartieron en varias acciones separadas)"
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid #f59e0b', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: '#f59e0b' }}>
                  {recalculandoSobrantes ? 'Recalculando…' : '🔁 Recalcular sobrantes'}
                </button>
              )}
              {isAdmin && auditoriaSobreasignacion.length > 0 && (
                <button onClick={() => setVerAuditoria(v => !v)}
                  title="Detecta documentos donde, sumando todos sus cruces registrados, se asignó más cantidad de la que el documento realmente tiene. Solo detecta, no corrige nada."
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid #ef4444', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: '#ef4444', fontWeight: 600 }}>
                  🔍 Auditoría de sobreasignación ({auditoriaSobreasignacion.length})
                </button>
              )}
              {cruces.some(c => !c.grupo_numero) && (
                <button onClick={repararCrucesAntiguos} disabled={reparando}
                  title="Asigna consecutivo, recalcula el estado y genera el PDF de los cruces creados antes de esta función"
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid var(--t-accent)', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: 'var(--t-accent)' }}>
                  {reparando ? 'Reparando…' : '🔧 Reparar cruces antiguos'}
                </button>
              )}
            </div>
          </div>
          {verSobrantes && crucesConSobrante.length > 0 && (
            <div style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid #f59e0b', borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#f59e0b', marginBottom: 8 }}>
                ⚠ Devoluciones con sobrante — quedaron unidades sin asignar a ningún préstamo al registrar el cruce
              </div>
              {crucesConSobrante.map(g => (
                <div key={g.grupo_numero} style={{ marginBottom: 8, fontSize: 12, borderBottom: '1px solid var(--t-border)', paddingBottom: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                    <b style={{ color: 'var(--t-accent)' }}>{g.grupo_numero}</b>
                    <span style={{ color: 'var(--t-text-muted)', fontSize: 11 }}>{g.created_at?.substring(0, 10)}</span>
                    {g.grupo_pdf_url && (
                      <a href={g.grupo_pdf_url} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: 'var(--t-accent)' }}>Ver PDF</a>
                    )}
                  </div>
                  {g.detalle.map((s, i) => (
                    <div key={i} style={{ marginLeft: 10, color: 'var(--t-text-muted)' }}>
                      • {s.devolucion_doc}: {s.cantidad_sobrante} uds de {s.nombre} ({s.codigo}) sin asignar
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {verAuditoria && auditoriaSobreasignacion.length > 0 && (
            <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid #ef4444', borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#ef4444', marginBottom: 4 }}>
                🔍 Documentos con sobreasignación — sumando sus cruces registrados, se asignó más de lo que el documento realmente tiene
              </div>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 8 }}>
                Esto es solo diagnóstico: no corrige nada automáticamente. Revisa cada caso en el historial de abajo (busca el documento) y corrige a mano el cruce que corresponda — normalmente reviertiendo el cruce mal registrado y volviéndolo a hacer con la cantidad correcta.
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
                <button onClick={verVistaPreviaCorreccion} disabled={cargandoPreview}
                  style={{ padding: '5px 12px', fontSize: 11, border: '1px solid var(--t-accent)', borderRadius: 6, cursor: 'pointer', background: 'transparent', color: 'var(--t-accent)' }}>
                  {cargandoPreview ? 'Calculando…' : '👁 Ver vista previa de corrección automática (FIFO por fecha)'}
                </button>
                {previewCorreccion && (
                  <button onClick={aplicarCorreccionSobreasignacion} disabled={aplicandoCorreccion || previewCorreccion.lineas_a_recortar === 0}
                    style={{ padding: '5px 12px', fontSize: 11, border: '1px solid #ef4444', borderRadius: 6, cursor: 'pointer', background: '#ef4444', color: '#fff', fontWeight: 700 }}>
                    {aplicandoCorreccion ? 'Aplicando…' : `✅ Aplicar corrección (recortar ${previewCorreccion.total_exceso_unidades} uds en ${previewCorreccion.lineas_a_recortar} línea(s))`}
                  </button>
                )}
              </div>
              {previewCorreccion && (
                <div style={{ marginBottom: 10, background: 'rgba(0,0,0,0.15)', borderRadius: 6, padding: 10, maxHeight: 260, overflowY: 'auto' }}>
                  <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                    Vista previa — {previewCorreccion.lineas_a_recortar} línea(s) en {previewCorreccion.filas_afectadas} cruce(s) se recortarían. Nada se ha guardado todavía.
                  </div>
                  {previewCorreccion.lineas_a_recortar === 0 ? (
                    <div style={{ fontSize: 12, color: '#22c55e' }}>No hay nada que corregir según el criterio FIFO. ✓</div>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr>
                          {['Cruce', 'Préstamo', 'Devolución', 'Código', 'Producto', 'Cantidad actual', 'Quedará en', 'Se recorta'].map(h => (
                            <th key={h} style={{ textAlign: 'left', padding: '3px 6px', color: 'var(--t-text-muted)', fontWeight: 600, borderBottom: '1px solid var(--t-border)' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {previewCorreccion.correcciones.map((c, i) => (
                          <tr key={i} style={{ borderBottom: '1px solid var(--t-border)' }}>
                            <td style={{ padding: '3px 6px' }}>#{c.cruce_id}</td>
                            <td style={{ padding: '3px 6px' }}>{c.prestamo_doc}</td>
                            <td style={{ padding: '3px 6px' }}>{c.devolucion_doc}</td>
                            <td style={{ padding: '3px 6px', fontFamily: 'monospace' }}>{c.codigo}</td>
                            <td style={{ padding: '3px 6px' }}>{c.nombre}</td>
                            <td style={{ padding: '3px 6px', textAlign: 'right' }}>{c.cantidad_original}</td>
                            <td style={{ padding: '3px 6px', textAlign: 'right', color: '#22c55e' }}>{c.cantidad_nueva}</td>
                            <td style={{ padding: '3px 6px', textAlign: 'right', color: '#ef4444', fontWeight: 700 }}>-{c.exceso}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    {['Lado', 'Documento', 'Clínica', 'Código', 'Producto', 'Total del doc.', 'Asignado', 'Exceso'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '4px 8px', color: 'var(--t-text-muted)', fontWeight: 600, borderBottom: '1px solid var(--t-border)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {auditoriaSobreasignacion.map((r, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--t-border)' }}>
                      <td style={{ padding: '4px 8px' }}>{r.lado}</td>
                      <td style={{ padding: '4px 8px', fontWeight: 600 }}>{r.documento}</td>
                      <td style={{ padding: '4px 8px', color: 'var(--t-text-muted)' }}>{r.clinica}</td>
                      <td style={{ padding: '4px 8px', fontFamily: 'monospace', fontSize: 11 }}>{r.codigo}</td>
                      <td style={{ padding: '4px 8px' }}>{r.nombre}</td>
                      <td style={{ padding: '4px 8px', textAlign: 'right' }}>{r.total}</td>
                      <td style={{ padding: '4px 8px', textAlign: 'right' }}>{r.asignado}</td>
                      <td style={{ padding: '4px 8px', textAlign: 'right', color: '#ef4444', fontWeight: 700 }}>+{r.exceso}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <input value={filtroCruces} onChange={e => setFiltroCruces(e.target.value)}
            placeholder="Buscar por Nº de cruce (ej. CRU-00092), documento (préstamo o devolución), producto o clínica…"
            style={{ ...inputS, marginBottom: 10 }} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: 'var(--t-bg-card)' }}>
                {['Cruce Nº','Préstamo','Devolución','Estado devol.','Clínica','Fecha','Estado prést.','Soporte',''].map(h => (
                  <th key={h} style={{ padding: '8px 10px', textAlign: 'left', color: 'var(--t-text-muted)', fontWeight: 600, borderBottom: '1px solid var(--t-border)', position: 'sticky', top: 0, background: 'var(--t-bg-card)', zIndex: 1 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cruces.filter(c => matchCruce(c, filtroCruces)).length === 0 && (
                <tr><td colSpan={9} style={{ padding: '20px 10px', textAlign: 'center', color: 'var(--t-text-muted)' }}>Sin resultados para "{filtroCruces}"</td></tr>
              )}
              {cruces.filter(c => matchCruce(c, filtroCruces)).map(c => (
                <React.Fragment key={c.id}>
                <tr onClick={() => setExpandedCruce(expandedCruce === c.id ? null : c.id)}
                  style={{ borderBottom: expandedCruce === c.id ? 'none' : '1px solid var(--t-border)', cursor: 'pointer' }}>
                  <td style={{ padding: '8px 10px' }} onClick={e => e.stopPropagation()}>
                    {c.grupo_numero ? (
                      c.grupo_pdf_url ? (
                        <a href={`${API_BASE}/prestamos/soporte/${c.grupo_pdf_url}`} target="_blank" rel="noreferrer"
                          style={{ color: 'var(--t-accent)', fontWeight: 600, fontSize: 11, textDecoration: 'none' }}>
                          📄 {c.grupo_numero}
                        </a>
                      ) : <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>{c.grupo_numero}</span>
                    ) : <span style={{ color: 'var(--t-text-muted)' }}>—</span>}
                  </td>
                  <td style={{ padding: '8px 10px', color: 'var(--t-text-primary)', fontWeight: 600 }}>
                    <span style={{ display: 'inline-block', width: 12, color: 'var(--t-text-muted)', fontSize: 10 }}>
                      {expandedCruce === c.id ? '▼' : '▶'}
                    </span>
                    {c.prestamo_doc}
                    {isAdmin && (
                      <button onClick={e => abrirEditarDocumento(c.prestamo_id, e)}
                        title="Editar este documento (solo admin)"
                        style={{ marginLeft: 5, padding: '1px 5px', fontSize: 10, border: 'none', borderRadius: 4, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-muted)' }}>
                        ✏️
                      </button>
                    )}
                  </td>
                  <td style={{ padding: '8px 10px', color: 'var(--t-text-primary)' }}>
                    {c.devolucion_doc}
                    {isAdmin && (
                      <button onClick={e => abrirEditarDocumento(c.devolucion_id, e)}
                        title="Editar este documento (solo admin)"
                        style={{ marginLeft: 5, padding: '1px 5px', fontSize: 10, border: 'none', borderRadius: 4, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-muted)' }}>
                        ✏️
                      </button>
                    )}
                  </td>
                  <td style={{ padding: '8px 10px' }}>
                    <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(c.estado_devolucion).bg, color: badgeEstado(c.estado_devolucion).color }}>
                      {badgeEstado(c.estado_devolucion).label}
                    </span>
                    {c.grupo_tiene_sobrante && (
                      <div style={{ marginTop: 4, fontSize: 10, fontWeight: 600, color: '#f59e0b' }}>
                        ⚠ Devolución con sobrante
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '8px 10px', color: 'var(--t-text-muted)' }}>{c.clinica_nombre}</td>
                  <td style={{ padding: '8px 10px', color: 'var(--t-text-muted)' }}>{c.created_at?.substring(0,10)}</td>
                  <td style={{ padding: '8px 10px' }}>
                    <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(c.estado_prestamo).bg, color: badgeEstado(c.estado_prestamo).color }}>
                      {badgeEstado(c.estado_prestamo).label}
                    </span>
                  </td>
                  <td style={{ padding: '8px 10px' }} onClick={e => e.stopPropagation()}>
                    <CruceSoportes cruce={c} />
                  </td>
                  <td style={{ padding: '8px 10px', display: 'flex', gap: 6 }} onClick={e => e.stopPropagation()}>
                    {isAdmin && (
                      <button onClick={e => abrirEdicionCruce(c, e)}
                        title="Editar cruce (solo admin)"
                        style={{ padding: '3px 8px', fontSize: 11, border: '1px solid var(--t-border)', borderRadius: 5, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-primary)' }}>
                        ✏️ Editar
                      </button>
                    )}
                    {c.grupo_numero && (
                      <button onClick={e => regenerarPdfIndividual(c, e)} disabled={regenerandoPdfId === c.id}
                        title="Regenerar el PDF de este cruce (por si se editó algún documento después de emitirlo)"
                        style={{ padding: '3px 8px', fontSize: 11, border: '1px solid var(--t-border)', borderRadius: 5, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-primary)' }}>
                        {regenerandoPdfId === c.id ? '…' : '🔄 PDF'}
                      </button>
                    )}
                    <button onClick={e => revertirCruce(c, e)}
                      title="Revertir cruce"
                      style={{ padding: '3px 8px', fontSize: 11, border: '1px solid #ef444455', borderRadius: 5, cursor: 'pointer', background: 'transparent', color: '#ef4444' }}>
                      ↺ Revertir
                    </button>
                  </td>
                </tr>
                {expandedCruce === c.id && (
                  <tr style={{ borderBottom: '1px solid var(--t-border)' }}>
                    <td colSpan={9} style={{ padding: '4px 10px 14px 30px', background: 'var(--t-bg-inner)' }}>
                      {c.grupo_numero && (
                        <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginBottom: 6 }}>
                          <span style={{ fontWeight: 600, color: 'var(--t-text-primary)' }}>Cruce: </span>
                          {c.grupo_numero}
                          {c.grupo_pdf_url && (
                            <a href={`${API_BASE}/prestamos/soporte/${c.grupo_pdf_url}`} target="_blank" rel="noreferrer"
                              style={{ marginLeft: 8, color: 'var(--t-accent)' }}>📄 Ver PDF del cruce</a>
                          )}
                        </div>
                      )}
                      <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginBottom: 10 }}>
                        <span style={{ fontWeight: 600, color: 'var(--t-text-primary)' }}>Descripción: </span>
                        {c.observaciones || c.grupo_observaciones || 'Sin descripción'}
                      </div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--t-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>
                        Items cruzados
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr>
                            {['Código','Producto','Cantidad'].map(h => (
                              <th key={h} style={{ padding: '4px 8px', textAlign: 'left', color: 'var(--t-text-muted)', fontWeight: 600, borderBottom: '1px solid var(--t-border)' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            // OJO: antes esta tabla mostraba siempre
                            // c.devolucion_items (el detalle completo del
                            // documento de la devolución), sin importar lo
                            // que realmente se haya cruzado en ESTE par
                            // puntual — así que aunque items_cruzados ya
                            // estuviera bien corregido, acá seguía
                            // apareciendo el total crudo completo. Debe
                            // usar items_cruzados (lo real de este par)
                            // primero, igual que en el resto del sistema.
                            const itemsMostrar = (c.items_cruzados !== null && c.items_cruzados !== undefined)
                              ? c.items_cruzados
                              : (c.devolucion_items || []);
                            if (itemsMostrar.length === 0) {
                              return <tr><td colSpan={3} style={{ padding: '6px 8px', color: 'var(--t-text-muted)' }}>Sin items registrados</td></tr>;
                            }
                            return itemsMostrar.map((item, ix) => (
                              <tr key={`${item.codigo}_${item.codigo_prestamo || ''}_${ix}`}>
                                <td style={{ padding: '4px 8px', color: 'var(--t-text-primary)', fontFamily: 'monospace' }}>{item.codigo}</td>
                                <td style={{ padding: '4px 8px', color: 'var(--t-text-primary)' }}>
                                  {item.nombre}
                                  {etiquetaCruceManual(item) && <div style={{ fontSize: 11, color: '#3b82f6' }}>{etiquetaCruceManual(item)}</div>}
                                </td>
                                <td style={{ padding: '4px 8px', color: 'var(--t-text-muted)' }}>{item.cantidad}</td>
                              </tr>
                            ));
                          })()}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}
      {editandoCruce && (
        <Modal onClose={() => setEditandoCruce(null)} titulo={`Editar cruce ${editandoCruce.grupo_numero || ''}`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 380 }}>
            <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>
              {editandoCruce.prestamo_doc} ↔ {editandoCruce.devolucion_doc}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(editandoCruce.estado_prestamo).bg, color: badgeEstado(editandoCruce.estado_prestamo).color }}>
                préstamo: {badgeEstado(editandoCruce.estado_prestamo).label}
              </span>
              <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(editandoCruce.estado_devolucion).bg, color: badgeEstado(editandoCruce.estado_devolucion).color }}>
                devolución: {badgeEstado(editandoCruce.estado_devolucion).label}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>
              El estado se recalcula automáticamente a partir de las cantidades de abajo — no es editable directamente.
              {!editandoCruce.items_cruzados && (
                <><br /><strong style={{ color: '#f59e0b' }}>⚠ Este cruce es anterior a la asignación exacta por producto</strong>: las cantidades de abajo son una aproximación inicial — revísalas antes de guardar.</>
              )}
            </div>

            {/* Referencia lado a lado: productos tal como están en cada
                documento original (préstamo y devolución), para poder
                comparar códigos/nombres de un vistazo — por ejemplo, para
                detectar cuando es el mismo insumo con código distinto en
                cada documento. Es solo informativo: lo que realmente se
                guarda es la tabla editable de abajo. */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 160px', minWidth: 160 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Productos del préstamo {editandoCruce.prestamo_doc}
                </div>
                {(editandoCruce.prestamo_items || []).length === 0 && (
                  <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Sin productos</div>
                )}
                {(editandoCruce.prestamo_items || []).map((it, i) => (
                  <div key={i} style={{ fontSize: 11, padding: '4px 6px', background: 'var(--t-bg-inner)', borderRadius: 5, marginBottom: 3 }}>
                    <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{it.codigo}</span> — {it.nombre}{' '}
                    <span style={{ color: 'var(--t-text-muted)' }}>({it.cantidad})</span>
                  </div>
                ))}
              </div>
              <div style={{ flex: '1 1 160px', minWidth: 160 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Productos de la devolución {editandoCruce.devolucion_doc}
                </div>
                {(editandoCruce.devolucion_items || []).length === 0 && (
                  <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Sin productos</div>
                )}
                {(editandoCruce.devolucion_items || []).map((it, i) => (
                  <div key={i} style={{ fontSize: 11, padding: '4px 6px', background: 'var(--t-bg-inner)', borderRadius: 5, marginBottom: 3 }}>
                    <span style={{ fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{it.codigo}</span> — {it.nombre}{' '}
                    <span style={{ color: 'var(--t-text-muted)' }}>({it.cantidad})</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500 }}>Productos y cantidades cruzadas en este par</label>
              <div style={{ marginTop: 6, border: '1px solid var(--t-border)', borderRadius: 8, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'var(--t-bg-inner)', textAlign: 'left', color: 'var(--t-text-muted)' }}>
                      <th style={{ padding: '6px 8px' }}>Código</th>
                      <th style={{ padding: '6px 8px' }}>Producto</th>
                      <th style={{ padding: '6px 8px', width: 90 }}>Cantidad</th>
                      <th style={{ padding: '6px 8px', width: 30 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {editItems.length === 0 && (
                      <tr><td colSpan={4} style={{ padding: 12, textAlign: 'center', color: 'var(--t-text-muted)' }}>Sin productos — se eliminarán todos si guardas así.</td></tr>
                    )}
                    {editItems.map((it, idx) => (
                      <tr key={`${it.codigo}_${it.codigo_prestamo || ''}_${idx}`} style={{ borderTop: '1px solid var(--t-border)' }}>
                        <td style={{ padding: '5px 8px' }}>{it.codigo}</td>
                        <td style={{ padding: '5px 8px' }}>
                          {it.nombre}
                          {etiquetaCruceManual(it) && <div style={{ fontSize: 11, color: '#3b82f6' }}>{etiquetaCruceManual(it)}</div>}
                        </td>
                        <td style={{ padding: '5px 8px' }}>
                          <input type="number" min="0" value={it.cantidad}
                            onChange={e => actualizarCantidadEditItem(idx, e.target.value)}
                            style={{ width: '100%', padding: '4px 6px', border: '1px solid var(--t-border)', borderRadius: 5, fontSize: 12, background: 'var(--t-bg-card)', color: 'var(--t-text-primary)', boxSizing: 'border-box' }} />
                        </td>
                        <td style={{ padding: '5px 8px', textAlign: 'center' }}>
                          <button onClick={() => quitarEditItem(idx)} title="Quitar este producto del cruce"
                            style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', fontSize: 14 }}>
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 4 }}>
                Corrige aquí la cantidad que realmente le corresponde a este préstamo de cada producto. Al guardar, se recalcula el saldo pendiente del préstamo y de la devolución con estas cantidades — no hace falta revertir el cruce.
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--t-text-muted)', fontWeight: 500 }}>Observaciones</label>
              <input value={editObs} onChange={e => setEditObs(e.target.value)}
                style={{ display: 'block', width: '100%', marginTop: 5, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', boxSizing: 'border-box' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button onClick={() => setEditandoCruce(null)}
                style={{ padding: '8px 16px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-primary)' }}>
                Cancelar
              </button>
              <button onClick={guardarEdicionCruce} disabled={guardandoEdicion}
                style={{ padding: '8px 18px', border: 'none', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-accent)', color: '#fff', fontWeight: 500 }}>
                {guardandoEdicion ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {editandoDocumento && (
        <Modal onClose={() => setEditandoDocumento(null)} titulo={`Editar movimiento — ${editandoDocumento.documento_contable}`}>
          <FormEditarMovimiento
            movimiento={editandoDocumento}
            clinicas={clinicas}
            productos={productos}
            onSaved={() => { setEditandoDocumento(null); onRefresh(); }}
            onCancel={() => setEditandoDocumento(null)}
          />
        </Modal>
      )}
    </div>
  );
}

// ─── KÁRDEX POR PRODUCTO ──────────────────────────────────────────────────
// Saldo de un producto prestado/devuelto, calculado directamente de las
// cantidades reales (documentos de préstamo vs. documentos de devolución),
// sin depender de cómo quedaron armados los cruces. Es la fuente de verdad
// para "¿cuánto va pendiente de este producto en total?".
// ─── TAB KÁRDEX ─────────────────────────────────────────────────────────────
function TabKardex({ prestamos, productos, clinicas }) {
  const [busqueda, setBusqueda] = React.useState('');
  const [codigoSel, setCodigoSel] = React.useState(null);
  const [tipoMov, setTipoMov] = React.useState('otorgados'); // otorgados (EPO→IDP) | recibidos (IPE→ED)
  const [clinicaSel, setClinicaSel] = React.useState('todas');

  // Catálogo de productos para buscar: prioriza el maestro de productos,
  // pero también incluye cualquier código que aparezca en los documentos
  // aunque no esté en el maestro.
  const catalogo = React.useMemo(() => {
    const mapa = {};
    (productos || []).forEach(p => { mapa[p.codigo] = p.nombre; });
    (prestamos || []).forEach(p => (p.items || []).forEach(i => {
      if (i.codigo && !mapa[i.codigo]) mapa[i.codigo] = i.nombre || '';
    }));
    return Object.entries(mapa).map(([codigo, nombre]) => ({ codigo, nombre }));
  }, [productos, prestamos]);

  const sugerencias = React.useMemo(() => {
    if (!busqueda.trim()) return [];
    const q = busqueda.toLowerCase();
    return catalogo.filter(p => p.codigo.toLowerCase().includes(q) || (p.nombre || '').toLowerCase().includes(q)).slice(0, 12);
  }, [busqueda, catalogo]);

  const nombreSel = catalogo.find(p => p.codigo === codigoSel)?.nombre || '';

  const tipoSalida  = tipoMov === 'otorgados' ? 'egreso'            : 'ingreso';
  const tipoEntrada = tipoMov === 'otorgados' ? 'devolucion_ingreso' : 'devolucion_egreso';

  const movimientos = React.useMemo(() => {
    if (!codigoSel) return [];
    const filas = [];
    (prestamos || []).forEach(p => {
      if (clinicaSel !== 'todas' && p.clinica_nombre !== clinicaSel) return;
      const item = (p.items || []).find(i => i.codigo === codigoSel);
      if (!item || !Number(item.cantidad)) return;
      const precio = Number(item.precio_unitario || 0);
      if (p.tipo === tipoSalida) {
        filas.push({
          fecha: p.fecha, documento: p.documento_contable, clinica: p.clinica_nombre,
          movimiento: tipoMov === 'otorgados' ? 'Préstamo otorgado' : 'Préstamo recibido',
          entra: Number(item.cantidad), sale: 0, precio,
          entraValor: Number(item.cantidad) * precio, saleValor: 0,
        });
      } else if (p.tipo === tipoEntrada) {
        filas.push({
          fecha: p.fecha, documento: p.documento_contable, clinica: p.clinica_nombre,
          movimiento: tipoMov === 'otorgados' ? 'Devolución recibida' : 'Devolución entregada',
          entra: 0, sale: Number(item.cantidad), precio,
          entraValor: 0, saleValor: Number(item.cantidad) * precio,
        });
      }
    });
    filas.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || a.documento.localeCompare(b.documento));
    let saldo = 0, saldoValor = 0;
    return filas.map(f => {
      saldo += f.entra - f.sale;
      saldoValor += f.entraValor - f.saleValor;
      return { ...f, saldo, saldoValor };
    });
  }, [prestamos, codigoSel, clinicaSel, tipoSalida, tipoEntrada, tipoMov]);

  const totalPrestado = movimientos.reduce((s, m) => s + m.entra, 0);
  const totalDevuelto = movimientos.reduce((s, m) => s + m.sale, 0);
  const saldoFinal = totalPrestado - totalDevuelto;
  const valorTotalPrestado = movimientos.reduce((s, m) => s + m.entraValor, 0);
  const valorTotalDevuelto = movimientos.reduce((s, m) => s + m.saleValor, 0);
  const valorSaldoFinal = valorTotalPrestado - valorTotalDevuelto;

  // Últimos productos consultados en esta sesión (no se guarda entre
  // recargas — es solo un atajo mientras se navega). Se actualiza cada vez
  // que se elige un producto, sea por búsqueda o por un acceso rápido.
  const [busquedasRecientes, setBusquedasRecientes] = React.useState([]);
  function seleccionarProducto(codigo, nombre, tm) {
    setTipoMov(tm);
    setCodigoSel(codigo);
    setBusqueda('');
    setBusquedasRecientes(prev => {
      const sinDuplicado = prev.filter(r => !(r.codigo === codigo && r.tipoMov === tm));
      return [{ codigo, nombre, tipoMov: tm }, ...sinDuplicado].slice(0, 5);
    });
  }

  // Accesos rápidos para la pantalla de inicio (antes de elegir un
  // producto): saldo neto global por código y tipo de movimiento — mismo
  // criterio que el resto del kárdex (todo prestado - todo devuelto, sin
  // depender de cruces formales) — y, de paso, el mismo cálculo agrupado
  // por clínica para dar accesos rápidos también por clínica, además de un
  // valor total pendiente $ como KPI de la pantalla de inicio.
  const { topPendientesGlobal, topPendientesPorValor, valorPendienteTotal, pendientePorClinica } = React.useMemo(() => {
    const porCodigo = {};        // "tipoMov|codigo" -> {...}
    const porClinicaCodigo = {}; // "clinica|tipoMov|codigo" -> {...}

    ['otorgados', 'recibidos'].forEach(tm => {
      const tSalida = tm === 'otorgados' ? 'egreso' : 'ingreso';
      const tEntrada = tm === 'otorgados' ? 'devolucion_ingreso' : 'devolucion_egreso';
      (prestamos || []).forEach(p => {
        const esSalida = p.tipo === tSalida, esEntrada = p.tipo === tEntrada;
        if (!esSalida && !esEntrada) return;
        const clinica = p.clinica_nombre || '—';
        (p.items || []).forEach(it => {
          if (!it.codigo) return;
          const keyG = `${tm}|${it.codigo}`;
          if (!porCodigo[keyG]) porCodigo[keyG] = { codigo: it.codigo, nombre: it.nombre, tipoMov: tm, prestado: 0, devuelto: 0, precio: 0, fechaPrecio: '' };
          const keyC = `${clinica}|${tm}|${it.codigo}`;
          if (!porClinicaCodigo[keyC]) porClinicaCodigo[keyC] = { clinica, prestado: 0, devuelto: 0, precio: 0 };

          if (esSalida) {
            porCodigo[keyG].prestado += Number(it.cantidad || 0);
            porClinicaCodigo[keyC].prestado += Number(it.cantidad || 0);
            if (Number(it.precio_unitario || 0) > 0 && (!porCodigo[keyG].fechaPrecio || String(p.fecha) > porCodigo[keyG].fechaPrecio)) {
              porCodigo[keyG].precio = Number(it.precio_unitario);
              porCodigo[keyG].fechaPrecio = String(p.fecha || '');
            }
            if (Number(it.precio_unitario || 0) > 0) porClinicaCodigo[keyC].precio = Number(it.precio_unitario);
          } else {
            porCodigo[keyG].devuelto += Number(it.cantidad || 0);
            porClinicaCodigo[keyC].devuelto += Number(it.cantidad || 0);
          }
        });
      });
    });

    const pendientesGlobalCompleto = Object.values(porCodigo)
      .map(m => ({ ...m, pendiente: m.prestado - m.devuelto }))
      .filter(m => m.pendiente > 0);

    const valorTotal = pendientesGlobalCompleto.reduce((s, m) => s + m.pendiente * m.precio, 0);

    const valorPorClinica = {};
    Object.values(porClinicaCodigo).forEach(m => {
      const pend = m.prestado - m.devuelto;
      if (pend <= 0) return;
      valorPorClinica[m.clinica] = (valorPorClinica[m.clinica] || 0) + pend * (m.precio || 0);
    });
    const clinicasTop = Object.entries(valorPorClinica)
      .map(([clinica, valor]) => ({ clinica, valor }))
      .filter(c => c.valor > 0)
      .sort((a, b) => b.valor - a.valor)
      .slice(0, 6);

    return {
      topPendientesGlobal: pendientesGlobalCompleto.sort((a, b) => b.pendiente - a.pendiente).slice(0, 8),
      // Mismo conjunto de productos, pero ordenado por VALOR en vez de
      // cantidad — un producto con pocas unidades pero un precio corrupto
      // (mal digitado) puede no aparecer en el top por cantidad, pero sí
      // domina el total en $, así que este listado ayuda a encontrarlo.
      topPendientesPorValor: [...pendientesGlobalCompleto].sort((a, b) => (b.pendiente * b.precio) - (a.pendiente * a.precio)).slice(0, 8),
      valorPendienteTotal: valorTotal,
      pendientePorClinica: clinicasTop,
    };
  }, [prestamos]);

  // Actividad reciente (últimos documentos registrados, de cualquier tipo),
  // como referencia de contexto en la pantalla de inicio.
  const actividadReciente = React.useMemo(() => {
    return (prestamos || [])
      .filter(p => p.fecha)
      .slice()
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
      .slice(0, 6);
  }, [prestamos]);

  const etiquetaTipoDoc = { egreso: 'EPO', ingreso: 'IPE', devolucion_ingreso: 'IDP', devolucion_egreso: 'ED' };

  const inputS = { width: '100%', padding: '7px 10px', borderRadius: 6, border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', fontSize: 13, boxSizing: 'border-box' };

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--t-text-primary)' }}>📒 Kárdex por producto</div>
        <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginTop: 2 }}>
          Saldo real por producto: todo lo prestado menos todo lo devuelto, sin depender de si cada devolución quedó formalmente cruzada.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        {['otorgados','recibidos'].map(t => (
          <button key={t} onClick={() => setTipoMov(t)} style={{
            padding: '6px 14px', borderRadius: 6, fontSize: 12, cursor: 'pointer',
            background: tipoMov === t ? 'var(--t-accent)' : 'var(--t-bg-inner)',
            color: tipoMov === t ? '#fff' : 'var(--t-text-primary)',
            border: '1px solid var(--t-border)', fontWeight: tipoMov === t ? 600 : 400,
          }}>{t === 'otorgados' ? 'Préstamos que otorgamos (EPO/IDP)' : 'Préstamos que recibimos (IPE/ED)'}</button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <input value={codigoSel ? `${codigoSel} — ${nombreSel}` : busqueda}
            onChange={e => { setCodigoSel(null); setBusqueda(e.target.value); }}
            placeholder="Buscar producto por código o nombre…" style={inputS} />
          {!codigoSel && sugerencias.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 5, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 6, maxHeight: 220, overflowY: 'auto', marginTop: 2 }}>
              {sugerencias.map(p => (
                <div key={p.codigo} onClick={() => seleccionarProducto(p.codigo, p.nombre, tipoMov)}
                  style={{ padding: '7px 10px', fontSize: 12, cursor: 'pointer', borderBottom: '1px solid var(--t-border)' }}>
                  <span style={{ fontFamily: 'monospace', color: 'var(--t-accent)' }}>{p.codigo}</span>{' — '}{p.nombre}
                </div>
              ))}
            </div>
          )}
        </div>
        <select value={clinicaSel} onChange={e => setClinicaSel(e.target.value)} style={{ ...inputS, flex: '0 0 200px' }}>
          <option value="todas">Todas las clínicas</option>
          {(clinicas || []).map(c => <option key={c.id || c.nombre} value={c.nombre}>{c.nombre}</option>)}
        </select>
      </div>

      {!codigoSel ? (
        <div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220, background: 'var(--t-bg-card)', border: '1px solid #f59e0b', borderRadius: 8, padding: '12px 14px' }}>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Valor total pendiente (todos los productos)</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: '#f59e0b' }}>{fmt(valorPendienteTotal)}</div>
            </div>
          </div>

          <div style={{ textAlign: 'center', padding: '8px 10px 8px', color: 'var(--t-text-muted)', fontSize: 13 }}>
            Busca un producto arriba para ver su kárdex completo (todo lo prestado y devuelto, con saldo acumulado).
          </div>

          {busquedasRecientes.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Buscados recientemente
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {busquedasRecientes.map(r => (
                  <div key={`${r.tipoMov}|${r.codigo}`} onClick={() => seleccionarProducto(r.codigo, r.nombre, r.tipoMov)}
                    style={{ fontSize: 12, padding: '5px 10px', borderRadius: 14, background: 'var(--t-bg-inner)', border: '1px solid var(--t-border)', cursor: 'pointer', color: 'var(--t-text-primary)' }}>
                    <span style={{ fontFamily: 'monospace', color: 'var(--t-accent)' }}>{r.codigo}</span> — {r.nombre}
                  </div>
                ))}
              </div>
            </div>
          )}

          {pendientePorClinica.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Acceso rápido — clínicas con mayor valor pendiente
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {pendientePorClinica.map(c => (
                  <div key={c.clinica} onClick={() => setClinicaSel(c.clinica)}
                    title="Filtra el kárdex a esta clínica — luego busca el producto que quieras ver"
                    style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                      background: clinicaSel === c.clinica ? 'var(--t-accent)' : 'var(--t-bg-card)',
                      color: clinicaSel === c.clinica ? '#fff' : 'var(--t-text-primary)',
                      border: '1px solid var(--t-border)' }}>
                    <span>{c.clinica}</span>
                    <span style={{ fontWeight: 700, color: clinicaSel === c.clinica ? '#fff' : '#f59e0b' }}>{fmt(c.valor)}</span>
                  </div>
                ))}
              </div>
              {clinicaSel !== 'todas' && (
                <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginTop: 6 }}>
                  Filtro activo: <b>{clinicaSel}</b>. <span onClick={() => setClinicaSel('todas')} style={{ cursor: 'pointer', textDecoration: 'underline' }}>Quitar filtro</span>
                </div>
              )}
            </div>
          )}

          {topPendientesGlobal.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Acceso rápido — productos con mayor saldo pendiente
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {topPendientesGlobal.map(p => (
                  <div key={`${p.tipoMov}|${p.codigo}`}
                    onClick={() => seleccionarProducto(p.codigo, p.nombre, p.tipoMov)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, cursor: 'pointer' }}>
                    <span style={{ fontFamily: 'monospace', color: 'var(--t-accent)', fontSize: 12, minWidth: 90 }}>{p.codigo}</span>
                    <span style={{ flex: 1, fontSize: 13, color: 'var(--t-text-primary)' }}>{p.nombre}</span>
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: 'var(--t-bg-inner)', color: 'var(--t-text-muted)' }}>
                      {p.tipoMov === 'otorgados' ? 'EPO/IDP' : 'IPE/ED'}
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#f59e0b' }}>pendiente: {p.pendiente}</span>
                    <span style={{ fontSize: 12, color: '#f59e0b', minWidth: 90, textAlign: 'right' }}>{fmt(p.pendiente * p.precio)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {topPendientesPorValor.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Acceso rápido — productos con mayor VALOR pendiente
              </div>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 8 }}>
                Ordenado por dinero, no por cantidad — útil para detectar un precio mal digitado en algún documento (pocas unidades pero un valor total desproporcionado).
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {topPendientesPorValor.map(p => (
                  <div key={`valor|${p.tipoMov}|${p.codigo}`}
                    onClick={() => seleccionarProducto(p.codigo, p.nombre, p.tipoMov)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, cursor: 'pointer' }}>
                    <span style={{ fontFamily: 'monospace', color: 'var(--t-accent)', fontSize: 12, minWidth: 90 }}>{p.codigo}</span>
                    <span style={{ flex: 1, fontSize: 13, color: 'var(--t-text-primary)' }}>{p.nombre}</span>
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: 'var(--t-bg-inner)', color: 'var(--t-text-muted)' }}>
                      {p.tipoMov === 'otorgados' ? 'EPO/IDP' : 'IPE/ED'}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>pendiente: {p.pendiente}</span>
                    <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>precio: {fmt(p.precio)}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#f59e0b', minWidth: 100, textAlign: 'right' }}>{fmt(p.pendiente * p.precio)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {actividadReciente.length > 0 && (
            <div style={{ marginTop: 22 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--t-text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Actividad reciente
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {actividadReciente.map(p => (
                  <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px', background: 'var(--t-bg-inner)', borderRadius: 8, fontSize: 12 }}>
                    <span style={{ color: 'var(--t-text-muted)', minWidth: 82 }}>{String(p.fecha).substring(0, 10)}</span>
                    <span style={{ fontWeight: 600, color: 'var(--t-text-primary)', minWidth: 90 }}>{p.documento_contable}</span>
                    <span style={{ fontSize: 11, padding: '1px 7px', borderRadius: 8, background: 'var(--t-bg-card)', color: 'var(--t-text-muted)' }}>
                      {etiquetaTipoDoc[p.tipo] || p.tipo}
                    </span>
                    <span style={{ flex: 1, color: 'var(--t-text-muted)' }}>{p.clinica_nombre}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <button onClick={() => setCodigoSel(null)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', marginTop: 10, border: '1px solid var(--t-border)', borderRadius: 6, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', fontSize: 12 }}>
            ← Volver al inicio
          </button>
          <div style={{ display: 'flex', gap: 10, margin: '14px 0', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 150, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, padding: 10, textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Total prestado</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--t-text-primary)' }}>{totalPrestado}</div>
              <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginTop: 2 }}>{fmt(valorTotalPrestado)}</div>
            </div>
            <div style={{ flex: 1, minWidth: 150, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, padding: 10, textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Total devuelto</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--t-text-primary)' }}>{totalDevuelto}</div>
              <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginTop: 2 }}>{fmt(valorTotalDevuelto)}</div>
            </div>
            <div style={{ flex: 1, minWidth: 150, background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, padding: 10, textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Saldo pendiente</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: saldoFinal > 0 ? '#f59e0b' : '#22c55e' }}>{saldoFinal}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: saldoFinal > 0 ? '#f59e0b' : '#22c55e', marginTop: 2 }}>{fmt(valorSaldoFinal)}</div>
            </div>
          </div>

          {movimientos.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--t-text-muted)', fontSize: 13 }}>
              No hay movimientos de este producto{clinicaSel !== 'todas' ? ' en esta clínica' : ''}.
            </div>
          ) : (
            <div style={{ maxHeight: 340, overflow: 'auto', border: '1px solid var(--t-border)', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: 'var(--t-bg-card)' }}>
                    {['Fecha','Documento','Clínica','Movimiento','Entra','Sale','Saldo','Valor entra','Valor sale','Saldo $'].map(h => (
                      <th key={h} style={{ padding: '7px 9px', whiteSpace: 'nowrap', textAlign: ['Entra','Sale','Saldo','Valor entra','Valor sale','Saldo $'].includes(h) ? 'right' : 'left', color: 'var(--t-text-muted)', fontWeight: 600, position: 'sticky', top: 0, background: 'var(--t-bg-card)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {movimientos.map((m, i) => (
                    <tr key={i} style={{ borderTop: '1px solid var(--t-border)' }}>
                      <td style={{ padding: '6px 9px', color: 'var(--t-text-muted)' }}>{(m.fecha || '').substring(0,10)}</td>
                      <td style={{ padding: '6px 9px', color: 'var(--t-text-primary)', fontWeight: 600 }}>{m.documento}</td>
                      <td style={{ padding: '6px 9px', color: 'var(--t-text-muted)' }}>{m.clinica}</td>
                      <td style={{ padding: '6px 9px' }}>{m.movimiento}</td>
                      <td style={{ padding: '6px 9px', textAlign: 'right', color: '#22c55e' }}>{m.entra > 0 ? `+${m.entra}` : ''}</td>
                      <td style={{ padding: '6px 9px', textAlign: 'right', color: '#ef4444' }}>{m.sale > 0 ? `-${m.sale}` : ''}</td>
                      <td style={{ padding: '6px 9px', textAlign: 'right', fontWeight: 700, color: 'var(--t-text-primary)' }}>{m.saldo}</td>
                      <td style={{ padding: '6px 9px', textAlign: 'right', color: '#22c55e', whiteSpace: 'nowrap' }}>{m.entraValor > 0 ? fmt(m.entraValor) : ''}</td>
                      <td style={{ padding: '6px 9px', textAlign: 'right', color: '#ef4444', whiteSpace: 'nowrap' }}>{m.saleValor > 0 ? fmt(m.saleValor) : ''}</td>
                      <td style={{ padding: '6px 9px', textAlign: 'right', fontWeight: 700, color: 'var(--t-text-primary)', whiteSpace: 'nowrap' }}>{fmt(m.saldoValor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── TAB PRODUCTOS ──────────────────────────────────────────────────────────────

// ─── TAB SOPORTES PENDIENTES ────────────────────────────────────────────────
// PDFs de carga masiva que no encontraron un documento con quién emparejar
// en el momento de subirlos. Antes se perdían silenciosamente; ahora quedan
// guardados aquí para poder verlos/descargarlos y reintentar el emparejado
// (por ejemplo, justo después de subir el Excel masivo que trae los
// documentos que antes faltaban) con el botón "Sincronizar soportes".
function TabSoportesPendientes({ onRefresh }) {
  const [pendientes, setPendientes] = React.useState([]);
  const [cargando, setCargando] = React.useState(true);
  const [sincronizando, setSincronizando] = React.useState(false);
  const [subiendo, setSubiendo] = React.useState(false);
  const [error, setError] = React.useState('');

  async function cargar() {
    setCargando(true);
    try {
      const data = await apiFetch('/prestamos/soportes-pendientes');
      setPendientes(data || []);
    } catch (err) {
      setError('Error cargando soportes pendientes: ' + err.message);
    }
    setCargando(false);
  }

  React.useEffect(() => { cargar(); }, []);

  async function subirPdfs(fileList) {
    const files = Array.from(fileList || []).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (files.length === 0) return;
    setSubiendo(true);
    setError('');
    try {
      const data = await subirSoportesEnTandas(files);
      const adjuntados = data.adjuntados || [];
      if (adjuntados.length > 0) {
        window.alert(`${adjuntados.length} archivo(s) encontraron documento y se adjuntaron de una vez:\n${adjuntados.slice(0, 40).map(a => `• ${a.archivo} → ${a.documento}`).join('\n')}${adjuntados.length > 40 ? `\n… y ${adjuntados.length - 40} más` : ''}`);
        onRefresh && onRefresh();
      }
      await cargar();
    } catch (err) {
      setError('Error subiendo PDFs: ' + err.message);
    }
    setSubiendo(false);
  }

  async function sincronizar() {
    setSincronizando(true);
    setError('');
    try {
      const data = await apiFetch('/prestamos/soportes-pendientes/sincronizar', { method: 'POST' });
      const adjuntados = data.adjuntados || [];
      setPendientes(data.pendientes || []);
      window.alert(adjuntados.length > 0
        ? `✓ ${adjuntados.length} soporte(s) encontraron su documento y se adjuntaron:\n${adjuntados.map(a => `• ${a.archivo} → ${a.documento}`).join('\n')}`
        : 'Ningún soporte pendiente encontró documento todavía.');
      if (adjuntados.length > 0) onRefresh && onRefresh();
    } catch (err) {
      setError('Error sincronizando: ' + err.message);
    }
    setSincronizando(false);
  }

  async function eliminar(id, nombre) {
    if (!window.confirm(`¿Eliminar "${nombre}" de soportes pendientes? No se podrá recuperar.`)) return;
    try {
      await apiFetch(`/prestamos/soportes-pendientes/${id}`, { method: 'DELETE' });
      setPendientes(prev => prev.filter(p => p.id !== id));
    } catch (err) {
      alert('Error eliminando: ' + err.message);
    }
  }

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--t-text-primary)' }}>📥 Soportes pendientes</div>
        <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginTop: 2 }}>
          PDFs subidos por lote (desde Movimientos o aquí mismo) que no encontraron un documento con quién emparejarse en su momento. No se pierden: quedan aquí hasta que exista el documento y los sincronices.
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <input id="pendientes-soporte-input" type="file" accept=".pdf" multiple style={{ display: 'none' }}
          onChange={e => { subirPdfs(e.target.files); e.target.value = ''; }} />
        <button onClick={() => document.getElementById('pendientes-soporte-input').click()}
          disabled={subiendo}
          style={{ padding: '7px 13px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: subiendo ? 'default' : 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', opacity: subiendo ? 0.6 : 1 }}>
          {subiendo ? 'Subiendo…' : '📎 Subir PDFs por lote'}
        </button>
        <button onClick={sincronizar} disabled={sincronizando || pendientes.length === 0}
          style={{ padding: '7px 13px', border: '1px solid var(--t-accent)', borderRadius: 7, fontSize: 13, cursor: (sincronizando || pendientes.length === 0) ? 'default' : 'pointer', background: 'transparent', color: 'var(--t-accent)', opacity: (sincronizando || pendientes.length === 0) ? 0.5 : 1 }}>
          {sincronizando ? 'Sincronizando…' : '🔄 Sincronizar soportes'}
        </button>
      </div>

      {error && <div style={{ color: '#ef4444', fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {cargando ? (
        <div style={{ textAlign: 'center', padding: 30, color: 'var(--t-text-muted)', fontSize: 13 }}>Cargando…</div>
      ) : pendientes.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 30, color: 'var(--t-text-muted)', fontSize: 13 }}>
          No hay soportes pendientes. Todos los PDFs subidos encontraron su documento. ✅
        </div>
      ) : (
        <div style={{ border: '1px solid var(--t-border)', borderRadius: 8, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--t-bg-card)' }}>
                {['Archivo', 'Subido el', 'Ver / Descargar', ''].map(h => (
                  <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontSize: 11, color: 'var(--t-text-muted)', fontWeight: 600 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pendientes.map(p => (
                <tr key={p.id} style={{ borderTop: '1px solid var(--t-border)' }}>
                  <td style={{ padding: '8px 10px', color: 'var(--t-text-primary)' }}>{p.nombre_archivo}</td>
                  <td style={{ padding: '8px 10px', color: 'var(--t-text-muted)' }}>{String(p.fecha_subida).substring(0, 10)}</td>
                  <td style={{ padding: '8px 10px' }}>
                    <a href={`${API_BASE}/prestamos/soporte/${p.soporte_url}`} target="_blank" rel="noreferrer" style={{ color: 'var(--t-accent)' }}>📄 Ver</a>
                  </td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>
                    <button onClick={() => eliminar(p.id, p.nombre_archivo)}
                      style={{ padding: '4px 10px', border: '1px solid #ef4444', borderRadius: 6, fontSize: 11, cursor: 'pointer', background: 'transparent', color: '#ef4444' }}>
                      🗑 Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TabProductos({ productos: productosProp, prestamos = [], onRefresh }) {
  const [busqueda,        setBusqueda]        = useState('');
  const [filtroCat,       setFiltroCat]        = useState('');
  const [saving,          setSaving]          = useState('');
  const [progreso,        setProgreso]        = React.useState(0);
  const [productosLocales, setProductosLocales] = useState(productosProp);
  const [editandoId,      setEditandoId]      = React.useState(null);
  const [editCategoria,   setEditCategoria]   = React.useState('');
  const [editCuenta,      setEditCuenta]      = React.useState('');
  const [guardandoEdicion,setGuardandoEdicion]= React.useState(false);
  const [sincronizando,   setSincronizando]   = React.useState(false);

  // Lista de categorías para los desplegables: solo las que ya existen de
  // verdad en el catálogo (subidas por Excel) — nada de una lista fija
  // aparte, para no duplicar la misma categoría con distinto texto/mayúsculas
  // (ej. "Complementos nutricionales" vs "COMPLEMENTOS NUTRICIONALES").
  const OPCIONES_CATEGORIA = React.useMemo(() => {
    return Array.from(new Set(productosLocales.map(p => p.categoria).filter(Boolean))).sort();
  }, [productosLocales]);

  function abrirEdicionCategoria(p) {
    setEditandoId(p.id);
    setEditCategoria(p.categoria || '');
    setEditCuenta(p.cuenta_contable || '');
  }

  async function guardarCategoria(id) {
    setGuardandoEdicion(true);
    try {
      const actualizado = await apiFetch(`/prestamos/productos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoria: editCategoria, cuenta_contable: editCuenta }),
      });
      setProductosLocales(prev => prev.map(p => p.id === id ? actualizado : p));
      setEditandoId(null);
      // Empuja la corrección hacia los documentos ya existentes de una vez,
      // para que Resumen/Dashboard/Historial de Cruces queden consistentes
      // sin un paso manual aparte.
      await apiFetch('/prestamos/sincronizar-categorias', { method: 'POST' });
      if (onRefresh) onRefresh();
    } catch (err) {
      alert('Error guardando categoría: ' + err.message);
    }
    setGuardandoEdicion(false);
  }

  // ── Banner persistente de "productos sin categoría" ───────────────────
  // A diferencia de la tabla de abajo (que solo muestra lo que YA está en
  // el catálogo prestamo_productos), este banner recorre TODOS los
  // documentos de préstamo para encontrar códigos que nunca se dieron de
  // alta en el catálogo — por eso hoy "no aparecían en Productos" aunque
  // sí existieran como ítems dentro de algún préstamo. Se agrupan por
  // código (sin duplicar), y el banner no desaparece hasta que todos
  // tengan categoría asignada.
  const catalogoPorCodigo = React.useMemo(() => {
    const m = {};
    productosLocales.forEach(p => { if (p.codigo) m[p.codigo] = p; });
    return m;
  }, [productosLocales]);

  const productosSinCategoria = React.useMemo(() => {
    const vistos = {};
    (prestamos || []).forEach(doc => (doc.items || []).forEach(item => {
      if (!item.codigo) return;
      const enCatalogo = catalogoPorCodigo[item.codigo];
      const tieneCategoria = enCatalogo?.categoria || item.categoria || getCategoriaFromCodigo(item.codigo)?.categoria;
      if (tieneCategoria) return;
      if (vistos[item.codigo]) {
        vistos[item.codigo].cantidad += Number(item.cantidad || 0);
        vistos[item.codigo].valor += Number(item.cantidad || 0) * Number(item.precio_unitario || 0);
      } else {
        vistos[item.codigo] = {
          codigo: item.codigo, nombre: item.nombre,
          unidad: item.unidad, precio_unitario: item.precio_unitario,
          cantidad: Number(item.cantidad || 0),
          valor: Number(item.cantidad || 0) * Number(item.precio_unitario || 0),
          productoId: enCatalogo?.id || null,
        };
      }
    }));
    return Object.values(vistos).sort((a, b) => b.valor - a.valor);
  }, [prestamos, catalogoPorCodigo]);

  const [categoriaBanner, setCategoriaBanner] = React.useState({}); // codigo -> categoría elegida
  const [guardandoBanner, setGuardandoBanner] = React.useState(null); // código en proceso de guardar

  async function guardarCategoriaBanner(item) {
    const categoria = categoriaBanner[item.codigo];
    if (!categoria) { alert('Elige una categoría de la lista antes de guardar.'); return; }
    setGuardandoBanner(item.codigo);
    try {
      if (item.productoId) {
        // Ya existe en el catálogo (pero sin categoría) — se actualiza.
        await apiFetch(`/prestamos/productos/${item.productoId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ categoria }),
        });
      } else {
        // Nunca se dio de alta en el catálogo — se crea ahora con los datos
        // que ya se conocen del documento donde aparece.
        await apiFetch('/prestamos/productos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            codigo: item.codigo, nombre: item.nombre, unidad: item.unidad,
            precio_unitario: item.precio_unitario, categoria,
          }),
        });
      }
      // Aplica de una vez a los documentos ya existentes.
      await apiFetch('/prestamos/sincronizar-categorias', { method: 'POST' });
      if (onRefresh) await onRefresh();
    } catch (err) {
      alert('Error guardando categoría: ' + err.message);
    }
    setGuardandoBanner(null);
  }

  // Aplica la categoría/cuenta contable ya corregidas en el catálogo hacia
  // los documentos de préstamo ya existentes (que guardan su propia copia
  // congelada por ítem) — sin esto, corregir el catálogo no cambia nada en
  // "Resumen" para los préstamos que ya estaban creados antes de la
  // corrección.
  async function sincronizarConPrestamos() {
    if (!window.confirm('¿Aplicar la categoría/cuenta contable del catálogo a todos los documentos de préstamo ya existentes (por código de producto)? Esto corrige retroactivamente "Otro" en Resumen para lo que ya está creado.')) return;
    setSincronizando(true);
    try {
      const r = await apiFetch('/prestamos/sincronizar-categorias', { method: 'POST' });
      alert(`Documentos revisados: ${r.documentos_revisados}.\nDocumentos actualizados: ${r.documentos_actualizados}.\nÍtems corregidos: ${r.items_actualizados}.`);
      onRefresh();
    } catch (err) {
      alert('Error sincronizando: ' + err.message);
    }
    setSincronizando(false);
  }

  const prevPropLen = useRef(productosProp.length);
  useEffect(() => {
    if (productosProp.length !== prevPropLen.current) {
      setProductosLocales(productosProp);
      prevPropLen.current = productosProp.length;
    }
  }, [productosProp]);

  const filtrados = productosLocales.filter(p => {
    const q      = busqueda.toLowerCase();
    const matchQ = !q       || p.codigo?.toLowerCase().includes(q) || p.nombre?.toLowerCase().includes(q);
    // Mismo criterio de categoría que se muestra en la tabla (catálogo
    // primero, tabla de prefijos como respaldo) — antes comparaba solo
    // contra la tabla de prefijos, que podía no coincidir con las opciones
    // reales del desplegable (que sí vienen de p.categoria).
    const catEfectiva = p.categoria || getCategoriaFromCodigo(p.codigo)?.categoria || '';
    const matchC = !filtroCat || catEfectiva === filtroCat;
    return matchQ && matchC;
  });

  async function cargarExcel(e) {
    const file = e.target.files[0];
    if (!file) return;
    setSaving('cargando');
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const wb   = XLSX.read(ev.target.result, { type: 'array' });
        const ws   = wb.Sheets[wb.SheetNames[0]];
        const data = XLSX.utils.sheet_to_json(ws);
        if (data.length > 0) console.log('HEADERS REALES:', Object.keys(data[0]), 'PRIMERA FILA:', data[0]);
        // Deduplicar por código
        const seen = new Set();
        const rows = data.map(row => {
          // Forzar código a string antes del padStart (puede venir como número desde Excel)
          const codigoRaw = row['Código'] || row['codigo'] || '';
          const codigo = String(codigoRaw).trim().padStart(10, '0');
          if (!codigo || codigo === '0000000000') return null;
          if (seen.has(codigo)) return null; // ignorar duplicados
          seen.add(codigo);
          // Leer cada columna de forma explícita sin fallback cruzado
          const nombre    = String(row['Nombre']          ?? row['nombre']          ?? '').trim();
          const unidad    = String(row['Unidad']          ?? row['unidad']          ?? '').trim();
          const precioRaw = row['Precio unitario']        ?? row['precio_unitario'] ?? 0;
          // Categoría y cuenta contable en su orden natural (columna con
          // columna) — la plantilla oficial ya trae 'Categoría' con el
          // nombre de categoría y 'Cuenta contable' con el código contable.
          const catRaw    = row['Categoría']              ?? row['Categoria']       ?? '';
          const cuentaRaw = row['Cuenta contable']        ?? row['cuenta_contable'] ?? '';
          const precio    = Number(String(precioRaw).replace(/[^0-9.]/g, '')) || 0;
          const catExcel    = String(catRaw).trim();
          const cuentaExcel = String(cuentaRaw).trim();
          if (!nombre) return null; // fila sin nombre se ignora
          return {
            codigo,
            nombre:          nombre.substring(0, 255),
            unidad:          unidad.substring(0, 50),
            precio_unitario: precio,
            categoria:       (catExcel    === 'NO APLICA' ? '' : catExcel).substring(0, 200),
            cuenta_contable: (cuentaExcel === 'NO APLICA' ? '' : cuentaExcel).substring(0, 50),
          };
        }).filter(Boolean);

        if (rows.length > 0) {
          // Limpiar tabla antes de recargar para evitar duplicados con distintos códigos
          await apiFetch('/prestamos/productos/clear', { method: 'DELETE' });
          // Enviar en lotes de 100 para evitar ERR_HTTP2_PROTOCOL_ERROR en Render
          const CHUNK = 50;
          const totalLotes = Math.ceil(rows.length / CHUNK);
          let actualizados = [];
          setProgreso(0);
          for (let i = 0; i < rows.length; i += CHUNK) {
            const chunk = rows.slice(i, i + CHUNK);
            actualizados = await apiFetch('/prestamos/productos/bulk', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ rows: chunk }),
            });
            setProgreso(Math.round(((i + CHUNK) / rows.length) * 100));
          }
          setProgreso(100);
          setProductosLocales(actualizados || []);
        }
        setSaving('listo'); setTimeout(() => { setSaving(''); setProgreso(0); }, 3000);
      } catch (err) {
        console.error('Error cargando Excel:', err);
        alert('ERROR: ' + err.message);
        setSaving('error');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function descargarPlantilla() {
    const ws = XLSX.utils.json_to_sheet([{
      'Código': '0101050001',
      'Nombre': 'Ejemplo producto',
      'Unidad': 'Tab',
      'Precio unitario': 8500,
      'Categoría': 'Medicamentos',
      'Cuenta contable': '14150501',
    }]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Productos');
    XLSX.writeFile(wb, 'plantilla_productos.xlsx');
  }

  const thS = { textAlign: 'left', padding: '8px 10px', fontSize: 11, color: 'var(--t-text-muted)', borderBottom: '1px solid var(--t-border)', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em' };
  const tdS = { padding: '9px 10px', borderBottom: '1px solid var(--t-border)', fontSize: 13 };

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={busqueda} onChange={e => setBusqueda(e.target.value)}
          placeholder='Buscar por código o nombre…'
          style={{ flex: 1, minWidth: 200, padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
        <select value={filtroCat} onChange={e => setFiltroCat(e.target.value)}
          style={{ padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          <option value=''>Todas las categorías</option>
          {[...new Set(productosLocales.map(p => p.categoria || getCategoriaFromCodigo(p.codigo)?.categoria).filter(Boolean))].sort().map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <label style={{ position: 'relative', padding: '7px 13px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: saving === 'cargando' ? 'var(--t-bg-card)' : 'var(--t-bg-inner)', color: 'var(--t-text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', minWidth: 130, display: 'inline-block', textAlign: 'center' }}>
          {saving === 'cargando' && progreso > 0 && (
            <span style={{ position: 'absolute', left: 0, top: 0, height: '100%', width: `${progreso}%`, background: 'var(--t-accent)', opacity: 0.25, transition: 'width 0.3s' }} />
          )}
          <span style={{ position: 'relative', zIndex: 1 }}>
            {saving === 'cargando' ? (progreso > 0 ? `Cargando… ${progreso}%` : 'Leyendo…') : saving === 'listo' ? '✓ Cargado' : saving === 'error' ? '✗ Error' : '↑ Cargar Excel'}
          </span>
          <input type='file' accept='.xlsx,.csv,.xlsm' onClick={e => { e.target.value = null; }} onChange={cargarExcel} style={{ display: 'none' }} />
        </label>
        <button onClick={descargarPlantilla} style={{ padding: '7px 13px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', whiteSpace: 'nowrap' }}>
          ↓ Plantilla
        </button>
        <button onClick={sincronizarConPrestamos} disabled={sincronizando}
          title='Aplica la categoría/cuenta contable del catálogo a los documentos de préstamo ya existentes (por código)'
          style={{ padding: '7px 13px', border: '1px solid #f59e0b', borderRadius: 7, fontSize: 13, cursor: sincronizando ? 'default' : 'pointer', background: 'transparent', color: '#f59e0b', whiteSpace: 'nowrap', opacity: sincronizando ? 0.6 : 1 }}>
          {sincronizando ? 'Sincronizando…' : '🔁 Sincronizar categorías'}
        </button>
      </div>

      {productosSinCategoria.length > 0 && (
        <div style={{ background: 'rgba(239,68,68,0.10)', border: '1px solid #ef4444', borderRadius: 10, padding: '14px 16px', marginBottom: 18 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#ef4444', marginBottom: 4 }}>
            ⚠ {productosSinCategoria.length} producto{productosSinCategoria.length !== 1 ? 's' : ''} sin categoría — {fmt(productosSinCategoria.reduce((s, p) => s + p.valor, 0))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 10 }}>
            Este aviso se queda visible hasta que todos tengan categoría asignada. Al guardar, se crea/actualiza en el catálogo y se sincroniza de una vez con los documentos ya existentes.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 340, overflowY: 'auto' }}>
            {productosSinCategoria.map(item => (
              <div key={item.codigo} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', border: '1px solid #ef444455', borderRadius: 8, background: 'var(--t-bg-card)', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 240px', minWidth: 200 }}>
                  <div style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{item.codigo}</div>
                  <div style={{ fontSize: 13 }}>{item.nombre}</div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--t-text-muted)', minWidth: 90, textAlign: 'right' }}>
                  {item.cantidad} uds · {fmt(item.valor)}
                </div>
                <select value={categoriaBanner[item.codigo] || ''} onChange={e => setCategoriaBanner(prev => ({ ...prev, [item.codigo]: e.target.value }))}
                  style={{ padding: '5px 8px', fontSize: 12, border: '1px solid var(--t-border)', borderRadius: 6, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', minWidth: 170 }}>
                  <option value=''>— Elegir categoría —</option>
                  {OPCIONES_CATEGORIA.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <button onClick={() => guardarCategoriaBanner(item)} disabled={guardandoBanner === item.codigo}
                  style={{ padding: '5px 12px', fontSize: 12, border: 'none', borderRadius: 6, cursor: 'pointer', background: '#22c55e', color: '#fff', whiteSpace: 'nowrap' }}>
                  {guardandoBanner === item.codigo ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {productosLocales.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '50px 20px', color: 'var(--t-text-muted)', fontSize: 13 }}>
          Sin productos — carga un Excel con la plantilla
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thS}>Código (10 díg.)</th>
                <th style={thS}>Grupo (6 díg.)</th>
                <th style={thS}>Cuenta contable</th>
                <th style={thS}>Categoría</th>
                <th style={thS}>Nombre</th>
                <th style={thS}>Unidad</th>
                <th style={thS}>Precio unitario</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(p => {
                const g = getCategoriaFromCodigo(p.codigo);
                const editando = editandoId === p.id;
                return (
                  <tr key={p.codigo}>
                    <td style={{ ...tdS, fontFamily: 'monospace', fontSize: 12 }}>{p.codigo}</td>
                    <td style={{ ...tdS, fontFamily: 'monospace', fontSize: 12, color: 'var(--t-text-muted)' }}>{String(p.codigo).substring(0, 6)}</td>
                    {editando ? (
                      <>
                        <td style={tdS}>
                          <input value={editCuenta} onChange={e => setEditCuenta(e.target.value)} placeholder='Cuenta contable'
                            style={{ width: 110, padding: '4px 6px', fontSize: 12, border: '1px solid var(--t-border)', borderRadius: 5, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }} />
                        </td>
                        <td style={tdS}>
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                            <select value={editCategoria} onChange={e => setEditCategoria(e.target.value)}
                              style={{ width: 150, padding: '4px 6px', fontSize: 12, border: '1px solid var(--t-border)', borderRadius: 5, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
                              <option value=''>— Elegir categoría —</option>
                              {OPCIONES_CATEGORIA.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                            <button onClick={() => guardarCategoria(p.id)} disabled={guardandoEdicion}
                              style={{ padding: '3px 8px', fontSize: 11, border: 'none', borderRadius: 5, cursor: 'pointer', background: 'var(--t-accent)', color: '#fff' }}>
                              ✓
                            </button>
                            <button onClick={() => setEditandoId(null)}
                              style={{ padding: '3px 8px', fontSize: 11, border: '1px solid var(--t-border)', borderRadius: 5, cursor: 'pointer', background: 'transparent', color: 'var(--t-text-muted)' }}>
                              ✕
                            </button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td style={{ ...tdS, fontSize: 12, color: 'var(--t-text-muted)' }}>{g?.cuenta || p.cuenta_contable || '—'}</td>
                        <td onClick={() => abrirEdicionCategoria(p)} title='Clic para editar categoría / cuenta contable' style={{ ...tdS, cursor: 'pointer' }}>
                          <CatTag categoria={g?.categoria || p.categoria} />
                          <span style={{ fontSize: 10, color: 'var(--t-text-muted)', marginLeft: 6 }}>✏️</span>
                        </td>
                      </>
                    )}
                    <td style={tdS}>{p.nombre}</td>
                    <td style={{ ...tdS, color: 'var(--t-text-muted)' }}>{p.unidad || '—'}</td>
                    <td style={{ ...tdS, fontWeight: 500 }}>{fmt(p.precio_unitario)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── TAB REPORTES ───────────────────────────────────────────────────────────────

function TabReportes({ prestamos, devoluciones, cruces, clinicas }) {
  function exportar(filtro, nombre) {
    const datos = prestamos.filter(filtro).map(p => ({
      Documento:   p.documento_contable,
      // Solo la parte numérica del documento (EPO100 → 100, IDP322 → 322),
      // como número real (no texto) para poder ordenar/filtrar en Excel.
      Consecutivo: Number((p.documento_contable || '').match(/\d+/)?.[0]) || '',
      Fecha:       p.fecha,
      Clínica:     p.clinica_nombre,
      Bodega:      `${p.bodega_nombre} (${p.bodega_codigo})`,
      Tipo:        p.tipo,
      Estado:      p.estado,
      Descripción: p.observaciones || '',
      'Valor total': (p.items || []).reduce((s, i) => s + i.cantidad * i.precio_unitario, 0),
      'Devoluciones': devoluciones.filter(d => d.prestamo_id === p.id).length,
    }));
    const ws = XLSX.utils.json_to_sheet(datos);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, nombre);
    XLSX.writeFile(wb, `${nombre}.xlsx`);
  }

  const [verPendientes, setVerPendientes] = useState(false);
  const [verPorPrestamo, setVerPorPrestamo] = useState(false);
  const [verCruces, setVerCruces] = useState(false);

  const cardStyle = {
    background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10,
    padding: '14px 16px', cursor: 'pointer',
  };

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
        <div style={cardStyle} onClick={() => exportar(p => ['egreso', 'ingreso'].includes(p.tipo) && p.estado !== 'cerrado', 'prestamos_abiertos')}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>🕐</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Préstamos abiertos</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Abiertos y parciales — exporta a Excel</div>
        </div>
        <div style={cardStyle} onClick={() => exportar(() => true, 'historial_completo')}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>📋</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Historial completo</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Todos los movimientos — exporta a Excel</div>
        </div>
        <div style={cardStyle} onClick={() => exportar(p => p.tipo === 'egreso' && p.estado !== 'cerrado', 'egresos_pendientes')}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>🏥</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Egresos pendientes de devolución</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Lo que clínicas nos deben devolver</div>
        </div>
        <div style={cardStyle} onClick={() => exportar(p => p.tipo === 'ingreso' && p.estado !== 'cerrado', 'ingresos_por_devolver')}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>📦</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Ingresos por devolver</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Lo que nosotros debemos devolver</div>
        </div>
        <div style={{ ...cardStyle, gridColumn: '1 / -1' }} onClick={() => setVerPendientes(true)}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>📊</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Pendientes por devolver — detallado por producto y clínica</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>
            Qué producto falta por devolver en cada clínica (y qué nos falta devolver a nosotros), con valor y filtro de fecha de corte
          </div>
        </div>
        <div style={{ ...cardStyle, gridColumn: '1 / -1' }} onClick={() => setVerPorPrestamo(true)}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>🔗</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Préstamo por préstamo — devoluciones, pagos y pendientes</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>
            Por cada IPE/EPO: qué devoluciones (IDP/ED) tiene cruzadas, qué productos ya se pagaron y qué falta
          </div>
        </div>
        <div style={{ ...cardStyle, gridColumn: '1 / -1' }} onClick={() => setVerCruces(true)}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 18 }}>🧾</span>
            <span style={{ fontWeight: 500, fontSize: 13 }}>Cruces cronológicos y saldo pendiente por préstamo</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>
            EPO/IPE con sus devoluciones cruzadas, cantidades y valores $, descontando el saldo en orden cronológico — marca devoluciones con sobrante para revisar, y exporta a Excel con hojas de saldo pendiente por EPO y por IPE
          </div>
        </div>
      </div>

      {verPendientes && (
        <ModalReportePendientes prestamos={prestamos} devoluciones={devoluciones} cruces={cruces} onClose={() => setVerPendientes(false)} />
      )}
      {verPorPrestamo && (
        <ModalReportePorPrestamo prestamos={prestamos} cruces={cruces} clinicas={clinicas} onClose={() => setVerPorPrestamo(false)} />
      )}
      {verCruces && (
        <ModalReporteCruces prestamos={prestamos} cruces={cruces} clinicas={clinicas} onClose={() => setVerCruces(false)} />
      )}
    </div>
  );
}

// ─── Dashboard interactivo (EPO e IPE por separado, por tercero/año/estado) ─────

const ESTADO_COLORES = { abierto: '#ef4444', parcial: '#f59e0b', cerrado: '#22c55e' };
const ESTADO_LABELS  = { abierto: 'Abierto', parcial: 'Parcial', cerrado: 'Cerrado / Total' };
const MESES_NOMBRES  = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

function valorPrestamoDoc(p, modo) {
  const items = p.items || [];
  if (modo === 'cantidad') return items.reduce((s, i) => s + Number(i.cantidad || 0), 0);
  return items.reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.precio_unitario || 0), 0);
}

function formatearValorDash(v, modo) {
  if (modo === 'cantidad') return `${Math.round(v).toLocaleString('es-CO')} u.`;
  return v.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
}

// Barra horizontal con 3 segmentos (abierto/parcial/cerrado) proporcional al total
function BarraTresEstados({ label, valores, max, modo }) {
  const total = valores.abierto + valores.parcial + valores.cerrado;
  if (total <= 0 && max <= 0) return null;
  const pct = (v) => (max > 0 ? (v / max) * 100 : 0);
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
        <span style={{ fontWeight: 500 }}>{label}</span>
        <span style={{ color: 'var(--t-text-muted)' }}>{formatearValorDash(total, modo)}</span>
      </div>
      <div style={{ display: 'flex', height: 16, borderRadius: 4, overflow: 'hidden', background: 'rgba(128,128,128,0.15)' }}>
        {(['abierto', 'parcial', 'cerrado']).map(k => valores[k] > 0 && (
          <div key={k} title={`${ESTADO_LABELS[k]}: ${formatearValorDash(valores[k], modo)}`}
               style={{ width: `${pct(valores[k])}%`, background: ESTADO_COLORES[k] }} />
        ))}
      </div>
    </div>
  );
}

function PanelDashboard({ titulo, filas, modo }) {
  const max = Math.max(1, ...filas.map(f => f.abierto + f.parcial + f.cerrado));
  const cardStyle = {
    background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10,
    padding: '14px 16px',
  };
  return (
    <div style={{ ...cardStyle, cursor: 'default' }}>
      <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 12 }}>{titulo}</div>
      {filas.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Sin datos para este filtro.</div>}
      {filas.map(f => (
        <BarraTresEstados key={f.label} label={f.label} valores={f} max={max} modo={modo} />
      ))}
    </div>
  );
}

function DashboardPrestamosInteractivo({ prestamos, devoluciones, cruces, clinicas, productos, onRefresh }) {
  const [tipoDoc,      setTipoDoc]      = useState('egreso');
  const [filtroClinica,setFiltroClinica]= useState('todas');
  const [filtroAnio,   setFiltroAnio]   = useState('todos');
  const [filtroMes,    setFiltroMes]    = useState('todos'); // '01'..'12' | 'todos'
  const [filtroEstado, setFiltroEstado] = useState([]); // array de: abierto | parcial | cerrado (vacío = todos)
  const [modo,         setModo]         = useState('valor');
  // seccion activa: 'prestamos' | 'devoluciones' | 'eficiencia' | 'tendencia' | 'antiguedad' | 'productos'
  const [seccion, setSeccion] = useState('prestamos');

  // ── Datos de préstamos filtrados ──────────────────────────────────
  const porTipo = useMemo(() => (prestamos || []).filter(p => p.tipo === tipoDoc), [prestamos, tipoDoc]);

  const anios = useMemo(() => {
    const set = new Set(porTipo.map(p => String(new Date(p.fecha).getFullYear())));
    return Array.from(set).sort((a, b) => b - a);
  }, [porTipo]);

  const clinicasDelTipo = useMemo(() => {
    const set = new Set(porTipo.map(p => p.clinica_nombre || 'Sin clínica'));
    return Array.from(set).sort();
  }, [porTipo]);

  const filtrados = useMemo(() => porTipo.filter(p =>
    (filtroClinica === 'todas' || p.clinica_nombre === filtroClinica) &&
    (filtroAnio   === 'todos' || String(new Date(p.fecha).getFullYear()) === filtroAnio) &&
    (filtroMes    === 'todos' || String(new Date(p.fecha).getMonth() + 1).padStart(2, '0') === filtroMes) &&
    (filtroEstado.length === 0 || filtroEstado.includes(p.estado))
  ), [porTipo, filtroClinica, filtroAnio, filtroMes, filtroEstado]);

  // ── Devoluciones del tipo correspondiente ─────────────────────────
  // IDP = devoluciones de lo que prestamos (egreso → IDP)
  // ED  = devoluciones de lo que nos prestaron (ingreso → ED)
  // Ojo: los documentos IDP/ED NO viven en la tabla vieja "devoluciones" (esa
  // corresponde al flujo directo antiguo); son filas de `prestamos` con
  // tipo 'devolucion_ingreso' / 'devolucion_egreso', igual que las usa TabCruces.
  const tipoDevLabel   = tipoDoc === 'egreso' ? 'IDP' : 'ED';
  const tipoDevolucion = tipoDoc === 'egreso' ? 'devolucion_ingreso' : 'devolucion_egreso';
  const devsFiltradas = useMemo(() => {
    return (prestamos || []).filter(d => {
      const matchTipo    = d.tipo === tipoDevolucion;
      const matchClinica = filtroClinica === 'todas' || d.clinica_nombre === filtroClinica;
      const matchAnio    = filtroAnio   === 'todos'  || String(new Date(d.fecha).getFullYear()) === filtroAnio;
      const matchMes     = filtroMes    === 'todos'  || String(new Date(d.fecha).getMonth() + 1).padStart(2, '0') === filtroMes;
      return matchTipo && matchClinica && matchAnio && matchMes;
    });
  }, [prestamos, tipoDevolucion, filtroClinica, filtroAnio, filtroMes]);

  // ── Categoría contable por código (según el catálogo actual de Productos;
  //    si un código no está en el catálogo, se cae al mapeo fijo GRUPOS_CONTABLES). ──
  const productoPorCodigo = useMemo(() => {
    const m = {};
    (productos || []).forEach(p => { if (p.codigo) m[p.codigo] = p; });
    return m;
  }, [productos]);

  // Normaliza para que "MEDICAMENTOS", "Medicamentos" y "medicamentos" caigan
  // en la misma barra: si coincide (sin importar mayúsculas) con una de las
  // categorías ya definidas en CATEGORIAS_COLORES se usa esa forma canónica;
  // si no, se pasa a Title Case para que al menos no compitan por mayúsculas.
  function normalizarCategoria(cat) {
    const raw = (cat || '').trim();
    if (!raw) return 'Sin categoría';
    const key = raw.toLowerCase();
    const canonico = Object.keys(CATEGORIAS_COLORES).find(c => c.toLowerCase() === key);
    if (canonico) return canonico;
    return raw.toLowerCase().replace(/(^|\s)([a-záéíóúñ])/g, (_, sp, ch) => sp + ch.toUpperCase());
  }

  function categoriaDeItem(item) {
    const cat = productoPorCodigo[item.codigo]?.categoria || item.categoria || getCategoriaFromCodigo(item.codigo)?.categoria || '';
    return normalizarCategoria(cat);
  }

  function valorDoc(doc) {
    const items = doc.items || [];
    if (modo === 'cantidad') return items.reduce((s, i) => s + Number(i.cantidad || 0), 0);
    return items.reduce((s, i) => s + Number(i.cantidad || 0) * Number(i.precio_unitario || 0), 0);
  }

  function agrupar(lista, claveFn, valorFn) {
    const mapa = {};
    lista.forEach(p => {
      const key = claveFn(p);
      if (!key) return;
      if (!mapa[key]) mapa[key] = { label: key, abierto: 0, parcial: 0, cerrado: 0 };
      const v = (valorFn || valorDoc)(p);
      mapa[key][p.estado || 'cerrado'] = (mapa[key][p.estado || 'cerrado'] || 0) + v;
    });
    return Object.values(mapa).sort((a, b) => (b.abierto + b.parcial + b.cerrado) - (a.abierto + a.parcial + a.cerrado));
  }

  // ── Préstamos: agrupaciones ───────────────────────────────────────
  const porTercero = useMemo(() => agrupar(filtrados, p => p.clinica_nombre || 'Sin clínica'), [filtrados, modo]);
  const porAnio    = useMemo(() => agrupar(filtrados, p => String(new Date(p.fecha).getFullYear())).sort((a,b) => a.label.localeCompare(b.label)), [filtrados, modo]);
  const porMes     = useMemo(() => {
    const filas = agrupar(filtrados, p => {
      const d = new Date(p.fecha);
      return filtroAnio === 'todos' ? MESES_NOMBRES[d.getMonth()] : `${MESES_NOMBRES[d.getMonth()]} ${d.getFullYear()}`;
    });
    return filas.sort((a, b) => MESES_NOMBRES.findIndex(m => a.label.startsWith(m)) - MESES_NOMBRES.findIndex(m => b.label.startsWith(m)));
  }, [filtrados, modo, filtroAnio]);
  const porBodega  = useMemo(() => agrupar(filtrados, p => p.bodega_nombre || p.bodega_codigo || 'Sin bodega'), [filtrados, modo]);

  // ── Por categoría contable (según el catálogo de Productos) ──────
  const porCategoria = useMemo(() => {
    const mapa = {};
    function add(cat, estadoKey, v) {
      if (!mapa[cat]) mapa[cat] = { label: cat, abierto: 0, parcial: 0, cerrado: 0 };
      mapa[cat][estadoKey] = (mapa[cat][estadoKey] || 0) + v;
    }
    filtrados.forEach(p => {
      if (p.estado === 'parcial') {
        // Igual que en "totales": para documentos parciales solo cuenta lo
        // que todavía falta por devolver, no el valor completo del documento.
        itemsPendientesDe(p, devoluciones, cruces).forEach(i => {
          const cat = categoriaDeItem(i);
          const v = modo === 'cantidad' ? Number(i.pendiente || 0) : Number(i.pendiente || 0) * Number(i.precio_unitario || 0);
          add(cat, 'parcial', v);
        });
      } else {
        (p.items || []).forEach(item => {
          const cat = categoriaDeItem(item);
          const v = modo === 'cantidad' ? Number(item.cantidad || 0) : Number(item.cantidad || 0) * Number(item.precio_unitario || 0);
          add(cat, p.estado, v);
        });
      }
    });
    return Object.values(mapa).sort((a, b) => (b.abierto + b.parcial + b.cerrado) - (a.abierto + a.parcial + a.cerrado));
  }, [filtrados, modo, devoluciones, cruces, productoPorCodigo]);

  // ── Productos "Sin categoría" (dentro de lo que está filtrado ahora mismo),
  //    para poder revisarlos y corregir su categoría sin salir del dashboard. ──
  const productosSinCategoria = useMemo(() => {
    const vistos = {};
    filtrados.forEach(p => (p.items || []).forEach(item => {
      if (categoriaDeItem(item) !== 'Sin categoría') return;
      const v = Number(item.cantidad || 0) * Number(item.precio_unitario || 0);
      if (vistos[item.codigo]) {
        vistos[item.codigo].valor += v;
        vistos[item.codigo].cantidad += Number(item.cantidad || 0);
      } else {
        const prod = productoPorCodigo[item.codigo];
        vistos[item.codigo] = {
          codigo: item.codigo, nombre: item.nombre,
          valor: v, cantidad: Number(item.cantidad || 0),
          productoId: prod?.id || null,
        };
      }
    }));
    return Object.values(vistos).sort((a, b) => b.valor - a.valor);
  }, [filtrados, productoPorCodigo]);

  const [verSinCategoria, setVerSinCategoria] = React.useState(false);
  const [editandoCodigo,  setEditandoCodigo]  = React.useState(null);
  const [categoriaEdit,   setCategoriaEdit]   = React.useState('');
  const [guardandoCat,    setGuardandoCat]    = React.useState(null);

  function abrirEdicionCategoria(item) {
    setEditandoCodigo(item.codigo);
    setCategoriaEdit('');
  }

  async function guardarCategoriaProducto(item) {
    if (!item.productoId) return;
    if (!categoriaEdit.trim()) { alert('Escribe una categoría antes de guardar.'); return; }
    setGuardandoCat(item.codigo);
    try {
      await apiFetch(`/prestamos/productos/${item.productoId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoria: categoriaEdit.trim() }),
      });
      // Empuja la categoría corregida hacia los documentos ya existentes
      // (que guardan su propia copia congelada por ítem), para que Resumen,
      // Movimientos e Historial de Cruces queden consistentes al instante,
      // sin tener que ir manualmente a Productos a sincronizar.
      await apiFetch('/prestamos/sincronizar-categorias', { method: 'POST' });
      setEditandoCodigo(null);
      if (onRefresh) await onRefresh();
    } catch (err) {
      alert('Error guardando categoría: ' + err.message);
    }
    setGuardandoCat(null);
  }

  const totales = useMemo(() => {
    const t = { abierto: 0, parcial: 0, cerrado: 0 };
    filtrados.forEach(p => {
      if (p.estado === 'parcial') {
        // "Parcial" solo debe sumar lo que TODAVÍA falta por devolver de
        // ese documento, no su valor completo (que incluiría lo que ya se
        // devolvió) — si no, este total queda inflado y no coincide con
        // "Pendientes de cierre".
        if (modo === 'cantidad') {
          t.parcial += itemsPendientesDe(p, devoluciones, cruces).reduce((s, i) => s + Number(i.pendiente || 0), 0);
        } else {
          t.parcial += itemsPendientesDe(p, devoluciones, cruces).reduce((s, i) => s + Number(i.pendiente || 0) * Number(i.precio_unitario || 0), 0);
        }
      } else {
        t[p.estado] = (t[p.estado] || 0) + valorDoc(p);
      }
    });
    return t;
  }, [filtrados, modo, devoluciones, cruces]);
  const totalGeneral = totales.abierto + totales.parcial + totales.cerrado;

  // ── Devoluciones: agrupaciones ────────────────────────────────────
  const devsPorClinica = useMemo(() => {
    const mapa = {};
    devsFiltradas.forEach(d => {
      const key = d.clinica_nombre || 'Sin clínica';
      if (!mapa[key]) mapa[key] = { label: key, abierto: 0, parcial: 0, cerrado: 0 };
      const v = valorDoc(d);
      mapa[key]['cerrado'] = (mapa[key]['cerrado'] || 0) + v; // devoluciones son siempre cerradas
    });
    return Object.values(mapa).sort((a, b) => b.cerrado - a.cerrado);
  }, [devsFiltradas, modo]);

  const devsPorAnio = useMemo(() => {
    const mapa = {};
    devsFiltradas.forEach(d => {
      const key = String(new Date(d.fecha).getFullYear());
      if (!mapa[key]) mapa[key] = { label: key, abierto: 0, parcial: 0, cerrado: 0 };
      mapa[key]['cerrado'] = (mapa[key]['cerrado'] || 0) + valorDoc(d);
    });
    return Object.values(mapa).sort((a, b) => a.label.localeCompare(b.label));
  }, [devsFiltradas, modo]);

  // ── Eficiencia por clínica ────────────────────────────────────────
  const eficienciaPorClinica = useMemo(() => {
    const mapa = {};
    // Valor total prestado por clínica
    porTipo.forEach(p => {
      const k = p.clinica_nombre || 'Sin clínica';
      if (!mapa[k]) mapa[k] = { label: k, prestado: 0, devuelto: 0 };
      mapa[k].prestado += valorPrestamoDoc(p, modo);
    });
    // Valor total devuelto por clínica (documentos IDP/ED, que son filas de `prestamos`)
    (prestamos || []).filter(d => d.tipo === tipoDevolucion).forEach(d => {
      const k = d.clinica_nombre || 'Sin clínica';
      if (!mapa[k]) mapa[k] = { label: k, prestado: 0, devuelto: 0 };
      mapa[k].devuelto += valorDoc(d);
    });
    return Object.values(mapa)
      .filter(e => e.prestado > 0)
      .sort((a, b) => b.prestado - a.prestado);
  }, [porTipo, prestamos, tipoDevolucion, modo]);

  // ── Tendencia mensual préstamos vs devoluciones ───────────────────
  const tendenciaMensual = useMemo(() => {
    const mapa = {};
    const addMes = (fecha, tipo, v) => {
      const d = new Date(fecha);
      if (isNaN(d)) return;
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      if (!mapa[k]) mapa[k] = { label: k, prestamos: 0, devoluciones: 0 };
      mapa[k][tipo] += v;
    };
    filtrados.forEach(p => addMes(p.fecha, 'prestamos', valorDoc(p)));
    devsFiltradas.forEach(d => addMes(d.fecha, 'devoluciones', valorDoc(d)));
    return Object.values(mapa).sort((a, b) => a.label.localeCompare(b.label));
  }, [filtrados, devsFiltradas, modo]);

  function valorPendienteDoc(p) {
    const pendientes = itemsPendientesDe(p, devoluciones, cruces);
    if (modo === 'cantidad') return pendientes.reduce((s, i) => s + Number(i.pendiente || 0), 0);
    return pendientes.reduce((s, i) => s + Number(i.pendiente || 0) * Number(i.precio_unitario || 0), 0);
  }

  // ── Antigüedad de documentos abiertos (saldo pendiente, no el valor total del documento) ──
  const rangoAntiguedad = useMemo(() => {
    const hoy = new Date();
    const rangos = { '0-30 días': 0, '31-60 días': 0, '61-90 días': 0, '+90 días': 0 };
    filtrados.filter(p => p.estado !== 'cerrado').forEach(p => {
      const dias = Math.floor((hoy - new Date(p.fecha)) / 86400000);
      const v = valorPendienteDoc(p);
      if      (dias <= 30) rangos['0-30 días']  += v;
      else if (dias <= 60) rangos['31-60 días'] += v;
      else if (dias <= 90) rangos['61-90 días'] += v;
      else                 rangos['+90 días']   += v;
    });
    return Object.entries(rangos).map(([label, cerrado]) => ({ label, abierto: 0, parcial: 0, cerrado }));
  }, [filtrados, modo, devoluciones, cruces]);

  // ── Semáforo de antigüedad por clínica ───────────────────────────
  const semaforoPorClinica = useMemo(() => {
    const hoy = new Date();
    const mapa = {};
    filtrados.filter(p => p.estado !== 'cerrado').forEach(p => {
      const k = p.clinica_nombre || 'Sin clínica';
      const dias = Math.floor((hoy - new Date(p.fecha)) / 86400000);
      if (!mapa[k]) mapa[k] = { label: k, max: 0, count: 0, valor: 0 };
      if (dias > mapa[k].max) mapa[k].max = dias;
      mapa[k].count++;
      mapa[k].valor += valorPendienteDoc(p);
    });
    return Object.values(mapa).sort((a, b) => b.max - a.max).map(e => ({
      ...e,
      color: e.max > 90 ? '#ef4444' : e.max > 30 ? '#f59e0b' : '#22c55e',
    }));
  }, [filtrados, modo, devoluciones, cruces]);

  // ── Top productos pendientes ────────────────────────────────────────────
  // Saldo neto GLOBAL por código (igual criterio que el Kárdex por producto):
  // total prestado del código (todos los documentos del tipo EPO/IPE que
  // caen en los filtros actuales) menos total devuelto del código (todos
  // los IDP/ED que caen en esos mismos filtros) — sin depender de si cada
  // devolución quedó formalmente "cruzada" contra un préstamo puntual. Así
  // coincide en unidades y saldo total con el Kárdex, en vez de sumar el
  // pendiente documento por documento (que sobreestima cuando hay
  // devoluciones aún no cruzadas contra un préstamo específico).
  const topProductosPendientes = useMemo(() => {
    const mapa = {}; // codigo -> { codigo, nombre, prestado, devuelto, precio_unitario, fechaPrecio }

    filtrados.forEach(p => {
      (p.items || []).forEach(i => {
        const k = i.codigo || i.nombre;
        if (!k) return;
        if (!mapa[k]) mapa[k] = { codigo: i.codigo, nombre: i.nombre, prestado: 0, devuelto: 0, precio_unitario: 0, fechaPrecio: '' };
        mapa[k].prestado += Number(i.cantidad || 0);
        // Precio de referencia: el del documento de préstamo más reciente que tenga este código
        if (Number(i.precio_unitario || 0) > 0 && (!mapa[k].fechaPrecio || String(p.fecha) > mapa[k].fechaPrecio)) {
          mapa[k].precio_unitario = Number(i.precio_unitario);
          mapa[k].fechaPrecio = String(p.fecha || '');
        }
      });
    });

    devsFiltradas.forEach(d => {
      (d.items || []).forEach(i => {
        const k = i.codigo || i.nombre;
        if (!k) return;
        if (!mapa[k]) mapa[k] = { codigo: i.codigo, nombre: i.nombre, prestado: 0, devuelto: 0, precio_unitario: 0, fechaPrecio: '' };
        mapa[k].devuelto += Number(i.cantidad || 0);
      });
    });

    return Object.values(mapa)
      .map(m => ({
        codigo: m.codigo, nombre: m.nombre,
        cantidad: Math.max(0, m.prestado - m.devuelto),
        valor: Math.max(0, m.prestado - m.devuelto) * m.precio_unitario,
      }))
      .filter(m => m.cantidad > 0)
      .sort((a, b) => b.valor - a.valor)
      .slice(0, 15);
  }, [filtrados, devsFiltradas]);

  // ── Descargar HTML ────────────────────────────────────────────────
  function descargarHTML() {
    const datos = filtrados.map(p => ({
      documento: p.documento_contable,
      clinica:   p.clinica_nombre || 'Sin clínica',
      bodega:    p.bodega_nombre  || p.bodega_codigo || 'Sin bodega',
      estado:    p.estado,
      fecha:     p.fecha,
      valor:     valorPrestamoDoc(p, 'valor'),
      cantidad:  valorPrestamoDoc(p, 'cantidad'),
    }));
    const devDatos = devsFiltradas.map(d => ({
      documento: d.documento_contable,
      clinica:   d.clinica_nombre || 'Sin clínica',
      fecha:     d.fecha,
      valor:     (d.items || []).reduce((s, i) => s + Number(i.cantidad||0)*Number(i.precio_unitario||0), 0),
      cantidad:  (d.items || []).reduce((s, i) => s + Number(i.cantidad||0), 0),
    }));
    const tipoLabel = tipoDoc === 'egreso' ? 'EPO (préstamos que hacemos)' : 'IPE (préstamos que nos hacen)';
    const html = generarHTMLDashboardPrestamos(datos, devDatos, tipoLabel, tipoDevLabel, eficienciaPorClinica, tendenciaMensual, topProductosPendientes, modo);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `dashboard_prestamos_${tipoDoc === 'egreso' ? 'EPO' : 'IPE'}_${new Date().toISOString().slice(0,10)}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectStyle = { padding: '6px 10px', borderRadius: 6, border: '1px solid var(--t-border)', background: 'var(--t-bg-card)', color: 'var(--t-text-primary)', fontSize: 12 };
  const btnSecStyle = (s) => ({ ...selectStyle, cursor: 'pointer', fontWeight: seccion === s ? 700 : 400, background: seccion === s ? 'var(--t-accent)' : 'var(--t-bg-card)', color: seccion === s ? '#fff' : 'var(--t-text-primary)' });

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontWeight: 600, fontSize: 15 }}>📊 Dashboard interactivo de préstamos</div>
        <button onClick={descargarHTML} style={{ ...selectStyle, cursor: 'pointer', fontWeight: 500 }}>⬇ Descargar HTML</button>
      </div>

      {/* Selector tipo doc */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <button onClick={() => { setTipoDoc('egreso');  setFiltroClinica('todas'); }} style={{ ...selectStyle, cursor: 'pointer', fontWeight: tipoDoc === 'egreso'  ? 700 : 400, background: tipoDoc === 'egreso'  ? 'var(--t-accent)' : 'var(--t-bg-card)', color: tipoDoc === 'egreso'  ? '#fff' : 'var(--t-text-primary)' }}>EPO — préstamos que hacemos</button>
        <button onClick={() => { setTipoDoc('ingreso'); setFiltroClinica('todas'); }} style={{ ...selectStyle, cursor: 'pointer', fontWeight: tipoDoc === 'ingreso' ? 700 : 400, background: tipoDoc === 'ingreso' ? 'var(--t-accent)' : 'var(--t-bg-card)', color: tipoDoc === 'ingreso' ? '#fff' : 'var(--t-text-primary)' }}>IPE — préstamos que nos hacen</button>
      </div>

      {/* Filtros */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <select value={filtroClinica} onChange={e => setFiltroClinica(e.target.value)} style={selectStyle}>
          <option value="todas">Todas las clínicas</option>
          {clinicasDelTipo.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={filtroAnio} onChange={e => setFiltroAnio(e.target.value)} style={selectStyle}>
          <option value="todos">Todos los años</option>
          {anios.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <select value={filtroMes} onChange={e => setFiltroMes(e.target.value)} style={selectStyle}>
          <option value="todos">Todos los meses</option>
          {MESES_NOMBRES.map((m, i) => <option key={m} value={String(i + 1).padStart(2, '0')}>{m}</option>)}
        </select>
        <FiltroEstadoMultiple value={filtroEstado} onChange={setFiltroEstado} style={{ minWidth: 150 }} />
        <div style={{ display: 'flex', gap: 4 }}>
          <button onClick={() => setModo('valor')}    style={{ ...selectStyle, cursor: 'pointer', fontWeight: modo === 'valor'    ? 700 : 400 }}>$ Valor</button>
          <button onClick={() => setModo('cantidad')} style={{ ...selectStyle, cursor: 'pointer', fontWeight: modo === 'cantidad' ? 700 : 400 }}>Cantidad</button>
        </div>
      </div>

      {/* Totales resumen */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginBottom: 18 }}>
        {(['abierto','parcial','cerrado']).map(k => (
          <div key={k} style={{ background: 'var(--t-bg-card)', border: `1px solid ${ESTADO_COLORES[k]}44`, borderRadius: 8, padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: ESTADO_COLORES[k], fontWeight: 600, marginBottom: 4 }}>{ESTADO_LABELS[k]}</div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{formatearValorDash(totales[k] || 0, modo)}</div>
          </div>
        ))}
        <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', fontWeight: 600, marginBottom: 4 }}>Total {tipoDevLabel} devuelto</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#22c55e' }}>
            {formatearValorDash(devsFiltradas.reduce((s, d) => s + valorDoc(d), 0), modo)}
          </div>
        </div>
        <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 8, padding: '10px 12px' }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', fontWeight: 600, marginBottom: 4 }}>Documentos</div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{filtrados.length} / {devsFiltradas.length} {tipoDevLabel}</div>
        </div>
      </div>

      {/* Navegación de secciones */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16, borderBottom: '1px solid var(--t-border)', paddingBottom: 10 }}>
        <button onClick={() => setSeccion('prestamos')}   style={btnSecStyle('prestamos')}>📋 Préstamos</button>
        <button onClick={() => setSeccion('devoluciones')} style={btnSecStyle('devoluciones')}>↩ Devoluciones ({tipoDevLabel})</button>
        <button onClick={() => setSeccion('eficiencia')}  style={btnSecStyle('eficiencia')}>📈 Eficiencia por clínica</button>
        <button onClick={() => setSeccion('tendencia')}   style={btnSecStyle('tendencia')}>📉 Tendencia mensual</button>
        <button onClick={() => setSeccion('antiguedad')}  style={btnSecStyle('antiguedad')}>⏰ Antigüedad</button>
        <button onClick={() => setSeccion('productos')}   style={btnSecStyle('productos')}>💊 Top productos pendientes</button>
      </div>

      {/* ── SECCIÓN: PRÉSTAMOS ── */}
      {seccion === 'prestamos' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <PanelDashboard titulo="Por tercero (clínica)" filas={porTercero} modo={modo} />
          <PanelDashboard titulo="Por bodega"            filas={porBodega}  modo={modo} />
          <PanelDashboard titulo="Por año"               filas={porAnio}    modo={modo} />
          <PanelDashboard titulo="Por mes"               filas={porMes}     modo={modo} />
          <PanelDashboard titulo="Por categoría contable" filas={porCategoria} modo={modo} />
        </div>
      )}

      {/* ── Productos sin categoría (según lo filtrado arriba) ── */}
      {seccion === 'prestamos' && productosSinCategoria.length > 0 && (
        <div style={{ background: 'var(--t-bg-card)', border: '1px solid #f59e0b55', borderRadius: 10, padding: '14px 16px', marginTop: 16 }}>
          <div onClick={() => setVerSinCategoria(v => !v)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: '#f59e0b' }}>
              ⚠ {productosSinCategoria.length} producto(s) sin categoría — {formatearValorDash(productosSinCategoria.reduce((s, p) => s + p.valor, 0), 'valor')}
            </div>
            <span style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>{verSinCategoria ? '▲ ocultar' : '▼ ver y editar'}</span>
          </div>
          {verSinCategoria && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 2 }}>
                Al guardar, la categoría se corrige en el catálogo de Productos y además se sincroniza automáticamente con todos los documentos ya existentes (Resumen, Movimientos, Historial de Cruces, etc.).
              </div>
              {productosSinCategoria.map(item => (
                <div key={item.codigo} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px',
                  border: '1px solid var(--t-border)', borderRadius: 8, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 260px', minWidth: 200 }}>
                    <div style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--t-text-muted)' }}>{item.codigo}</div>
                    <div style={{ fontSize: 13 }}>{item.nombre}</div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--t-text-muted)', minWidth: 90, textAlign: 'right' }}>
                    {item.cantidad} uds · {formatearValorDash(item.valor, 'valor')}
                  </div>
                  {!item.productoId ? (
                    <div style={{ fontSize: 11, color: 'var(--t-text-muted)', flex: '0 0 260px' }}>
                      No está en el catálogo de Productos — créalo ahí primero para poder asignarle categoría.
                    </div>
                  ) : editandoCodigo === item.codigo ? (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input value={categoriaEdit} onChange={e => setCategoriaEdit(e.target.value)} placeholder="Nueva categoría"
                        autoFocus style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid var(--t-border)', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)', fontSize: 12, width: 160 }} />
                      <button onClick={() => guardarCategoriaProducto(item)} disabled={guardandoCat === item.codigo}
                        style={{ padding: '5px 10px', fontSize: 12, borderRadius: 6, border: 'none', background: '#22c55e', color: '#fff', cursor: 'pointer' }}>
                        {guardandoCat === item.codigo ? 'Guardando y sincronizando…' : 'Guardar'}
                      </button>
                      <button onClick={() => setEditandoCodigo(null)}
                        style={{ padding: '5px 10px', fontSize: 12, borderRadius: 6, border: '1px solid var(--t-border)', background: 'transparent', color: 'var(--t-text-muted)', cursor: 'pointer' }}>
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => abrirEdicionCategoria(item)}
                      style={{ padding: '5px 10px', fontSize: 12, borderRadius: 6, border: '1px solid var(--t-border)', background: 'transparent', color: 'var(--t-text-primary)', cursor: 'pointer' }}>
                      ✎ Asignar categoría
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── SECCIÓN: DEVOLUCIONES ── */}
      {seccion === 'devoluciones' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <PanelDashboard titulo={`${tipoDevLabel} por clínica`} filas={devsPorClinica} modo={modo} />
          <PanelDashboard titulo={`${tipoDevLabel} por año`}     filas={devsPorAnio}    modo={modo} />
        </div>
      )}

      {/* ── SECCIÓN: EFICIENCIA ── */}
      {seccion === 'eficiencia' && (
        <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Eficiencia de devolución por clínica</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 14 }}>
            Verde = devolvió {'>'} 80% · Amarillo = 40-80% · Rojo = {'<'} 40%
          </div>
          {eficienciaPorClinica.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Sin datos.</div>}
          {eficienciaPorClinica.map(e => {
            const pct = e.prestado > 0 ? Math.min(100, (e.devuelto / e.prestado) * 100) : 0;
            const color = pct >= 80 ? '#22c55e' : pct >= 40 ? '#f59e0b' : '#ef4444';
            return (
              <div key={e.label} style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={{ fontWeight: 500 }}>{e.label}</span>
                  <span style={{ color: 'var(--t-text-muted)' }}>
                    {Math.round(pct)}% devuelto · Prestado: {formatearValorDash(e.prestado, modo)} · Devuelto: {formatearValorDash(e.devuelto, modo)}
                  </span>
                </div>
                <div style={{ height: 14, borderRadius: 4, background: 'rgba(128,128,128,0.15)', overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 4 }} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── SECCIÓN: TENDENCIA ── */}
      {seccion === 'tendencia' && (
        <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Tendencia mensual — préstamos vs devoluciones</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 14 }}>
            🔴 Préstamos &nbsp; 🟢 Devoluciones ({tipoDevLabel})
          </div>
          {tendenciaMensual.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Sin datos.</div>}
          {tendenciaMensual.map(m => {
            const maxVal = Math.max(1, ...tendenciaMensual.map(x => Math.max(x.prestamos, x.devoluciones)));
            return (
              <div key={m.label} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 4 }}>{m.label}</div>
                <div style={{ marginBottom: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 2 }}>
                    <span>Préstamos</span><span>{formatearValorDash(m.prestamos, modo)}</span>
                  </div>
                  <div style={{ height: 10, borderRadius: 3, background: 'rgba(128,128,128,0.15)', overflow: 'hidden' }}>
                    <div style={{ width: `${(m.prestamos/maxVal)*100}%`, height: '100%', background: '#ef4444', borderRadius: 3 }} />
                  </div>
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 2 }}>
                    <span>Devoluciones ({tipoDevLabel})</span><span>{formatearValorDash(m.devoluciones, modo)}</span>
                  </div>
                  <div style={{ height: 10, borderRadius: 3, background: 'rgba(128,128,128,0.15)', overflow: 'hidden' }}>
                    <div style={{ width: `${(m.devoluciones/maxVal)*100}%`, height: '100%', background: '#22c55e', borderRadius: 3 }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── SECCIÓN: ANTIGÜEDAD ── */}
      {seccion === 'antiguedad' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <PanelDashboard titulo="Valor pendiente por antigüedad" filas={rangoAntiguedad} modo={modo} />
          <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10, padding: '14px 16px' }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Semáforo por clínica</div>
            <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 12 }}>
              🔴 {'>'} 90 días · 🟡 31-90 días · 🟢 0-30 días (doc. más antiguo abierto)
            </div>
            {semaforoPorClinica.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Sin documentos abiertos.</div>}
            {semaforoPorClinica.map(e => (
              <div key={e.label} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, padding: '8px 10px', background: 'var(--t-bg-inner)', borderRadius: 7, border: `1px solid ${e.color}44` }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: e.color, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.label}</div>
                  <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>{e.count} doc. abiertos · más antiguo: {e.max} días · {formatearValorDash(e.valor, modo)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SECCIÓN: TOP PRODUCTOS ── */}
      {seccion === 'productos' && (
        <div style={{ background: 'var(--t-bg-card)', border: '1px solid var(--t-border)', borderRadius: 10, padding: '14px 16px' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Top 15 productos con mayor saldo pendiente</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 14 }}>Solo documentos abiertos y parciales</div>
          {topProductosPendientes.length === 0 && <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>Sin productos pendientes.</div>}
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr>
                {['#','Código','Nombre','Cantidad','Valor pendiente'].map(h => (
                  <th key={h} style={{ textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid var(--t-border)', color: 'var(--t-text-muted)', fontWeight: 600 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {topProductosPendientes.map((p, i) => {
                const maxVal = topProductosPendientes[0]?.valor || 1;
                return (
                  <tr key={p.codigo || i}>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--t-border)', color: 'var(--t-text-muted)' }}>{i+1}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--t-border)', fontFamily: 'monospace', fontSize: 11 }}>{p.codigo}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--t-border)' }}>
                      <div>{p.nombre}</div>
                      <div style={{ height: 6, borderRadius: 3, background: 'rgba(128,128,128,0.15)', marginTop: 3, overflow: 'hidden' }}>
                        <div style={{ width: `${(p.valor/maxVal)*100}%`, height: '100%', background: '#ef4444', borderRadius: 3 }} />
                      </div>
                    </td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--t-border)', fontWeight: 500 }}>{p.cantidad.toLocaleString('es-CO')}</td>
                    <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--t-border)', fontWeight: 700, color: '#ef4444' }}>{formatearValorDash(p.valor, 'valor')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Reporte préstamo por préstamo (devoluciones cruzadas, pagos y pendientes) ──

function construirDetallePrestamo(prestamo, cruces) {
  const crucesDe = (cruces || []).filter(c => c.prestamo_id === prestamo.id);

  const devolucionesDoc = crucesDe.map(c => ({
    id: c.devolucion_id,
    documento: c.devolucion_doc,
    estado_devolucion: c.estado_devolucion,
    grupo_numero: c.grupo_numero || '',   // número de cruce CRU-xxxxx
    soporte_url: c.devolucion_soporte_url,
    items: c.devolucion_items || [],
  }));

  // Deduplicar por documento (una devolución puede tener varios cruces parciales)
  const pagadoPorCodigo = {};
  devolucionesDoc.forEach(d => {
    (d.items || []).forEach(i => {
      pagadoPorCodigo[i.codigo] = (pagadoPorCodigo[i.codigo] || 0) + Number(i.cantidad);
    });
  });

  // Cruces manuales (la devolución entró con otro código): lo aplicado a
  // mano se suma al código del préstamo elegido. Los ítems normales siguen
  // contándose exactamente igual que antes (por coincidencia de código).
  const manualPorCodigo = {};
  crucesDe.forEach(c => {
    (c.items_cruzados || []).forEach(it => {
      if (!it.codigo_prestamo || it.codigo_prestamo === it.codigo) return;
      pagadoPorCodigo[it.codigo_prestamo] = (pagadoPorCodigo[it.codigo_prestamo] || 0) + Number(it.cantidad);
      if (!manualPorCodigo[it.codigo_prestamo]) manualPorCodigo[it.codigo_prestamo] = { documento_devolucion: c.devolucion_doc, grupo_numero: c.grupo_numero || '' };
    });
  });

  // Mapear qué cruce y devolución cubrió cada producto (para el Excel)
  const crucePorCodigo = { ...manualPorCodigo };   // codigo -> { documento_devolucion, grupo_numero }
  devolucionesDoc.forEach(d => {
    (d.items || []).forEach(i => {
      if (!crucePorCodigo[i.codigo]) {
        crucePorCodigo[i.codigo] = { documento_devolucion: d.documento, grupo_numero: d.grupo_numero };
      }
    });
  });

  const productosPagados = [];
  const productosPendientes = [];
  (prestamo.items || []).forEach(i => {
    const disponible = pagadoPorCodigo[i.codigo] || 0;
    const pagado = Math.min(Number(i.cantidad), disponible);
    const pendiente = Math.max(0, Number(i.cantidad) - pagado);
    const info = crucePorCodigo[i.codigo] || {};
    if (pagado > 0) {
      productosPagados.push({
        codigo: i.codigo, nombre: i.nombre, cantidad: pagado, valor: pagado * Number(i.precio_unitario || 0),
        documento_devolucion: info.documento_devolucion || '',
        numero_cruce: info.grupo_numero || '',
      });
    }
    if (pendiente > 0) {
      productosPendientes.push({ codigo: i.codigo, nombre: i.nombre, cantidad: pendiente, valor: pendiente * Number(i.precio_unitario || 0) });
    }
  });

  // Documentos de devolución únicos, para mostrar en el encabezado
  const documentosDevolucion = Array.from(new Set(devolucionesDoc.map(d => d.documento).filter(Boolean)));

  return { devolucionesDoc, documentosDevolucion, productosPagados, productosPendientes };
}

function ModalReportePorPrestamo({ prestamos, cruces, clinicas, onClose }) {
  const [tipo, setTipo] = useState('todos');       // todos | egreso | ingreso
  const [clinica, setClinica] = useState('');
  const [estado, setEstado] = useState('todos');    // todos | abierto | parcial | cerrado
  const [texto, setTexto] = useState('');
  const [expandido, setExpandido] = useState(null);

  const inputS = { padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' };

  const base = (prestamos || []).filter(p => ['ingreso', 'egreso'].includes(p.tipo));

  const filtrados = base.filter(p => {
    if (tipo !== 'todos' && p.tipo !== tipo) return false;
    if (estado !== 'todos' && p.estado !== estado) return false;
    if (clinica && p.clinica_nombre !== clinica) return false;
    if (texto) {
      const t = texto.toLowerCase();
      const enDoc = (p.documento_contable || '').toLowerCase().includes(t);
      const enClinica = (p.clinica_nombre || '').toLowerCase().includes(t);
      const enItems = (p.items || []).some(i => (i.codigo || '').toLowerCase().includes(t) || (i.nombre || '').toLowerCase().includes(t));
      if (!enDoc && !enClinica && !enItems) return false;
    }
    return true;
  }).sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));

  const clinicasDisponibles = Array.from(new Set(base.map(p => p.clinica_nombre).filter(Boolean))).sort();

  function exportarExcel() {
    const filas = [];
    filtrados.forEach(p => {
      const det = construirDetallePrestamo(p, cruces);
      const devolucionesTxt = det.documentosDevolucion.join(', ') || '—';

      const filaBase = {
        Documento: p.documento_contable,
        Tipo: p.tipo === 'egreso' ? 'EPO' : 'IPE',
        Clínica: p.clinica_nombre,
        Fecha: fmtFecha(p.fecha),
        Estado: p.estado,
        Devoluciones: devolucionesTxt,
      };

      if (det.productosPagados.length === 0 && det.productosPendientes.length === 0) {
        filas.push({ ...filaBase, Situación: 'Sin movimiento', Producto: '', Código: '', Cantidad: '', Valor: '', 'Doc. devolución': '', 'N° cruce': '' });
        return;
      }
      det.productosPagados.forEach(prod => {
        filas.push({ ...filaBase, Situación: 'Pagado', Producto: prod.nombre, Código: prod.codigo, Cantidad: prod.cantidad, Valor: prod.valor, 'Doc. devolución': prod.documento_devolucion || '', 'N° cruce': prod.numero_cruce || '' });
      });
      det.productosPendientes.forEach(prod => {
        filas.push({ ...filaBase, Situación: 'Pendiente', Producto: prod.nombre, Código: prod.codigo, Cantidad: prod.cantidad, Valor: prod.valor, 'Doc. devolución': '', 'N° cruce': '' });
      });
    });

    const ws = XLSX.utils.json_to_sheet(filas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Prestamo por prestamo');
    XLSX.writeFile(wb, `prestamo_por_prestamo_${new Date().toISOString().substring(0, 10)}.xlsx`);
  }

  return (
    <Modal onClose={onClose} titulo="Préstamo por préstamo — devoluciones, pagos y pendientes">
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Tipo</div>
          <select value={tipo} onChange={e => setTipo(e.target.value)} style={inputS}>
            <option value="todos">Todos</option>
            <option value="egreso">EPO (dados)</option>
            <option value="ingreso">IPE (recibidos)</option>
          </select>
        </div>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Clínica</div>
          <select value={clinica} onChange={e => setClinica(e.target.value)} style={inputS}>
            <option value="">Todas</option>
            {clinicasDisponibles.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Estado</div>
          <select value={estado} onChange={e => setEstado(e.target.value)} style={inputS}>
            <option value="todos">Todos</option>
            <option value="abierto">Abierto</option>
            <option value="parcial">Parcial</option>
            <option value="cerrado">Cerrado</option>
          </select>
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Buscar</div>
          <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Documento, clínica, producto o código…" style={{ ...inputS, width: '100%', boxSizing: 'border-box' }} />
        </div>
        <button onClick={exportarExcel}
          style={{ padding: '8px 14px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          ↓ Exportar a Excel
        </button>
      </div>

      <div style={{ fontSize: 12, color: 'var(--t-text-muted)', marginBottom: 10 }}>{filtrados.length} préstamo(s)</div>

      {filtrados.length === 0 && (
        <div style={{ fontSize: 12, color: 'var(--t-text-muted)', padding: 20, textAlign: 'center' }}>Sin resultados para el filtro seleccionado</div>
      )}

      {filtrados.map(p => {
        const det = construirDetallePrestamo(p, cruces);
        const abierto = expandido === p.id;
        const badgeTipo = p.tipo === 'egreso' ? 'EPO' : 'IPE';
        const badgeDevol = p.tipo === 'egreso' ? 'IDP' : 'ED';
        return (
          <div key={p.id} style={{ border: '1px solid var(--t-border)', borderRadius: 8, marginBottom: 8, overflow: 'hidden' }}>
            <div onClick={() => setExpandido(abierto ? null : p.id)}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'var(--t-bg-inner)', cursor: 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, padding: '2px 7px', borderRadius: 10, background: p.tipo === 'egreso' ? '#ef4444' : '#3b82f6', color: '#fff', fontWeight: 600 }}>{badgeTipo}</span>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{p.documento_contable}</span>
                <span style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>{p.clinica_nombre} · {fmtFecha(p.fecha)}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: p.estado === 'cerrado' ? '#22c55e' : p.estado === 'parcial' ? '#f59e0b' : 'var(--t-text-muted)' }}>{p.estado}</span>
                <span style={{ fontSize: 12 }}>{abierto ? '▾' : '▸'}</span>
              </div>
            </div>

            {abierto && (
              <div style={{ padding: '10px 12px' }}>
                <div style={{ fontSize: 12, marginBottom: 10 }}>
                  <span style={{ color: 'var(--t-text-muted)' }}>Devoluciones ({badgeDevol}) cruzadas: </span>
                  {det.documentosDevolucion.length > 0
                    ? det.documentosDevolucion.map((d, i) => (
                        <span key={d} style={{ fontWeight: 600 }}>{d}{i < det.documentosDevolucion.length - 1 ? ', ' : ''}</span>
                      ))
                    : <span style={{ color: 'var(--t-text-muted)' }}>Sin devoluciones cruzadas</span>}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: '#22c55e' }}>✓ Productos pagados</div>
                    {det.productosPagados.length === 0 && <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Ninguno</div>}
                    {det.productosPagados.length > 0 && (
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                        <thead>
                          <tr style={{ color: 'var(--t-text-muted)', textAlign: 'left' }}>
                            <th style={{ padding: '3px 6px', fontWeight: 500 }}>Producto</th>
                            <th style={{ padding: '3px 6px', fontWeight: 500 }}>Código</th>
                            <th style={{ padding: '3px 6px', fontWeight: 500, textAlign: 'right' }}>Cant.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {det.productosPagados.map((prod, i) => (
                            <tr key={i} style={{ borderTop: '1px solid var(--t-border)' }}>
                              <td style={{ padding: '3px 6px' }}>{prod.nombre}</td>
                              <td style={{ padding: '3px 6px', color: 'var(--t-text-muted)' }}>{prod.codigo}</td>
                              <td style={{ padding: '3px 6px', textAlign: 'right' }}>{prod.cantidad}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: '#f59e0b' }}>⏳ Productos pendientes</div>
                    {det.productosPendientes.length === 0 && <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>Ninguno</div>}
                    {det.productosPendientes.length > 0 && (
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                        <thead>
                          <tr style={{ color: 'var(--t-text-muted)', textAlign: 'left' }}>
                            <th style={{ padding: '3px 6px', fontWeight: 500 }}>Producto</th>
                            <th style={{ padding: '3px 6px', fontWeight: 500 }}>Código</th>
                            <th style={{ padding: '3px 6px', fontWeight: 500, textAlign: 'right' }}>Cant.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {det.productosPendientes.map((prod, i) => (
                            <tr key={i} style={{ borderTop: '1px solid var(--t-border)' }}>
                              <td style={{ padding: '3px 6px' }}>{prod.nombre}</td>
                              <td style={{ padding: '3px 6px', color: 'var(--t-text-muted)' }}>{prod.codigo}</td>
                              <td style={{ padding: '3px 6px', textAlign: 'right' }}>{prod.cantidad}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </Modal>
  );
}

// ─── Reporte de cruces en orden cronológico, con saldo descontado por préstamo ─

// Reporte de cruces en orden cronológico: recorre TODOS los cruces en el
// orden global en que se registraron (fecha del cruce) y va descontando el
// saldo pendiente de cada préstamo a medida que avanza, para que cada fila
// muestre cuánto quedó pendiente DESPUÉS de ese cruce puntual.
//
// Una misma devolución puede cruzarse contra varios préstamos distintos
// (ej. IDP5 repartida entre EPO1 y EPO2). El backend no guarda cuánta
// cantidad de cada producto se le asignó a cada préstamo en particular —
// cada cruce trae SIEMPRE el total de ítems del documento de devolución
// completo. Por eso el "sobrante" no puede calcularse cruce por cruce de
// forma aislada (eso duplicaría el mismo sobrante una vez por cada préstamo
// que comparte la devolución): se lleva un pool COMPARTIDO por devolución +
// código de producto, que se va descontando a medida que cada préstamo
// cruzado con esa devolución reclama su parte. Lo que sobra en el pool
// después de procesar todos los cruces de esa devolución es el sobrante
// real, y se anota una sola vez (en la última fila cronológica que tocó esa
// devolución+código), no una vez por préstamo.
function construirReporteCrucesCronologico(prestamos, cruces) {
  const base = (prestamos || []).filter(p => ['ingreso', 'egreso'].includes(p.tipo));
  const basePorId = new Map(base.map(p => [p.id, p]));

  // Todos los cruces relevantes (cuyo préstamo cae dentro del set filtrado),
  // en orden cronológico GLOBAL — no agrupados por préstamo — para que el
  // pool compartido de cada devolución se reparta en el orden real en que
  // se fue cruzando contra uno u otro préstamo.
  const crucesRelevantes = (cruces || [])
    .filter(c => basePorId.has(c.prestamo_id))
    .slice()
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  if (crucesRelevantes.length === 0) return [];

  // Estado por préstamo (saldo restante por código, precios, totales) — se
  // inicializa la primera vez que se toca ese préstamo.
  const estadoPrestamo = new Map();
  function getEstadoPrestamo(p) {
    if (!estadoPrestamo.has(p.id)) {
      const saldoPorCodigo = {}, precioPorCodigo = {}, nombrePorCodigo = {}, cantidadTotalPorCodigo = {}, valorTotalPorCodigo = {};
      (p.items || []).forEach(i => {
        saldoPorCodigo[i.codigo] = Number(i.cantidad);
        precioPorCodigo[i.codigo] = Number(i.precio_unitario || 0);
        nombrePorCodigo[i.codigo] = i.nombre;
        // Total prestado de ESTE producto puntual (no del documento completo).
        cantidadTotalPorCodigo[i.codigo] = Number(i.cantidad);
        valorTotalPorCodigo[i.codigo] = Number(i.cantidad) * Number(i.precio_unitario || 0);
      });
      estadoPrestamo.set(p.id, { saldoPorCodigo, precioPorCodigo, nombrePorCodigo, cantidadTotalPorCodigo, valorTotalPorCodigo });
    }
    return estadoPrestamo.get(p.id);
  }

  // Pool compartido por devolución + código: cuánto de esa devolución queda
  // sin aplicar a NINGÚN préstamo todavía. Se inicializa una sola vez con la
  // cantidad total del documento (es la misma para todos los cruces que
  // referencian esa devolución, ya que el backend siempre trae el total).
  const poolDevolucion = new Map();
  function getPoolDevolucion(c) {
    if (!poolDevolucion.has(c.devolucion_id)) {
      const pool = {};
      (c.devolucion_items || []).forEach(it => {
        pool[it.codigo] = (pool[it.codigo] || 0) + Number(it.cantidad);
      });
      poolDevolucion.set(c.devolucion_id, pool);
    }
    return poolDevolucion.get(c.devolucion_id);
  }

  const filas = [];
  // Última fila (por índice) que tocó cada combinación devolución+código —
  // para anotarle ahí el sobrante final una vez se sepa cuánto quedó sin
  // aplicar tras procesar TODOS los cruces de esa devolución.
  const ultimaFilaPorDevolucionCodigo = new Map();

  crucesRelevantes.forEach(c => {
    const p = basePorId.get(c.prestamo_id);
    const est = getEstadoPrestamo(p);
    const pool = getPoolDevolucion(c);
    const itemsDevueltos = c.devolucion_items || [];

    const tipoLabel = p.tipo === 'egreso' ? 'EPO' : 'IPE';
    const tipoLabelDevol = p.tipo === 'egreso' ? 'IDP' : 'ED';

    const detalleProductos = [];
    const filasProducto = [];

    // Cruce manual: código devuelto -> código del préstamo al que se aplicó
    // en ESTE par (solo cuando se registró a mano con códigos distintos).
    const manualDe = {};
    (c.items_cruzados || []).forEach(x => {
      if (x.codigo_prestamo && x.codigo_prestamo !== x.codigo && !manualDe[x.codigo]) manualDe[x.codigo] = x.codigo_prestamo;
    });

    itemsDevueltos.forEach(it => {
      const codigo = it.codigo;
      const codigoP = Object.prototype.hasOwnProperty.call(est.saldoPorCodigo, codigo) ? codigo : (manualDe[codigo] || codigo);
      const perteneceAlPrestamo = Object.prototype.hasOwnProperty.call(est.saldoPorCodigo, codigoP);
      const precio = est.precioPorCodigo[codigoP] != null ? est.precioPorCodigo[codigoP] : Number(it.precio_unitario || 0);

      // Lo que queda del pool compartido de esta devolución para este código,
      // topado por lo que este préstamo puntual todavía tiene pendiente.
      const poolDisponible = Math.max(pool[codigo] || 0, 0);
      const disponiblePrestamo = Math.max(est.saldoPorCodigo[codigoP] || 0, 0);
      const aplicada = Math.min(poolDisponible, disponiblePrestamo);

      pool[codigo] = poolDisponible - aplicada;
      if (perteneceAlPrestamo) est.saldoPorCodigo[codigoP] = disponiblePrestamo - aplicada;

      if (aplicada > 0) {
        detalleProductos.push(`${est.nombrePorCodigo[codigoP] || it.nombre || codigo} (${aplicada})`);
      }

      // Producto del préstamo (EPO/IPE) que corresponde por código (o por
      // cruce manual) — sólo se llena si existe realmente en el préstamo.
      filasProducto.push({
        codigo_producto_prestamo: perteneceAlPrestamo ? codigoP : '',
        descripcion_producto_prestamo: perteneceAlPrestamo ? (est.nombrePorCodigo[codigoP] || '') : '',
        producto_devuelto: it.nombre || est.nombrePorCodigo[codigo] || codigo,
        codigo_producto_devuelto: codigo,
        cantidad_devuelta_producto: aplicada,
        valor_devuelto_producto: aplicada * precio,
        // El sobrante de este producto se completa DESPUÉS de procesar todos
        // los cruces (puede haber más de un préstamo compartiendo la misma
        // devolución) — ver el bloque de "sobrante final" más abajo.
        tiene_sobrante_producto: false,
        sobrante_cantidad_producto: 0,
        sobrante_valor_producto: 0,
        // Cantidad/valor total prestado de ESTE producto específico dentro
        // del préstamo (no del documento completo).
        cantidad_total_producto: perteneceAlPrestamo ? (est.cantidadTotalPorCodigo[codigoP] || 0) : 0,
        valor_total_producto: perteneceAlPrestamo ? (est.valorTotalPorCodigo[codigoP] || 0) : 0,
        // Saldo pendiente de ESTE producto puntual después de este cruce.
        saldo_pendiente_cantidad_producto: perteneceAlPrestamo ? Math.max(est.saldoPorCodigo[codigoP] || 0, 0) : 0,
        saldo_pendiente_valor_producto: perteneceAlPrestamo ? Math.max(est.saldoPorCodigo[codigoP] || 0, 0) * precio : 0,
        _codigo: codigo,
        _precio: precio,
      });
    });

    if (filasProducto.length === 0) {
      // Cruce sin ítems de devolución detallados (caso raro): fila vacía en
      // las columnas de producto para no perder el cruce del reporte.
      filasProducto.push({
        codigo_producto_prestamo: '', descripcion_producto_prestamo: '',
        producto_devuelto: '', codigo_producto_devuelto: '',
        cantidad_devuelta_producto: 0, valor_devuelto_producto: 0,
        tiene_sobrante_producto: false, sobrante_cantidad_producto: 0, sobrante_valor_producto: 0,
        cantidad_total_producto: 0, valor_total_producto: 0,
        saldo_pendiente_cantidad_producto: 0, saldo_pendiente_valor_producto: 0,
        _codigo: null, _precio: 0,
      });
    }

    const saldoPendienteDocCantidad = Object.values(est.saldoPorCodigo).reduce((s, v) => s + Math.max(v, 0), 0);
    const saldoPendienteDocValor = Object.entries(est.saldoPorCodigo)
      .reduce((s, [cod, v]) => s + Math.max(v, 0) * (est.precioPorCodigo[cod] || 0), 0);

    const descripcion = c.observaciones || c.grupo_observaciones
      || `Cruce ${tipoLabel} ${p.documento_contable} con ${tipoLabelDevol} ${c.devolucion_doc}`;

    // Una fila por producto cruzado (código igual entre préstamo y
    // devolución), conservando el resto de la información del cruce.
    filasProducto.forEach(fp => {
      const idx = filas.length;
      filas.push({
        documento_prestamo: p.documento_contable,
        tipo: tipoLabel,
        clinica: p.clinica_nombre || '—',
        fecha_prestamo: p.fecha,
        numero_cruce: c.grupo_numero || '',
        fecha_cruce: c.created_at,
        documento_devolucion: c.devolucion_doc,
        tipo_devolucion: tipoLabelDevol,
        estado_devolucion: c.estado_devolucion || '',
        descripcion,
        // ── 4 columnas: producto del préstamo (EPO/IPE) alineado con el
        // producto devuelto (IDP/ED) por coincidencia de código ──
        codigo_producto_prestamo: fp.codigo_producto_prestamo,
        descripcion_producto_prestamo: fp.descripcion_producto_prestamo,
        producto_devuelto: fp.producto_devuelto,
        codigo_producto_devuelto: fp.codigo_producto_devuelto,
        productos_devueltos: detalleProductos.join(', ') || '—',
        cantidad_devuelta: fp.cantidad_devuelta_producto,
        valor_devuelto: fp.valor_devuelto_producto,
        tiene_sobrante: fp.tiene_sobrante_producto,
        sobrante_cantidad: fp.sobrante_cantidad_producto,
        sobrante_valor: fp.sobrante_valor_producto,
        sobrante_detalle: '',
        // Saldo pendiente de ESTE producto puntual (no del documento
        // completo) — es lo que falta por devolver de este código
        // específico después de este cruce.
        saldo_pendiente_cantidad: fp.saldo_pendiente_cantidad_producto,
        saldo_pendiente_valor: fp.saldo_pendiente_valor_producto,
        // Se conserva aparte el saldo pendiente del documento completo
        // (todos los productos), por si sirve de referencia general.
        saldo_pendiente_documento_cantidad: saldoPendienteDocCantidad,
        saldo_pendiente_documento_valor: saldoPendienteDocValor,
        cantidad_total_prestamo: fp.cantidad_total_producto,
        valor_total_prestamo: fp.valor_total_producto,
        estado_prestamo: p.estado,
      });

      if (fp._codigo) {
        ultimaFilaPorDevolucionCodigo.set(`${c.devolucion_id}|${fp._codigo}`, { idx, precio: fp._precio, nombre: fp.producto_devuelto });
      }
    });
  });

  // ── Sobrante final por devolución+código ──────────────────────────
  // Ya se procesaron todos los cruces de todos los préstamos que comparten
  // cada devolución: lo que quede en el pool es lo que esa devolución trajo
  // de más y ningún préstamo pudo absorber. Se anota UNA sola vez, en la
  // última fila cronológica que tocó esa devolución+código — así no se
  // duplica el mismo sobrante en cada préstamo con el que se cruzó.
  poolDevolucion.forEach((porCodigo, devId) => {
    Object.entries(porCodigo).forEach(([codigo, sobrante]) => {
      if (sobrante <= 0) return;
      const ref = ultimaFilaPorDevolucionCodigo.get(`${devId}|${codigo}`);
      if (!ref) return;
      const fila = filas[ref.idx];
      fila.tiene_sobrante = true;
      fila.sobrante_cantidad = sobrante;
      fila.sobrante_valor = sobrante * ref.precio;
      fila.sobrante_detalle = `${ref.nombre} (+${sobrante})`;
    });
  });

  // Orden final: por préstamo (documento) y dentro de cada uno, cronológico
  return filas.sort((a, b) => {
    if (a.documento_prestamo !== b.documento_prestamo) return String(a.documento_prestamo).localeCompare(String(b.documento_prestamo));
    return new Date(a.fecha_cruce) - new Date(b.fecha_cruce);
  });
}

// Saldo pendiente por préstamo (para las hojas "Saldo pendiente EPO/IPE" del Excel)
function construirSaldoPorPrestamo(prestamos, cruces) {
  return (prestamos || [])
    .filter(p => ['ingreso', 'egreso'].includes(p.tipo))
    .map(p => {
      const det = construirDetallePrestamo(p, cruces);
      const cantidadTotal = (p.items || []).reduce((s, i) => s + Number(i.cantidad), 0);
      const valorTotal = (p.items || []).reduce((s, i) => s + Number(i.cantidad) * Number(i.precio_unitario || 0), 0);
      const cantidadPagada = det.productosPagados.reduce((s, x) => s + x.cantidad, 0);
      const valorPagado = det.productosPagados.reduce((s, x) => s + x.valor, 0);
      const cantidadPendiente = det.productosPendientes.reduce((s, x) => s + x.cantidad, 0);
      const valorPendiente = det.productosPendientes.reduce((s, x) => s + x.valor, 0);
      return {
        tipo: p.tipo,
        documento: p.documento_contable,
        clinica: p.clinica_nombre || 'Sin clínica',
        bodega: p.bodega_nombre || p.bodega_codigo || 'Sin bodega',
        fecha: p.fecha,
        estado: p.estado,
        cantidadTotal, cantidadPagada, cantidadPendiente,
        valorTotal, valorPagado, valorPendiente,
      };
    });
}

function ModalReporteCruces({ prestamos, cruces, clinicas, onClose }) {
  const [filtroTipo, setFiltroTipo] = useState('todos');       // todos | egreso | ingreso
  const [filtroClinica, setFiltroClinica] = useState('');
  const [filtroAnio, setFiltroAnio] = useState('');

  const inputS = { padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' };

  const base = (prestamos || []).filter(p => ['ingreso', 'egreso'].includes(p.tipo));
  const clinicasDisponibles = Array.from(new Set(base.map(p => p.clinica_nombre).filter(Boolean))).sort();
  const aniosDisponibles = Array.from(new Set(base.map(p => (p.fecha ? String(p.fecha).substring(0, 4) : null)).filter(Boolean))).sort().reverse();

  const baseFiltrada = base.filter(p => {
    if (filtroTipo !== 'todos' && p.tipo !== filtroTipo) return false;
    if (filtroClinica && p.clinica_nombre !== filtroClinica) return false;
    if (filtroAnio && !(String(p.fecha || '').startsWith(filtroAnio))) return false;
    return true;
  });

  const filasCronologicas = construirReporteCrucesCronologico(baseFiltrada, cruces);
  const datosSaldos = construirSaldoPorPrestamo(baseFiltrada, cruces);
  const saldoEPO = datosSaldos.filter(r => r.tipo === 'egreso').sort((a, b) => b.valorPendiente - a.valorPendiente);
  const saldoIPE = datosSaldos.filter(r => r.tipo === 'ingreso').sort((a, b) => b.valorPendiente - a.valorPendiente);

  function exportarExcel() {
    const hojaCruces = filasCronologicas.map(f => ({
      'Documento Préstamo': f.documento_prestamo,
      'Tipo': f.tipo,
      'Clínica': f.clinica,
      'Fecha Préstamo': fmtFecha(f.fecha_prestamo),
      'N° Cruce': f.numero_cruce,
      'Fecha Cruce': fmtFecha(f.fecha_cruce),
      'Documento Devolución': f.documento_devolucion,
      'Tipo Devolución': f.tipo_devolucion,
      'Estado Devolución': badgeEstado(f.estado_devolucion).label,
      'Descripción del Cruce': f.descripcion,
      'Código Producto Préstamo (EPO/IPE)': f.codigo_producto_prestamo,
      'Descripción Producto Préstamo (EPO/IPE)': f.descripcion_producto_prestamo,
      'Producto Devuelto (IDP/ED)': f.producto_devuelto,
      'Código Producto Devuelto': f.codigo_producto_devuelto,
      'Productos Devueltos en este Cruce': f.productos_devueltos,
      'Cantidad Devuelta (este producto)': f.cantidad_devuelta,
      'Valor Devuelto (este producto) $': f.valor_devuelto,
      '⚠ Sobrante (revisar)': f.tiene_sobrante ? 'SÍ' : '',
      'Cantidad Sobrante': f.sobrante_cantidad || '',
      'Valor Sobrante $': f.sobrante_valor || '',
      'Detalle del Sobrante': f.sobrante_detalle || '',
      'Saldo Pendiente Cantidad (este producto, tras este cruce)': f.saldo_pendiente_cantidad,
      'Saldo Pendiente Valor $ (este producto, tras este cruce)': f.saldo_pendiente_valor,
      'Saldo Pendiente Cantidad (documento completo, tras este cruce)': f.saldo_pendiente_documento_cantidad,
      'Saldo Pendiente Valor $ (documento completo, tras este cruce)': f.saldo_pendiente_documento_valor,
      'Cantidad Total del Préstamo': f.cantidad_total_prestamo,
      'Valor Total del Préstamo $': f.valor_total_prestamo,
      'Estado Actual del Préstamo': f.estado_prestamo,
    }));

    const filaSaldo = r => ({
      'Documento': r.documento,
      'Clínica': r.clinica,
      'Bodega': r.bodega,
      'Fecha': fmtFecha(r.fecha),
      'Estado': r.estado,
      'Cantidad Total': r.cantidadTotal,
      'Cantidad Pagada': r.cantidadPagada,
      'Cantidad Pendiente': r.cantidadPendiente,
      'Valor Total $': r.valorTotal,
      'Valor Pagado $': r.valorPagado,
      'Valor Pendiente $': r.valorPendiente,
    });

    const filasConSobrante = filasCronologicas.filter(f => f.tiene_sobrante);
    const hojaSobrantes = filasConSobrante.map(f => ({
      'Documento Préstamo': f.documento_prestamo,
      'Tipo': f.tipo,
      'Clínica': f.clinica,
      'Documento Devolución': f.documento_devolucion,
      'Fecha Cruce': fmtFecha(f.fecha_cruce),
      'Cantidad Sobrante': f.sobrante_cantidad,
      'Valor Sobrante $': f.sobrante_valor,
      'Detalle del Sobrante': f.sobrante_detalle,
      'Posible explicación': 'Esta devolución trajo más cantidad de la que el préstamo tenía pendiente en ese momento. Puede deberse a que también se cruzó (o debía cruzarse) contra otro préstamo del mismo tipo.',
    }));

    const hojaLeyenda = [
      { Columna: 'Sobrante', Explicación: 'Cantidad/valor de una devolución que NO se pudo descontar del saldo de este préstamo porque ya no tenía pendiente suficiente. No se pierde el dato: probablemente pertenece a otro préstamo cruzado con la misma devolución.' },
      { Columna: 'Saldo Pendiente (después de este cruce)', Explicación: 'Lo que le queda pendiente al préstamo justo después de aplicar ese cruce, en el orden cronológico en que se registraron los cruces (created_at).' },
      { Columna: 'Cantidad/Valor Devuelto (este cruce)', Explicación: 'Solo la porción de la devolución que sí se pudo aplicar al saldo del préstamo (tope: lo que quedaba pendiente).' },
      { Columna: '', Explicación: '' },
      { Columna: 'Revisar la hoja "Sobrantes a revisar"', Explicación: 'Contiene solo las filas donde hubo sobrante, para auditar más rápido sin recorrer todo el histórico.' },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojaCruces), 'Cruces cronologico');
    if (hojaSobrantes.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojaSobrantes), 'Sobrantes a revisar');
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(saldoEPO.map(filaSaldo)), 'Saldo pendiente EPO');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(saldoIPE.map(filaSaldo)), 'Saldo pendiente IPE');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(hojaLeyenda), 'Leyenda');
    XLSX.writeFile(wb, `cruces_saldo_prestamos_${new Date().toISOString().substring(0, 10)}.xlsx`);
  }

  const totalPendienteEPO = saldoEPO.reduce((s, r) => s + r.valorPendiente, 0);
  const totalPendienteIPE = saldoIPE.reduce((s, r) => s + r.valorPendiente, 0);
  const cantidadSobrantes = filasCronologicas.filter(f => f.tiene_sobrante).length;

  return (
    <Modal onClose={onClose} titulo="Cruces cronológicos y saldo pendiente por préstamo" maxWidth={1000}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Tipo</div>
          <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)} style={inputS}>
            <option value="todos">EPO + IPE</option>
            <option value="egreso">Solo EPO (dados)</option>
            <option value="ingreso">Solo IPE (recibidos)</option>
          </select>
        </div>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Clínica</div>
          <select value={filtroClinica} onChange={e => setFiltroClinica(e.target.value)} style={inputS}>
            <option value="">Todas</option>
            {clinicasDisponibles.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Año</div>
          <select value={filtroAnio} onChange={e => setFiltroAnio(e.target.value)} style={inputS}>
            <option value="">Todos</option>
            {aniosDisponibles.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }} />
        <button onClick={exportarExcel}
          style={{ padding: '8px 14px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          ↓ Exportar a Excel
        </button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={{ background: 'var(--t-bg-inner)', border: '1px solid var(--t-border)', borderRadius: 8, padding: '10px 14px', flex: 1, minWidth: 150 }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Cruces (filas)</div>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{filasCronologicas.length}</div>
        </div>
        <div style={{ background: 'var(--t-bg-inner)', border: '1px solid var(--t-border)', borderRadius: 8, padding: '10px 14px', flex: 1, minWidth: 150 }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Pendiente EPO (dados)</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#ef4444' }}>{fmt(totalPendienteEPO)}</div>
        </div>
        <div style={{ background: 'var(--t-bg-inner)', border: '1px solid var(--t-border)', borderRadius: 8, padding: '10px 14px', flex: 1, minWidth: 150 }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>Pendiente IPE (recibidos)</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#3b82f6' }}>{fmt(totalPendienteIPE)}</div>
        </div>
        <div style={{ background: cantidadSobrantes > 0 ? 'rgba(239,68,68,0.12)' : 'var(--t-bg-inner)', border: `1px solid ${cantidadSobrantes > 0 ? '#ef4444' : 'var(--t-border)'}`, borderRadius: 8, padding: '10px 14px', flex: 1, minWidth: 150 }}>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 4 }}>⚠ Cruces con sobrante</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: cantidadSobrantes > 0 ? '#ef4444' : 'var(--t-text-primary)' }}>{cantidadSobrantes}</div>
        </div>
      </div>

      {cantidadSobrantes > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: 'rgba(239,68,68,0.1)', border: '1px solid #ef4444', borderRadius: 8, padding: '10px 12px', marginBottom: 14, fontSize: 12 }}>
          <span style={{ fontSize: 16 }}>⚠️</span>
          <div>
            <strong>Hay {cantidadSobrantes} cruce(s) con sobrante</strong> — la devolución trajo más cantidad de la que ese préstamo tenía pendiente en ese momento.
            Estas filas están marcadas abajo con ⚠ y se listan aparte en la hoja <strong>"Sobrantes a revisar"</strong> del Excel.
            Revisa si esa devolución también debía cruzarse contra otro préstamo.
          </div>
        </div>
      )}

      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Vista previa — cruces en orden cronológico</div>
      <div style={{ maxHeight: 380, overflow: 'auto', border: '1px solid var(--t-border)', borderRadius: 8 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
          <thead style={{ position: 'sticky', top: 0, background: 'var(--t-bg-inner)' }}>
            <tr style={{ textAlign: 'left', color: 'var(--t-text-muted)' }}>
              <th style={{ padding: '6px 8px' }}></th>
              <th style={{ padding: '6px 8px' }}>Préstamo</th>
              <th style={{ padding: '6px 8px' }}>Tipo</th>
              <th style={{ padding: '6px 8px' }}>Devolución</th>
              <th style={{ padding: '6px 8px' }}>Estado devolución</th>
              <th style={{ padding: '6px 8px' }}>Fecha cruce</th>
              <th style={{ padding: '6px 8px' }}>Descripción</th>
              <th style={{ padding: '6px 8px' }}>Cód. producto préstamo</th>
              <th style={{ padding: '6px 8px' }}>Descripción producto préstamo</th>
              <th style={{ padding: '6px 8px' }}>Producto devuelto</th>
              <th style={{ padding: '6px 8px' }}>Cód. producto devuelto</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cant. devuelta</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Valor devuelto</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }} title="Saldo pendiente de este producto puntual, no del documento completo">Saldo pendiente (producto)</th>
            </tr>
          </thead>
          <tbody>
            {filasCronologicas.length === 0 && (
              <tr><td colSpan={14} style={{ padding: 20, textAlign: 'center', color: 'var(--t-text-muted)' }}>Sin cruces para este filtro</td></tr>
            )}
            {filasCronologicas.map((f, i) => {
              const codigosCoinciden = f.codigo_producto_prestamo && f.codigo_producto_prestamo === f.codigo_producto_devuelto;
              return (
              <tr key={i} style={{ borderTop: '1px solid var(--t-border)', background: f.tiene_sobrante ? 'rgba(239,68,68,0.08)' : 'transparent' }}
                title={f.tiene_sobrante ? `Sobrante: ${f.sobrante_detalle} — Valor sobrante: ${fmt(f.sobrante_valor)}` : undefined}>
                <td style={{ padding: '5px 8px', textAlign: 'center' }}>{f.tiene_sobrante ? '⚠️' : ''}</td>
                <td style={{ padding: '5px 8px', fontWeight: 600 }}>{f.documento_prestamo}</td>
                <td style={{ padding: '5px 8px' }}>{f.tipo}</td>
                <td style={{ padding: '5px 8px' }}>{f.documento_devolucion}</td>
                <td style={{ padding: '5px 8px' }}>
                  <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: badgeEstado(f.estado_devolucion).bg, color: badgeEstado(f.estado_devolucion).color }}>
                    {f.tipo_devolucion}: {badgeEstado(f.estado_devolucion).label}
                  </span>
                </td>
                <td style={{ padding: '5px 8px' }}>{fmtFecha(f.fecha_cruce)}</td>
                <td style={{ padding: '5px 8px', color: 'var(--t-text-muted)' }}>{f.descripcion}</td>
                <td style={{ padding: '5px 8px', fontWeight: codigosCoinciden ? 600 : 400, color: codigosCoinciden ? '#22c55e' : 'var(--t-text-primary)' }}>{f.codigo_producto_prestamo || '—'}</td>
                <td style={{ padding: '5px 8px' }}>{f.descripcion_producto_prestamo || '—'}</td>
                <td style={{ padding: '5px 8px' }}>{f.producto_devuelto || '—'}</td>
                <td style={{ padding: '5px 8px', fontWeight: codigosCoinciden ? 600 : 400, color: codigosCoinciden ? '#22c55e' : 'var(--t-text-primary)' }}>{f.codigo_producto_devuelto || '—'}</td>
                <td style={{ padding: '5px 8px', textAlign: 'right' }}>{f.cantidad_devuelta}</td>
                <td style={{ padding: '5px 8px', textAlign: 'right' }}>{fmt(f.valor_devuelto)}</td>
                <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600, color: f.saldo_pendiente_valor > 0 ? '#f59e0b' : '#22c55e' }}>
                  {fmt(f.saldo_pendiente_valor)}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// ─── Reporte detallado de pendientes por devolver (por producto y clínica) ─────

// Texto "→ aplicado a <código> <nombre>" para un ítem cruzado manualmente
// (la devolución entró con un código distinto al que salió en el préstamo).
function etiquetaCruceManual(it) {
  if (!it || !it.codigo_prestamo || it.codigo_prestamo === it.codigo) return null;
  return `↔ aplicado a ${it.codigo_prestamo}${it.nombre_prestamo ? ' ' + it.nombre_prestamo : ''}`;
}

// Líneas ya cruzadas contra este préstamo cuyo código NO existe en él (la
// devolución entró con otro código y el cruce se registró antes de existir
// el cruce manual). La devolución ya las descontó, pero el préstamo no las
// abona a ningún ítem, así que su pendiente nunca baja. Se listan para
// poder aplicarlas a un ítem del préstamo.
// Cruces YA registrados entre este préstamo y una devolución que no le
// abonaron (o le abonaron de menos) productos que coinciden por código: la
// devolución todavía tiene esas unidades disponibles y el préstamo las tiene
// pendientes. Pasa con cruces que quedaron guardados sin productos
// (items_cruzados vacío), por eso el préstamo seguía saliendo pendiente
// aunque el cruce existe. Devuelve por cada cruce las líneas que faltan.
function crucesSinAplicarDe(p, devoluciones = [], cruces = []) {
  const pendientes = Object.fromEntries(itemsPendientesDe(p, devoluciones, cruces).map(i => [i.codigo, i]));
  const restantePorCodigo = Object.fromEntries(Object.values(pendientes).map(i => [i.codigo, i.pendiente]));
  const out = [];
  (cruces || []).filter(c => c.prestamo_id === p.id).forEach(c => {
    // Un cruce viejo sin detalle (NULL) ya cuenta el documento completo; no aplica.
    if (c.items_cruzados === null || c.items_cruzados === undefined) return;
    const d = (devoluciones || []).find(x => x.id === c.devolucion_id);
    if (!d) return;
    const lineas = [];
    itemsPendientesDeDevolucion(d, cruces).forEach(it => {
      const falta = restantePorCodigo[it.codigo] || 0;
      const cant = Math.min(it.pendiente, falta);
      if (cant > 0) {
        lineas.push({ codigo: it.codigo, nombre: it.nombre, precio_unitario: it.precio_unitario, cantidad: cant });
        restantePorCodigo[it.codigo] = falta - cant; // no sugerir lo mismo en dos cruces
      }
    });
    if (lineas.length > 0) out.push({ cruce: c, devolucion: d, lineas });
  });
  return out;
}

function lineasHuerfanasDe(p, cruces = []) {
  const codigosP = new Set((p.items || []).map(i => i.codigo));
  const out = [];
  (cruces || []).filter(c => c.prestamo_id === p.id).forEach(c => {
    const esNull = c.items_cruzados === null || c.items_cruzados === undefined;
    const items = esNull ? (c.devolucion_items || []) : c.items_cruzados;
    items.forEach((it, idx) => {
      if (!(Number(it.cantidad) > 0)) return;
      if (codigosP.has(it.codigo_prestamo || it.codigo)) return;
      out.push({ key: `${c.id}_${idx}`, cruce: c, idx, esNull, item: it });
    });
  });
  return out;
}

function itemsPendientesDe(p, devoluciones, cruces = []) {
  const devueltoPorCodigo = {};

  // Vía directa (tabla legada prestamo_devoluciones) — ahí sí aplica sumar
  // el ítem completo, porque esa vía no reparte una misma devolución entre
  // varios préstamos.
  devoluciones.filter(d => d.prestamo_id === p.id).forEach(d => {
    (d.items || []).forEach(i => {
      devueltoPorCodigo[i.codigo] = (devueltoPorCodigo[i.codigo] || 0) + Number(i.cantidad);
    });
  });

  // Vía multicruce: usar items_cruzados (lo REALMENTE asignado a este
  // préstamo en ese par específico), nunca devolucion_items — ese campo es
  // solo el detalle informativo de TODO el documento de la devolución, sin
  // importar cuánto de eso se le repartió a este préstamo en particular. Si
  // el cruce es viejo y no tiene items_cruzados, se cae a devolucion_items
  // (aproximación razonable solo para cruces 1 a 1, donde ambos coinciden).
  (cruces || []).filter(c => c.prestamo_id === p.id).forEach(c => {
    const items = (c.items_cruzados !== null && c.items_cruzados !== undefined) ? c.items_cruzados : (c.devolucion_items || []);
    items.forEach(it => {
      // Cruce manual: se descuenta del código del préstamo al que se aplicó
      const cod = it.codigo_prestamo || it.codigo;
      devueltoPorCodigo[cod] = (devueltoPorCodigo[cod] || 0) + Number(it.cantidad);
    });
  });

  return (p.items || []).map(i => {
    const devuelto = devueltoPorCodigo[i.codigo] || 0;
    const pendiente = Math.max(0, Number(i.cantidad) - devuelto);
    return { ...i, devuelto, pendiente };
  }).filter(i => i.pendiente > 0);
}

// ─── Pendientes/sobrantes del lado de las DEVOLUCIONES (IDP/ED) ────────────────
// Espejo de itemsPendientesDe, pero visto desde la devolución: cuánto de cada
// producto de esa devolución todavía NO ha sido asignado (cruzado) contra
// ningún préstamo. Usa items_cruzados (la asignación real por producto de
// cada cruce), no devolucion_items (que es solo el detalle informativo del
// documento completo).
function itemsPendientesDeDevolucion(d, cruces = []) {
  const asignadoPorCodigo = {};
  (cruces || []).filter(c => c.devolucion_id === d.id).forEach(c => {
    // Igual que en el resto del archivo (líneas ~1064, ~2264, ~2938): usar
    // items_cruzados (la asignación exacta) cuando existe; si el cruce es
    // viejo y no lo tiene, caer a devolucion_items. Sin este fallback, los
    // cruces antiguos se contaban como "nada asignado" y el documento
    // aparecía como pendiente aunque ya estuviera cerrado.
    const items = (c.items_cruzados !== null && c.items_cruzados !== undefined) ? c.items_cruzados : (c.devolucion_items || []);
    items.forEach(it => {
      asignadoPorCodigo[it.codigo] = (asignadoPorCodigo[it.codigo] || 0) + Number(it.cantidad);
    });
  });
  return (d.items || []).map(i => {
    const asignado = asignadoPorCodigo[i.codigo] || 0;
    const pendiente = Math.max(0, Number(i.cantidad) - asignado);
    return { ...i, asignado, pendiente };
  }).filter(i => i.pendiente > 0);
}

// Productos de una devolución que quedaron marcados como sobrante (unidades
// que no se pudieron asignar a ningún préstamo al momento de cruzar). Se
// deduplica por grupo de cruce, igual que en TabHistorialCruces, para no
// sumar el mismo sobrante varias veces si el grupo tiene varios pares.
//
// OJO: grupo_tiene_sobrante/grupo_sobrante_detalle son una FOTO del momento
// en que se registró ESE cruce puntual. Si después se hace otro cruce que
// termina asignando esas mismas unidades a otro préstamo (por ejemplo, una
// corrección), el cruce original nunca se actualiza — su foto vieja sigue
// diciendo "sobrante" aunque ya se haya resuelto. Por eso acá se topa el
// sobrante bruto acumulado con lo que en verdad sigue sin cubrir: cantidad
// total del ítem en la devolución menos todo lo ya asignado en CUALQUIER
// cruce de esa devolución (no solo los marcados con sobrante).
function itemsSobranteDeDevolucion(d, cruces = []) {
  const cs = cruces || [];

  const gruposVistos = new Set();
  const sobranteBrutoPorCodigo = {};
  cs.filter(c => c.devolucion_id === d.id && c.grupo_tiene_sobrante && c.grupo_numero)
    .forEach(c => {
      if (gruposVistos.has(c.grupo_numero)) return;
      gruposVistos.add(c.grupo_numero);
      (c.grupo_sobrante_detalle || [])
        .filter(s => s.devolucion_id === d.id)
        .forEach(s => {
          sobranteBrutoPorCodigo[s.codigo] = (sobranteBrutoPorCodigo[s.codigo] || 0) + Number(s.cantidad_sobrante || 0);
        });
    });

  const asignadoPorCodigo = {};
  cs.filter(c => c.devolucion_id === d.id).forEach(c => {
    const items = (c.items_cruzados !== null && c.items_cruzados !== undefined) ? c.items_cruzados : (c.devolucion_items || []);
    items.forEach(it => {
      asignadoPorCodigo[it.codigo] = (asignadoPorCodigo[it.codigo] || 0) + Number(it.cantidad);
    });
  });

  const cantidadPorCodigo = {};
  (d.items || []).forEach(i => { cantidadPorCodigo[i.codigo] = Number(i.cantidad || 0); });

  const resultado = {};
  Object.keys(sobranteBrutoPorCodigo).forEach(codigo => {
    const totalItem = cantidadPorCodigo[codigo] || 0;
    const asignado = asignadoPorCodigo[codigo] || 0;
    const sinCubrir = Math.max(0, totalItem - asignado);
    const real = Math.min(sobranteBrutoPorCodigo[codigo], sinCubrir);
    if (real > 0) {
      const nombre = (d.items || []).find(i => i.codigo === codigo)?.nombre || codigo;
      resultado[codigo] = { codigo, nombre, cantidad: real };
    }
  });
  return Object.values(resultado);
}

function construirReportePendientes(prestamos, devoluciones, cruces, tipo, desde, hasta) {
  const filtrados = prestamos.filter(p => {

    if (p.tipo !== tipo) return false;
    if (p.estado === 'cerrado') return false;
    const f = String(p.fecha || '').substring(0, 10);
    if (desde && f && f < desde) return false;
    if (hasta && f && f > hasta) return false;
    return true;
  });

  const porClinica = {};
  let granTotal = 0;

  filtrados.forEach(p => {
    const pendientes = itemsPendientesDe(p, devoluciones, cruces);
    if (pendientes.length === 0) return;
    const clinica = p.clinica_nombre || 'Sin clínica';
    if (!porClinica[clinica]) porClinica[clinica] = { documentos: {}, valorTotal: 0 };

    const docKey = p.documento_contable || p.id;
    if (!porClinica[clinica].documentos[docKey]) {
      porClinica[clinica].documentos[docKey] = {
        documento: p.documento_contable, fecha: p.fecha, productos: [], valorTotal: 0,
      };
    }

    pendientes.forEach(i => {
      const valor = i.pendiente * Number(i.precio_unitario || 0);
      porClinica[clinica].documentos[docKey].productos.push({
        codigo: i.codigo, nombre: i.nombre, cantidad: i.pendiente, valor,
      });
      porClinica[clinica].documentos[docKey].valorTotal += valor;
      porClinica[clinica].valorTotal += valor;
      granTotal += valor;
    });
  });

  return { porClinica, granTotal };
}

// Espejo de construirReportePendientes pero para devoluciones (IDP/ED): agrupa
// por clínica y documento SOLO los productos que aún están pendientes de
// cruzar contra un préstamo, o que quedaron marcados como sobrante. No
// depende del estado del documento completo, sino de si cada producto en
// particular todavía tiene algo pendiente/sobrante — así una devolución
// "parcial" solo muestra los productos que realmente faltan, no todos.
function construirReporteDevolucionesPendientes(devoluciones, cruces, tipoDevolucion, desde, hasta) {
  const filtradas = (devoluciones || []).filter(d => {
    if (d.tipo !== tipoDevolucion) return false;
    const f = String(d.fecha || '').substring(0, 10);
    if (desde && f && f < desde) return false;
    if (hasta && f && f > hasta) return false;
    return true;
  });

  const porClinica = {};
  let granTotal = 0;

  filtradas.forEach(d => {
    const pendientes = itemsPendientesDeDevolucion(d, cruces)
      .map(i => ({ codigo: i.codigo, nombre: i.nombre, cantidad: i.pendiente, precio_unitario: i.precio_unitario, motivo: 'Pendiente por cruzar' }));
    const sobrantes = itemsSobranteDeDevolucion(d, cruces)
      .map(i => ({ codigo: i.codigo, nombre: i.nombre, cantidad: i.cantidad, precio_unitario: 0, motivo: 'Sobrante sin asignar' }));
    const items = [...pendientes, ...sobrantes];
    if (items.length === 0) return;

    const clinica = d.clinica_nombre || 'Sin clínica';
    if (!porClinica[clinica]) porClinica[clinica] = { documentos: {}, valorTotal: 0 };

    const docKey = d.documento_contable || d.id;
    if (!porClinica[clinica].documentos[docKey]) {
      porClinica[clinica].documentos[docKey] = {
        documento: d.documento_contable, fecha: d.fecha, productos: [], valorTotal: 0,
      };
    }

    items.forEach(i => {
      const valor = i.cantidad * Number(i.precio_unitario || 0);
      porClinica[clinica].documentos[docKey].productos.push({
        codigo: i.codigo, nombre: i.nombre, cantidad: i.cantidad, valor, motivo: i.motivo,
      });
      porClinica[clinica].documentos[docKey].valorTotal += valor;
      porClinica[clinica].valorTotal += valor;
      granTotal += valor;
    });
  });

  return { porClinica, granTotal };
}

// ─── TAB PENDIENTES DE CIERRE ───────────────────────────────────────────────────
// Agrupa, solo con los productos que realmente faltan (no el documento
// completo), todo lo que sigue sin cerrarse: préstamos abiertos/parciales
// (EPO/IPE) y devoluciones (IDP/ED) pendientes de cruzar o con sobrante sin
// asignar.
function TabPendientesCierre({ prestamos, devoluciones, cruces, clinicas }) {
  const [desde, setDesde] = useState('2020-01-01');
  const [hasta, setHasta] = useState(new Date().toISOString().substring(0, 10));
  const [busqueda, setBusqueda] = useState('');
  const [expandidos, setExpandidos] = useState(() => new Set());
  const [clinicasColapsadas, setClinicasColapsadas] = useState(() => new Set());
  function toggleClinica(clinica) {
    setClinicasColapsadas(prev => {
      const next = new Set(prev);
      if (next.has(clinica)) next.delete(clinica); else next.add(clinica);
      return next;
    });
  }
  function contraerTodas(nombresClinicas) {
    setClinicasColapsadas(new Set(nombresClinicas));
  }
  function expandirTodas() {
    setClinicasColapsadas(new Set());
  }

  // Los documentos IDP/ED (devoluciones como DOCUMENTO) viven en la tabla
  // "prestamos" con tipo devolucion_ingreso/devolucion_egreso — igual que en
  // TabCruces / TabHistorialCruces. El prop "devoluciones" que llega aquí es
  // la tabla legada prestamo_devoluciones (registros simples ligados a un solo
  // prestamo_id) y NO tiene campo "tipo", así que nunca hace match con IDP/ED.
  const documentosDevolucion = useMemo(
    () => (prestamos || []).filter(p => ['devolucion_ingreso', 'devolucion_egreso'].includes(p.tipo)),
    [prestamos]
  );

  const reporteEPO = useMemo(() => construirReportePendientes(prestamos, devoluciones, cruces, 'egreso', desde, hasta), [prestamos, devoluciones, cruces, desde, hasta]);
  const reporteIPE = useMemo(() => construirReportePendientes(prestamos, devoluciones, cruces, 'ingreso', desde, hasta), [prestamos, devoluciones, cruces, desde, hasta]);
  const reporteIDP = useMemo(() => construirReporteDevolucionesPendientes(documentosDevolucion, cruces, 'devolucion_ingreso', desde, hasta), [documentosDevolucion, cruces, desde, hasta]);
  const reporteED  = useMemo(() => construirReporteDevolucionesPendientes(documentosDevolucion, cruces, 'devolucion_egreso', desde, hasta), [documentosDevolucion, cruces, desde, hasta]);

  const inputS = { padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' };

  const [tipoActivo, setTipoActivo] = useState(null); // null = todos los tipos a la vez

  const TIPOS = [
    { id: 'epo', titulo: 'EPO — Préstamos pendientes', corto: 'EPO', icono: '🏥', reporte: reporteEPO, conMotivo: false, subtitulo: 'Documentos abiertos o parciales — solo los productos aún pendientes' },
    { id: 'ipe', titulo: 'IPE — Préstamos pendientes', corto: 'IPE', icono: '📦', reporte: reporteIPE, conMotivo: false, subtitulo: 'Documentos abiertos o parciales — solo los productos aún pendientes' },
    { id: 'ed',  titulo: 'ED — Devoluciones pendientes', corto: 'ED',  icono: '↩', reporte: reporteED,  conMotivo: true,  subtitulo: 'Solo los productos pendientes de cruzar o con sobrante sin asignar' },
    { id: 'idp', titulo: 'IDP — Devoluciones pendientes', corto: 'IDP', icono: '↩', reporte: reporteIDP, conMotivo: true,  subtitulo: 'Solo los productos pendientes de cruzar o con sobrante sin asignar' },
  ];

  function toggleDoc(key) {
    setExpandidos(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  // Filtra clínicas/documentos según el texto del buscador (documento, clínica o producto/código)
  function filtrarReporte(reporte) {
    const q = busqueda.trim().toLowerCase();
    return Object.keys(reporte.porClinica).sort().map(clinica => {
      const data = reporte.porClinica[clinica];
      const documentos = Object.values(data.documentos)
        .filter(doc => {
          if (!q) return true;
          if (String(doc.documento || '').toLowerCase().includes(q)) return true;
          if (clinica.toLowerCase().includes(q)) return true;
          return doc.productos.some(p =>
            (p.nombre || '').toLowerCase().includes(q) || (p.codigo || '').toLowerCase().includes(q)
          );
        })
        .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
      const valorTotal = documentos.reduce((s, d) => s + d.valorTotal, 0);
      return { clinica, documentos, valorTotal };
    }).filter(c => c.documentos.length > 0);
  }

  // Tarjeta resumen — ya no es un acordeón con su propio árbol adentro; es un
  // filtro clicable. Al hacer clic selecciona ese tipo (la lista de abajo se
  // filtra a solo esos documentos); al hacer clic de nuevo sobre la misma
  // vuelve a mostrar los 4 tipos juntos en la lista unificada.
  function tarjetaResumen(tipo) {
    const clinicasFiltradas = filtrarReporte(tipo.reporte);
    const totalDocumentos = clinicasFiltradas.reduce((s, c) => s + c.documentos.length, 0);
    const activa = tipoActivo === tipo.id;
    return (
      <div key={tipo.id} onClick={() => setTipoActivo(activa ? null : tipo.id)} style={{
        border: activa ? '1px solid var(--t-accent)' : '1px solid var(--t-border)',
        background: activa ? 'var(--t-accent-bg, rgba(186,117,23,0.10))' : 'var(--t-bg-inner)',
        borderRadius: 10, padding: '12px 14px', cursor: 'pointer', userSelect: 'none',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10,
      }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{tipo.icono} {tipo.titulo}</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>{tipo.subtitulo}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: '#BA7517' }}>{fmt(tipo.reporte.granTotal)}</div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>{totalDocumentos} documento{totalDocumentos === 1 ? '' : 's'}</div>
        </div>
      </div>
    );
  }

  // Lista unificada: junta los documentos de los tipos visibles (todos, o
  // solo el seleccionado) en un único árbol por clínica, en vez de 4 árboles
  // independientes repetidos. Cada documento lleva la etiqueta de su tipo
  // para poder distinguirlos cuando se muestran los 4 juntos.
  const tiposVisibles = tipoActivo ? TIPOS.filter(t => t.id === tipoActivo) : TIPOS;
  const porClinicaUnificado = {};
  tiposVisibles.forEach(tipo => {
    filtrarReporte(tipo.reporte).forEach(({ clinica, documentos }) => {
      if (!porClinicaUnificado[clinica]) porClinicaUnificado[clinica] = { documentos: [], valorTotal: 0 };
      documentos.forEach(doc => {
        porClinicaUnificado[clinica].documentos.push({ ...doc, _tipo: tipo });
        porClinicaUnificado[clinica].valorTotal += doc.valorTotal;
      });
    });
  });
  const clinicasUnificadas = Object.entries(porClinicaUnificado)
    .map(([clinica, data]) => ({
      clinica, valorTotal: data.valorTotal,
      // Ordenados por consecutivo del documento, de menor a mayor (antes era
      // por fecha) — ej. EPO37, EPO155, EPO427... en vez de por antigüedad.
      documentos: data.documentos.sort((a, b) => numeroConsecutivo(a) - numeroConsecutivo(b)),
    }))
    .sort((a, b) => a.clinica.localeCompare(b.clinica));
  const granTotalUnificado = clinicasUnificadas.reduce((s, c) => s + c.valorTotal, 0);
  const totalDocsUnificado = clinicasUnificadas.reduce((s, c) => s + c.documentos.length, 0);

  function exportarExcel() {
    const filas = (reporte, tipoLabel, conMotivo) => {
      const out = [];
      Object.keys(reporte.porClinica).sort().forEach(clinica => {
        Object.values(reporte.porClinica[clinica].documentos).forEach(doc => {
          doc.productos.forEach(prod => {
            out.push({
              Tipo: tipoLabel,
              Clínica: clinica,
              Documento: doc.documento,
              Fecha: fmtFecha(doc.fecha),
              Producto: prod.nombre,
              Código: prod.codigo,
              ...(conMotivo ? { Motivo: prod.motivo } : {}),
              Cantidad: prod.cantidad,
              Valor: prod.valor,
            });
          });
        });
      });
      return out;
    };

    const datosPrestamos = [
      ...filas(reporteEPO, 'EPO (préstamos que hacemos)', false),
      ...filas(reporteIPE, 'IPE (préstamos que nos hacen)', false),
    ];
    const datosDevoluciones = [
      ...filas(reporteIDP, 'IDP (nos deben devolver)', true),
      ...filas(reporteED, 'ED (debemos devolver)', true),
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosPrestamos), 'Préstamos pendientes');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(datosDevoluciones), 'Devoluciones pendientes');
    XLSX.writeFile(wb, `pendientes_de_cierre_${desde}_a_${hasta}.xlsx`);
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Desde</div>
          <input type="date" value={desde} onChange={e => setDesde(e.target.value)} style={inputS} />
        </div>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Hasta</div>
          <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} style={inputS} />
        </div>
        <button onClick={exportarExcel}
          style={{ marginTop: 16, padding: '8px 14px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          ↓ Exportar a Excel
        </button>
      </div>

      <div style={{ marginBottom: 20 }}>
        <input
          type="text"
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          placeholder="🔎 Buscar por documento, clínica o producto…"
          style={{ ...inputS, width: '100%', maxWidth: 420, boxSizing: 'border-box' }}
        />
      </div>

      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginBottom: 20,
      }}>
        {TIPOS.map(tipo => tarjetaResumen(tipo))}
      </div>

      {/* Lista unificada — una sola tabla, no 4 árboles repetidos. Al hacer
          clic en una tarjeta de arriba se filtra a solo ese tipo; sin
          ninguna seleccionada, se ven los 4 juntos con su etiqueta de tipo. */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--t-text-muted)' }}>
            {tipoActivo ? TIPOS.find(t => t.id === tipoActivo).titulo : 'Todos los tipos'}
          </span>
          {clinicasUnificadas.length > 0 && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={() => contraerTodas(clinicasUnificadas.map(c => c.clinica))}
                style={{ padding: '3px 9px', fontSize: 11, border: '1px solid var(--t-border)', borderRadius: 6, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
                Contraer todas
              </button>
              <button onClick={expandirTodas}
                style={{ padding: '3px 9px', fontSize: 11, border: '1px solid var(--t-border)', borderRadius: 6, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
                Expandir todas
              </button>
            </div>
          )}
        </div>
        <div style={{ textAlign: 'right' }}>
          <span style={{ fontWeight: 700, fontSize: 14, color: '#BA7517', marginRight: 10 }}>{fmt(granTotalUnificado)}</span>
          <span style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>{totalDocsUnificado} documento{totalDocsUnificado === 1 ? '' : 's'}</span>
        </div>
      </div>

      {clinicasUnificadas.length === 0 && (
        <div style={{ fontSize: 13, color: 'var(--t-text-muted)', padding: 20, textAlign: 'center', border: '1px dashed var(--t-border)', borderRadius: 8 }}>
          {busqueda.trim() ? 'Sin resultados para tu búsqueda' : 'Nada pendiente de cierre en el rango seleccionado'}
        </div>
      )}

      {clinicasUnificadas.map(({ clinica, documentos, valorTotal }) => {
        const clinicaColapsada = clinicasColapsadas.has(clinica);
        return (
        <div key={clinica} style={{ border: '1px solid var(--t-border)', borderRadius: 8, marginBottom: 10, overflow: 'hidden', background: 'var(--t-bg-inner)' }}>
          <div onClick={() => toggleClinica(clinica)}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '9px 14px', background: 'var(--t-bg-primary)', cursor: 'pointer', userSelect: 'none' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 10, color: 'var(--t-text-muted)', width: 10, display: 'inline-block' }}>{clinicaColapsada ? '▸' : '▾'}</span>
              <span style={{ fontWeight: 600, fontSize: 13 }}>{clinica}</span>
              <span style={{ fontSize: 11, color: 'var(--t-text-muted)' }}>({documentos.length} doc{documentos.length === 1 ? '' : 's'})</span>
            </span>
            <span style={{ fontWeight: 600, fontSize: 13, color: '#BA7517' }}>{fmt(valorTotal)}</span>
          </div>
          {!clinicaColapsada && documentos.map((doc, di) => {
            const tipo = doc._tipo;
            const key = `${tipo.id}__${clinica}__${doc.documento || 'sin-doc'}__${di}`;
            const docAbierto = expandidos.has(key);
            const fondoBase = di % 2 === 1 ? 'var(--t-bg-primary)' : 'transparent';
            return (
              <div key={key} style={{ borderTop: '1px solid var(--t-border)' }}>
                <div onClick={() => toggleDoc(key)}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--t-hover-bg, rgba(186,117,23,0.10))'}
                  onMouseLeave={e => e.currentTarget.style.background = fondoBase}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px',
                    cursor: 'pointer', userSelect: 'none', background: fondoBase,
                    transition: 'background 0.12s ease',
                  }}>
                  <span style={{ fontSize: 10, color: 'var(--t-text-muted)', width: 10, display: 'inline-block' }}>{docAbierto ? '▾' : '▸'}</span>
                  {!tipoActivo && (
                    <span title={tipo.titulo} style={{
                      fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 4,
                      background: 'var(--t-bg-primary)', color: 'var(--t-text-muted)', border: '1px solid var(--t-border)',
                    }}>{tipo.corto}</span>
                  )}
                  <span style={{ fontWeight: 600, fontSize: 13, flex: 1 }}>{doc.documento || '(sin documento)'}</span>
                  <span style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>{fmtFecha(doc.fecha)}</span>
                  <span style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>{doc.productos.length} producto{doc.productos.length === 1 ? '' : 's'}</span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: '#BA7517', minWidth: 90, textAlign: 'right' }}>{fmt(doc.valorTotal)}</span>
                </div>
                {docAbierto && (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ color: 'var(--t-text-muted)', textAlign: 'left', borderTop: '1px solid var(--t-border)' }}>
                        <th style={{ padding: '5px 12px 5px 32px', fontWeight: 500 }}>Producto</th>
                        <th style={{ padding: '5px 12px', fontWeight: 500 }}>Código</th>
                        {tipo.conMotivo && <th style={{ padding: '5px 12px', fontWeight: 500 }}>Motivo</th>}
                        <th style={{ padding: '5px 12px', fontWeight: 500, textAlign: 'right' }}>Cantidad</th>
                        <th style={{ padding: '5px 12px', fontWeight: 500, textAlign: 'right' }}>Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.productos.map((prod, pi) => (
                        <tr key={pi} style={{ borderTop: '1px solid var(--t-border)' }}>
                          <td style={{ padding: '5px 12px 5px 32px' }}>{prod.nombre}</td>
                          <td style={{ padding: '5px 12px', color: 'var(--t-text-muted)' }}>{prod.codigo}</td>
                          {tipo.conMotivo && (
                            <td style={{ padding: '5px 12px' }}>
                              <span style={{
                                padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                                background: prod.motivo === 'Sobrante sin asignar' ? '#ef444422' : '#f59e0b22',
                                color: prod.motivo === 'Sobrante sin asignar' ? '#ef4444' : '#f59e0b',
                              }}>{prod.motivo}</span>
                            </td>
                          )}
                          <td style={{ padding: '5px 12px', textAlign: 'right' }}>{prod.cantidad.toLocaleString('es-CO')}</td>
                          <td style={{ padding: '5px 12px', textAlign: 'right' }}>{fmt(prod.valor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>
        );
      })}
    </div>
  );
}

function ModalReportePendientes({ prestamos, devoluciones, cruces, onClose }) {
  const [desde, setDesde] = useState('2020-01-01');
  const [hasta, setHasta] = useState(new Date().toISOString().substring(0, 10));

  const reporteEgresos = construirReportePendientes(prestamos, devoluciones, cruces, 'egreso', desde, hasta);

  const reporteIngresos = construirReportePendientes(prestamos, devoluciones, cruces, 'ingreso', desde, hasta);

  const inputS = { padding: '7px 10px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' };

  function bloque(titulo, icono, subtitulo, reporte) {
    const clinicas = Object.keys(reporte.porClinica).sort();
    return (
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{icono} {titulo}</div>
            <div style={{ fontSize: 12, color: 'var(--t-text-muted)' }}>{subtitulo}</div>
          </div>
          <div style={{ fontWeight: 700, fontSize: 14, color: '#BA7517' }}>{fmt(reporte.granTotal)}</div>
        </div>
        {clinicas.length === 0 && (
          <div style={{ fontSize: 12, color: 'var(--t-text-muted)', padding: 10, textAlign: 'center' }}>Sin pendientes en el rango seleccionado</div>
        )}
        {clinicas.map(clinica => {
          const data = reporte.porClinica[clinica];
          const documentos = Object.values(data.documentos).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
          return (
            <div key={clinica} style={{ border: '1px solid var(--t-border)', borderRadius: 8, marginBottom: 8, overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--t-bg-inner)' }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>{clinica}</span>
                <span style={{ fontWeight: 600, fontSize: 13, color: '#BA7517' }}>{fmt(data.valorTotal)}</span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ color: 'var(--t-text-muted)', textAlign: 'left' }}>
                    <th style={{ padding: '5px 12px', fontWeight: 500 }}>Documento</th>
                    <th style={{ padding: '5px 12px', fontWeight: 500 }}>Fecha</th>
                    <th style={{ padding: '5px 12px', fontWeight: 500 }}>Producto</th>
                    <th style={{ padding: '5px 12px', fontWeight: 500 }}>Código</th>
                    <th style={{ padding: '5px 12px', fontWeight: 500, textAlign: 'right' }}>Cant. pendiente</th>
                    <th style={{ padding: '5px 12px', fontWeight: 500, textAlign: 'right' }}>Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {documentos.map((doc, di) => doc.productos.map((prod, pi) => (
                    <tr key={`${di}-${pi}`} style={{ borderTop: '1px solid var(--t-border)' }}>
                      {pi === 0 && (
                        <td rowSpan={doc.productos.length} style={{ padding: '5px 12px', fontWeight: 600, verticalAlign: 'top' }}>{doc.documento}</td>
                      )}
                      {pi === 0 && (
                        <td rowSpan={doc.productos.length} style={{ padding: '5px 12px', color: 'var(--t-text-muted)', verticalAlign: 'top' }}>{fmtFecha(doc.fecha)}</td>
                      )}
                      <td style={{ padding: '5px 12px' }}>{prod.nombre}</td>
                      <td style={{ padding: '5px 12px', color: 'var(--t-text-muted)' }}>{prod.codigo}</td>
                      <td style={{ padding: '5px 12px', textAlign: 'right' }}>{prod.cantidad}</td>
                      <td style={{ padding: '5px 12px', textAlign: 'right' }}>{fmt(prod.valor)}</td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    );
  }

  function exportarExcel() {
    const filas = (reporte, tipoLabel) => {
      const out = [];
      Object.keys(reporte.porClinica).sort().forEach(clinica => {
        Object.values(reporte.porClinica[clinica].documentos).forEach(doc => {
          doc.productos.forEach(prod => {
            out.push({
              Tipo: tipoLabel,
              Clínica: clinica,
              Documento: doc.documento,
              Fecha: fmtFecha(doc.fecha),
              Producto: prod.nombre,
              Código: prod.codigo,
              'Cantidad pendiente': prod.cantidad,
              'Valor pendiente': prod.valor,
            });
          });
        });
      });
      return out;
    };

    const datos = [
      ...filas(reporteEgresos, 'Clínica nos debe devolver'),
      ...filas(reporteIngresos, 'Nosotros debemos devolver'),
    ];

    const ws = XLSX.utils.json_to_sheet(datos);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Pendientes por devolver');
    XLSX.writeFile(wb, `pendientes_por_devolver_${desde}_a_${hasta}.xlsx`);
  }

  return (
    <Modal onClose={onClose} titulo="Pendientes por devolver — detallado por producto y clínica">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Desde</div>
          <input type="date" value={desde} onChange={e => setDesde(e.target.value)} style={inputS} />
        </div>
        <div>
          <div style={{ fontSize: 11, color: 'var(--t-text-muted)', marginBottom: 3 }}>Hasta</div>
          <input type="date" value={hasta} onChange={e => setHasta(e.target.value)} style={inputS} />
        </div>
        <button onClick={exportarExcel}
          style={{ marginTop: 16, padding: '8px 14px', border: '1px solid var(--t-border)', borderRadius: 7, fontSize: 13, cursor: 'pointer', background: 'var(--t-bg-inner)', color: 'var(--t-text-primary)' }}>
          ↓ Exportar a Excel
        </button>
      </div>

      {bloque('Egresos pendientes', '🏥', 'Lo que cada clínica nos debe devolver', reporteEgresos)}
      {bloque('Ingresos pendientes', '📦', 'Lo que nosotros debemos devolver a cada clínica', reporteIngresos)}
    </Modal>
  );
}

// ─── MODAL genérico ─────────────────────────────────────────────────────────────

function Modal({ onClose, titulo, children, maxWidth = 760 }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: 'var(--t-bg-app)', border: '1px solid var(--t-border)', borderRadius: 12, width: '100%', maxWidth, maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: '1px solid var(--t-border)' }}>
          <span style={{ fontWeight: 600, fontSize: 15 }}>{titulo}</span>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--t-text-muted)', fontSize: 20, lineHeight: 1 }}>✕</button>
        </div>
        <div style={{ padding: '18px 20px', overflowY: 'auto', flex: 1 }}>{children}</div>
      </div>
    </div>
  );
}
























