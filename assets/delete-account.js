(function () {
  'use strict';
  // Production API. Never changed on ayoreni.com.
  var API_BASE = 'https://api.ayoreni.com/api/v1';
  // Dev API, used only on localhost or a *.github.io preview, with ?api=dev or #api=dev.
  var DEV_API_BASE = 'https://xql2eh3n05.execute-api.ap-south-1.amazonaws.com/api/v1';
  // Test hook for the local check: ?api=http://localhost:PORT/api/v1 (localhost only).

  function apiBase() {
    var h = location.hostname;
    var preview = h === 'localhost' || h === '127.0.0.1' || /\.github\.io$/.test(h);
    if (!preview) return API_BASE;
    var m = /[?&#]api=([^&#]+)/.exec(location.search + location.hash);
    if (!m) return API_BASE;
    var v = decodeURIComponent(m[1]);
    if (v === 'dev') return DEV_API_BASE;
    if (/^http:\/\/(localhost|127\.0\.0\.1):\d+\/api\/v1$/.test(v) && (h === 'localhost' || h === '127.0.0.1')) return v;
    return API_BASE;
  }
  var BASE = apiBase();

  var $ = function (id) { return document.getElementById(id); };
  var installId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  var state = { requestId: null, token: null, phone: null, resendTimer: null };

  var MSG = {
    INVALID_PHONE: 'Check the number. It should be 10 digits and start with 6, 7, 8 or 9.',
    COUNTRY_NOT_SUPPORTED: 'Ayoreni is only open to Indian mobile numbers for now.',
    WHATSAPP_UNAVAILABLE: 'We could not send a WhatsApp code to this number.',
    SMS_UNAVAILABLE: 'SMS is not available right now.',
    RATE_LIMITED: 'Too many tries. Please wait a while and try again.',
    OTP_UNAVAILABLE: 'We cannot send codes right now. Please try again later.',
    LOCKED: 'Too many wrong codes. Ask for a new code.',
    CODE_EXPIRED: 'This code has expired. Ask for a new code.',
    TOKEN_EXPIRED: 'This page timed out. Please start again.'
  };

  function showError(text) { var e = $('del-error'); e.textContent = text; e.hidden = false; }
  function clearError() { var e = $('del-error'); e.textContent = ''; e.hidden = true; }
  function status(t) { $('del-status').textContent = t || ''; }
  function show(step, focusId) {
    ['step-phone', 'step-code', 'step-confirm', 'step-done'].forEach(function (s) { $(s).hidden = s !== step; });
    clearError();
    var f = $(focusId); if (f) f.focus();
  }
  function busy(btn, on) { btn.disabled = on; }

  function call(path, body, token) {
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(BASE + '/public/account-deletion/' + path, {
      method: 'POST', headers: headers, body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok) return j.data || {};
        var err = (j && j.error) || {};
        var e = new Error(err.code || 'ERROR'); e.code = err.code; e.status = r.status; e.details = err.details; throw e;
      });
    }, function () { var e = new Error('NETWORK'); e.code = 'NETWORK'; throw e; });
  }
  function errText(e) {
    if (e.code === 'WRONG_CODE') {
      var n = e.details && e.details.attemptsLeft;
      return 'That code is not right.' + (typeof n === 'number' ? ' Tries left: ' + n + '.' : '');
    }
    if (e.code === 'NETWORK') return 'We could not reach the server. Check your internet and try again.';
    return MSG[e.code] || 'Something went wrong. Please try again.';
  }

  function digits(v) { return v.replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, ''); }

  function startResend(seconds) {
    var b = $('resend'); clearInterval(state.resendTimer);
    var left = seconds || 30;
    function tick() {
      if (left <= 0) { b.disabled = false; b.textContent = 'Send a new code'; clearInterval(state.resendTimer); return; }
      b.disabled = true; b.textContent = 'Send a new code (' + left + ' s)'; left--;
    }
    tick(); state.resendTimer = setInterval(tick, 1000);
  }

  function sendCode(channel, btn, first) {
    clearError(); busy(btn, true); status('Sending the code…');
    var body = { phone: state.phone, installId: installId };
    if (channel) body.channel = channel;
    return call('code', body).then(function (d) {
      state.requestId = d.requestId;
      $('code-sent').textContent = 'We sent a ' + (d.codeLength || 6) + '-digit code on ' + (d.channel === 'SMS' ? 'SMS' : 'WhatsApp') + ' to +91 ' + state.phone + '. It works for 10 minutes.';
      $('sms').hidden = !d.smsAvailable || d.channel === 'SMS';
      $('code').value = '';
      startResend(d.resendAfterSeconds);
      status('');
      show('step-code', 'code');
    }).catch(function (e) {
      status('');
      if (e.code === 'WHATSAPP_UNAVAILABLE') $('sms').hidden = false;
      showError(errText(e));
      if (first) $('phone').focus();
    }).then(function () { busy(btn, false); });
  }

  $('form-phone').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var p = digits($('phone').value);
    if (!/^[6-9]\d{9}$/.test(p)) { showError(MSG.INVALID_PHONE); $('phone').focus(); return; }
    state.phone = p;
    sendCode('WHATSAPP', $('send'), true);
  });
  $('resend').addEventListener('click', function () { sendCode('WHATSAPP', $('resend')); });
  $('sms').addEventListener('click', function () { sendCode('SMS', $('sms')); });
  $('change-number').addEventListener('click', function () {
    clearInterval(state.resendTimer); state.requestId = null; show('step-phone', 'phone');
  });

  $('form-code').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var c = $('code').value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(c)) { showError('Enter the 6-digit code.'); $('code').focus(); return; }
    clearError(); busy($('verify'), true); status('Checking…');
    call('verify', { requestId: state.requestId, code: c }).then(function (d) {
      state.token = d.deletionToken; status('');
      show('step-confirm', 'h-confirm');
    }).catch(function (e) { status(''); showError(errText(e)); $('code').focus(); })
      .then(function () { busy($('verify'), false); });
  });

  $('form-confirm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (!$('agree').checked) { showError('Tick the box to confirm.'); $('agree').focus(); return; }
    clearError(); busy($('confirm'), true); status('Sending your request…');
    call('request', null, state.token).then(function () {
      state.token = null; status('');
      show('step-done', 'h-done');
    }).catch(function (e) {
      status('');
      if (e.code === 'TOKEN_EXPIRED') { state.token = null; show('step-phone', 'phone'); }
      showError(errText(e));
    }).then(function () { busy($('confirm'), false); });
  });
})();
