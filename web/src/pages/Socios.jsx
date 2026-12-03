import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Stat } from '../ui.jsx';
import { fEur, fEur2, fMes, fMesLargo, fNum, mesActual } from '../format.js';

// Distribuidores de TPV y consultoras: quién trajo cada cliente, quién lleva su soporte y cuánto hay que pagarles cada trimestre.
const trimestreDe = (mes) => `${mes.slice(0, 4)}-T${Math.floor((Number(mes.slice(5, 7)) - 1) / 3) + 1}`;
const moverTrimestre = (t, n) => {
  let [a, k] = [Number(t.slice(0, 4)), Number(t.slice(6)) + n];
  while (k < 1) { k += 4; a -= 1; }
  while (k > 4) { k -= 4; a += 1; }
  return `${a}-T${k}`;
};
const nombreT = (t) => `${t.slice(5)} ${t.slice(0, 4)}`;
const textoEscala = (s) => s.escala.map((t, i, arr) => `${t.desde}${arr[i + 1] ? `–${arr[i + 1].desde - 1}` : '+'} locales: ${fNum(t.pct)} %`).join(' · ');

export default function Socios({ avisar, recargar }) {
  const [t, setT] = useState(() => trimestreDe(mesActual()));
  const [d, setD] = useState(null);
  const [verAnteriores, setVerAnteriores] = useState(false);

  useEffect(() => {
    let vivo = true;
    api.get(`/api/socios?t=${t}`).then((r) => { if (vivo) setD(r); }).catch((e) => avisar(e.message, true));
    return () => { vivo = false; };
  }, [t]); // eslint-disable-line react-hooks/exhaustive-deps

  // Todas las escrituras devuelven el panel recalculado
  const guardar = async (metodo, ruta, cuerpo, ok) => {
    try {
      setD(await api[metodo](`/api${ruta}${ruta.includes('?') ? '&' : '?'}t=${t}`, cuerpo));
      if (ok) avisar(ok);
      recargar();
    } catch (e) { avisar(e.message, true); }
  };

  if (!d) return <div className="empty">Cargando…</div>;
  const { liquidacion: l, pendientes: p, socios } = d;
  const activos = socios.filter((s) => s.activo);
  const nuevos = p.sinAdjudicar.filter((c) => c.nuevo);
  const anteriores = p.sinAdjudicar.filter((c) => !c.nuevo);
  const soporte = l.totales.soporteReal + l.totales.soportePrevisto;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Socios</h1>
          <div className="sub">Distribuidores y consultoras: 100 € por cada cliente que traen (partida Ventas) y un % de lo que factura ese cliente si llevan su soporte (partida Soporte). Se paga por trimestres. Importes sin IVA salvo donde se indica.</div>
        </div>
        <div className="seg">
          <button onClick={() => setT(moverTrimestre(t, -1))} title="Trimestre anterior">‹</button>
          <button className="on">{nombreT(t)}</button>
          <button onClick={() => setT(moverTrimestre(t, 1))} title="Trimestre siguiente">›</button>
        </div>
      </div>

      {nuevos.length > 0 && (
        <div className="card adjudicar">
          <h2 style={{ margin: 0 }}>{nuevos.length === 1 ? 'Hay 1 cliente nuevo sin adjudicar' : `Hay ${nuevos.length} clientes nuevos sin adjudicar`}</h2>
          <p className="muted" style={{ margin: '4px 0 12px' }}>Di quién lo trajo y quién lleva su soporte. Hasta que lo hagas cuenta como cliente directo de Lymon y no entra en lo que se paga a socios.</p>
          <TablaAdjudicar filas={nuevos} socios={activos} guardar={guardar} />
        </div>
      )}

      {p.bajas.length > 0 && (
        <div className="alert warn">
          <div>
            <b>! {p.bajas.length === 1 ? 'Un cliente de socio ha dejado de facturar' : `${p.bajas.length} clientes de socios han dejado de facturar`} en {fMesLargo(p.ultimoMes).toLowerCase()}</b>
            {p.bajas.map((b) => `${b.cliente} (${b.socio})`).join(', ')}. Si es una baja, a partir de ahora no genera pago; si es un retraso de factura, se recalcula solo cuando entre.
          </div>
        </div>
      )}

      <div className="grid g-4">
        <Stat label={`A pagar ${nombreT(t)}`} value={fEur(l.totales.total)}>
          <span>{l.hayPrevision ? `incluye ${fEur(l.totales.soportePrevisto)} previstos` : 'todo con facturas reales'}</span>
        </Stat>
        <Stat label="Con IVA (21 %)" value={fEur(l.totales.total * 1.21)}><span>lo que sale del banco</span></Stat>
        <Stat label="Partida Ventas" value={fEur(l.totales.ventas)}><span>altas de clientes de socios</span></Stat>
        <Stat label="Partida Soporte" value={fEur(soporte)}><span>% sobre lo que facturan sus clientes</span></Stat>
      </div>
      {l.hayPrevision && (
        <div className="kpi-foot" style={{ marginTop: -8 }}>
          Lymonero factura a final de mes: hay facturas hasta {fMesLargo(l.ultimoMesFacturado).toLowerCase()} de {l.ultimoMesFacturado.slice(0, 4)}.
          Los meses siguientes se prevén con la última cuota de cada cliente y se corrigen solos al importar las facturas.
        </div>
      )}

      <div className="card">
        <div className="chart-title"><h2 style={{ margin: 0 }}>Liquidación {nombreT(t)}</h2><span className="muted">{l.meses.map(fMes).join(' · ')}</span></div>
        {l.filas.length ? <TablaLiquidacion l={l} /> : <div className="empty">Ningún socio tiene clientes con facturación en este trimestre.</div>}
      </div>

      {anteriores.length > 0 && (
        <div className="card">
          <div className="chart-title">
            <h2 style={{ margin: 0 }}>Clientes anteriores sin revisar ({anteriores.length})</h2>
            <button className="btn sm" onClick={() => setVerAnteriores(!verAnteriores)}>{verAnteriores ? 'Ocultar' : 'Revisar'}</button>
          </div>
          <p className="muted" style={{ margin: '4px 0 0' }}>Facturan y cuentan como directos de Lymon. Si alguno lo trajo un distribuidor, adjudícalo aquí.</p>
          {verAnteriores && <div style={{ marginTop: 12 }}><TablaAdjudicar filas={anteriores} socios={activos} guardar={guardar} /></div>}
        </div>
      )}

      <Condiciones socios={socios} guardar={guardar} />
      <Asignados asig={d.asignaciones} socios={activos} guardar={guardar} />
    </div>
  );
}

