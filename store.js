"use strict";
/* store.js — IndexedDB úložisko statickej PWA (všetko len v zariadení).
 * DB `pd-pwa` (object store `kv`), kľúč `state/v1`. Žiadny server.
 * `backup/v1` drží posledný známy dobrý stav — ak sa hlavný zápis pokazí
 * (napr. pretrhaný zápis alebo import zlého JSON), load ho obnoví odtiaľ.
 */
var PDStore = (function () {
  var DB_NAME = "pd-pwa";
  var VER = 1;
  var STORE = "kv";
  var KEY = "state/v1";
  var BKEY = "backup/v1";

  function idb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, VER);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function get(key) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, "readonly");
        var done = false;
        function finish(fn, arg) {
          if (done) return;
          done = true; db.close(); fn(arg);
        }
        var r = tx.objectStore(STORE).get(key);
        r.onsuccess = function () { finish(res, r.result); };
        r.onerror = function () { finish(rej, r.error); };
        tx.onabort = tx.onerror = function () { finish(rej, tx.error || new Error("tx abort")); };
      });
    });
  }
  function set(key, val) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(val, key);
        tx.oncomplete = function () { db.close(); res(); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      });
    });
  }
  function del(key) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = function () { db.close(); res(); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      });
    });
  }
  return {
    getState: function () { return get(KEY); },
    setState: function (s) { return set(KEY, s); },
    getBackup: function () { return get(BKEY); },
    setBackup: function (s) { return set(BKEY, s); },
    // Zmazanie aj backup/v1: inak by po „vymazať všetko“ starý stav ožil
    // z bezpečnej zálohy pri ďalšom zlyhaní hlavného zápisu.
    clear: function () { return del(KEY).then(function () { return del(BKEY); }); }
  };
})();
