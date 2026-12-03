import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, LabelList } from 'recharts';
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
        // Solo venta → 100 € por el alta; la instalación y el soporte son de Lymon.
        // Instalación + soporte (instala, cobra la instalación y atiende) → su % recurrente, sin los 100 €.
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
  const guardarTrato = async (socio, cambios) => {
    try { setD(await api.patch(`/api/clientes/socios/${socio.id}`, cambios)); recargar(); } catch (e) { avisar(e.message, true); }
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
  // Con un mes elegido se ven sus altas y sus bajas, estén activos o no
  const lista = filas.filter((x) => (mesElegido || estado === 'todos' || (estado === 'activos' ? x.activo : !x.activo))
    && (!canal || x.canal === canal)
    && (!mesElegido || (x.sociedades || [x]).some((y) => y.alta === mesElegido || y.baja === mesElegido))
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
          <h2 style={{ margin: 0 }}>Altas y bajas por mes</h2>
          <Leyenda items={[...CANALES.map(([, v, col]) => ({ label: v, color: c[col] })), { label: 'Bajas', color: c.critical }]} />
        </div>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={porMes.map((m) => ({ ...m, bajasNeg: -m.bajas }))} stackOffset="sign" margin={{ top: 20, right: 8, left: -18, bottom: 0 }} barCategoryGap="28%"
            onClick={(e) => e?.activeLabel && setMesElegido(mesElegido === e.activeLabel ? null : e.activeLabel)} style={{ cursor: 'pointer' }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="mes" tickFormatter={fMes} tick={{ fill: c['text-2'], fontSize: 12 }} axisLine={{ stroke: c.border }} tickLine={false} />
            <YAxis allowDecimals={false} tickFormatter={(v) => String(Math.abs(v))} tick={{ fill: c['text-3'], fontSize: 12 }} axisLine={false} tickLine={false} />
            <ReferenceLine y={0} stroke={c.border} />
            <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<TipAltas c={c} />} />
            {CANALES.map(([k, , col], i) => (
              <Bar key={k} dataKey={k} stackId="a" fill={c[col]} radius={i === CANALES.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false}>
                {i === CANALES.length - 1 && (
                  <LabelList dataKey="altas" position="top" formatter={(v) => (v ? `+${v}` : '')} style={{ fill: c['text-2'], fontSize: 12, fontWeight: 650 }} />
                )}
              </Bar>
            ))}
            <Bar dataKey="bajasNeg" stackId="a" fill={c.critical} radius={[0, 0, 4, 4]} isAnimationActive={false}>
              <LabelList dataKey="bajas" position="bottom" formatter={(v) => (v ? `−${v}` : '')} style={{ fill: c.critical, fontSize: 12, fontWeight: 650 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <div className="kpi-foot">Arriba, los clientes nuevos de cada mes por canal; abajo, en rojo, las bajas. Pulsa un mes para ver sus altas y bajas en la lista.</div>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>
            {mesElegido ? <>Altas y bajas de {nombreMes(mesElegido).toLowerCase()} <button className="btn sm ghost" onClick={() => setMesElegido(null)}>✕ ver todos</button></> : 'Lista de clientes'}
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
            <thead><tr><th>Cliente</th><th>Alta</th><th className="n">Locales</th><th className="n">Cuota/mes</th><th>Canal</th><th>Modalidad</th><th title="Marca con varias sociedades (p. ej. SAO): pon el mismo nombre en todas y salen juntas">Cuenta</th></tr></thead>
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
          Solo venta: 100 € por el alta; Lymon instala y da el soporte. Instalación + soporte: el socio instala, cobra la instalación y atiende al cliente, y se lleva su % de la cuota
          (30 % distribuidor, 20 % consultora, salvo trato propio). Para un % distinto con un cliente concreto, escríbelo al lado. Cuota sin IVA del último mes facturado.
        </div>
      </div>

      <Tratos socios={d.socios} clientes={d.clientes} onGuardar={guardarTrato} />
    </div>
  );
}

function FilaCliente({ x, socios, onGuardar, onNuevoSocio }) {
  const s = socios.find((y) => y.id === x.socio_id);
  const cambiarSocio = (v) => {
    if (v === 'nuevo') return onNuevoSocio();
    onGuardar({ socio_id: v ? Number(v) : null, soporte: v ? 'socio' : 'lymon', pct: null });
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
          <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <select value={x.soporte} onChange={(e) => onGuardar({ soporte: e.target.value })}>
              <option value="socio">Instalación + soporte</option>
              <option value="lymon">Solo venta ({fEur(s?.alta ?? 100)})</option>
            </select>
            {x.soporte === 'socio' && (
              <span className="campo" title={`% de la cuota para este cliente. Vacío = el del trato con ${s?.nombre || 'el socio'}`}>
                <Editable valor={x.pct ?? ''} ancho={52} tipo="number" placeholder={s?.modelo === 'escala' ? 'esc.' : String(s?.pct ?? '')}
                  onGuardar={(v) => onGuardar({ pct: v === '' ? null : Number(v) })} />
                <span className="muted">%</span>
                {x.pct !== null && x.pct !== undefined && <span className="badge" title="Distinto del trato general">especial</span>}
              </span>
            )}
          </span>
        ) : <span className="muted">—</span>}
      </td>
      <td><Editable valor={x.cuenta || ''} ancho={120} placeholder="—" titulo="Marca con varias sociedades: pon el mismo nombre en todas" onGuardar={(cuenta) => onGuardar({ cuenta })} /></td>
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
        {' '}Con solo venta, 100 € por alta. El trato se puede cambiar después, abajo del todo.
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
      {d.clientesAlta.length > 0 && <div className="muted" style={{ marginTop: 4, maxWidth: 260 }}>Nuevos: {d.clientesAlta.join(', ')}</div>}
      {d.clientesBaja.length > 0 && <div style={{ marginTop: 4, maxWidth: 260, color: 'var(--critical)' }}>Bajas: {d.clientesBaja.join(', ')}</div>}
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

// Campo que guarda al salir (o con Enter) solo si ha cambiado
function Editable({ valor, onGuardar, ancho = 80, tipo = 'text', placeholder, titulo }) {
  const [v, setV] = useState(String(valor ?? ''));
  useEffect(() => setV(String(valor ?? '')), [valor]);
  const fin = () => { const t = v.trim(); if (t !== String(valor ?? '')) onGuardar(t); };
  return (
    <input type={tipo} min={0} value={v} placeholder={placeholder} title={titulo} style={{ width: ancho }}
      onChange={(e) => setV(e.target.value)} onBlur={fin} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
}

// El trato con cada distribuidor o consultora: lo que cobra por alta y por llevar el soporte, y la carencia
function Tratos({ socios, clientes, onGuardar }) {
  const [ver, setVer] = useState(false);
  const [todos, setTodos] = useState(false);
  const n = (id) => clientes.filter((c) => c.socio_id === id && c.activo).length;
  const lista = socios.filter((s) => todos || s.activo).sort((a, b) => n(b.id) - n(a.id) || a.nombre.localeCompare(b.nombre));
  return (
    <div className="card">
      <div className="chart-title">
        <h2 style={{ margin: 0 }}>Trato con cada distribuidor y consultora</h2>
        <button className="btn sm" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : `Ver y cambiar (${socios.filter((s) => s.activo).length})`}</button>
      </div>
      <p className="muted" style={{ margin: '4px 0 0' }}>Lo acordado con cada uno. Vale para todos sus clientes, salvo los que tienen un % especial en la lista de arriba.</p>
      {ver && (
        <>
          <div className="tbl-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead><tr><th>Socio</th><th className="n">Clientes</th><th>Tipo</th><th>Instalación + soporte</th><th>Solo venta</th><th>Carencia</th><th>Notas del trato</th><th>Activo</th></tr></thead>
              <tbody>
                {lista.map((s) => (
                  <tr key={s.id} style={{ opacity: s.activo ? 1 : 0.55 }}>
                    <td><Editable valor={s.nombre} ancho={150} onGuardar={(nombre) => nombre && onGuardar(s, { nombre })} /></td>
                    <td className="n">{n(s.id) || <span className="muted">0</span>}</td>
                    <td>
                      <select value={s.tipo} onChange={(e) => onGuardar(s, { tipo: e.target.value })}>
                        <option value="distribuidor">Distribuidor TPV</option><option value="consultora">Consultora</option>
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
        </>
      )}
    </div>
  );
}
