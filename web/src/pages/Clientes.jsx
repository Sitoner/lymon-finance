import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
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
  const [vista, setVista] = useState('altas'); // altas | bajas | ambas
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

  // Altas y bajas de cada mes, contadas en el navegador para poder filtrarlas por procedencia
  const meses = useMemo(() => (d ? d.porMes.map((m) => m.mes).filter((m) => !anio || Number(m.slice(0, 4)) === anio) : []), [d, anio]);
  const serie = useMemo(() => {
    if (!d) return [];
    const cl = d.clientes.filter((x) => !canal || x.canal === canal);
    return meses.map((m) => {
      const altas = cl.filter((x) => x.alta === m), bajas = cl.filter((x) => x.baja === m);
      return { mes: m, altas: altas.length, bajas: bajas.length, neto: altas.length - bajas.length,
        nombresAltas: altas.map((x) => x.cliente), nombresBajas: bajas.map((x) => x.cliente) };
    });
  }, [d, meses, canal]);
  if (!d) return <div className="empty">Cargando…</div>;
  if (!d.clientes.length) return <div className="empty">Aún no hay facturas recurrentes: importa las de Beel para ver los clientes.</div>;

  const delCanal = d.clientes.filter((x) => !canal || x.canal === canal);
  const activos = delCanal.filter((x) => x.activo);
  const filas = agrupar(d.clientes);
  const ultimo = serie[serie.length - 1] || { mes: d.ultimoMes, altas: 0, bajas: 0 };
  const altasAnio = serie.reduce((a, m) => a + m.altas, 0);
  const bajasAnio = serie.reduce((a, m) => a + m.bajas, 0);
  const socios = d.socios.filter((s) => s.activo);
  const q = buscar.trim().toLowerCase();
  // Con un mes elegido se ven sus altas y sus bajas, estén activos o no
  const lista = filas.filter((x) => (mesElegido || estado === 'todos' || (estado === 'activos' ? x.activo : !x.activo))
    && (!canal || x.canal === canal)
    && (!mesElegido || (x.sociedades || [x]).some((y) => (vista !== 'bajas' && y.alta === mesElegido) || (vista !== 'altas' && y.baja === mesElegido)))
    && (!q || `${x.cliente} ${x.socio || ''} ${(x.sociedades || []).map((y) => y.cliente).join(' ')}`.toLowerCase().includes(q)));

  const colorAltas = c[(CANALES.find(([k]) => k === canal) || CANALES[0])[2]];
  const etiqueta = (color) => ({ fill: color, fontSize: 14, fontWeight: 700 });
  const quien = canal ? nombreCanal[canal].toLowerCase() : 'todos los canales';

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Clientes</h1>
          <div className="sub">Clientes nuevos y bajas de cada mes. Un cliente es nuevo el mes de su primera cuota y es baja el mes siguiente a la última.</div>
        </div>
        <button className="btn" onClick={() => setNuevoSocio({ nombre: '', tipo: 'distribuidor' })}>+ Distribuidor o consultora</button>
      </div>

      {nuevoSocio && <NuevoSocio v={nuevoSocio} onChange={setNuevoSocio} onCrear={crearSocio} onCancelar={() => setNuevoSocio(null)} />}

      <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
        <div className="seg" aria-label="Procedencia">
          {[['', 'Todos'], ...CANALES.map(([k, v]) => [k, v])].map(([k, v]) => (
            <button key={k || 'todos'} className={canal === k ? 'on' : ''} onClick={() => { setCanal(k); setMesElegido(null); }}>{v}</button>
          ))}
        </div>
        <div className="seg" aria-label="Vista">
          {[['altas', 'Altas'], ['bajas', 'Bajas'], ['ambas', 'Altas y bajas']].map(([k, v]) => (
            <button key={k} className={vista === k ? 'on' : ''} onClick={() => setVista(k)}>{v}</button>
          ))}
        </div>
      </div>

      <div className="grid g-4">
        <Stat label={`Nuevos en ${fMesLargo(ultimo.mes).toLowerCase()}`} value={fNum(ultimo.altas)} tono="pos"><span>{quien}</span></Stat>
        <Stat label={`Bajas en ${fMesLargo(ultimo.mes).toLowerCase()}`} value={fNum(ultimo.bajas)} tono={ultimo.bajas ? 'neg' : ''}><span>{quien}</span></Stat>
        <Stat label={`Neto ${anio || 'total'}`} value={`${altasAnio - bajasAnio >= 0 ? '+' : ''}${fNum(altasAnio - bajasAnio)}`} tono={altasAnio - bajasAnio >= 0 ? 'pos' : 'neg'}>
          <span>{fNum(altasAnio)} nuevos − {fNum(bajasAnio)} bajas</span>
        </Stat>
        <Stat label="Clientes pagando hoy" value={fNum(activos.length)}>
          <span>{fNum(activos.reduce((a, x) => a + x.locales, 0))} locales · {fEur(activos.reduce((a, x) => a + x.cuota, 0))}/mes</span>
        </Stat>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>{vista === 'altas' ? 'Clientes nuevos por mes' : vista === 'bajas' ? 'Bajas por mes' : 'Nuevos y bajas por mes'} <span className="muted" style={{ fontWeight: 500, fontSize: 14 }}>· {quien}</span></h2>
          {vista === 'ambas' && <Leyenda items={[{ label: 'Nuevos', color: colorAltas }, { label: 'Bajas', color: c.critical }]} />}
        </div>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={serie} margin={{ top: 26, right: 8, left: -18, bottom: 0 }} barCategoryGap={vista === 'ambas' ? '22%' : '30%'} barGap={4}
            onClick={(e) => e?.activeLabel && setMesElegido(mesElegido === e.activeLabel ? null : e.activeLabel)} style={{ cursor: 'pointer' }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="mes" tickFormatter={(m) => `${fMes(m)}${m.endsWith('-01') ? ` ${m.slice(2, 4)}` : ''}`} tick={{ fill: c['text-2'], fontSize: 12 }} axisLine={{ stroke: c.border }} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fill: c['text-3'], fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: c.grid, opacity: 0.5 }} content={<TipMes c={c} vista={vista} />} />
            {vista !== 'bajas' && (
              <Bar dataKey="altas" fill={colorAltas} radius={[5, 5, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="altas" position="top" style={etiqueta(c['text-2'])} />
              </Bar>
            )}
            {vista !== 'altas' && (
              <Bar dataKey="bajas" fill={c.critical} radius={[5, 5, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="bajas" position="top" style={etiqueta(c.critical)} />
              </Bar>
            )}
          </BarChart>
        </ResponsiveContainer>
        <div className="kpi-foot">Pulsa un mes para ver esos clientes en la lista de abajo.</div>
      </div>

      <div className="card">
        <div className="chart-title">
          <h2 style={{ margin: 0 }}>
            {mesElegido ? <>{vista === 'altas' ? 'Nuevos' : vista === 'bajas' ? 'Bajas' : 'Nuevos y bajas'} de {nombreMes(mesElegido).toLowerCase()} <button className="btn sm ghost" onClick={() => setMesElegido(null)}>✕ ver todos</button></> : 'Lista de clientes'}
          </h2>
          <div className="row">
            <input type="search" placeholder="Buscar cliente o socio…" value={buscar} onChange={(e) => setBuscar(e.target.value)} style={{ width: 200 }} />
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

function TipMes({ active, payload, label, c, vista }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tip">
      <div className="tip-t">{nombreMes(label)}</div>
      {vista !== 'bajas' && <div className="tip-r" style={{ fontWeight: 650 }}><span>Nuevos</span><span>{d.altas}</span></div>}
      {vista !== 'altas' && <div className="tip-r" style={{ fontWeight: 650, color: c.critical }}><span>Bajas</span><span>{d.bajas}</span></div>}
      {vista === 'ambas' && <div className="tip-r"><span>Neto</span><span>{d.neto >= 0 ? '+' : ''}{d.neto}</span></div>}
      {vista !== 'bajas' && d.nombresAltas.length > 0 && <div className="muted" style={{ marginTop: 4, maxWidth: 280 }}>{d.nombresAltas.join(', ')}</div>}
      {vista !== 'altas' && d.nombresBajas.length > 0 && <div style={{ marginTop: 4, maxWidth: 280, color: c.critical }}>{d.nombresBajas.join(', ')}</div>}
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
