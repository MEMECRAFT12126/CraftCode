// CraftCode Voice 1.0 — dictado por voz para cualquier campo de texto.
// Sin dependencias. Usa la Web Speech API del navegador (Chrome, Edge, Safari).
import { processText, joinPiece, matchAction } from './commands-es.js';

const VERSION = '1.0.0';
const getSR = () =>
  typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition;
const isSupported = () => !!getSR();

const MSG = {
  unsupported: 'Tu navegador no soporta dictado por voz. Usa Chrome, Edge o Safari.',
  insecure: 'El dictado necesita HTTPS o localhost.',
  'not-allowed': 'Permiso de micrófono denegado. Actívalo en el candado de la barra de direcciones.',
  'service-not-allowed': 'El navegador bloqueó el servicio de voz. Revisa los permisos del micrófono.',
  'audio-capture': 'No se encontró ningún micrófono.',
  network: 'Sin conexión con el servicio de voz del navegador.',
  'language-not-supported': 'Ese idioma no está soportado por el navegador.',
  'restart-loop': 'El reconocimiento de voz se está reiniciando sin parar. Intenta de nuevo.',
};
const FATAL = ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network'];

// Solo puede haber un dictado escuchando a la vez (hay un solo micrófono).
let activeDictation = null;

/** Devuelve [inicio, fin] de la selección/cursor dentro del campo. */
function selectionOffsets(el, text) {
  let start = text.length, end = text.length;
  if (el.isContentEditable) {
    const sel = typeof window !== 'undefined' && window.getSelection && window.getSelection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      if (el.contains(range.startContainer) && el.contains(range.endContainer)) {
        try {
          const pre = document.createRange();
          pre.selectNodeContents(el);
          pre.setEnd(range.startContainer, range.startOffset);
          start = pre.toString().length;
          pre.setEnd(range.endContainer, range.endOffset);
          end = pre.toString().length;
        } catch (_) {}
      }
    }
  } else {
    try {
      if (el.selectionStart != null) start = el.selectionStart;
      if (el.selectionEnd != null) end = el.selectionEnd;
    } catch (_) {}
  }
  if (end < start) end = start;
  return [start, end];
}

/* ───────────────────────── Motor de dictado ───────────────────────── */

