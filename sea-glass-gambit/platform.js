// Мост между игрой (Godot) и SDK площадки. Подключается в <head> веб-сборки.
// Сначала в HTML должен стоять скрипт SDK площадки (CrazyGames или Яндекс).
window.PG = (function () {
  var cg = window.CrazyGames && window.CrazyGames.SDK;
  // GameMonetize / GameDistribution: в index.html стоит window.SDK_OPTIONS (gameId) или GD_OPTIONS.
  var gm = (window.SDK_OPTIONS && window.SDK_OPTIONS.gameId) ? window.SDK_OPTIONS : null;
  var gd = (window.GD_OPTIONS && window.GD_OPTIONS.gameId) ? window.GD_OPTIONS : null;
  var pg = { kind: cg ? "crazygames" : (window.YaGames ? "yandex" : (gm ? "gamemonetize" : (gd ? "gamedistribution" : "web"))), ready: null };
  // Текущая реклама GameMonetize/GD: ждём конца (SDK_GAME_START / CONTENT_RESUME_REQUESTED).
  var extAd = null, extAdStarted = false;
  function extAdEvent(name) {
    if (name === "SDK_GAME_PAUSE" || name === "CONTENT_PAUSE_REQUESTED") extAdStarted = true;
    if (name === "SDK_GAME_START" || name === "CONTENT_RESUME_REQUESTED" || name === "AD_ERROR") {
      if (extAd) { var f = extAd; extAd = null; f(extAdStarted && name !== "AD_ERROR" ? "ok" : "error:noad"); }
    }
  }
  if (gm) gm.onEvent = function (a) { extAdEvent(a && a.name); };
  if (gd) gd.onEvent = function (a) { extAdEvent(a && a.name); };

  // SDK добавляет элементы в <body>, поэтому ждём, пока страница загрузится.
  var domReady = new Promise(function (res) {
    if (document.body) res();
    else document.addEventListener("DOMContentLoaded", function () { res(); });
  });
  if (cg) {
    pg.ready = domReady.then(function () { return cg.init(); }).then(function () {
      try { cg.game.loadingStart(); } catch (e) {}
    }).catch(function (e) { console.warn("CrazyGames SDK init", e); });
  } else if (window.YaGames) {
    pg.ready = window.YaGames.init().then(function (ysdk) {
      pg.ya = ysdk;
      // Игрок для облачных сохранений (без запроса доступа к профилю).
      return ysdk.getPlayer({ scopes: false }).then(function (p) { pg.yaPlayer = p; },
        function (e) { console.warn("Yandex player", e); });
    }).catch(function (e) { console.warn("Yandex SDK init", e); });
  } else {
    pg.ready = Promise.resolve();
  }

  // type: "midgame" | "rewarded"; cb("ok" | "error")
  pg.ad = function (type, cb) {
    var done = false;
    function finish(r) { if (!done) { done = true; console.log("[PG] ad result", type, r); cb(r); } }
    console.log("[PG] ad request", type);
    pg.ready.then(function () {
      if (pg.kind === "yandex") { yaAd(type, finish); return; }
      if (pg.kind === "gamemonetize" || pg.kind === "gamedistribution") { extShowAd(type, finish); return; }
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

  function extShowAd(type, finish) {
    extAd = finish; extAdStarted = false;
    try {
      if (pg.kind === "gamemonetize") {
        if (typeof sdk === "undefined" || !sdk.showBanner) { extAd = null; finish("error:no-sdk"); return; }
        sdk.showBanner();
      } else {
        var g = window.gdsdk;
        if (!g || !g.showAd) { extAd = null; finish("error:no-sdk"); return; }
        var p = g.showAd(type === "rewarded" ? "rewarded" : undefined);
        if (p && p.then) p.then(function () { extAdStarted = true; extAdEvent("SDK_GAME_START"); },
                                function () { extAdEvent("AD_ERROR"); });
      }
    } catch (e) { extAd = null; finish("error:exc " + (e && e.message)); return; }
    // Если реклама так и не началась (нет показа) — не держим игру на паузе.
    setTimeout(function () { if (extAd === finish && !extAdStarted) { extAd = null; finish("error:noad"); } }, 6000);
  }

  function yaAd(type, finish) {
    if (!pg.ya) { finish("error:no-sdk"); return; }
    try {
      if (type === "rewarded") {
        var rewarded = false;
        pg.ya.adv.showRewardedVideo({ callbacks: {
          onRewarded: function () { rewarded = true; },
          onClose: function () { finish(rewarded ? "ok" : "error:closed"); },
          onError: function (e) { finish("error:" + (e && e.message)); }
        } });
      } else {
        pg.ya.adv.showFullscreenAdv({ callbacks: {
          onClose: function () { finish("ok"); },
          onError: function (e) { finish("error:" + (e && e.message)); }
        } });
      }
    } catch (e) { finish("error:exc " + (e && e.message)); }
  }

  // Сохранения: модуль данных CrazyGames (облако для вошедших игроков), иначе localStorage.
  // cb(text | null) вызывается, когда SDK готов.
  pg.load = function (key, cb) {
    pg.ready.then(function () {
      var v = null;
      if (pg.kind === "yandex" && pg.yaPlayer) {
        pg.yaPlayer.getData([key]).then(function (d) {
          var t = d && d[key];
          if (!t) { try { t = localStorage.getItem(key); } catch (e) {} }
          cb(t || null);
        }, function () { cb(null); });
        return;
      }
      try { v = (pg.kind === "crazygames") ? cg.data.getItem(key) : localStorage.getItem(key); } catch (e) {}
      cb(v);
    });
  };
  pg.save = function (key, text) {
    pg.ready.then(function () {
      try {
        if (pg.kind === "crazygames") cg.data.setItem(key, text);
        else {
          localStorage.setItem(key, text);
          if (pg.yaPlayer) { var d = {}; d[key] = text; pg.yaPlayer.setData(d).catch(function () {}); }
        }
      } catch (e) { console.warn("save", e); }
    });
  };

  // Язык игрока из SDK (например "ru-RU"). cb(locale | "")
  pg.getLocale = function (cb) {
    pg.ready.then(function () {
      var loc = "";
      try {
        if (pg.kind === "crazygames") loc = (cg.user.systemInfo && cg.user.systemInfo.locale) || "";
        if (pg.kind === "yandex" && pg.ya) loc = pg.ya.environment.i18n.lang || "";
      } catch (e) {}
      if (!loc) loc = navigator.language || "";
      cb(String(loc));
    });
  };

  // Кнопка «без звука» на сайте CrazyGames. cb(muted: bool)
  pg.onMute = function (cb) {
    pg.ready.then(function () {
      if (pg.kind === "yandex" && pg.ya) {
        // Площадка ставит игру на паузу (реклама, меню сайта) — выключаем звук.
        try {
          pg.ya.on("game_api_pause", function () { cb(true); });
          pg.ya.on("game_api_resume", function () { cb(false); });
        } catch (e) {}
        return;
      }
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
      try {
        if (cg) cg.game[name]();
        else if (pg.ya) {
          var f = pg.ya.features || {};
          if (name === "loadingStop" && f.LoadingAPI) f.LoadingAPI.ready();
          if (name === "gameplayStart" && f.GameplayAPI) f.GameplayAPI.start();
          if (name === "gameplayStop" && f.GameplayAPI) f.GameplayAPI.stop();
        }
      } catch (e) {}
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
  // Покупки за деньги (Яндекс Игры). cb("ok" | "error:...")
  pg.purchase = function (sku, cb) {
    pg.ready.then(function () {
      if (pg.kind !== "yandex" || !pg.ya) { cb("unavailable"); return; }
      pg.ya.getPayments({ signed: false }).then(function (p) {
        return p.purchase({ id: sku });
      }).then(function () { cb("ok"); }, function (e) { cb("error:" + (e && e.message)); });
    });
  };
  // Список купленных товаров (JSON-массив id). cb(json)
  pg.getPurchases = function (cb) {
    pg.ready.then(function () {
      if (pg.kind !== "yandex" || !pg.ya) { cb("[]"); return; }
      pg.ya.getPayments({ signed: false }).then(function (p) { return p.getPurchases(); })
        .then(function (list) { cb(JSON.stringify((list || []).map(function (x) { return x.productID; }))); },
              function () { cb("[]"); });
    });
  };

  return pg;
})();
