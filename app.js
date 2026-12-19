/* Carga PDF: sube PDF (y ZIP u otros archivos) desde un computador y los descarga en otro.
   Un archivo se borra de internet solo después de quedar guardado y verificado (o se conserva, si se desmarca el tick). */
(function () {
  'use strict';
  var MAX = 15 * 1024 * 1024, A_LA_VEZ = 3, CADA = 20000;
  var $ = function (id) { return document.getElementById(id); };
  var llave = '', lista = [], fallidos = [];
  var subiendo = false, bajando = false, carpetaSubir = null, carpetaBajar = null, auto = false;
  var cola = [], total = 0, listos = 0, repetidos = 0, soloPdf = true;
  var vistos = {};                       // archivos de la carpeta vigilada ya tratados
  var fichas = {};                       // por PDF: { pide, rut, nombre } cuando falta identificar a la persona

  // ---- utilidades
  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function leer(archivo, modo) {
    return new Promise(function (ok, mal) {
      var r = new FileReader();
      r.onload = function () { ok(r.result); };
      r.onerror = function () { mal(new Error('no se pudo leer. Si es una carpeta, comprímela en ZIP')); };
      r[modo](archivo);
    });
  }
  function huella(buf) { return crypto.subtle.digest('SHA-256', buf).then(hex); }
  function deBase64(t) {
    var s = atob(t), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function tieneTexto(bytes, texto, desde, hasta) {
    var s = '';
    for (var i = Math.max(0, desde); i < Math.min(hasta, bytes.length); i++) s += String.fromCharCode(bytes[i]);
    return s.indexOf(texto) >= 0;
  }
  function peso(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1).replace('.', ',') + ' MB'; }
  function limpio(nombre) {
    var t = String(nombre).split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f<>:"|?*]/g, '_').replace(/^[. ]+|[. ]+$/g, ''), p = partes(t);
    return (p.base.replace(/[. ]+$/, '').slice(0, 120) || 'documento') + (esPdf(t) ? '.pdf' : p.ext);
  }
  function partes(nombre) {                 // «informe.zip» -> informe + .zip
    var m = /^(.*?)(\.[^.\s]{1,12})?$/.exec(nombre);
    return { base: m[1], ext: m[2] || '' };
  }
  function esPdf(nombre) { return /\.pdf$/i.test(nombre); }
  function espera(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function plural(n) { return n + (soloPdf ? ' PDF' : n === 1 ? ' archivo' : ' archivos'); }

  // ---- servidor (texto plano: evita la consulta previa CORS, que Google no responde)
  function pedir(accion, datos, intentos) {
    var cuerpo = Object.assign({ llave: llave, accion: accion }, datos || {});
    return fetch(window.CARGA_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(cuerpo) })
      .then(function (r) { if (!r.ok) throw new Error('El servidor no respondió.'); return r.json(); })
      .catch(function (e) {
        if (intentos > 0) return espera(1500).then(function () { return pedir(accion, datos, intentos - 1); });
        throw new Error(navigator.onLine === false ? 'Sin internet.' : (e instanceof SyntaxError || e instanceof TypeError ? 'No hay conexión con el servidor.' : e.message));
      })
      .then(function (r) {
        if (r.ok) return r;
        if (r.codigo === 'acceso') sinAcceso('El enlace no es válido', 'Abre la página con el enlace privado completo.');
        var err = new Error(r.error || 'Error del servidor.');
        err.codigo = r.codigo;
        throw err;
      });
  }

  // ---- subir
  function subirUno(archivo) {
    if (archivo.size > MAX) return Promise.reject(new Error('pesa más de 15 MB'));
    if (!archivo.size) return Promise.reject(new Error('está vacío o es una carpeta. Las carpetas se comprimen en ZIP'));
    var nombre = archivo.name;
    return leer(archivo, 'readAsArrayBuffer').then(function (buf) {
      var b = new Uint8Array(buf), pdf = tieneTexto(b, '%PDF-', 0, 1024);
      if (pdf && !partes(nombre).ext) nombre += '.pdf';       // PDF guardado sin extensión
      if (esPdf(nombre) && !pdf) throw new Error('no es un PDF');
      if (esPdf(nombre) && !tieneTexto(b, '%%EOF', b.length - 2048, b.length)) throw new Error('está incompleto o dañado');
      return Promise.all([huella(buf), leer(new Blob([buf]), 'readAsDataURL')]);
    }).then(function (r) {
      return pedir('subir', { id: r[0], nombre: limpio(nombre), tam: archivo.size, datos: r[1].slice(r[1].indexOf(',') + 1) }, 2);
    });
  }
  function encolar(archivos) {
    archivos = Array.prototype.slice.call(archivos);
    if (!archivos.length) return Promise.resolve();
    if (!subiendo) { total = listos = repetidos = 0; soloPdf = true; fallidos = []; $('problemas').textContent = ''; }
    total += archivos.length;
    soloPdf = soloPdf && archivos.every(function (a) { return esPdf(a.name); });
    cola = cola.concat(archivos);
    $('avance').hidden = false;
    $('reintentar').hidden = true;
    pintarAvance();
    if (subiendo) return Promise.resolve();
    subiendo = true;
    function obrero() {
      var a = cola.shift();
      if (!a) return Promise.resolve();
      return subirUno(a).then(function (r) { listos++; if (r.repetido) repetidos++; }, function (e) {
        fallidos.push(a);
        var li = document.createElement('li');
        li.textContent = a.name + ': ' + e.message;
        $('problemas').appendChild(li);
      }).then(function () { pintarAvance(); return obrero(); });
    }
    var obreros = [];
    for (var i = 0; i < A_LA_VEZ; i++) obreros.push(obrero());
    return Promise.all(obreros).then(function () {
      subiendo = false;
      pintarAvance();
      $('reintentar').hidden = !fallidos.length;
      return actualizar();
    });
  }
  function pintarAvance() {
    var hechos = listos + fallidos.length;
    $('barra').max = total || 1;
    $('barra').value = hechos;
    var t = subiendo || hechos < total ? 'Subiendo ' + hechos + ' de ' + total + '…' : (fallidos.length ? 'Subidos ' + listos + ' de ' + total + '.' : 'Listo: ' + plural(listos) + ' en internet.');
    if (repetidos) t += ' ' + repetidos + (repetidos === 1 ? ' ya estaba.' : ' ya estaban.');
    if (fallidos.length) t += ' Con problemas: ' + fallidos.length + '.';
    $('resumen').textContent = t;
  }

  // ---- subir solo desde una carpeta
  function elegirCarpeta(modo, id) {
    if (!window.showDirectoryPicker) return Promise.reject(new Error('Este navegador no permite usar carpetas.'));
    return window.showDirectoryPicker({ mode: modo, id: id });
  }
  function aviso(e, donde) {
    if (e && e.name === 'AbortError') return;     // la persona cerró la ventana
    donde.textContent = (e && e.message) || 'No se pudo usar la carpeta.';
    donde.hidden = false;
  }
  function alternarVigilar() {
    if (carpetaSubir) {
      carpetaSubir = null;
      $('vigilar').textContent = 'Subir solo los PDF de una carpeta';
      $('estadoVigilar').hidden = true;
      return;
    }
    elegirCarpeta('read', 'subir').then(function (c) {
      carpetaSubir = c;
      vistos = {};
      $('vigilar').textContent = 'Detener';
      $('estadoVigilar').textContent = 'Subiendo solo los PDF de hoy que aparezcan en «' + c.name + '». Deja esta pestaña abierta.';
      $('estadoVigilar').hidden = false;
      return revisarCarpeta();
    }).catch(function (e) { aviso(e, $('estadoVigilar')); });
  }
  function memoria(k, nuevo) {              // solo huellas y marcas de archivos, para no repetir
    var l = [];
    try { l = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { /* vacío */ }
    if (nuevo) { l = l.concat(nuevo).slice(-3000); localStorage.setItem(k, JSON.stringify(l)); }
    return l;
  }
  async function revisarCarpeta() {
    if (!carpetaSubir || subiendo) return;
    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    var nuevos = [], marcas = [], ya = memoria('enviados');
    for await (var h of carpetaSubir.values()) {
      if (h.kind !== 'file' || !/\.pdf$/i.test(h.name)) continue;
      var f = await h.getFile(), marca = f.name + '|' + f.size + '|' + f.lastModified;
      if (vistos[marca] || f.lastModified < hoy.getTime()) continue;
      if (Date.now() - f.lastModified < 4000) continue;   // aún puede estar guardándose
      vistos[marca] = 1;
      if (ya.indexOf(marca) >= 0) continue;
      nuevos.push(f);
      marcas.push(marca);
    }
    if (!nuevos.length) return;
    await encolar(nuevos);
    memoria('enviados', marcas.filter(function (m, i) { return fallidos.indexOf(nuevos[i]) < 0; }));
  }

  // ---- lista
  function actualizar() {
    return pedir('lista', {}, 1).then(function (r) {
      lista = r.items;
      pintarLista();
      if (!auto) return;
      var ya = memoria('bajados');           // en automático, lo conservado en internet no se baja dos veces
      return bajar(lista.filter(function (i) { return !fichas[i.id] && ya.indexOf(i.id) < 0; }));
    });
  }
  function boton(texto, nombre, clase, accion) {
    var b = document.createElement('button');
    b.textContent = texto; b.className = clase; b.disabled = bajando;
    b.setAttribute('aria-label', texto + ' ' + nombre);
    b.onclick = accion;
    return b;
  }
  function pintarLista() {
    var filas = $('filas'), ya = memoria('bajados'), libres = porBajar().length;
    if (filas.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // no interrumpir a quien escribe
    filas.textContent = '';
    lista.forEach(function (i) {
      var tr = document.createElement('tr');
      [i.nombre + (ya.indexOf(i.id) >= 0 ? ' (ya descargado aquí)' : ''), new Date(i.fecha).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), peso(i.tam)].forEach(function (t) {
        var td = document.createElement('td'); td.textContent = t; tr.appendChild(td);
      });
      var td = document.createElement('td');
      td.appendChild(boton('Descargar', i.nombre, '', function () { bajarConCarpeta([i]); }));
      td.appendChild(boton('Borrar', i.nombre, 'sec', function () {
        if (!confirm('¿Borrar de internet «' + i.nombre + '»? No se puede deshacer.')) return;
        pedir('borrar', { id: i.id }, 1).catch(function (e) { if (e.codigo !== 'no-existe') $('estadoBajar').textContent = e.message; }).then(actualizar).catch(function () {});
      }));
      tr.appendChild(td); filas.appendChild(tr);
      if (fichas[i.id] && conQr()) filas.appendChild(filaFalta(i));
    });
    $('tabla').hidden = !lista.length;
    $('vacio').hidden = !!lista.length;
    $('bajarTodos').disabled = !libres || bajando;
    $('bajarTodos').textContent = libres ? 'Descargar todos (' + libres + ')' : 'Descargar todos';
  }
  function conQr() { return $('conQr').checked; }
  function porBajar() { return lista.filter(function (i) { return !conQr() || !fichas[i.id]; }); }
  function filaFalta(i) {                   // no se pudo identificar a la persona: se pide, nunca se adivina
    var f = fichas[i.id], tr = document.createElement('tr'), td = document.createElement('td'), p = document.createElement('p'), error = document.createElement('p');
    tr.className = 'falta'; td.colSpan = 4;
    p.textContent = 'No le puse el QR: ' + f.pide + '. Sigue en internet. Escribe los datos:';
    error.className = 'error'; error.setAttribute('role', 'alert');
    function campo(et, valor, clase) { var c = document.createElement('input'); c.placeholder = et; c.setAttribute('aria-label', et + ' para ' + i.nombre); c.value = valor || ''; c.className = clase; c.autocomplete = 'off'; return c; }
    var rut = campo('RUT', f.rut, ''), nom = campo('Nombre completo', f.nombre, 'ancho');
    td.appendChild(p); td.appendChild(rut); td.appendChild(nom);
    td.appendChild(boton('Descargar con QR', i.nombre, 'principal', function () {
      var t = rut.value.trim().toUpperCase(), r = SELLO.rutValido(t) || (/[A-Z]/.test(t.slice(0, -1)) && /^[A-Z0-9]{5,15}$/.test(t) ? t : '');   // RUT o pasaporte
      if (!r) { error.textContent = 'Revisa el RUT: el dígito verificador no coincide.'; rut.focus(); return; }
      if (nom.value.trim().length < 3) { error.textContent = 'Falta el nombre.'; nom.focus(); return; }
      bajarConCarpeta([i], { rut: r, nombre: nom.value.trim().replace(/\s+/g, ' ') });
    }));
    td.appendChild(boton('Descargar sin QR', i.nombre, 'sec', function () { bajarConCarpeta([i], { sinQr: true }); }));
    td.appendChild(error); tr.appendChild(td);
    return tr;
  }

  // ---- descargar
  async function guardarEnCarpeta(nombre, bytes) {
    var p = partes(nombre), final = nombre, n = 2;
    for (;;) {                                   // nunca reemplaza un archivo existente
      try { await carpetaBajar.getFileHandle(final); } catch (e) { if (e.name === 'NotFoundError') break; throw e; }
      final = p.base + ' (' + n++ + ')' + p.ext;
    }
    var h = await carpetaBajar.getFileHandle(final, { create: true }), w = await h.createWritable();
    await w.write(bytes);
    await w.close();
    if (await huella(await leer(await h.getFile(), 'readAsArrayBuffer')) !== await huella(bytes)) throw new Error('no quedó bien guardado');
  }
  async function guardarSuelto(nombre, bytes) {  // navegadores sin acceso a carpetas
    var url = URL.createObjectURL(new Blob([bytes], { type: esPdf(nombre) ? 'application/pdf' : 'application/octet-stream' })), a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    await espera(400);
  }
  var cargaSello = null;                   // el lector y el QR se cargan solo si se usan
  function listoSello() {
    if (!cargaSello) cargaSello = ['qr.js', 'sello.js'].reduce(function (p, a) {
      return p.then(function () { return new Promise(function (ok, mal) { var s = document.createElement('script'); s.src = a; s.onload = ok; s.onerror = function () { cargaSello = null; mal(new Error('no se pudo cargar el lector')); }; document.head.appendChild(s); }); });
    }, Promise.resolve());
    return cargaSello;
  }
  async function bajar(items, manual) {
    if (bajando || !items.length) return;
    bajando = true;
    pintarLista();
    var bien = 0, mal = [], faltan = 0, qr = conQr() && !(manual && manual.sinQr), borrar = $('borrar').checked;
    for (var k = 0; k < items.length; k++) {
      var i = items[k];
      $('estadoBajar').textContent = 'Descargando ' + (k + 1) + ' de ' + items.length + '…';
      try {
        var r = await pedir('bajar', { id: i.id }, 2), bytes = deBase64(r.datos);
        if (await huella(bytes) !== i.id) throw new Error('llegó dañado');
        var nombre = limpio(i.nombre);
        if (qr && esPdf(nombre)) {
          await listoSello();
          var quien = manual || await SELLO.identificar(bytes, i.nombre);
          if (quien.motivo) { fichas[i.id] = { pide: quien.motivo, rut: quien.rut, nombre: quien.nombre }; faltan++; continue; }
          try { bytes = await SELLO.poner(bytes, { rut: quien.rut, nombre: quien.nombre, fecha: new Date(i.fecha) }); }
          catch (e) { fichas[i.id] = { pide: e.message, rut: quien.rut, nombre: quien.nombre }; faltan++; continue; }
          nombre = limpio(quien.rut + ' ' + quien.nombre + '.pdf');
        }
        if (carpetaBajar) await guardarEnCarpeta(nombre, bytes);
        else await guardarSuelto(nombre, bytes);
        bien++;
        delete fichas[i.id];
        if (borrar) await pedir('borrar', { id: i.id }, 2); else memoria('bajados', i.id);
      } catch (e) {
        if (e.codigo !== 'no-existe') mal.push(i.nombre + ' (' + e.message + ')');
      }
    }
    bajando = false;
    $('estadoBajar').textContent = 'Guardados ' + bien + ' de ' + items.length + (carpetaBajar ? ' en «' + carpetaBajar.name + '».' : '.') +
      (bien ? (borrar ? ' Se borraron de internet.' : ' Siguen en internet (se borran solos a los 3 días).') : '') +
      (faltan ? ' ' + faltan + ' sin identificar: revisa la lista.' : '') + (mal.length ? ' Con problemas: ' + mal.join(', ') + '.' : '');
    var previo = auto; auto = false;             // refresca sin volver a descargar de inmediato
    try { await actualizar(); } finally { auto = previo; }
  }
  function bajarConCarpeta(items, manual) {
    if (document.activeElement) document.activeElement.blur();
    if (carpetaBajar || !window.showDirectoryPicker) return bajar(items, manual).catch(function (e) { aviso(e, $('estadoBajar')); });
    return elegirCarpeta('readwrite', 'bajar').then(function (c) { carpetaBajar = c; return bajar(items, manual); })
      .catch(function (e) { aviso(e, $('estadoBajar')); });
  }
  function alternarAuto() {
    if (auto) {
      auto = false;
      $('automatico').textContent = 'Descargar solo, sin apretar nada';
      $('estadoAuto').hidden = true;
      return;
    }
    elegirCarpeta('readwrite', 'bajar').then(function (c) {
      carpetaBajar = c;
      auto = true;
      $('automatico').textContent = 'Detener descarga automática';
      $('estadoAuto').textContent = 'Guardando solo en «' + c.name + '» todo lo que llegue. Deja esta pestaña abierta.';
      $('estadoAuto').hidden = false;
      return actualizar();
    }).catch(function (e) { aviso(e, $('estadoBajar')); });
  }

  // ---- inicio
  function sinAcceso(titulo, detalle) {
    $('panel').hidden = true;
    $('sinAcceso').hidden = false;
    $('motivo').textContent = titulo;
    $('motivoDetalle').textContent = detalle;
    auto = false; carpetaSubir = null; llave = '';
  }
  function ciclo() {
    if (llave) {
      revisarCarpeta().catch(function (e) { aviso(e, $('estadoVigilar')); });
      if (!bajando) actualizar().catch(function () { /* se reintenta en el próximo ciclo */ });
    }
    setTimeout(ciclo, CADA);
  }
  function iniciar() {
    if (!window.CARGA_API) return sinAcceso('Falta conectar el servidor', 'La página todavía no está publicada.');
    var m = /^#([0-9a-f]{64})$/.exec(location.hash);
    if (!m) return sinAcceso('Falta el enlace privado', 'Abre la página con el enlace completo que guardaste en favoritos.');
    llave = m[1];
    $('sinAcceso').hidden = true;
    $('panel').hidden = false;
    actualizar().catch(function (e) { $('estadoBajar').textContent = e.message; });
  }
  if (!window.showDirectoryPicker) { $('vigilar').hidden = true; $('automatico').hidden = true; }
  $('elegir').onclick = function () { $('archivos').click(); };
  $('archivos').onchange = function () { var a = Array.prototype.slice.call(this.files); this.value = ''; encolar(a).catch(function () {}); };
  $('elegirOtros').onclick = function () { $('otros').click(); };
  $('otros').onchange = $('archivos').onchange;
  $('vigilar').onclick = alternarVigilar;
  $('reintentar').onclick = function () { encolar(fallidos.slice()).catch(function () {}); };
  $('bajarTodos').onclick = function () { bajarConCarpeta(porBajar()); };
  if (localStorage.getItem('qr') === '1') $('conQr').checked = true;
  if (localStorage.getItem('conservar') === '1') $('borrar').checked = false;
  $('conQr').onchange = $('sinQr').onchange = function () { localStorage.setItem('qr', conQr() ? '1' : '0'); pintarLista(); };
  $('borrar').onchange = function () { localStorage.setItem('conservar', this.checked ? '0' : '1'); };
  $('automatico').onclick = alternarAuto;
  ['dragover', 'drop'].forEach(function (t) { window.addEventListener(t, function (e) { e.preventDefault(); }); });
  $('zona').addEventListener('dragover', function () { this.classList.add('encima'); });
  $('zona').addEventListener('dragleave', function () { this.classList.remove('encima'); });
  $('zona').addEventListener('drop', function (e) { this.classList.remove('encima'); encolar(e.dataTransfer.files).catch(function () {}); });
  window.addEventListener('hashchange', iniciar);
  window.addEventListener('beforeunload', function (e) { if (subiendo || bajando) { e.preventDefault(); e.returnValue = ''; } });
  iniciar();
  setTimeout(ciclo, CADA);
})();