class Dictation {
  constructor(target, opts = {}) {
    this.el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!this.el) throw new Error('CraftCodeVoice: no se encontró el campo de texto');
    this.opts = {
      lang: 'es-CO',
      spokenPunctuation: true,
      voiceCommands: true,
      autoCapitalize: true,
      autoRestart: true,
      onSubmit: null,
      ...opts,
    };
    this.active = false;
    this._stopping = false;
    this._resuming = false;
    this._fatal = false;
    this._waiting = false;
    this._quick = 0;
    this._handlers = {};
    this._resetBuffers();
  }

  static get supported() { return isSupported(); }

  /* eventos: start, stop, interim, final, command, error */
  on(type, fn) {
    (this._handlers[type] ||= new Set()).add(fn);
    return () => this._handlers[type].delete(fn);
  }
  _emit(type, detail = {}) {
    (this._handlers[type] || []).forEach((fn) => { try { fn(detail); } catch (e) { console.error(e); } });
  }
  _emitError(code, message) {
    this._emit('error', { code, message: message || MSG[code] || code });
  }

  get listening() { return this.active && !this._stopping; }
  toggle() { return this.active ? (this._stopping ? this.start() : this.stop()) : this.start(); }

  start() {
    if (this.active) {
      if (this._stopping) {
        // Se había pedido parar: cancelamos la parada y seguimos escuchando.
        this._stopping = false;
        this._resuming = true;
        this._fatal = false;
        clearTimeout(this._stopTimer);
        this._stopTimer = setTimeout(() => {
          if (!this.active || !this._resuming) return;
          this._resuming = false;
          try { this.rec && this.rec.abort(); } catch (_) {}
          this.rec = null;
          if (this.active && !this._stopping) this._begin();
        }, 1000);
      }
      return;
    }
    if (!isSupported()) return this._emitError('unsupported');
    if (typeof window !== 'undefined' && window.isSecureContext === false && location.protocol !== 'file:' && location.protocol !== 'app:' && location.protocol !== 'craftcode:') return this._emitError('insecure');
    if (activeDictation && activeDictation !== this) activeDictation.stop();
    activeDictation = this;
    this.active = true;
    this._stopping = false;
    this._resuming = false;
    this._fatal = false;
    this._quick = 0;
    this._rebase();
    this._begin();
    this._emit('start');
  }

  stop() {
    if (!this.active) return;
    this._stopping = true;
    this._resuming = false;
    if (this._waiting) return this._finish();
    try { this.rec && this.rec.stop(); } catch (_) { /* ya parado */ }
    clearTimeout(this._stopTimer);
    this._stopTimer = setTimeout(() => this.active && this._finish(), 1500);
  }

  destroy() {
    this.active = false;
    this._stopping = true;
    this._resuming = false;
    clearTimeout(this._timer); clearTimeout(this._stopTimer);
    try { this.rec && this.rec.abort(); } catch (_) {}
    this.rec = null;
    this._handlers = {};
    if (activeDictation === this) activeDictation = null;
  }

  /* ── reconocimiento ── */
  _begin() {
    const SR = getSR();
    const rec = new SR();
    rec.lang = this.opts.lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => this._onResult(e);
    rec.onerror = (e) => this._onError(e);
    rec.onend = () => this._onEnd(rec);
    this.rec = rec;
    this._waiting = false;
    this._startedAt = Date.now();
    try { rec.start(); } catch (err) { this._emitError('start-failed', err.message); this._finish(); }
  }

  _onError(e) {
    const code = e && e.error;
    if (!code || code === 'no-speech' || code === 'aborted') return;
    if (FATAL.includes(code)) this._fatal = true;
    this._emitError(code);
  }

  _onEnd(rec) {
    if (rec !== this.rec) return;
    this._commitInterim();
    if (this._resuming) {
      // Se pidió stop y luego start antes de que terminara: reiniciar en seguida.
      this._resuming = false;
      clearTimeout(this._stopTimer);
      this.rec = null;
      this._quick = 0;
      this._waiting = true;
      this._timer = setTimeout(() => { if (this.active && !this._stopping) this._begin(); }, 50);
      return;
    }
    if (this._stopping || this._fatal || !this.active || !this.opts.autoRestart) return this._finish();
    // Chrome corta la escucha tras unos segundos de silencio: reiniciamos solos.
    const quick = Date.now() - this._startedAt < 1000;
    this._quick = quick ? this._quick + 1 : 0;
    if (this._quick > 5) { this._emitError('restart-loop'); return this._finish(); }
    this._waiting = true;
    this._timer = setTimeout(() => { if (this.active && !this._stopping) this._begin(); }, quick ? 400 : 120);
  }

  _finish() {
    if (this.interim) this._commitInterim(); // si el reconocimiento no avisó el final, guardamos lo interino
    clearTimeout(this._timer); clearTimeout(this._stopTimer);
    const was = this.active;
    this.active = false; this._stopping = false; this._waiting = false; this._resuming = false; this.rec = null;
    if (activeDictation === this) activeDictation = null;
    if (was) this._emit('stop');
  }

  _restartRecognition() {
    try { this.rec && this.rec.abort(); } catch (_) {}
  }

  _onResult(e) {
    if (this._externalChange()) {
      const hadInterim = !!this.interim;
      this._rebase();
      if (hadInterim) return this._restartRecognition(); // el texto en curso ya quedó en el campo
    }
    let interim = '';
    let sawInterim = false;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const t = r[0].transcript;
      if (r.isFinal) {
        this._final(t);
      } else {
        sawInterim = true;
        const part = (t || '').trim();
        if (part) {
          interim = interim
            ? interim + joinPiece(interim, part, { ...this.opts, autoCapitalize: false })
            : part;
        }
      }
    }
    if (sawInterim) {
      this.interim = interim ? processText(interim, this.opts) : '';
      this._render();
      if (this.interim) this._emit('interim', { text: this.interim });
    }
  }

  /* ── texto ── */
  _final(raw) {
    const text = raw.trim();
    if (!text) return;
    const hadInterim = !!this.interim;
    this.interim = '';
    if (this.opts.voiceCommands) {
      const action = matchAction(text);
      if (action) return this._runAction(action, hadInterim);
    }
    const prev = this.before + this.segments.join('');
    const piece = joinPiece(prev, processText(text, this.opts), this.opts);
    if (!piece) return;
    this.segments.push(piece);
    this._render();
    this._emit('final', { text: piece.trim(), value: this._get() });
  }

  _runAction(name, hadInterim) {
    this._emit('command', { name });
    if (name === 'undo') {
      if (this.segments.length) { this.segments.pop(); this._render(); }
      else if (hadInterim) this._render(); // quita lo interino mostrado, sin tocar una selección previa
    }
    else if (name === 'clear') { this.before = ''; this.after = ''; this.segments = []; this._render(); }
    else if (name === 'stop') { this.stop(); }
    else if (name === 'submit') { this._submit(); }
  }

  _submit() {
    const value = this._get();
    if (typeof this.opts.onSubmit === 'function') {
      this.opts.onSubmit(value, this);
    } else {
      const ev = new CustomEvent('craftcode-voice:submit', { bubbles: true, cancelable: true, detail: { text: value } });
      const proceed = this.el.dispatchEvent(ev);
      if (proceed && this.el.form && this.el.form.requestSubmit) this.el.form.requestSubmit();
    }
    this._rebase(); // por si la app limpió el campo
  }

  _commitInterim() {
    if (!this.interim) return;
    const prev = this.before + this.segments.join('');
    const piece = joinPiece(prev, this.interim, this.opts);
    this.interim = '';
    if (piece) this.segments.push(piece);
    this._render();
  }

  _resetBuffers() { this.before = ''; this.after = ''; this.segments = []; this.interim = ''; this._last = null; this._caret = null; }

  _rebase() {
    const v = this._get();
    const [pos, end] = selectionOffsets(this.el, v);
    this._resetBuffers();
    this.before = v.slice(0, pos);
    this.after = v.slice(end); // si hay selección, el dictado la reemplaza
    this._last = v;
    this._caret = pos;
  }

  _externalChange() {
    if (this._last === null) return false;
    const v = this._get();
    if (v !== this._last) return true;
    const [pos] = selectionOffsets(this.el, v);
    return pos !== this._caret;
  }

  _render() {
    const prev = this.before + this.segments.join('');
    const ip = this.interim ? joinPiece(prev, this.interim, this.opts) : '';
    const text = prev + ip;
    this._write(text + this.after, text.length);
  }

  _get() { return this.el.isContentEditable ? this.el.textContent : this.el.value || ''; }

  _write(full, caret) {
    const el = this.el;
    if (el.isContentEditable) {
      el.textContent = full;
      const sel = window.getSelection && window.getSelection();
      if (sel && el.firstChild) { sel.collapse(el.firstChild, Math.min(caret, el.firstChild.length)); }
    } else {
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
      if (desc && desc.set) desc.set.call(el, full); else el.value = full; // compatible con React/Vue
      try { el.setSelectionRange(caret, caret); } catch (_) {}
      if (caret >= full.length - this.after.length) el.scrollTop = el.scrollHeight;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    this._last = this._get();
    this._caret = caret;
  }
}

