// Weekly time-weighted return of the invested portfolio (no cash) for the whole history up to today,
// rebuilt day by day from every PP transaction + Yahoo Finance closes. Output holds percentages only.
// The dashboard's return charts come from here (the Excel's CARTERA sheet is only a fallback).
// Ported from vela-capital/herramientas/historico.js.

/* PP asset name -> [Yahoo symbol, currency]. When you buy something new, add it here: without it the asset
   is valued at its last trade price (flat) and sync.log shows an "aviso histórico". */
const SIMBOLOS = {
  'ISHARES CORE MSCI WORLD': ['IWDA.AS', 'EUR'], 'NVIDIA CORP': ['NVD.DE', 'EUR'], 'VANG FTSE HDY USDA': ['VGWE.DE', 'EUR'],
  'ISHARES PHYSICAL GOLD ETC': ['PPFB.DE', 'EUR'], 'REPSOL SA': ['REP.MC', 'EUR'], 'CAIXABANK SA': ['CABK.MC', 'EUR'],
  'BANCO DE SABADELL SA': ['SAB.MC', 'EUR'], 'ISHARES NASDAQ 100 USD ACC': ['SXRV.DE', 'EUR'], 'LYXOR CORE EURSTX 600 DR': ['MEUD.PA', 'EUR'],
  'UBER TECHNOLOGIES INC': ['UT8.DE', 'EUR'], 'Bitcoin': ['BTC-EUR', 'EUR'], 'ISHARES MSCI EM ACC': ['IEMA.AS', 'EUR'],
  'ISHARES MSCI CHINA USD ACC': ['ICGA.DE', 'EUR'], 'AMPER SA': ['AMP.MC', 'EUR'], 'NUEVA EXPRESION TEXTIL SA': ['NXT.MC', 'EUR'],
  'OBRASCON HUARTE LAIN S.A.': ['OHLA.MC', 'EUR'], 'ONDAS INC': ['ONDS', 'USD'], 'SATELLOGIC INC-A': ['SATL', 'USD'],
  'MyInvestor Value': ['0P0001T8V7.F', 'EUR'], 'Cobas International Fund-P Acc EUR': ['0P0001A94B.F', 'EUR'], 'Robeco Smart Energy': ['LU2145461757.SG', 'EUR'],
  'iShares US Equity Index Fund clase S': ['0P0001XF42.F', 'EUR'], 'iShares Developed World ESG Screened Index Fund (IE) D Acc EUR': ['0P0001XF41.F', 'EUR'],
  'iShares Emerging Markets Index Fund (IE) S Acc EUR': ['0P0001XF3Z.F', 'EUR'], 'Fidelity MSCI Japan Index Fund P-ACC-EUR': ['0P0001CLDI.F', 'EUR'],
  'Fidelity MSCI Europe Index Fund P-ACC-EUR': ['0P0001CJGN.F', 'EUR'], 'Vanguard US Equity Index Fund EUR Hedged': ['0P00006TV8.F', 'EUR'],
  'Fidelity MSCI Pacific ex Japan': ['FEP0.MU', 'EUR'],
  'Neuberger Berman Short Duration Euro Bond FunD': ['0P0001FAME.F', 'EUR'], 'Fidelity MSCI World Index Fund EUR': ['0P0001CLDK.F', 'EUR'],
  'LITHIUM AMERICAS CORP': ['LAC', 'USD'], 'NETFLIX INC': ['NFLX', 'USD'], 'IREN LTD': ['IREN', 'USD'], 'BROOKFIELD CORP': ['BN', 'USD'],
};

/* Benchmarks for the "compare" menu of the return chart, all in euros so they match a euro portfolio:
   [key, name, Yahoo symbol, currency]. Accumulating EUR-listed ETFs where there is one (dividends reinvested,
   like your funds); IBEX 35 and Nikkei 225 are price indices (no dividends), the Nikkei converted from yen. */
const INDICES = [
  ['msci-world', 'MSCI World', 'IWDA.AS', 'EUR'], ['msci-acwi', 'MSCI ACWI', 'IUSQ.DE', 'EUR'],
  ['sp500', 'S&P 500', 'SXR8.DE', 'EUR'], ['nasdaq100', 'Nasdaq 100', 'SXRV.DE', 'EUR'],
  ['eurostoxx50', 'Euro Stoxx 50', 'SXRT.DE', 'EUR'], ['msci-em', 'MSCI Emergentes', 'IEMA.AS', 'EUR'],
  ['ibex35', 'IBEX 35', '^IBEX', 'EUR'], ['nikkei225', 'Nikkei 225', '^N225', 'JPY'],
];

