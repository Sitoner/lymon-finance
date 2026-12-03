import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { api } from '../api.js';
import { Stat, Leyenda, useColores } from '../ui.jsx';
import { fEur, fMes, fMesLargo, fNum } from '../format.js';

// Clientes: altas de cada mes y por qué canal llegan (directo de Lymon, distribuidor de TPV o consultora).
// Desde aquí se dice con quién va cada cliente y se dan de alta distribuidores y consultoras nuevos.
const CANALES = [
  ['directo', 'Directo Lymon', 'series-1'],
  ['distribuidor', 'Distribuidor TPV', 'series-2'],
  ['consultora', 'Consultora', 'series-3'],
];
const nombreCanal = Object.fromEntries(CANALES.map(([k, v]) => [k, v]));
const nombreMes = (m) => (m ? `${fMesLargo(m)} ${m.slice(0, 4)}` : '');

export default function Clientes({ avisar, recargar, anio }) {
  const c = useColores();
  const [d, setD] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [canal, setCanal] = useState('');
  const [estado, setEstado] = useState('activos');
  const [mesElegido, setMesElegido] = useState(null);
  const [nuevoSocio, setNuevoSocio] = useState(null); // { nombre, tipo, para: clave del cliente }

  useEffect(() => { api.get('/api/clientes').then(setD).catch((e) => avisar(e.message, true)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Guarda el canal de un cliente o de una cuenta entera (todas sus sociedades)
  const guardar = async (fila, cambios) => {
    try {
      let r;
      for (const cli of fila.sociedades || [fila]) {
        const v = { ...cli, ...cambios };
        // Solo trae el cliente → 100 € por el alta y el soporte es de Lymon.
        // Lleva el soporte (instala, cobra y atiende) → su % recurrente, sin los 100 €.
        const soporte = v.socio_id ? v.soporte : 'lymon';
        r = await api.put(`/api/clientes/${encodeURIComponent(cli.clave)}`, {
          cliente: cli.cliente, socio_id: v.socio_id || null, soporte, pct: soporte === 'socio' ? v.pct : null,
          cuenta: v.cuenta ? String(v.cuenta).trim() : null, inicio: cli.inicio, cobra_alta: !!v.socio_id && soporte !== 'socio',
        });
      }
      setD(r);
      recargar();
    } catch (e) { avisar(e.message, true); }
  };
  const crearSocio = async () => {
    if (!nuevoSocio?.nombre?.trim()) return;
    try {
      const r = await api.post('/api/clientes/socios', { nombre: nuevoSocio.nombre, tipo: nuevoSocio.tipo });
      setD(r);
      avisar(`${nuevoSocio.nombre} añadido como ${nombreCanal[nuevoSocio.tipo].toLowerCase()}`);
      const fila = nuevoSocio.para && agrupar(r.clientes).find((x) => x.clave === nuevoSocio.para);
      if (fila) await guardar(fila, { socio_id: r.nuevoSocio, soporte: 'socio' });
      setNuevoSocio(null);
    } catch (e) { avisar(e.message, true); }
  };

  const porMes = useMemo(() => (d ? d.porMes.filter((m) => !anio || Number(m.mes.slice(0, 4)) === anio) : []), [d, anio]);
  if (!d) return <div className="empty">Cargando…</div>;
  if (!d.clientes.length) return <div className="empty">Aún no hay facturas recurrentes: importa las de Beel para ver los clientes.</div>;

  const activos = d.clientes.filter((x) => x.activo);
  const filas = agrupar(d.clientes);
  const ultimo = d.porMes[d.porMes.length - 1];
  const altasAnio = porMes.reduce((a, m) => a + m.altas, 0);
  const bajasAnio = porMes.reduce((a, m) => a + m.bajas, 0);
  const socios = d.socios.filter((s) => s.activo);
  const q = buscar.trim().toLowerCase();
  const lista = filas.filter((x) => (estado === 'todos' || (estado === 'activos' ? x.activo : !x.activo))
    && (!canal || x.canal === canal)
    && (!mesElegido || (x.sociedades || [x]).some((y) => y.alta === mesElegido))
    && (!q || `${x.cliente} ${x.socio || ''} ${(x.sociedades || []).map((y) => y.cliente).join(' ')}`.toLowerCase().includes(q)));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Clientes</h1>
          <div className="sub">Altas de cada mes y por qué canal llegan. Sale de las facturas recurrentes de Beel: el alta es el primer mes facturado y la baja, el mes siguiente al último.</div>
        </div>
        <button className="btn" onClick={() => setNuevoSocio({ nombre: '', tipo: 'distribuidor' })}>+ Distribuidor o consultora</button>
      </div>

      {nuevoSocio && <NuevoSocio v={nuevoSocio} onChange={setNuevoSocio} onCrear={crearSocio} onCancelar={() => setNuevoSocio(null)} />}

      <div className="grid g-4">
        <Stat label="Clientes activos" value={fNum(activos.length)}>
          <span>{fNum(activos.reduce((a, x) => a + x.locales, 0))} locales · {fEur(activos.reduce((a, x) => a + x.cuota, 0))}/mes</span>
        </Stat>
        <Stat label={`Altas en ${fMesLargo(ultimo.mes).toLowerCase()}`} value={fNum(ultimo.altas)}>
          <span>{ultimo.altas ? CANALES.filter(([k]) => ultimo[k]).map(([k, v]) => `${ultimo[k]} ${v.toLowerCase()}`).join(' · ') : 'ninguna'}</span>
        </Stat>
        <Stat label={`Altas en ${anio || 'total'}`} value={fNum(altasAnio)} tono="pos">
          <span>{bajasAnio ? `${fNum(bajasAnio)} bajas · neto ${altasAnio - bajasAnio >= 0 ? '+' : ''}${fNum(altasAnio - bajasAnio)}` : 'sin bajas'}</span>
        </Stat>
        <Stat label="Por canal (activos)" value={`${fNum(activos.filter((x) => x.canal !== 'directo').length)} de socios`}>
          <span>{CANALES.map(([k, v]) => `${v}: ${activos.filter((x) => x.canal === k).length}`).join(' · ')}</span>
        </Stat>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>Altas por mes</h2>
          <Leyenda items={CANALES.map(([, v, col]) => ({ label: v, color: c[col] }))} />
        </div>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={porMes} margin={{ top: 10, right: 8, left: -18, bottom: 0 }} barCategoryGap="28%"
            onClick={(e) => e?.activeLabel && setMesElegido(mesElegido === e.activeLabel ? null : e.activeLabel)} style={{ cursor: 'pointer' }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="mes" tickFormatter={fMes} tick={{ fill: c['text-2'], fontSize: 12 }} axisLine={{ stroke: c.border }} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fill: c['text-3'], fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<TipAltas c={c} />} />
            {CANALES.map(([k, , col], i) => (
              <Bar key={k} dataKey={k} stackId="a" fill={c[col]} radius={i === CANALES.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
        <div className="kpi-foot">Pulsa un mes para ver sus altas en la lista.</div>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>
            {mesElegido ? <>Altas de {nombreMes(mesElegido).toLowerCase()} <button className="btn sm ghost" onClick={() => setMesElegido(null)}>✕ ver todos</button></> : 'Lista de clientes'}
          </h2>
          <div className="row">
            <input type="search" placeholder="Buscar cliente o socio…" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ width: 200 }} />
            <select value={canal} onChange={(e) => setCanal(e.target.value)}>
              <option value="">Todos los canales</option>
              {CANALES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <div className="seg">
              {[['activos', 'Activos'], ['bajas', 'Bajas'], ['todos', 'Todos']].map(([k, v]) => <button key={k} className={estado === k ? 'on' : ''} onClick={() => setEstado(k)}>{v}</button>)}
            </div>
          </div>
        </div>
        <div className="tbl-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Cliente</th><th>Alta</th><th className="n">Locales</th><th className="n">Cuota/mes</th><th>Canal</th><th>¿Qué hace el socio?</th><th title="Marca con varias sociedades (p. ej. SAO): pon el mismo nombre en todas y salen juntas">Cuenta</th></tr></thead>
            <tbody>
              {lista.map((x) => (
                <FilaCliente key={x.clave} x={x} socios={socios} onGuardar={(cambios) => guardar(x, cambios)}
                  onNuevoSocio={() => setNuevoSocio({ nombre: '', tipo: 'distribuidor', para: x.clave })} />
              ))}
              {!lista.length && <tr><td colSpan={7} className="empty">Ningún cliente con estos filtros.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="kpi-foot">
          Solo trae el cliente: cobra 100 € por el alta y el soporte es de Lymon. Lleva el soporte: instala, cobra la instalación y atiende al cliente, y cobra su % de la cuota
          (30 % distribuidor, 20 % consultora, salvo contrato propio). Cuota sin IVA del último mes facturado.
        </div>
      </div>
    </div>
  );
}

function FilaCliente({ x, socios, onGuardar, onNuevoSocio }) {
  const s = socios.find((y) => y.id === x.socio_id);
  const cambiarSocio = (v) => {
    if (v === 'nuevo') return onNuevoSocio();
    onGuardar({ socio_id: v ? Number(v) : null, soporte: v ? 'socio' : 'lymon' });
  };
  return (
    <tr style={{ opacity: x.activo ? 1 : 0.6 }}>
      <td>
        <b style={{ fontWeight: 550 }}>{x.cliente}</b>
        {x.sociedades && (
          <div className="muted" style={{ fontSize: 12 }}>
            {x.sociedades.map((y) => `${y.cliente}${y.activo ? '' : ` (baja ${fMes(y.baja).toLowerCase()})`}`).join(' · ')}
          </div>
        )}
        {!x.activo && <div className="muted" style={{ fontSize: 12 }}>baja en {nombreMes(x.baja).toLowerCase()}</div>}
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>{fMes(x.alta)} {x.alta?.slice(0, 4)}</td>
      <td className="n">{x.activo ? fNum(x.locales) : '—'}</td>
      <td className="n">{x.activo ? fEur(x.cuota) : '—'}</td>
      <td>
        <select value={x.socio_id || ''} style={{ maxWidth: 200 }} onChange={(e) => cambiarSocio(e.target.value)}>
          <option value="">Directo Lymon</option>
          {CANALES.slice(1).map(([k, v]) => (
            <optgroup key={k} label={v}>
              {socios.filter((y) => y.tipo === k).map((y) => <option key={y.id} value={y.id}>{y.nombre}</option>)}
            </optgroup>
          ))}
          <option value="nuevo">+ Nuevo distribuidor o consultora…</option>
        </select>
        {x.canal !== 'directo' && <span className={`badge ${x.canal === 'consultora' ? '' : 'warn'}`} style={{ marginLeft: 6 }}>{x.canal === 'consultora' ? 'consultora' : 'TPV'}</span>}
      </td>
      <td>
        {x.socio_id ? (
          <select value={x.soporte} onChange={(e) => onGuardar({ soporte: e.target.value })}>
            <option value="socio">Lleva el soporte ({s?.modelo === 'escala' ? 'escala' : `${fNum(x.pct ?? s?.pct ?? 0)} %`})</option>
            <option value="lymon">Solo trae el cliente ({fEur(s?.alta ?? 100)})</option>
          </select>
        ) : <span className="muted">—</span>}
      </td>
      <td><Cuenta valor={x.cuenta || ''} onGuardar={(cuenta) => onGuardar({ cuenta })} /></td>
    </tr>
  );
}

function NuevoSocio({ v, onChange, onCrear, onCancelar }) {
  return (
    <div className="card adjudicar">
      <div className="chart-title"><h2 style={{ margin: 0 }}>Nuevo distribuidor o consultora</h2></div>
      <div className="row" style={{ gap: 10 }}>
        <input type="text" autoFocus placeholder="Nombre (p. ej. Regismatic)" value={v.nombre} style={{ flex: 1, minWidth: 200 }}
          onChange={(e) => onChange({ ...v, nombre: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onCrear()} />
        <div className="seg">
          {CANALES.slice(1).map(([k, n]) => <button key={k} className={v.tipo === k ? 'on' : ''} onClick={() => onChange({ ...v, tipo: k })}>{n}</button>)}
        </div>
        <button className="btn pri" onClick={onCrear} disabled={!v.nombre.trim()}>Crear</button>
        <button className="btn ghost" onClick={onCancelar}>Cancelar</button>
      </div>
      <div className="kpi-foot">
        {v.tipo === 'distribuidor' ? 'Distribuidor de TPV: instala, cobra la instalación y lleva todo el soporte → 30 % de la cuota.' : 'Consultora: lleva todo el soporte de sus clientes → 20 % de la cuota.'}
        {' '}Si solo trae el cliente, 100 € por alta. Las condiciones se cambian en Socios.
        {v.para && ' Al crearlo, el cliente queda asignado a este socio.'}
      </div>
    </div>
  );
}

function TipAltas({ active, payload, label, c }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tip">
      <div className="tip-t">{nombreMes(label)}</div>
      {CANALES.map(([k, v, col]) => d[k] > 0 && (
        <div className="tip-r" key={k}><span><i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: c[col], marginRight: 6 }} />{v}</span><span>{d[k]}</span></div>
      ))}
      <div className="tip-r" style={{ fontWeight: 650 }}><span>Altas</span><span>{d.altas}</span></div>
      {d.bajas > 0 && <div className="tip-r"><span>Bajas</span><span>{d.bajas}</span></div>}
      <div className="tip-r"><span>Activos a fin de mes</span><span>{d.activos}</span></div>
      {d.clientesAlta.length > 0 && <div className="muted" style={{ marginTop: 4, maxWidth: 260 }}>{d.clientesAlta.join(', ')}</div>}
    </div>
  );
}

// Junta en una fila las sociedades de una misma cuenta (p. ej. las de SAO): locales y cuota suman, alta la primera
function agrupar(clientes) {
  const out = [], cuentas = new Map();
  for (const c of clientes) {
    if (!c.cuenta) { out.push(c); continue; }
    const k = c.cuenta.trim().toLowerCase();
    if (!cuentas.has(k)) { const g = { ...c, clave: `cuenta:${k}`, cliente: c.cuenta, sociedades: [] }; cuentas.set(k, g); out.push(g); }
    cuentas.get(k).sociedades.push(c);
  }
  for (const g of cuentas.values()) {
    const s = g.sociedades, act = s.filter((c) => c.activo);
    if (s.length === 1) { Object.assign(g, { ...s[0], sociedades: undefined }); continue; }
    Object.assign(g, {
      activo: act.length > 0,
      alta: s.map((c) => c.alta).filter(Boolean).sort()[0] || null,
      baja: act.length ? null : s.map((c) => c.baja).sort().pop(),
      locales: act.reduce((a, c) => a + c.locales, 0),
      cuota: Math.round(act.reduce((a, c) => a + c.cuota, 0) * 100) / 100,
    });
  }
  return out;
}

function Cuenta({ valor, onGuardar }) {
  const [v, setV] = useState(valor);
  useEffect(() => setV(valor), [valor]);
  const fin = () => { if (v.trim() !== valor) onGuardar(v.trim()); };
  return (
    <input type="text" value={v} placeholder="—" style={{ width: 120 }} title="Marca con varias sociedades: pon el mismo nombre en todas"
      onChange={(e) => setV(e.target.value)} onBlur={fin} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
}