/* ───────────────────────── Botón / interfaz ───────────────────────── */

const CSS = `
.ccv-btn{position:fixed;z-index:2147483000;width:36px;height:36px;border-radius:50%;border:1px solid var(--ccv-border,#3a3a4a);
 background:var(--ccv-bg,#1c1c26);color:var(--ccv-fg,#d7d7e6);display:flex;align-items:center;justify-content:center;cursor:pointer;
 padding:0;box-shadow:0 2px 8px rgba(0,0,0,.25);transition:background .15s,transform .1s}
.ccv-btn:hover{background:var(--ccv-hover,#2a2a38)}.ccv-btn:active{transform:scale(.94)}
.ccv-btn svg{width:18px;height:18px;fill:currentColor}
.ccv-btn.ccv-on{background:#e5484d;border-color:#e5484d;color:#fff;animation:ccv-pulse 1.4s infinite}
.ccv-btn.ccv-off{opacity:.5}.ccv-btn[hidden]{display:none}
@keyframes ccv-pulse{0%{box-shadow:0 0 0 0 rgba(229,72,77,.55)}70%{box-shadow:0 0 0 12px rgba(229,72,77,0)}100%{box-shadow:0 0 0 0 rgba(229,72,77,0)}}
.ccv-toast{position:fixed;z-index:2147483000;max-width:260px;transform:translate(-100%,-100%);padding:6px 10px;border-radius:8px;
 font:12px/1.35 system-ui,sans-serif;background:var(--ccv-bg,#1c1c26);color:var(--ccv-fg,#d7d7e6);border:1px solid var(--ccv-border,#3a3a4a);
 box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none;opacity:0;transition:opacity .15s}
.ccv-toast.ccv-show{opacity:1}.ccv-toast.ccv-err{border-color:#e5484d;color:#ffb4b6}
@media (prefers-color-scheme:light){.ccv-btn,.ccv-toast{--ccv-bg:#fff;--ccv-fg:#24242f;--ccv-border:#cfcfdc;--ccv-hover:#f0f0f6}}
`;
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>';

