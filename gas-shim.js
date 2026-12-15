/**
 * gas-shim.js — ทำให้โค้ดหน้าเว็บเดิมที่เรียก google.script.run ทำงานต่อได้บน PWA
 * โดยไม่ต้องแก้ตรรกะในหน้าเว็บ: ใส่ไฟล์นี้ก่อน <script> หลักของ Index.html
 *
 * ก่อนโหลดไฟล์นี้ ให้กำหนดค่า:
 *   <script>window.APP_CONFIG = { API_URL: "https://script.google.com/macros/s/xxxx/exec", API_TOKEN: "..." };</script>
 *
 * รองรับ: google.script.run.withSuccessHandler(fn).withFailureHandler(fn).withUserObject(o).ชื่อฟังก์ชัน(...args)
 */
(function () {
  "use strict";

  var CFG = window.APP_CONFIG || {};
  var TIMEOUT_MS = 60000;

  // ฟังก์ชันที่ข้อมูลเปลี่ยนไม่บ่อย เก็บไว้ในเครื่องช่วงสั้นๆ เพื่อให้เปิดแอปเร็ว
  var CACHE_TTL_MS = { getVanData: 10 * 60 * 1000 };

  function cacheGet(fn) {
    try {
      var raw = localStorage.getItem("gas_cache_" + fn);
      if (!raw) return undefined;
      var o = JSON.parse(raw);
      if (Date.now() - o.t > CACHE_TTL_MS[fn]) return undefined;
      return o.v;
    } catch (e) { return undefined; }
  }

  function cachePut(fn, v) {
    try { localStorage.setItem("gas_cache_" + fn, JSON.stringify({ t: Date.now(), v: v })); } catch (e) {}
  }

  // รหัสผ่าน: ถ้าไม่ได้ใส่ API_TOKEN ใน config.js จะถามครั้งแรกบนเครื่อง แล้วจำไว้ในเครื่องนั้น
  // (รหัสจึงไม่อยู่ในไฟล์ที่เปิดสาธารณะ)
  function getToken() {
    var t = CFG.API_TOKEN;
    if (t && String(t).indexOf("วาง") !== 0) return t;
    try { t = localStorage.getItem("gas_api_token"); } catch (e) { t = null; }
    if (!t) {
      t = window.prompt("ใส่รหัสผ่านการใช้งานแอป (ครั้งเดียวต่อเครื่อง)");
      if (t) { try { localStorage.setItem("gas_api_token", t.trim()); } catch (e) {} }
    }
    return t ? t.trim() : "";
  }

  function call(fn, args) {
    if (CACHE_TTL_MS[fn] && args.length === 0) {
      var hit = cacheGet(fn);
      if (hit !== undefined) return Promise.resolve(hit);
    }

    if (!CFG.API_URL) return Promise.reject(new Error("ยังไม่ได้ตั้งค่า API_URL"));

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);

    // ใช้ text/plain เพื่อเป็น "simple request" ไม่ติด CORS preflight ของ Apps Script
    return fetch(CFG.API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ fn: fn, args: args, token: getToken() }),
      redirect: "follow",
      signal: ctrl.signal
    })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (json) {
        if (json && json.error === "unauthorized") {
          // รหัสผิด: ลบที่จำไว้ เพื่อให้ถามใหม่ครั้งถัดไป
          try { localStorage.removeItem("gas_api_token"); } catch (e) {}
          throw new Error("รหัสผ่านไม่ถูกต้อง (รีเฟรชหน้าแล้วใส่ใหม่)");
        }
        if (!json || !json.ok) throw new Error((json && json.error) || "เกิดข้อผิดพลาดจากเซิร์ฟเวอร์");
        if (CACHE_TTL_MS[fn] && args.length === 0) cachePut(fn, json.result);
        return json.result;
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") throw new Error("หมดเวลารอการตอบกลับ");
        throw err;
      })
      .then(
        function (v) { clearTimeout(timer); return v; },
        function (e) { clearTimeout(timer); throw e; }
      );
  }

  function makeRunner(onOk, onErr, userObj) {
    return new Proxy({}, {
      get: function (_, name) {
        if (typeof name !== "string") return undefined;
        if (name === "withSuccessHandler") return function (h) { return makeRunner(h, onErr, userObj); };
        if (name === "withFailureHandler") return function (h) { return makeRunner(onOk, h, userObj); };
        if (name === "withUserObject") return function (o) { return makeRunner(onOk, onErr, o); };
        return function () {
          var args = Array.prototype.slice.call(arguments);
          call(name, args).then(
            function (r) { if (onOk) onOk(r, userObj); },
            function (e) { if (onErr) onErr(e, userObj); else console.error(name, e); }
          );
        };
      }
    });
  }

  window.google = window.google || {};
  window.google.script = {
    run: makeRunner(null, null, undefined),
    host: { close: function () {}, setHeight: function () {}, setWidth: function () {} }
  };
})();
