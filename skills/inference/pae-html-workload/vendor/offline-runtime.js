/* 单文件离线挂载器：复用原 PA.parse / PA.dataset / PA.ui，不重写解析、统计或绘图逻辑。 */
(function (root) {
  'use strict';

  function byId(id) {
    return document.getElementById(id);
  }

  function readJsonScript(id, label) {
    var el = byId(id);
    if (!el) throw new Error('缺少' + label);
    try {
      return JSON.parse(el.textContent || 'null');
    } catch (error) {
      throw new Error(label + '不是合法 JSON: ' + (error && error.message ? error.message : error));
    }
  }

  async function decodePayload(wrapper) {
    if (!wrapper || !wrapper.encoding) return wrapper && wrapper.data ? wrapper.data : wrapper;
    if (wrapper.encoding === 'raw') return wrapper.data;
    if (wrapper.encoding !== 'gzip+base64') {
      throw new Error('不支持的输入编码: ' + wrapper.encoding);
    }
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前浏览器不支持 gzip 解压，请使用新版 Chrome / Edge 打开');
    }
    var binary = atob(wrapper.data || '');
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    var text = await new Response(stream).text();
    return JSON.parse(text);
  }

  function showFatal(message) {
    var status = byId('statusbar');
    if (status) {
      status.textContent = '离线分析加载失败：' + message;
      status.classList.add('show', 'bad');
    }
    var app = byId('app');
    if (app) app.classList.remove('show');
    var gallery = byId('gallery');
    if (gallery) gallery.style.display = '';
    var hero = byId('heroEmpty');
    if (hero) {
      var title = hero.querySelector('.hero-embed') || hero.querySelector('h2');
      if (title) title.textContent = '离线报告加载失败';
      var paragraphs = hero.querySelectorAll('p');
      for (var i = 0; i < paragraphs.length; i++) {
        if (i === 0) paragraphs[i].textContent = message;
        else paragraphs[i].textContent = '';
      }
    }
  }

  function notifyOffline(message, kind) {
    var toasts = byId('toasts');
    if (!toasts || !root.PA || !root.PA.util) return;
    var toast = document.createElement('div');
    toast.className = 'toast ' + (kind || '');
    toast.textContent = message;
    toasts.appendChild(toast);
    setTimeout(function () {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity .3s';
    }, 3000);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3400);
  }

  async function boot() {
    if (!root.PA || !root.PA.parse || !root.PA.dataset || !root.PA.ui) {
      throw new Error('分析引擎未完整加载');
    }
    var wrapper = readJsonScript('pae-payload', '数据载荷');
    var payload = await decodePayload(wrapper);
    var meta = readJsonScript('pae-bootstrap-meta', '生成信息');
    if (!payload || !Array.isArray(payload.ranks) || !payload.ranks.length) {
      throw new Error('输入数据中没有可分析的 rank');
    }

    var parsedRanks = [];
    var fullSegs = new Map();
    for (var i = 0; i < payload.ranks.length; i++) {
      var rank = payload.ranks[i];
      var rankMeta = {
        key: rank.key || ('rank-' + (i + 1)),
        dir: rank.dir || rank.key || ('rank-' + (i + 1)),
        dp: Number(rank.dp) || 0,
        pp: Number(rank.pp) || 0,
        tp: Number(rank.tp) || 0,
        dcp: Number(rank.dcp) || 0,
        ep: Number(rank.ep) || 0,
        rn: Number(rank.rn) || 0,
      };
      if (rank.error) {
        parsedRanks.push(Object.assign({}, rankMeta, { err: String(rank.error) }));
        continue;
      }
      var csvText = String(rank.csv || '');
      var full = root.PA.parse.parseFull(csvText, rankMeta.dir);
      if (full && full.err) {
        if (payload.form !== 'run') throw new Error(rankMeta.dir + ': ' + full.err);
        parsedRanks.push(Object.assign({}, rankMeta, { err: full.err }));
        continue;
      }
      var parsed = root.PA.parse.parseText(csvText, rankMeta.dir);
      if (parsed.err) {
        if (payload.form !== 'run') throw new Error(rankMeta.dir + ': ' + parsed.err);
        parsedRanks.push(Object.assign({}, rankMeta, { err: parsed.err }));
        continue;
      }
      parsedRanks.push(Object.assign({}, rankMeta, { seg: parsed.seg }));
      fullSegs.set(rankMeta.key, full);
    }

    var rec = root.PA.dataset.assemble({
      form: payload.form === 'run' ? 'run' : 'whole',
      name: payload.name || '离线负载分析',
      ranks: parsedRanks,
      models: root.PA.models.MODELS,
      sem: root.PA.models.SEMANTICS,
    });
    rec.id = payload.id || 'pae-offline-workload';
    rec.name = payload.name || '离线负载分析';
    rec.createdAt = payload.createdAt || null;

    var datasetMeta = {
      id: rec.id,
      name: rec.name,
      form: rec.form,
      createdAt: rec.createdAt || 0,
      modelId: rec.model ? rec.model.id : null,
      layers: rec.layers,
      confidence: rec.confidence,
    };
    var vm = {
      id: rec.id,
      rec: rec,
      meta: datasetMeta,
      segs: fullSegs,
      _prof: null,
      _profDead: false,
    };
    var app = {
      _list: [datasetMeta],
      add: function () {
        notifyOffline('离线 HTML 不提供导入入口，请重新运行生成器并传入 --input', 'warn');
      },
      del: function () {
        notifyOffline('离线 HTML 是只读快照，不能删除原始数据', 'warn');
      },
      delCurrent: function () {
        notifyOffline('离线 HTML 是只读快照，不能删除原始数据', 'warn');
      },
      open: function () {
        root.PA.ui.mount(vm);
      },
      refresh: function () {
        vm._prof = null;
        vm._profDead = false;
        root.PA.ui.refreshVm();
        notifyOffline('已按当前数据刷新视图', 'ok');
      },
      ensure: function () {},
      loadMore: function () {},
      aggregate: function () {
        return Promise.reject(new Error('离线单文件始终加载完整数据，不使用桥侧分页聚合'));
      },
    };
    root.PA.ui.init(app);
    root.PA.ui.mount(vm);

    return {
      rec: rec,
      vm: vm,
      meta: meta,
      summary: {
        ok: true,
        id: rec.id,
        name: rec.name,
        form: rec.form,
        mode: rec.mode,
        model: rec.model ? rec.model.id : null,
        layers: rec.layers,
        confidence: rec.confidence,
        ranks: rec.ranks ? rec.ranks.length : 0,
      },
    };
  }

  var resolveReady;
  var ready = new Promise(function (resolve) {
    resolveReady = resolve;
  });
  var api = {
    meta: null,
    ready: ready,
    error: null,
    getRecord: function () { return bootState && bootState.rec; },
    getSelection: function () {
      return root.PA && root.PA.ui ? root.PA.ui.currentSel() : null;
    },
    getSeg: function (key) { return bootState && bootState.vm.segs.get(key); },
    getSummary: function () { return bootState && bootState.summary; },
  };
  var bootState = null;
  root.PAE_WORKLOAD = api;

  boot().then(function (state) {
    bootState = state;
    api.meta = state.meta;
    resolveReady(state.summary);
  }).catch(function (error) {
    var message = error && error.message ? error.message : String(error);
    api.error = message;
    showFatal(message);
    resolveReady({ ok: false, error: message });
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
