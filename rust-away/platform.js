// Мост между игрой (Godot) и SDK площадки. Подключается в <head> веб-сборки.
// Сначала в HTML должен стоять скрипт SDK площадки (CrazyGames или Яндекс).
window.PG = (function () {
  var cg = window.CrazyGames && window.CrazyGames.SDK;
  var pg = { kind: cg ? "crazygames" : (window.YaGames ? "yandex" : "web"), ready: null };

  // SDK добавляет элементы в <body>, поэтому ждём, пока страница загрузится.
  var domReady = new Promise(function (res) {
    if (document.body) res();
    else document.addEventListener("DOMContentLoaded", function () { res(); });
  });
  if (cg) {
    pg.ready = domReady.then(function () { return cg.init(); }).then(function () {
      try { cg.game.loadingStart(); } catch (e) {}
    }).catch(function (e) { console.warn("CrazyGames SDK init", e); });
  } else {
    pg.ready = Promise.resolve();
  }

  // type: "midgame" | "rewarded"; cb("ok" | "error")
  pg.ad = function (type, cb) {
    var done = false;
    function finish(r) { if (!done) { done = true; console.log("[PG] ad result", type, r); cb(r); } }
    console.log("[PG] ad request", type);
    pg.ready.then(function () {
      var sdk = window.CrazyGames && window.CrazyGames.SDK;
      if (pg.kind !== "crazygames" || !sdk) { finish("error:no-sdk"); return; }
      try {
        sdk.ad.requestAd(type, {
          adStarted: function () { console.log("[PG] ad started"); },
          adFinished: function () { finish("ok"); },
          adError: function (e) {
            var code = (e && (e.code || e.message)) || String(e);
            finish("error:" + code);
          }
        });
      } catch (e) { finish("error:exc " + (e && e.message)); }
    }, function (e) { finish("error:init " + (e && e.message)); });
  };

  // Сохранения: модуль данных CrazyGames (облако для вошедших игроков), иначе localStorage.
  // cb(text | null) вызывается, когда SDK готов.
  pg.load = function (key, cb) {
    pg.ready.then(function () {
      var v = null;
      try { v = (pg.kind === "crazygames") ? cg.data.getItem(key) : localStorage.getItem(key); } catch (e) {}
      cb(v);
    });
  };
  pg.save = function (key, text) {
    pg.ready.then(function () {
      try {
        if (pg.kind === "crazygames") cg.data.setItem(key, text);
        else localStorage.setItem(key, text);
      } catch (e) { console.warn("save", e); }
    });
  };

  // Язык игрока из SDK (например "ru-RU"). cb(locale | "")
  pg.getLocale = function (cb) {
    pg.ready.then(function () {
      var loc = "";
      try {
        if (pg.kind === "crazygames") loc = (cg.user.systemInfo && cg.user.systemInfo.locale) || "";
      } catch (e) {}
      if (!loc) loc = navigator.language || "";
      cb(String(loc));
    });
  };

  // Кнопка «без звука» на сайте CrazyGames. cb(muted: bool)
  pg.onMute = function (cb) {
    pg.ready.then(function () {
      if (pg.kind !== "crazygames") return;
      try {
        cb(!!cg.game.settings.muteAudio);
        cg.game.addSettingsChangeListener(function (s) { cb(!!s.muteAudio); });
      } catch (e) {}
    });
  };

  // gameplayStart / gameplayStop / happytime / loadingStop
  pg.event = function (name) {
    pg.ready.then(function () {
      try { if (cg) cg.game[name](); } catch (e) {}
    });
  };
  pg.loadingStop = function () { pg.event("loadingStop"); };

  // Звук выключается, когда вкладку свернули.
  pg.onVisibility = function (cb) {
    document.addEventListener("visibilitychange", function () { cb(document.hidden); });
  };

  // Запрет прокрутки страницы стрелками/пробелом внутри iframe площадки.
  window.addEventListener("keydown", function (e) {
    if ([32, 37, 38, 39, 40].indexOf(e.keyCode) >= 0) e.preventDefault();
  });
  return pg;
})();
