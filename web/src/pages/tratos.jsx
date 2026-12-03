import { useEffect, useState } from 'react';

// Piezas compartidas por Clientes y Socios: un campo que guarda al salir, el alta de un distribuidor o consultora
// y la tabla con el trato de cada uno.
export const TIPOS = [['distribuidor', 'Distribuidor TPV'], ['consultora', 'Consultora']];

// Campo que guarda al salir (o con Enter) solo si ha cambiado
export function Editable({ valor, onGuardar, ancho = 80, tipo = 'text', placeholder, titulo }) {
  const [v, setV] = useState(String(valor ?? ''));
  useEffect(() => setV(String(valor ?? '')), [valor]);
  const fin = () => { const t = v.trim(); if (t !== String(valor ?? '')) onGuardar(t); };
  return (
    <input type={tipo} min={0} value={v} placeholder={placeholder} title={titulo} style={{ width: ancho }}
      onChange={(e) => setV(e.target.value)} onBlur={fin} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
}

export function NuevoSocio({ onCrear, onCancelar }) {
  const [v, setV] = useState({ nombre: '', tipo: 'distribuidor' });
  const crear = () => v.nombre.trim() && onCrear(v);
  return (
    <div className="card adjudicar">
      <div className="chart-title"><h2 style={{ margin: 0 }}>Nuevo distribuidor o consultora</h2></div>
      <div className="row" style={{ gap: 10 }}>
        <input type="text" autoFocus placeholder="Nombre (p. ej. Regismatic)" value={v.nombre} style={{ flex: 1, minWidth: 200 }}
          onChange={(e) => setV({ ...v, nombre: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && crear()} />
        <div className="seg">
          {TIPOS.map(([k, n]) => <button key={k} className={v.tipo === k ? 'on' : ''} onClick={() => setV({ ...v, tipo: k })}>{n}</button>)}
        </div>
        <button className="btn pri" onClick={crear} disabled={!v.nombre.trim()}>Crear</button>
        <button className="btn ghost" onClick={onCancelar}>Cancelar</button>
      </div>
      <div className="kpi-foot">
        {v.tipo === 'distribuidor' ? 'Distribuidor de TPV: instala, cobra la instalación y lleva todo el soporte → 30 % de la cuota.' : 'Consultora: lleva todo el soporte de sus clientes → 20 % de la cuota.'}
        {' '}Con solo venta, 100 € por alta. Lo puedes cambiar después en su trato.
      </div>
    </div>
  );
}

// El trato con cada distribuidor o consultora: lo que cobra por alta y por llevar el soporte, y la carencia.
// contar(id) = cuántos clientes tiene cada uno
export function Tratos({ socios, contar, onGuardar }) {
  const [todos, setTodos] = useState(false);
  const lista = socios.filter((s) => todos || s.activo).sort((a, b) => contar(b.id) - contar(a.id) || a.nombre.localeCompare(b.nombre));
  return (
    <div className="card">
      <div className="chart-title"><h2 style={{ margin: 0 }}>Trato con cada distribuidor y consultora</h2></div>
      <p className="muted" style={{ margin: '4px 0 0' }}>Lo acordado con cada uno. Vale para todos sus clientes, salvo los que tengan un % especial en Clientes. Se guarda al salir de cada campo.</p>
      <div className="tbl-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>Socio</th><th className="n">Clientes</th><th>Tipo</th><th>Instalación + soporte</th><th>Solo venta</th><th>Carencia</th><th>Notas del trato</th><th>Activo</th></tr></thead>
          <tbody>
            {lista.map((s) => (
              <tr key={s.id} style={{ opacity: s.activo ? 1 : 0.55 }}>
                <td><Editable valor={s.nombre} ancho={150} onGuardar={(nombre) => nombre && onGuardar(s, { nombre })} /></td>
                <td className="n">{contar(s.id) || <span className="muted">0</span>}</td>
                <td>
                  <select value={s.tipo} onChange={(e) => onGuardar(s, { tipo: e.target.value })}>
                    {TIPOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                </td>
                <td>
                  {s.modelo === 'escala'
                    ? <span>escala por locales <button className="btn sm ghost" onClick={() => onGuardar(s, { modelo: 'fijo' })}>pasar a % fijo</button></span>
                    : <span className="campo"><Editable valor={s.pct} ancho={56} tipo="number" onGuardar={(v) => v !== '' && onGuardar(s, { pct: Number(v) })} /><span className="muted">% de la cuota</span></span>}
                </td>
                <td><span className="campo"><Editable valor={s.alta} ancho={64} tipo="number" onGuardar={(v) => v !== '' && onGuardar(s, { alta: Number(v) })} /><span className="muted">€ por alta</span></span></td>
                <td><span className="campo"><Editable valor={s.carencia} ancho={48} tipo="number" onGuardar={(v) => onGuardar(s, { carencia: Number(v) || 0 })} /><span className="muted">meses</span></span></td>
                <td><Editable valor={s.notas || ''} ancho={220} placeholder="p. ej. firmado el 7/7/2026…" onGuardar={(notas) => onGuardar(s, { notas })} /></td>
                <td><input type="checkbox" checked={s.activo} onChange={(e) => onGuardar(s, { activo: e.target.checked })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="row muted" style={{ gap: 6, marginTop: 8, fontSize: 13 }}><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver también los inactivos</label>
    </div>
  );
}
