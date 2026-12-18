/* Lee nombre y RUT del texto de un PDF y le agrega un sello (nombre, RUT y QR) abajo a la derecha.
   Propio y sin librerías. El PDF original no se altera: el sello se añade al final (actualización incremental).
   SELLO.identificar(bytes, nombreArchivo) -> { rut, nombre, motivo }
   SELLO.poner(bytes, { rut, nombre, fecha }) -> bytes nuevos                (necesita qr.js) */
(function () {
  'use strict';
  function Ref(n, g) { this.n = n; this.g = g; }
  function Op(t) { this.op = t; }
  function Txt(s) { this.s = s; }                       // cadena de bytes
  function Flujo(dic, datos) { this.dic = dic; this.datos = datos; }
  var FIN = new Op('');
  var esBlanco = function (c) { return c === 32 || c === 10 || c === 13 || c === 9 || c === 0 || c === 12; };
  var esDelim = function (c) { return c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37; };
  var esDic = function (v) { return !!v && Object.getPrototypeOf(v) === null; };
  function latin(u) { var s = ''; for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return s; }
  function bytesDe(s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

  // ---------- sintaxis PDF
  function Lector(u, p) { this.u = u; this.p = p || 0; }
  Lector.prototype.saltar = function () {
    for (; this.p < this.u.length; this.p++) {
      var c = this.u[this.p];
      if (c === 37) { while (this.p < this.u.length && this.u[this.p] !== 10 && this.u[this.p] !== 13) this.p++; } else if (!esBlanco(c)) return;
    }
  };
  Lector.prototype.palabra = function () { var a = this.p, u = this.u; while (this.p < u.length && !esBlanco(u[this.p]) && !esDelim(u[this.p])) this.p++; return latin(u.subarray(a, this.p)); };
  Lector.prototype.valor = function () {
    this.saltar();
    var u = this.u, c = u[this.p], v;
    if (this.p >= u.length) return FIN;
    if (c === 47) { this.p++; return '/' + this.palabra(); }
    if (c === 40) return this.cadena();
    if (c === 60 && u[this.p + 1] === 60) {
      this.p += 2; var d = Object.create(null);
      for (;;) {
        var k = this.valor();
        if (k === FIN || (k instanceof Op && k.op === '>>')) return d;
        if (typeof k !== 'string') throw new Error('diccionario dañado');
        v = this.valor(); if (v instanceof Op) { if (v.op === '>>') return d; throw new Error('diccionario dañado'); }
        d[k] = v;
      }
    }
    if (c === 60) {
      var h = ''; this.p++;
      while (this.p < u.length && u[this.p] !== 62) { if (!esBlanco(u[this.p])) h += String.fromCharCode(u[this.p]); this.p++; }
      this.p++; if (h.length % 2) h += '0';
      for (var s = '', i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.substr(i, 2), 16) || 0);
      return new Txt(s);
    }
    if (c === 62 && u[this.p + 1] === 62) { this.p += 2; return new Op('>>'); }
    if (c === 91) { this.p++; for (var a = []; ;) { v = this.valor(); if (v === FIN || (v instanceof Op && v.op === ']')) return a; a.push(v); } }
    if (esDelim(c)) { this.p++; return new Op(String.fromCharCode(c)); }
    var t = this.palabra();
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) {
      if (/^\d+$/.test(t)) {                            // ¿referencia «n g R»?
        var q = this.p; this.saltar(); var g = this.palabra();
        if (/^\d+$/.test(g)) { this.saltar(); if (this.palabra() === 'R') return new Ref(+t, +g); }
        this.p = q;
      }
      return +t;
    }
    return t === 'true' ? true : t === 'false' ? false : t === 'null' ? null : new Op(t);
  };
  Lector.prototype.cadena = function () {
    var u = this.u, s = '', n = 1, ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
    for (this.p++; this.p < u.length; this.p++) {
      var ch = String.fromCharCode(u[this.p]);
      if (ch === '\\') {
        ch = String.fromCharCode(u[++this.p]);
        if (/[0-7]/.test(ch)) { var o = ch; while (o.length < 3 && /[0-7]/.test(String.fromCharCode(u[this.p + 1]))) o += String.fromCharCode(u[++this.p]); s += String.fromCharCode(parseInt(o, 8) & 255); }
        else if (ch === '\r') { if (u[this.p + 1] === 10) this.p++; } else if (ch !== '\n') s += ESC[ch] || ch;
        continue;
      }
      if (ch === '(') n++; else if (ch === ')' && !--n) { this.p++; break; }
      s += ch;
    }
    return new Txt(s);
  };
  function escribir(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'number') return Math.abs(v) < 1e-6 ? '0' : String(+v.toFixed(6));
    if (typeof v === 'string' || typeof v === 'boolean') return String(v);
    if (v instanceof Ref) return v.n + ' ' + v.g + ' R';
    if (v instanceof Txt) return '<' + v.s.split('').map(function (c) { return ('0' + c.charCodeAt(0).toString(16)).slice(-2); }).join('') + '>';
    if (Array.isArray(v)) return '[' + v.map(escribir).join(' ') + ']';
    return '<<' + Object.keys(v).map(function (k) { return k + ' ' + escribir(v[k]); }).join('\n') + '>>';
  }

  // ---------- documento
  async function inflar(u) {
    var r = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), partes = [], n = 0;
    try { for (;;) { var t = await r.read(); if (t.done) break; partes.push(t.value); n += t.value.length; } } catch (e) { if (!n) throw e; }   // bytes sobrantes al final: se ignoran
    var f = new Uint8Array(n); n = 0; partes.forEach(function (p) { f.set(p, n); n += p.length; }); return f;
  }
  function sinPredictor(u, p) {
    var col = p['/Columns'] || 1, bpp = Math.max(1, Math.ceil((p['/Colors'] || 1) * (p['/BitsPerComponent'] || 8) / 8)), fila = Math.ceil(col * (p['/Colors'] || 1) * (p['/BitsPerComponent'] || 8) / 8);
    var H = Math.floor(u.length / (fila + 1)), f = new Uint8Array(H * fila);
    for (var y = 0; y < H; y++) for (var x = 0, tipo = u[y * (fila + 1)]; x < fila; x++) {
      var a = x >= bpp ? f[y * fila + x - bpp] : 0, b = y ? f[(y - 1) * fila + x] : 0, c = x >= bpp && y ? f[(y - 1) * fila + x - bpp] : 0, pr = 0;
      if (tipo === 1) pr = a; else if (tipo === 2) pr = b; else if (tipo === 3) pr = (a + b) >> 1;
      else if (tipo === 4) { var pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      f[y * fila + x] = u[y * (fila + 1) + 1 + x] + pr;
    }
    return f;
  }
  function ascii85(u) {
    var f = [], g = [];
    for (var i = 0; i < u.length && u[i] !== 126; i++) {
      if (esBlanco(u[i])) continue;
      if (u[i] === 122 && !g.length) { f.push(0, 0, 0, 0); continue; }
      g.push(u[i] - 33); if (g.length === 5) { saca(5); g = []; }
    }
    if (g.length > 1) { var n = g.length; while (g.length < 5) g.push(84); saca(n); }
    function saca(n) { var v = g.reduce(function (s, d) { return s * 85 + d; }, 0); for (var k = 0; k < n - 1; k++) f.push(Math.floor(v / Math.pow(256, 3 - k)) & 255); }
    return new Uint8Array(f);
  }
  function Doc(u) { this.u = u; this.x = {}; this.trailer = null; this.cache = {}; this.tamano = 0; }
  Doc.prototype.res = async function (v) { for (var i = 0; v instanceof Ref && i < 20; i++) v = await this.obj(v.n); return v; };
  Doc.prototype.obj = async function (n) {
    if (n in this.cache) return this.cache[n];
    var e = this.x[n], v = null;
    if (e && e.t === 1) v = (await this.leer(e.a, n)).v;
    else if (e && e.t === 2) {
      var c = await this.obj(e.a), u = await this.datos(c), l = new Lector(u), N = await this.res(c.dic['/N']), prim = await this.res(c.dic['/First']);
      for (var i = 0; i < N; i++) { var num = l.valor(), off = l.valor(); if (num === n) { v = new Lector(u, prim + off).valor(); break; } }
    }
    return (this.cache[n] = v);
  };
  Doc.prototype.leer = async function (pos, n) {
    var l = new Lector(this.u, pos), num = l.valor(), g = l.valor(), o = l.valor();
    if (!(o instanceof Op) || o.op !== 'obj' || (n !== undefined && num !== n)) throw new Error('estructura dañada');
    var v = l.valor(), q = l.p, s = l.valor();
    if (esDic(v) && s instanceof Op && s.op === 'stream') {
      if (this.u[l.p] === 13) l.p++; if (this.u[l.p] === 10) l.p++;
      v = new Flujo(v, this.u.subarray(l.p, l.p + (await this.res(v['/Length']))));
    } else l.p = q;
    return { num: num, g: g, v: v };
  };
  Doc.prototype.datos = async function (f) {
    if (!(f instanceof Flujo)) throw new Error('estructura dañada');
    var u = f.datos, fs = await this.res(f.dic['/Filter']), ps = await this.res(f.dic['/DecodeParms']);
    fs = fs ? (Array.isArray(fs) ? fs : [fs]) : []; ps = Array.isArray(ps) ? ps : [ps];
    for (var i = 0; i < fs.length; i++) {
      var n = await this.res(fs[i]), p = await this.res(ps[i]);
      if (n === '/FlateDecode' || n === '/Fl') { u = await inflar(u); if (p && p['/Predictor'] >= 10) u = sinPredictor(u, p); }
      else if (n === '/ASCII85Decode' || n === '/A85') u = ascii85(u);
      else throw new Error('compresión ' + n);
    }
    return u;
  };
  async function abrir(u) {
    var d = new Doc(u), cola = latin(u.subarray(Math.max(0, u.length - 2048))), k = cola.lastIndexOf('startxref');
    if (k < 0) throw new Error('PDF sin índice');
    var pos = parseInt(cola.slice(k + 9), 10), vistos = {}, pend = [pos];
    d.inicio = pos;
    while (pend.length) {
      pos = pend.shift(); if (typeof pos !== 'number' || vistos[pos]) continue; vistos[pos] = 1;
      var l = new Lector(u, pos), v = l.valor(), t;
      if (v instanceof Op && v.op === 'xref') {
        for (;;) {
          var ini = l.valor(); if (ini instanceof Op) break;
          for (var n = l.valor(), i = 0; i < n; i++) { var a = l.valor(), g = l.valor(), o = l.valor(); if (!(ini + i in d.x)) d.x[ini + i] = { t: o.op === 'n' ? 1 : 0, a: a, g: g }; }
        }
        t = l.valor(); if (!esDic(t)) throw new Error('índice dañado');
        if (!d.trailer) { d.trailer = t; d.tabla = true; }
        pend.unshift(t['/XRefStm'], t['/Prev']);
      } else {
        var f = (await d.leer(pos)).v; t = f.dic; if (!t) throw new Error('índice dañado');
        var W = t['/W'], b = await d.datos(f), ix = t['/Index'] || [0, t['/Size']], p = 0;
        var num = function (w, def) { if (!w) return def; for (var s = 0; w--;) s = s * 256 + b[p++]; return s; };
        for (var j = 0; j < ix.length; j += 2) for (var m = 0; m < ix[j + 1] && p < b.length; m++) { var e = { t: num(W[0], 1), a: num(W[1], 0), g: num(W[2], 0) }; if (!(ix[j] + m in d.x)) d.x[ix[j] + m] = e; }
        if (!d.trailer) { d.trailer = t; d.tabla = false; }
        pend.unshift(t['/Prev']);
      }
      d.tamano = Math.max(d.tamano, t['/Size'] || 0);
    }
    if (d.trailer['/Encrypt']) throw new Error('PDF protegido');
    Object.keys(d.x).forEach(function (n) { d.tamano = Math.max(d.tamano, +n + 1); });
    d.paginas = [];
    var cat = await d.res(d.trailer['/Root']), visto = {};
    async function rec(ref, h) {
      if (!(ref instanceof Ref) || visto[ref.n]) return; visto[ref.n] = 1;
      var o = await d.res(ref); if (!esDic(o)) return;
      h = Object.assign({}, h); ['/Resources', '/MediaBox', '/CropBox', '/Rotate'].forEach(function (k) { if (k in o) h[k] = o[k]; });
      var ks = await d.res(o['/Kids']);
      if (ks) { for (var i = 0; i < ks.length; i++) await rec(ks[i], h); return; }
      var caja = await d.res(h['/CropBox'] || h['/MediaBox']) || [0, 0, 612, 792];
      for (var q = [], z = 0; z < 4; z++) q.push(await d.res(caja[z]));
      var x0 = Math.min(q[0], q[2]), x1 = Math.max(q[0], q[2]), y0 = Math.min(q[1], q[3]), y1 = Math.max(q[1], q[3]), r = (((await d.res(h['/Rotate']) || 0) % 360) + 360) % 360;
      // vista: de coordenadas de la página a lo que se ve en pantalla (origen abajo a la izquierda)
      d.paginas.push({ ref: ref, dic: o, recursos: await d.res(h['/Resources']) || Object.create(null), ancho: r % 180 ? y1 - y0 : x1 - x0,
        vista: r === 90 ? [0, -1, 1, 0, -y0, x1] : r === 180 ? [-1, 0, 0, -1, x1, y1] : r === 270 ? [0, 1, -1, 0, y1, -x0] : [1, 0, 0, 1, -x0, -y0] });
    }
    await rec(cat['/Pages'], {});
    if (!d.paginas.length) throw new Error('PDF sin páginas');
    return d;
  }
  async function contenido(d, v) {
    v = await d.res(v); var l = Array.isArray(v) ? v : v ? [v] : [], s = [];
    for (var i = 0; i < l.length; i++) s.push(latin(await d.datos(await d.res(l[i]))));
    return bytesDe(s.join('\n'));
  }

  // ---------- texto
  var mul = function (a, b) { return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]; };
  var GLIFO = { space: ' ', period: '.', hyphen: '-', minus: '-', endash: '-', comma: ',', colon: ':', slash: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', parenleft: '(', parenright: ')', degree: '°', ordmasculine: 'º' };
  var TILDE = { acute: '\u0301', grave: '\u0300', dieresis: '\u0308', tilde: '\u0303' };
  function glifo(n) { if (n.length === 1) return n; if (GLIFO[n]) return GLIFO[n]; var m = /^([A-Za-z])(acute|grave|dieresis|tilde)$/.exec(n); if (m) return (m[1] + TILDE[m[2]]).normalize('NFC'); m = /^uni([0-9A-F]{4})$/.exec(n); return m ? String.fromCharCode(parseInt(m[1], 16)) : ''; }
  var cod = function (s) { for (var v = 0, i = 0; i < s.length; i++) v = v * 256 + s.charCodeAt(i); return v; };
  var utf16 = function (s) { for (var r = '', i = 0; i + 1 < s.length; i += 2) r += String.fromCharCode(cod(s.substr(i, 2))); return r; };
  async function fuente(d, f) {
    var r = { n: 1, mapa: {}, w: {}, dw: 0.5 }, i, j;
    if (!f) return r;
    if (f['/Subtype'] === '/Type0') {
      r.n = 2; var h = await d.res((await d.res(f['/DescendantFonts']))[0]), W = await d.res(h['/W']) || [], dw = await d.res(h['/DW']); r.dw = (dw == null ? 1000 : dw) / 1000;
      for (i = 0; i < W.length;) { var c = W[i], s = await d.res(W[i + 1]); if (Array.isArray(s)) { s.forEach(function (w, k) { r.w[c + k] = w / 1000; }); i += 2; } else { for (j = c; j <= s && j - c < 65536; j++) r.w[j] = W[i + 2] / 1000; i += 3; } }
    } else {
      var en = await d.res(f['/Encoding']), base = esDic(en) ? en['/BaseEncoding'] : en, dec = new TextDecoder(base === '/MacRomanEncoding' ? 'macintosh' : 'windows-1252');
      for (i = 32; i < 256; i++) r.mapa[i] = dec.decode(new Uint8Array([i]));
      if (esDic(en) && en['/Differences']) { j = 0; (await d.res(en['/Differences'])).forEach(function (x) { if (typeof x === 'number') j = x; else { var g = glifo(x.slice(1)); if (g) r.mapa[j] = g; j++; } }); }
      var ws = await d.res(f['/Widths']), p0 = await d.res(f['/FirstChar']) || 0, fm = f['/Subtype'] === '/Type3' ? (await d.res(f['/FontMatrix']))[0] : 0.001;
      if (ws) for (i = 0; i < ws.length; i++) r.w[p0 + i] = (await d.res(ws[i])) * fm;
    }
    var tu = await d.res(f['/ToUnicode']);
    if (tu instanceof Flujo) {
      var l = new Lector(await d.datos(tu)), pila = [], v;
      while ((v = l.valor()) !== FIN) {
        if (!(v instanceof Op)) { pila.push(v); continue; }
        if (v.op === 'endbfchar') for (i = 0; i + 1 < pila.length; i += 2) r.mapa[cod(pila[i].s)] = utf16(pila[i + 1].s);
        if (v.op === 'endbfrange') for (i = 0; i + 2 < pila.length; i += 3) {
          var a = cod(pila[i].s), b = cod(pila[i + 1].s), u = pila[i + 2];
          for (j = a; j <= b && j - a < 65536; j++) { if (Array.isArray(u)) r.mapa[j] = u[j - a] ? utf16(u[j - a].s) : ''; else { var t = utf16(u.s); r.mapa[j] = t.slice(0, -1) + String.fromCharCode(t.charCodeAt(t.length - 1) + j - a); } }
        }
        pila = [];
      }
    }
    return r;
  }
  async function trozos(d, u, recursos, M, sale, prof) {
    var l = new Lector(u), a = [], v, pila = [], fs = {}, F = null, T = 1, Tc = 0, Tw = 0, Tz = 1, TL = 0, Tm = [1, 0, 0, 1, 0, 0], Tl = Tm, fd = await d.res(recursos['/Font']) || {}, xo = await d.res(recursos['/XObject']) || {};
    function mover(x, y) { Tl = mul([1, 0, 0, 1, x, y], Tl); Tm = Tl; }
    function pinta(s) {
      if (!F) return; var t = '', m0 = mul(Tm, M), x = 0;
      for (var i = 0; i + F.n <= s.length; i += F.n) { var c = cod(s.substr(i, F.n)), w = c in F.w ? F.w[c] : F.dw; t += F.mapa[c] || ''; x += (w * T + Tc + (c === 32 && F.n === 1 ? Tw : 0)) * Tz; }
      Tm = mul([1, 0, 0, 1, x, 0], Tm); var m1 = mul(Tm, M);
      if (t) sale.push({ t: t, x: m0[4], y: m0[5], X: m1[4], h: Math.abs(T) * Math.hypot(m0[2], m0[3]) || 1 });
    }
    while ((v = l.valor()) !== FIN) {
      if (!(v instanceof Op)) { a.push(v); continue; }
      var o = v.op;
      if (o === 'q') pila.push([M, F, T, Tc, Tw, Tz, TL]);
      else if (o === 'Q') { var z = pila.pop(); if (z) { M = z[0]; F = z[1]; T = z[2]; Tc = z[3]; Tw = z[4]; Tz = z[5]; TL = z[6]; } }
      else if (o === 'cm') M = mul(a, M);
      else if (o === 'BT') Tm = Tl = [1, 0, 0, 1, 0, 0];
      else if (o === 'Tf') { if (!(a[0] in fs)) fs[a[0]] = await fuente(d, await d.res(fd[a[0]])); F = fs[a[0]]; T = a[1]; }
      else if (o === 'Td') mover(a[0], a[1]); else if (o === 'TD') { TL = -a[1]; mover(a[0], a[1]); }
      else if (o === 'Tm') Tm = Tl = a.slice(0, 6); else if (o === 'T*') mover(0, -TL);
      else if (o === 'TL') TL = a[0]; else if (o === 'Tc') Tc = a[0]; else if (o === 'Tw') Tw = a[0]; else if (o === 'Tz') Tz = a[0] / 100;
      else if (o === 'Tj' && a[0]) pinta(a[0].s);
      else if (o === "'" && a[0]) { mover(0, -TL); pinta(a[0].s); } else if (o === '"' && a[2]) { Tw = a[0]; Tc = a[1]; mover(0, -TL); pinta(a[2].s); }
      else if (o === 'TJ' && a[0]) a[0].forEach(function (e) { if (typeof e === 'number') Tm = mul([1, 0, 0, 1, -e / 1000 * T * Tz, 0], Tm); else pinta(e.s); });
      else if (o === 'ID') { while (l.p < u.length && !(esBlanco(u[l.p]) && u[l.p + 1] === 69 && u[l.p + 2] === 73 && (l.p + 3 >= u.length || esBlanco(u[l.p + 3])))) l.p++; l.p += 3; }
      else if (o === 'Do' && prof < 6) { var x = await d.res(xo[a[0]]); if (x instanceof Flujo && x.dic['/Subtype'] === '/Form') await trozos(d, await d.datos(x), await d.res(x.dic['/Resources']) || recursos, mul(await d.res(x.dic['/Matrix']) || [1, 0, 0, 1, 0, 0], M), sale, prof + 1); }
      a = [];
    }
  }
  // Renglones de la página; una separación ancha entre textos queda como tabulación.
  async function renglones(d, p) {
    var ts = []; await trozos(d, await contenido(d, p.dic['/Contents']), p.recursos, p.vista, ts, 0);
    ts.sort(function (a, b) { return b.y - a.y; });
    var ls = [];
    ts.forEach(function (t) { var l = ls[ls.length - 1]; if (l && Math.abs(l.y - t.y) < 0.4 * Math.min(l.h, t.h)) l.ts.push(t); else ls.push({ y: t.y, h: t.h, ts: [t] }); });
    return ls.map(function (l) {
      l.ts.sort(function (a, b) { return a.x - b.x; }); var s = '', fin = null;
      l.ts.forEach(function (t) { var g = fin === null ? 0 : (t.x - fin) / t.h; s += (g > 1.1 ? '\t' : g > 0.14 ? ' ' : '') + t.t; fin = Math.max(fin === null ? -1e9 : fin, t.X); });
      return s.replace(/[\u00a0\u2000-\u200a]/g, ' ').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/ *\t[ \t]*/g, '\t').replace(/ {4,}/g, '\t').replace(/ +/g, ' ').trim();
    }).filter(Boolean);
  }

  // ---------- quién es el paciente
  function rutValido(r) {
    var m = /^(\d{6,8})-?([\dK])$/.exec(String(r).toUpperCase().replace(/[.\s]/g, '')); if (!m) return '';
    for (var s = 0, i = 0, d = m[1].split('').reverse(); i < d.length; i++) s += d[i] * (2 + i % 6);
    return '0123456789K0'[11 - s % 11] === m[2] ? +m[1] + '-' + m[2] : '';
  }
  var RE_RUT = /(?:^|[^\d.])(\d{1,2}\.\d{3}\.\d{3}|\d{7,8}) ?- ?([\dkK])(?![\dA-Za-z])/g;
  var AJENO = /m[eé]dic|doctor|\bdra?\b\.?|profesional|evaluador|examinador|empresa|empleador|raz[oó]n social|psic[oó]log|operador|responsable|tecn[oó]log|director|representante|cliente|instituci|mandante/i;
  var LETRAS = "A-Za-zÁÉÍÓÚÜÑÀÈÌÒÙÇáéíóúüñàèìòùç'´";
  function buscarRuts(t) { var r = [], m; RE_RUT.lastIndex = 0; while ((m = RE_RUT.exec(t))) { var v = rutValido(m[1] + '-' + m[2]); if (v && parseInt(v, 10) < 50000000) r.push({ rut: v, i: m.index, f: RE_RUT.lastIndex }); } return r; }
  function nombreOk(s) {
    s = String(s || '').replace(/\t[\s\S]*$/, '').replace(/\s+(rut|run|r\.u\.[tn]\.?|c[eé]dula|edad|fecha|sexo|g[eé]nero|empresa|cargo|folio|nacionalidad|tel[eé]fono|apellidos?|nombres?)\b[\s\S]*$/i, '').replace(/^[\s:.,-]+|[\s:.,-]+$/g, '').replace(/\s+/g, ' ');
    return new RegExp('^[' + LETRAS + '][' + LETRAS + ' .,-]{1,69}$').test(s) && !AJENO.test(s) && !/\b(examen|informe|evaluaci[oó]n|resultado|fecha|firma|nombre|paciente|rut)\b/i.test(s) ? s : '';
  }
  function campo(ls, re) {
    for (var i = 0; i < ls.length; i++) {
      var m = re.exec(ls[i]); if (!m) continue;
      if (AJENO.test(ls[i].slice(Math.max(0, ls[i].lastIndexOf('\t', m.index)), m.index + m[0].length + 14).split(':')[0])) continue;
      var v = nombreOk(ls[i].slice(m.index + m[0].length).replace(/^[\s:]+/, '')); if (v) return v;
    }
    return '';
  }
  function analizar(ls) {
    var ruts = {}, fila = '';
    ls.forEach(function (l, i) {
      var desde = 0;
      buscarRuts(l).forEach(function (r) {
        var antes = l.slice(desde, r.i + 1); desde = r.f;
        if (AJENO.test(antes) || (!antes.trim() && i && AJENO.test(ls[i - 1]) && !/paciente|nombre/i.test(ls[i - 1]))) return;
        if (!(r.rut in ruts)) ruts[r.rut] = l;
      });
    });
    var lista = Object.keys(ruts);
    var ini = '(?:^|[\\t ])', dos = '\\s*(?::|\\t)';
    var ap = campo(ls, new RegExp(ini + 'apellidos' + dos, 'i')) || [campo(ls, new RegExp(ini + 'apellido paterno' + dos, 'i')), campo(ls, new RegExp(ini + 'apellido materno' + dos, 'i'))].join(' ').trim();
    var nom = campo(ls, new RegExp(ini + '(?:nombres?(?: completo| y apellidos?| (?:de la?|del) (?:paciente|trabajador|postulante|examinado|evaluado|conductor|contribuyente|persona))?|paciente|examinado|evaluado|postulante|trabajador|conductor|contribuyente)(?:\\(a\\))?' + dos, 'i'));
    if (nom && ap && nom.toUpperCase().indexOf(ap.toUpperCase()) < 0) nom += ' ' + ap;
    if (!/ /.test(nom) && lista.length === 1) {          // tabla con el nombre al lado del RUT
      ruts[lista[0]].split('\t').forEach(function (s) { var v = nombreOk(s); if (!/ /.test(nom) && / /.test(v) && !/:/.test(s)) nom = v; });
    }
    return { ruts: lista, nombre: nom.replace(/\s*,\s*/g, ' ') };
  }
  function deArchivo(n) {
    n = String(n).replace(/\.pdf$/i, '').replace(/_/g, ' ');
    var m = /(?:^|[^\d])(\d{1,2}\.?\d{3}\.?\d{3})-?([\dkK])(?![\dA-Za-z])/.exec(n), r = m ? rutValido(m[1] + '-' + m[2]) : '';
    var nom = r ? n.replace(m[0], ' ').replace(/[\d().-]+/g, ' ').replace(/\b(informe|examen|psicot[eé]cnico|psicosensom[eé]trico|psicosensot[eé]cnico|copia|rut|pdf|ats)\b/gi, ' ') : '';
    return { rut: r, nombre: / /.test(nom.trim()) ? nombreOk(nom) : '' };
  }
  async function identificar(u, archivo) {
    var a = deArchivo(archivo), ls = [], motivo = '';
    try { var d = await abrir(u); for (var i = 0; i < Math.min(3, d.paginas.length); i++) ls = ls.concat(await renglones(d, d.paginas[i])); } catch (e) { motivo = e.message; }
    var t = analizar(ls), r = { rut: '', nombre: t.nombre || a.nombre, motivo: motivo };
    if (t.ruts.length > 1) { if (t.ruts.indexOf(a.rut) >= 0) r.rut = a.rut; else r.motivo = 'trae más de un RUT'; }
    else if (t.ruts.length && a.rut && t.ruts[0] !== a.rut) r.motivo = 'el RUT del archivo no coincide con el del PDF';
    else r.rut = t.ruts[0] || a.rut;
    if (t.ruts.length && !r.rut) r.nombre = '';              // con dudas de quién es, no se sugiere nada
    if (!r.motivo && !(r.rut && r.nombre)) r.motivo = !ls.length ? 'es una imagen, sin texto' : !r.rut ? 'no encontré el RUT' : 'no encontré el nombre';
    return r;
  }

  // ---------- sello
  var MM = 72 / 25.4, lienzo = null;
  function ancho(t, negrita) { lienzo = lienzo || document.createElement('canvas').getContext('2d'); lienzo.font = (negrita ? 'bold ' : '') + '100px Helvetica, Arial, "Liberation Sans", sans-serif'; return lienzo.measureText(t).width / 100; }
  function textoPdf(t) { return escribir(new Txt(t.split('').map(function (c) { return c.charCodeAt(0) < 256 ? c : '?'; }).join(''))); }
  function dibujo(p, dat, parte) {
    var n = function (v) { return String(+v.toFixed(3)); }, v = p.vista, det = v[0] * v[3] - v[1] * v[2];
    var inv = [v[3] / det, -v[1] / det, -v[2] / det, v[0] / det, (v[2] * v[5] - v[3] * v[4]) / det, (v[1] * v[4] - v[0] * v[5]) / det];
    var f = dat.fecha, dd = ('0' + f.getDate()).slice(-2), mm = ('0' + (f.getMonth() + 1)).slice(-2), aa = String(f.getFullYear());
    var m = qrMatriz(dat.rut + ' PSM ' + dd + mm + aa.slice(2) + ' ' + parte), lado = 10 * MM, k = lado / (m.length + 4), x0 = p.ancho - 8 * MM - lado, y0 = 8 * MM;
    var s = 'Q\nq\n' + inv.map(n).join(' ') + ' cm\n1 g\n' + [x0, y0, lado, lado].map(n).join(' ') + ' re f\n0 g\n';
    m.forEach(function (fila, y) { for (var x = 0; x < fila.length; x++) if (fila[x]) { for (var h = x; h < fila.length && fila[h];) h++; s += [x0 + (x + 2) * k, y0 + lado - (y + 3) * k, (h - x) * k, k].map(n).join(' ') + ' re\n'; x = h; } });
    s += 'f\nBT\n';
    var nom = dat.nombre.length > 42 ? dat.nombre.slice(0, 39) + '...' : dat.nombre, T = 5.5;
    [[nom, 1], ['RUT ' + dat.rut], ['PSM · ' + dd + '-' + mm + '-' + aa + ' · ' + parte]].forEach(function (l, i) {
      s += '/FSello' + (l[1] ? 'B' : 'N') + ' ' + T + ' Tf\n1 0 0 1 ' + n(x0 - 1.5 * MM - ancho(l[0], l[1]) * T) + ' ' + n(y0 + lado / 2 + T * (0.95 - 1.3 * i)) + ' Tm\n' + textoPdf(l[0]) + ' Tj\n';
    });
    return s + 'ET\nQ\n';
  }
  async function poner(u, dat) {
    var d = await abrir(u), sig = d.tamano, nuevos = [], N = d.paginas.length;
    function agrega(cuerpo, num, g) { var o = { n: num === undefined ? sig++ : num, g: g || 0, c: cuerpo }; nuevos.push(o); return new Ref(o.n, o.g); }
    function flujo(s) { return agrega('<</Length ' + s.length + '>>\nstream\n' + s + '\nendstream'); }
    var copia = function (o) { return Object.assign(Object.create(null), o); };
    var fN = agrega('<</Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding>>'), fB = agrega('<</Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding>>'), q = flujo('q');
    for (var i = 0; i < N; i++) {
      var p = d.paginas[i], pg = copia(p.dic), rc = copia(p.recursos), ft = copia(await d.res(rc['/Font']) || {}), c = await d.res(pg['/Contents']);
      ft['/FSelloN'] = fN; ft['/FSelloB'] = fB; rc['/Font'] = ft; pg['/Resources'] = rc;
      pg['/Contents'] = [q].concat(Array.isArray(c) ? c : c ? [pg['/Contents']] : [], [flujo(dibujo(p, dat, (i + 1) + '/' + N))]);
      agrega(escribir(pg), p.ref.n, p.ref.g);
    }
    var t = Object.create(null), salida = '\n'; ['/Root', '/Info', '/ID'].forEach(function (k) { if (d.trailer[k]) t[k] = d.trailer[k]; }); t['/Prev'] = d.inicio;
    nuevos.forEach(function (o) { o.p = u.length + salida.length; salida += o.n + ' ' + o.g + ' obj\n' + o.c + '\nendobj\n'; });
    var xr = u.length + salida.length;
    if (!d.tabla) nuevos.push({ n: sig++, g: 0, p: xr });
    nuevos.sort(function (a, b) { return a.n - b.n; }); t['/Size'] = sig;
    var sec = []; nuevos.forEach(function (o) { var s = sec[sec.length - 1]; if (s && s[0].n + s.length === o.n) s.push(o); else sec.push([o]); });
    if (d.tabla) {
      salida += 'xref\n' + sec.map(function (s) { return s[0].n + ' ' + s.length + '\n' + s.map(function (o) { return ('000000000' + o.p).slice(-10) + ' ' + ('0000' + o.g).slice(-5) + ' n \n'; }).join(''); }).join('') + 'trailer\n' + escribir(t);
    } else {
      t['/Type'] = '/XRef'; t['/W'] = [1, 4, 2]; t['/Index'] = [].concat.apply([], sec.map(function (s) { return [s[0].n, s.length]; }));
      var b = nuevos.map(function (o) { return String.fromCharCode(1, o.p >>> 24 & 255, o.p >>> 16 & 255, o.p >>> 8 & 255, o.p & 255, o.g >> 8, o.g & 255); }).join('');
      t['/Length'] = b.length; salida += (sig - 1) + ' 0 obj\n' + escribir(t) + '\nstream\n' + b + '\nendstream\nendobj';
    }
    salida += '\nstartxref\n' + xr + '\n%%EOF\n';
    var f = new Uint8Array(u.length + salida.length); f.set(u); f.set(bytesDe(salida), u.length);
    var v = await abrir(f);                              // comprobación: se vuelve a abrir y el sello está
    if (v.paginas.length !== N || (await renglones(v, v.paginas[N - 1])).join(' ').indexOf('RUT ' + dat.rut) < 0) throw new Error('no se pudo poner el QR');
    return f;
  }
  window.SELLO = { identificar: identificar, poner: poner, rutValido: rutValido, _texto: async function (u) { var d = await abrir(u), r = []; for (var i = 0; i < d.paginas.length; i++) r.push(await renglones(d, d.paginas[i])); return r; } };
})();