function injectCSS() {
  if (document.getElementById('ccv-style')) return;
  const s = document.createElement('style');
  s.id = 'ccv-style';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function parseHotkey(str) {
  if (!str) return null;
  const parts = str.toLowerCase().split('+').map((p) => p.trim());
  const key = parts.pop();
  return {
    ctrl: parts.includes('ctrl'), alt: parts.includes('alt'),
    shift: parts.includes('shift'), meta: parts.includes('meta') || parts.includes('cmd'),
    code: key === 'space' ? 'Space' : /^[a-z]$/.test(key) ? 'Key' + key.toUpperCase() : key,
  };
}

function attach(target, opts = {}) {
  injectCSS();
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) throw new Error('CraftCodeVoice: no se encontró el campo de texto');
  if (el.__ccv) return el.__ccv;

  const dict = new Dictation(el, opts);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ccv-btn';
  btn.title = `Dictar por voz (${opts.hotkey === undefined ? 'Alt+M' : opts.hotkey || 'sin atajo'})`;
  btn.setAttribute('aria-label', 'Dictar por voz');
  btn.innerHTML = MIC;
  if (!isSupported()) btn.classList.add('ccv-off');
  const toast = document.createElement('div');
  toast.className = 'ccv-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  document.body.append(btn, toast);

  let toastTimer;
  const say = (msg, { err = false, ms = 0 } = {}) => {
    clearTimeout(toastTimer);
    toast.textContent = msg;
    toast.classList.toggle('ccv-err', err);
    toast.classList.add('ccv-show');
    if (ms) toastTimer = setTimeout(() => toast.classList.remove('ccv-show'), ms);
  };
  const hide = () => { clearTimeout(toastTimer); toast.classList.remove('ccv-show'); };

  const place = () => {
    if (!el.isConnected) return destroy();
    const r = el.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
    btn.hidden = !visible;
    if (!visible) return toast.classList.remove('ccv-show');
    const size = btn.offsetWidth || 36;
    const left = Math.max(4, Math.min(r.right - size - 8, innerWidth - size - 4));
    const top = Math.max(4, Math.min(r.bottom - size - 8, innerHeight - size - 4));
    btn.style.left = left + 'px'; btn.style.top = top + 'px';
    toast.style.left = left + size + 'px'; toast.style.top = top - 8 + 'px';
  };

  const offs = [
    dict.on('start', () => { btn.classList.add('ccv-on'); btn.setAttribute('aria-pressed', 'true');
      say('Escuchando… di «borra eso» o «enviar»'); }),
    dict.on('stop', () => {
      btn.classList.remove('ccv-on'); btn.setAttribute('aria-pressed', 'false');
      // deja visible el aviso de error su tiempo (p. ej. permiso de micrófono denegado)
      if (!toast.classList.contains('ccv-err')) hide();
    }),
    dict.on('error', (e) => say(e.message, { err: true, ms: 5000 })),
  ];

  btn.addEventListener('mousedown', (e) => e.preventDefault()); // no le quita el foco al campo
  btn.addEventListener('click', () => { dict.toggle(); if (!dict.active) return; el.focus && el.focus(); });

  const hk = parseHotkey(opts.hotkey === undefined ? 'Alt+M' : opts.hotkey);
  const onKey = (e) => {
    if (!hk || e.code !== hk.code) return;
    if (e.ctrlKey !== hk.ctrl || e.altKey !== hk.alt || e.shiftKey !== hk.shift || e.metaKey !== hk.meta) return;
    if (document.activeElement !== el) return; // solo el campo enfocado
    e.preventDefault();
    dict.toggle();
  };
  document.addEventListener('keydown', onKey);

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
  ro && ro.observe(el);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  const tick = setInterval(place, 1000); // por si el layout cambia sin avisar
  place();

  function destroy() {
    offs.forEach((o) => o());
    dict.destroy();
    ro && ro.disconnect();
    clearInterval(tick); clearTimeout(toastTimer);
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    document.removeEventListener('keydown', onKey);
    btn.remove(); toast.remove();
    delete el.__ccv;
  }

  return (el.__ccv = { dictation: dict, button: btn, destroy });
}

const DEFAULT_SELECTOR = 'textarea[data-voice], input[data-voice], [contenteditable][data-voice], [data-craftcode-voice]';

function autoAttach(opts = {}) {
  const selector = opts.selector || DEFAULT_SELECTOR;
  const run = () => document.querySelectorAll(selector).forEach((n) => { try { attach(n, opts); } catch (e) { console.error(e); } });
  run();
  let observer = null;
  if (opts.observe !== false && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(run);
    observer.observe(document.body, { childList: true, subtree: true });
  }
  return { disconnect() { if (observer) { observer.disconnect(); observer = null; } } };
}

const api = { version: VERSION, Dictation, attach, autoAttach, isSupported };
export { Dictation, attach, autoAttach, isSupported };
export default api;

if (typeof document !== 'undefined' && document.currentScript && document.currentScript.dataset.autoattach !== undefined) {
  const go = () => autoAttach();
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go) : go();
}