// Una fila por cliente: quién lo trajo, quién lleva el soporte, % especial y cuenta (marca con varias sociedades)
function TablaAdjudicar({ filas, socios, guardar }) {
  return (
    <div className="tbl-wrap">
      <table>
        <thead><tr><th>Cliente</th><th className="n">Cuota/mes</th><th>¿Quién lo trajo?</th><th>Modalidad</th><th>% especial</th><th>Cuenta</th><th /></tr></thead>
        <tbody>{filas.map((c) => <FilaAdjudicar key={c.clave} c={c} socios={socios} guardar={guardar} />)}</tbody>
      </table>
    </div>
  );
}

function FilaAdjudicar({ c, socios, guardar, inicial }) {
  const [socio, setSocio] = useState(inicial?.socio_id ? String(inicial.socio_id) : '');
  const [sop, setSop] = useState(inicial?.soporte || 'lymon');
  const [pct, setPct] = useState(inicial?.pct ?? '');
  const [cuenta, setCuenta] = useState(inicial?.cuenta || '');
  const s = socios.find((x) => String(x.id) === socio);
  const enviar = () => guardar('put', `/asignaciones/${encodeURIComponent(c.clave)}`,
    { cliente: c.cliente, socio_id: socio || null, soporte: socio ? sop : 'lymon', pct: socio && sop === 'socio' ? pct : null, cuenta, cobra_alta: !!socio && sop !== 'socio' },
    `${c.cliente}: ${socio ? `de ${s?.nombre}` : 'directo de Lymon'}`);
  return (
    <tr>
      <td>{c.cliente}{c.primerMes && <div className="muted" style={{ fontSize: 12 }}>desde {fMes(c.primerMes).toLowerCase()} {c.primerMes.slice(0, 4)}</div>}</td>
      <td className="n">{c.cuota !== undefined ? fEur2(c.cuota) : '—'}</td>
      <td>
        <select value={socio} style={{ maxWidth: 160 }} onChange={(e) => { setSocio(e.target.value); if (!e.target.value) setSop('lymon'); }}>
          <option value="">Lymon (directo)</option>
          {socios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </select>
      </td>
      <td>
        {socio ? (
          <select value={sop} style={{ maxWidth: 170 }} onChange={(e) => setSop(e.target.value)}>
            <option value="lymon">Solo venta</option><option value="socio">Instalación + soporte</option>
          </select>
        ) : <span className="muted">—</span>}
      </td>
      <td>
        <span className="campo">
          <input type="number" min={0} max={100} step={0.5} style={{ width: 60 }} value={pct} disabled={!socio || sop !== 'socio'}
            placeholder={s ? (s.modelo === 'escala' ? 'escala' : String(s.pct)) : ''} onChange={(e) => setPct(e.target.value)} />
          <span className="muted">%</span>
        </span>
      </td>
      <td><input type="text" style={{ width: 100 }} value={cuenta} placeholder="opcional" title="Si es una marca con varias sociedades (p. ej. SAO), pon el mismo nombre en todas: cuenta como un alta y suma sus locales" onChange={(e) => setCuenta(e.target.value)} /></td>
      <td><button className="btn pri sm" onClick={enviar}>Guardar</button></td>
    </tr>
  );
}

function TablaLiquidacion({ l }) {
  const [abierto, setAbierto] = useState(null);
  return (
    <div className="tbl-wrap" style={{ marginTop: 12 }}>
      <table>
        <thead>
          <tr><th>Socio</th><th className="n">Clientes</th><th className="n" title="Lo que facturan al mes sus clientes (último mes)">Facturan/mes</th><th className="n">Ventas</th><th className="n">Soporte</th><th className="n">Total</th><th className="n">Con IVA</th></tr>
        </thead>
        <tbody>
          {l.filas.map((f) => (
            <Fragment key={f.socio.id}>
              <tr className="clic" onClick={() => setAbierto(abierto === f.socio.id ? null : f.socio.id)} style={{ cursor: 'pointer' }}>
                <td><b>{abierto === f.socio.id ? '▾' : '▸'} {f.socio.nombre}</b> <span className="badge">{f.socio.tipo}</span></td>
                <td className="n">{f.clientes.length}</td>
                <td className="n">{fEur(f.cuotaClientes)}</td>
                <td className="n">{fEur(f.ventas)}</td>
                <td className="n">{fEur2(f.soporteReal + f.soportePrevisto)}{f.soportePrevisto > 0 && <span className="muted" title="Parte prevista"> *</span>}</td>
                <td className="n"><b>{fEur2(f.total)}</b></td>
                <td className="n">{fEur2(f.total * 1.21)}</td>
              </tr>
              {abierto === f.socio.id && (
                <tr>
                  <td colSpan={7} style={{ background: 'var(--surface-2)' }}>
                    {f.altas.length > 0 && <div style={{ marginBottom: 8 }}>Altas del trimestre: {f.altas.map((a) => `${a.cliente} (${fMes(a.mes)})`).join(', ')} → {fEur(f.ventas)}</div>}
                    <table>
                      <thead><tr><th>Cliente</th><th>Modalidad</th>{l.meses.map((m) => <th key={m} className="n">{fMes(m)}</th>)}<th className="n">Total</th></tr></thead>
                      <tbody>
                        {f.clientes.map((c) => (
                          <tr key={c.clave}>
                            <td>{c.cliente}{c.cuenta && <span className="muted"> · {c.cuenta}</span>}</td>
                            <td>{c.soporte === 'socio' ? 'Instalación + soporte' : 'Solo venta'}</td>
                            {c.meses.map((m) => (
                              <td key={m.mes} className="n" title={`Cuota ${fEur2(m.cuota)}${m.previsto ? ' (prevista)' : ''}`}>
                                {m.nota === 'carencia' ? <span className="muted">carencia</span>
                                  : m.importe ? <>{fEur2(m.importe)} <span className="muted">({fNum(m.pct)} %{m.previsto ? ', prev.' : ''})</span></>
                                  : <span className="muted">—</span>}
                              </td>
                            ))}
                            <td className="n">{fEur2(c.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          <tr>
            <td><b>Total</b></td><td /><td />
            <td className="n"><b>{fEur(l.totales.ventas)}</b></td>
            <td className="n"><b>{fEur2(l.totales.soporteReal + l.totales.soportePrevisto)}</b></td>
            <td className="n"><b>{fEur2(l.totales.total)}</b></td>
            <td className="n"><b>{fEur2(l.totales.total * 1.21)}</b></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// Condiciones de cada socio (contrato): % fijo o escala por locales, carencia y pago por alta
function Condiciones({ socios, guardar }) {
  const [ver, setVer] = useState(false);
  const editar = (s, cambios) => guardar('patch', `/socios/${s.id}`, cambios);
  return (
    <div className="card">
      <div className="chart-title">
        <h2 style={{ margin: 0 }}>Condiciones de cada socio</h2>
        <div className="row">
          {ver && <button className="btn sm" onClick={() => { const nombre = prompt('Nombre del socio'); if (nombre) guardar('post', '/socios', { nombre }, `${nombre} añadido`); }}>+ Socio</button>}
          <button className="btn sm" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : `Ver (${socios.length})`}</button>
        </div>
      </div>
      <p className="muted" style={{ margin: '4px 0 0' }}>Dos modalidades: solo venta (100 € por alta) o instalación + soporte (30 % distribuidor TPV, 20 % consultora). Digifud: 25 % y 3 meses de carencia.</p>
      {ver && (
        <div className="tbl-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Socio</th><th>Tipo</th><th>% soporte</th><th>Carencia</th><th>Por alta</th><th>Activo</th></tr></thead>
            <tbody>
              {socios.map((s) => (
                <tr key={s.id}>
                  <td>{s.nombre}{s.notas && <div className="muted" style={{ fontSize: 12 }}>{s.notas}</div>}</td>
                  <td>
                    <select value={s.tipo} onChange={(e) => editar(s, { tipo: e.target.value })}>
                      <option value="distribuidor">Distribuidor TPV</option><option value="consultora">Consultora</option>
                    </select>
                  </td>
                  <td>
                    {s.modelo === 'escala'
                      ? <span title="Se edita desde el contrato">{textoEscala(s)}</span>
                      : <Num valor={s.pct} sufijo="%" onGuardar={(pct) => editar(s, { pct })} />}
                  </td>
                  <td><Num valor={s.carencia} sufijo="meses" ancho={60} onGuardar={(carencia) => editar(s, { carencia })} /></td>
                  <td><Num valor={s.alta} sufijo="€" ancho={70} onGuardar={(alta) => editar(s, { alta })} /></td>
                  <td><input type="checkbox" checked={s.activo} onChange={(e) => editar(s, { activo: e.target.checked })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Num({ valor, onGuardar, sufijo, ancho = 60 }) {
  const [v, setV] = useState(valor ?? '');
  useEffect(() => setV(valor ?? ''), [valor]);
  const fin = () => { const n = Number(v); if (v !== '' && Number.isFinite(n) && n !== valor) onGuardar(n); };
  return (
    <span className="campo">
      <input type="number" min={0} value={v} style={{ width: ancho }} onChange={(e) => setV(e.target.value)} onBlur={fin} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      {sufijo && <span className="muted">{sufijo}</span>}
    </span>
  );
}

// Clientes ya adjudicados: se pueden cambiar (cambio de soporte, de socio…) o devolver a «sin adjudicar»
function Asignados({ asig, socios, guardar }) {
  const [ver, setVer] = useState(false);
  if (!asig.length) return null;
  return (
    <div className="card">
      <div className="chart-title">
        <h2 style={{ margin: 0 }}>Clientes adjudicados ({asig.length})</h2>
        <button className="btn sm" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver y cambiar'}</button>
      </div>
      {ver && (
        <div className="tbl-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Cliente</th><th /><th>¿Quién lo trajo?</th><th>Modalidad</th><th>% especial</th><th>Cuenta</th><th /></tr></thead>
            <tbody>
              {asig.map((a) => (
                <Fragment key={a.clave}>
                  <FilaAdjudicar c={{ clave: a.clave, cliente: a.cliente, primerMes: a.inicio }} inicial={a} socios={socios} guardar={guardar} />
                  <tr><td colSpan={7} style={{ paddingTop: 0, textAlign: 'right' }}>
                    <button className="btn sm" onClick={() => guardar('del', `/asignaciones/${encodeURIComponent(a.clave)}`, undefined, `${a.cliente} vuelve a sin adjudicar`)}>Quitar adjudicación</button>
                  </td></tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
