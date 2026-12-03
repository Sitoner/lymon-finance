import { useEffect, useState } from 'react';

// Piezas compartidas por Clientes y Socios: un campo que guarda al salir, el alta de un distribuidor o consultora
// y la tabla con el trato de cada uno.
export const TIPOS = [['distribuidor', 'Distribuidor TPV'], ['consultora', 'Consultora'], ['referido', 'Referido']];
export const MODALIDADES = [['venta', 'Venta'], ['soporte', 'Instalación + soporte']];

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
  const [v, setV] = useState({ nombre: '', tipo: 'distribuidor', modalidad: 'soporte' });
  const crear = () => v.nombre.trim() && onCrear(v);
  return (
    <div className="card adjudicar">
      <div className="chart-title"><h2 style={{ margin: 0 }}>Nuevo socio</h2></div>
      <div className="row" style={{ gap: 10 }}>
        <input type="text" autoFocus placeholder="Nombre (p. ej. Regismatic)" value={v.nombre} style={{ flex: 1, minWidth: 200 }}
          onChange={(e) => setV({ ...v, nombre: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && crear()} />
        <div className="seg">
          {TIPOS.map(([k, n]) => <button key={k} className={v.tipo === k ? 'on' : ''} onClick={() => setV({ ...v, tipo: k, modalidad: k === 'referido' ? 'venta' : 'soporte' })}>{n}</button>)}
        </div>
        {v.tipo !== 'referido' && (
          <div className="seg">
            {MODALIDADES.map(([k, n]) => <button key={k} className={v.modalidad === k ? 'on' : ''} onClick={() => setV({ ...v, modalidad: k })}>{n}</button>)}
          </div>
        )}
        <button className="btn pri" onClick={crear} disabled={!v.nombre.trim()}>Crear</button>
        <button className="btn ghost" onClick={onCancelar}>Cancelar</button>
      </div>
      <div className="kpi-foot">
        {v.tipo === 'referido' ? 'Referido: os recomienda al cliente y nada más (ni instala ni da soporte); cobra por el alta y no cuenta como canal. ' : ''}
        {v.modalidad === 'venta'
          ? 'Venta: trae el cliente y cobra 100 € por alta; Lymon instala y da el soporte.'
          : `Instalación + soporte: instala, cobra la instalación y atiende al cliente → ${v.tipo === 'distribuidor' ? 30 : 20} % de la cuota.`}
        {' '}Lo puedes cambiar después en su trato.
      </div>
    </div>
  );
}

// El trato con cada distribuidor o consultora: venta (€ por alta) o instalación + soporte (% de la cuota).
// contar(id) = cuántos clientes tiene cada uno
export function Tratos({ socios, contar, onGuardar }) {
  const [todos, setTodos] = useState(false);
  const lista = socios.filter((s) => todos || s.activo).sort((a, b) => contar(b.id) - contar(a.id) || a.nombre.localeCompare(b.nombre));
  return (
    <div className="card">
      <div className="chart-title"><h2 style={{ margin: 0 }}>Trato con cada socio</h2></div>
      <p className="muted" style={{ margin: '4px 0 0' }}>Lo acordado con cada uno. Vale para todos sus clientes, salvo los que tengan un % especial en Clientes. Se guarda al salir de cada campo.</p>
      <div className="tbl-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>Socio</th><th className="n">Clientes</th><th>Tipo</th><th>Modalidad</th><th>Cobra</th><th>Notas del trato</th><th>Activo</th></tr></thead>
          <tbody>
            {lista.map((s) => (
              <tr key={s.id} style={{ opacity: s.activo ? 1 : 0.55 }}>
                <td><Editable valor={s.nombre} ancho={150} onGuardar={(nombre) => nombre && onGuardar(s, { nombre })} /></td>
                <td className="n">{contar(s.id) || <span className="muted">0</span>}</td>
                <td>
                  <select value={s.tipo} onChange={(e) => onGuardar(s, e.target.value === 'referido' ? { tipo: 'referido', modalidad: 'venta' } : { tipo: e.target.value })}>
                    {TIPOS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                </td>
                <td>
                  {s.tipo === 'referido' ? <span className="muted">Venta</span> : (
                    <select value={s.modalidad === 'venta' ? 'venta' : 'soporte'} onChange={(e) => onGuardar(s, { modalidad: e.target.value })}>
                      {MODALIDADES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                    </select>
                  )}
                </td>
                <td>
                  {s.modalidad === 'venta'
                    ? <span className="campo"><Editable valor={s.alta} ancho={64} tipo="number" onGuardar={(v) => v !== '' && onGuardar(s, { alta: Number(v) })} /><span className="muted">€ por alta</span></span>
                    : s.modelo === 'escala'
                      ? <span>escala por locales <button className="btn sm ghost" onClick={() => onGuardar(s, { modelo: 'fijo' })}>pasar a % fijo</button></span>
                      : <span className="campo"><Editable valor={s.pct} ancho={56} tipo="number" onGuardar={(v) => v !== '' && onGuardar(s, { pct: Number(v) })} /><span className="muted">% de la cuota</span></span>}
                </td>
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