const num = (s) => (s === '' || s == null ? 0 : Number(String(s).replace(/\./g, '').replace(',', '.')));
const utc = (s) => new Date(s + 'T00:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
// last close on or before the date
const en = (serie, f) => { let v = null; if (serie) for (const [d, p] of serie) { if (d <= f) v = p; else break; } return v; };

// csvText: PP "Todas las transacciones" export; hasta: last day to value (normally today)
async function build(csvText, hasta) {
  const ops = csvText.replace(/^﻿/, '').trim().split(/\r?\n/).slice(1).map((l) => {
    const c = l.split(';');
    return {fecha: c[0].slice(0, 10), tipo: c[1], activo: (c[2] || '').replace(/"/g, '').trim(), tit: num(c[3]), precio: num(c[4]), neto: num(c[8])};
  }).filter((o) => o.activo && /^(Compra|Venta|Dividendo)$/.test(o.tipo) && o.fecha <= hasta).sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  if (!ops.length) throw new Error('El CSV no tiene operaciones antes de ' + hasta);
  const desde = ops[0].fecha;

  async function cierres(simbolo) {
    const p1 = Math.floor(utc(desde) / 1000) - 12 * 86400, p2 = Math.floor(utc(hasta) / 1000) + 3 * 86400;
    try {
      const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?interval=1d&period1=${p1}&period2=${p2}&events=split`, {headers: {'User-Agent': 'Mozilla/5.0'}});
      const r = (await res.json()).chart.result[0];
      const serie = r.timestamp.map((t, i) => [iso(new Date(t * 1000)), r.indicators.quote[0].close[i]]).filter((p) => typeof p[1] === 'number');
      serie.splits = Object.values(r.events?.splits || {}).map((x) => [iso(new Date(x.date * 1000)), x.numerator / x.denominator]);
      return serie;
    } catch { return null; }
  }

  const activos = [...new Set(ops.map((o) => o.activo))];
  const px = {}, avisos = [];
  const fx = await cierres('EURUSD=X');
  if (!fx) throw new Error('Yahoo Finance no responde'); // offline: keep the previous history rather than one priced at trade prices
  for (const a of activos) {
    px[a] = SIMBOLOS[a] ? await cierres(SIMBOLOS[a][0]) : null;
    if (!px[a]) avisos.push(`sin cotizaciones para "${a}", valorado al precio de su última operación`);
  }
  // Yahoo restates its whole history after a split or reverse split; PP keeps the old share count unless the split is
  // recorded there too. A trade made before the split is restated only when that brings its price closer to Yahoo's close.
  for (const o of ops) {
    const c = o.precio && en(px[o.activo], o.fecha);
    if (!c) continue;
    for (const [dia, k] of px[o.activo].splits) {
      if (o.fecha >= dia || Math.abs(Math.log(o.precio / k / c)) >= Math.abs(Math.log(o.precio / c))) continue;
      o.tit *= k; o.precio /= k;
      avisos.push(`split de "${o.activo}" del ${dia}: ajustada la operación del ${o.fecha}`);
    }
  }
  const precio = (a, f) => {
    let p = en(px[a], f);
    if (p != null && SIMBOLOS[a][1] === 'USD') p /= en(fx, f);
    if (p == null) { const o = ops.filter((x) => x.activo === a && x.fecha <= f && x.precio).pop(); p = o ? o.precio : 0; }
    return p;
  };

  // Day return = (end value + sales + dividends) / (start value + purchases) - 1
  const tit = {};
  let vPrev = 0, acum = 1;
  const acumEn = new Map();
  for (let d = utc(desde); iso(d) <= hasta; d = new Date(d.getTime() + 864e5)) {
    const f = iso(d);
    let compras = 0, ventas = 0;
    for (const o of ops) {
      if (o.fecha !== f) continue;
      if (o.tipo === 'Compra') { tit[o.activo] = (tit[o.activo] || 0) + o.tit; compras += o.neto; }
      else if (o.tipo === 'Venta') { tit[o.activo] = (tit[o.activo] || 0) - o.tit; if (Math.abs(tit[o.activo]) < 1e-6) delete tit[o.activo]; ventas += o.neto; }
      else ventas += o.neto; // dividend leaves as cash but counts as return
    }
    const v = Object.keys(tit).reduce((s, a) => s + tit[a] * precio(a, f), 0);
    const r = vPrev + compras > 0 ? (v + ventas) / (vPrev + compras) - 1 : 0;
    if (f > desde) acum *= 1 + r;
    acumEn.set(f, acum);
    vPrev = v;
  }

  // Start day, then every Friday, then the last day if it is a weekday after the last Friday (week in progress)
  const fechas = [desde];
  for (let d = new Date(utc(desde).getTime() + 864e5); iso(d) <= hasta; d = new Date(d.getTime() + 864e5)) if (d.getUTCDay() === 5) fechas.push(iso(d));
  if (fechas[fechas.length - 1] !== hasta && utc(hasta).getUTCDay() % 6 !== 0) fechas.push(hasta);
  const red = (x) => Math.round(x * 1e6) / 1e6;

  // Benchmarks: weekly returns on the same dates as the portfolio (an index missing from Yahoo is left out)
  const indices = [], fxJpy = await cierres('EURJPY=X');
  for (const [clave, nombre, simbolo, moneda] of INDICES) {
    const serie = await cierres(simbolo);
    if (!serie || (moneda === 'JPY' && !fxJpy)) { avisos.push(`sin cotizaciones para el índice ${nombre}`); continue; }
    const v = (f) => { const p = en(serie, f); return p == null ? null : moneda === 'JPY' ? p / en(fxJpy, f) : p; };
    const r = fechas.map((f, i) => { const a = i && v(fechas[i - 1]), b = v(f); return a && b ? red(b / a - 1) : 0; });
    indices.push({clave, nombre, r});
  }

  return {
    out: {fuente: 'Operaciones de Portfolio Performance y cierres de Yahoo Finance', desde, hasta,
      cartera: fechas.map((f, i) => ({fecha: f, r: red(i ? acumEn.get(f) / acumEn.get(fechas[i - 1]) - 1 : 0)})), indices},
    avisos,
  };
}

module.exports = {build};
