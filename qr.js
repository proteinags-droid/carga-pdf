// Generador de códigos QR propio (sin librerías ni internet). Nivel de corrección L, versiones 1 a 6.
// qrMatriz(texto) → filas de true/false.   qrSvg(texto, ladoCss) → <svg> listo para insertar.
(function (g) {
  'use strict';
  var ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  // Versión → [palabras de datos por bloque, bloques, palabras de corrección por bloque] (nivel L)
  var TABLA_L = [null, [19, 1, 7], [34, 1, 10], [55, 1, 15], [80, 1, 20], [108, 1, 26], [68, 2, 18]];
  var ALINEA = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];

  // Aritmética de Galois GF(256), polinomio 0x11D.
  var EXP = new Array(512), LOG = new Array(256);
  (function () { var x = 1; for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; } for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255]; })();
  function mul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function generador(n) {
    var p = [1];
    for (var i = 0; i < n; i++) { var q = new Array(p.length + 1).fill(0); for (var j = 0; j < p.length; j++) { q[j] ^= p[j]; q[j + 1] ^= mul(p[j], EXP[i]); } p = q; }
    return p; // p[0] = 1
  }
  function correccion(datos, n) {
    var gen = generador(n), r = datos.concat(new Array(n).fill(0));
    for (var i = 0; i < datos.length; i++) { var c = r[i]; if (c) for (var j = 1; j < gen.length; j++) r[i + j] ^= mul(gen[j], c); }
    return r.slice(datos.length);
  }

  function utf8(s) { return Array.from(unescape(encodeURIComponent(s)), function (c) { return c.charCodeAt(0); }); }

  function codificar(texto) {
    var alnum = /^[0-9A-Z $%*+\-./:]*$/.test(texto), bytes = alnum ? null : utf8(texto), n = alnum ? texto.length : bytes.length;
    for (var v = 1; v <= 6; v++) {
      var t = TABLA_L[v], capBits = t[0] * t[1] * 8;
      var bits = [];
      var pon = function (val, largo) { for (var i = largo - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
      pon(alnum ? 2 : 4, 4); pon(n, alnum ? 9 : 8);
      if (alnum) { for (var i = 0; i + 1 < n; i += 2) pon(ALNUM.indexOf(texto[i]) * 45 + ALNUM.indexOf(texto[i + 1]), 11); if (n % 2) pon(ALNUM.indexOf(texto[n - 1]), 6); }
      else bytes.forEach(function (b) { pon(b, 8); });
      if (bits.length > capBits) continue;
      pon(0, Math.min(4, capBits - bits.length));
      while (bits.length % 8) bits.push(0);
      for (var relleno = 0xEC; bits.length < capBits; relleno ^= 0xEC ^ 0x11) pon(relleno, 8);
      var palabras = []; for (var k = 0; k < bits.length; k += 8) { var b = 0; for (var m = 0; m < 8; m++) b = (b << 1) | bits[k + m]; palabras.push(b); }
      // Bloques + corrección, intercalados.
      var bloques = [], ecs = [];
      for (var q = 0; q < t[1]; q++) { var d = palabras.slice(q * t[0], (q + 1) * t[0]); bloques.push(d); ecs.push(correccion(d, t[2])); }
      var final = [];
      for (var x = 0; x < t[0]; x++) bloques.forEach(function (bl) { final.push(bl[x]); });
      for (var y = 0; y < t[2]; y++) ecs.forEach(function (e) { final.push(e[y]); });
      return { version: v, palabras: final };
    }
    throw new Error('Texto demasiado largo para el QR');
  }

  function qrMatriz(texto) {
    var cod = codificar(String(texto)), v = cod.version, N = 17 + 4 * v;
    var mod = [], fun = [];
    for (var i = 0; i < N; i++) { mod.push(new Array(N).fill(false)); fun.push(new Array(N).fill(false)); }
    function fijo(x, y, osc) { mod[y][x] = osc; fun[y][x] = true; }
    for (var t = 0; t < N; t++) { fijo(6, t, t % 2 === 0); fijo(t, 6, t % 2 === 0); }
    [[3, 3], [N - 4, 3], [3, N - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), x = c[0] + dx, y = c[1] + dy;
        if (x >= 0 && x < N && y >= 0 && y < N) fijo(x, y, d !== 2 && d !== 4);
      }
    });
    var al = ALINEA[v];
    al.forEach(function (ay, a) { al.forEach(function (ax, b) {
      if ((a === 0 && b === 0) || (a === 0 && b === al.length - 1) || (a === al.length - 1 && b === 0)) return;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) fijo(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }); });
    function formato(mascara) {
      var dato = (1 << 3) | mascara, r = dato; // nivel L = 01
      for (var i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var bits = ((dato << 10) | r) ^ 0x5412, bit = function (i) { return ((bits >>> i) & 1) === 1; };
      for (i = 0; i <= 5; i++) fijo(8, i, bit(i));
      fijo(8, 7, bit(6)); fijo(8, 8, bit(7)); fijo(7, 8, bit(8));
      for (i = 9; i < 15; i++) fijo(14 - i, 8, bit(i));
      for (i = 0; i < 8; i++) fijo(N - 1 - i, 8, bit(i));
      for (i = 8; i < 15; i++) fijo(8, N - 15 + i, bit(i));
      fijo(8, N - 8, true);
    }
    formato(0); // reserva las zonas de formato
    // Datos en zigzag.
    var bits = []; cod.palabras.forEach(function (w) { for (var i = 7; i >= 0; i--) bits.push(((w >>> i) & 1) === 1); });
    var k = 0;
    for (var der = N - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (var vert = 0; vert < N; vert++) for (var j = 0; j < 2; j++) {
        var x = der - j, sube = ((der + 1) & 2) === 0, y = sube ? N - 1 - vert : vert;
        if (!fun[y][x] && k < bits.length) { mod[y][x] = bits[k]; k++; }
      }
    }
    var MASC = [
      function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x) { return x % 3 === 0; },
      function (x, y) { return (x + y) % 3 === 0; }, function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
      function (x, y) { return x * y % 2 + x * y % 3 === 0; }, function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; },
      function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }];
    function aplica(m) { for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) if (!fun[y][x] && MASC[m](x, y)) mod[y][x] = !mod[y][x]; }
    function castigo() {
      var p = 0, oscuros = 0, y, x;
      for (var eje = 0; eje < 2; eje++) for (var a = 0; a < N; a++) {
        var corrida = 1, linea = '';
        for (var b = 0; b < N; b++) {
          var c = eje ? mod[b][a] : mod[a][b]; linea += c ? '1' : '0';
          if (b > 0 && c === (eje ? mod[b - 1][a] : mod[a][b - 1])) { corrida++; if (corrida === 5) p += 3; else if (corrida > 5) p++; } else corrida = 1;
        }
        var re = /(?=(10111010000|00001011101))/g; while (re.exec(linea)) { p += 40; re.lastIndex++; }
      }
      for (y = 0; y < N - 1; y++) for (x = 0; x < N - 1; x++) { var c0 = mod[y][x]; if (c0 === mod[y][x + 1] && c0 === mod[y + 1][x] && c0 === mod[y + 1][x + 1]) p += 3; }
      for (y = 0; y < N; y++) for (x = 0; x < N; x++) if (mod[y][x]) oscuros++;
      return p + Math.floor(Math.abs(oscuros * 20 - N * N * 10) / (N * N)) * 10;
    }
    var mejor = 0, menor = Infinity;
    for (var m = 0; m < 8; m++) { aplica(m); formato(m); var c = castigo(); if (c < menor) { menor = c; mejor = m; } aplica(m); }
    aplica(mejor); formato(mejor);
    return mod;
  }

  // SVG con 2 módulos de margen blanco. lado = tamaño CSS (ej. '10mm').
  function qrSvg(texto, lado) {
    var m = qrMatriz(texto), N = m.length, z = 2, T = N + 2 * z, d = '';
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) if (m[y][x]) d += 'M' + (x + z) + ' ' + (y + z) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + lado + '" height="' + lado + '" viewBox="0 0 ' + T + ' ' + T + '" shape-rendering="crispEdges"><rect width="' + T + '" height="' + T + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }

  g.qrMatriz = qrMatriz; g.qrSvg = qrSvg;
})(typeof window !== 'undefined' ? window : this);
