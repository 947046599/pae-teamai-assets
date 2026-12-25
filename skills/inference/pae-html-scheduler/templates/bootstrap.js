(function () {
  'use strict';

  document.documentElement.classList.add('pae-embed');

  function alignEmbeddedEmptyPanels() {
    var panel = document.getElementById('statsPanel');
    if (!panel) return;
    var empty = panel.querySelector('.stEmpty');
    if (empty && empty.textContent.indexOf('尚未导入') >= 0) {
      empty.innerHTML = '尚未在工作台挂载 aisbench 实测结果<br>可在工作台单独挂载，不必与分布图一次挂齐';
    }
  }

  function watchEmbeddedEmptyPanels() {
    alignEmbeddedEmptyPanels();
    var panel = document.getElementById('statsPanel');
    if (!panel || typeof MutationObserver !== 'function') return;
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      setTimeout(function () {
        queued = false;
        alignEmbeddedEmptyPanels();
      }, 0);
    }).observe(panel, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watchEmbeddedEmptyPanels);
  } else {
    watchEmbeddedEmptyPanels();
  }

  var overrides = window.PAE_SCHEDULER_OVERRIDES || {};
  if (!Object.keys(overrides).length) return;

  var $ = function (id) { return document.getElementById(id); };
  var has = function (key) {
    return Object.prototype.hasOwnProperty.call(overrides, key) && overrides[key] !== undefined;
  };

  function setValue(id, value) {
    var element = $(id);
    if (!element) throw new Error('页面缺少控件: ' + id);
    element.value = value == null ? '' : String(value);
  }

  function setPair(numberId, rangeId, value) {
    setValue(numberId, value);
    setValue(rangeId, value);
  }

  function setChecked(id, value) {
    var element = $(id);
    if (!element) throw new Error('页面缺少控件: ' + id);
    element.checked = !!value;
  }

  function setParallel(prefix, value) {
    if (!value || typeof value !== 'object') return;
    ['dp', 'tp', 'pp', 'ep'].forEach(function (key) {
      if (value[key] !== undefined) setValue('p_' + prefix + '_' + key, value[key]);
    });
  }

  function syncVisibility() {
    var policy = $('p_policy');
    var srfRow = $('row_srf');
    if (policy && srfRow) srfRow.hidden = policy.value !== 'srf';
    var prefix = $('p_prefix');
    var hitRow = $('row_prefixHit');
    if (prefix && hitRow) hitRow.hidden = !prefix.checked;
  }

  function apply() {
    if (has('isl')) setValue('p_isl', overrides.isl);
    if (has('osl')) setValue('p_osl', overrides.osl > 0 ? overrides.osl : '');
    if (has('islCv')) setValue('w_cv', overrides.islCv);
    if (has('tpot')) setValue('w_tpot', overrides.tpot > 0 ? overrides.tpot * 1000 : '');
    if (has('fixedRatio')) setValue('w_fixed', overrides.fixedRatio);

    if (has('mnbt')) setPair('p_mnbt', 'p_mnbt_r', overrides.mnbt);
    if (has('mns')) setPair('p_mns', 'p_mns_r', overrides.mns);
    if (has('mml')) setPair('p_mml', 'p_mml_r', overrides.mml);
    if (has('kvTokens')) setValue('p_kv', overrides.kvTokens);
    if (has('blockSize')) setValue('p_bs', overrides.blockSize);
    if (has('chunked')) setChecked('p_chunked', overrides.chunked);
    if (has('longTh')) setValue('p_longTh', overrides.longTh);
    if (has('policy')) setValue('p_policy', overrides.policy);
    if (has('srfTh')) setValue('p_srfTh', overrides.srfTh);
    if (has('longMaxWaitMs')) setValue('p_longWait', overrides.longMaxWaitMs);
    if (has('prefixCache')) setChecked('p_prefix', overrides.prefixCache);
    if (has('prefixHit')) setValue('p_prefixHit', overrides.prefixHit);

    if (has('rate')) setPair('p_rate', 'p_rate_r', overrides.rate);
    if (has('clientC')) setValue('p_clientC', overrides.clientC);
    if (has('reqNum')) setValue('p_reqnum', overrides.reqNum > 0 ? overrides.reqNum : '');
    if (has('mode')) setValue('p_mode', overrides.mode);

    if (has('pParallel')) setParallel('p', overrides.pParallel);
    if (has('dParallel')) setParallel('d', overrides.dParallel);
    syncVisibility();

    var vpa = window.VPA;
    if (!vpa || typeof vpa.applyParams !== 'function') {
      throw new Error('调度页面尚未初始化');
    }

    var refresh = { isl: parseFloat($('p_isl').value) };
    ['mns', 'mml', 'kvTokens', 'blockSize', 'chunked', 'longTh', 'policy',
      'mode', 'rate', 'clientC', 'reqNum', 'pdMode', 'pParallel', 'dParallel'].forEach(function (key) {
      if (has(key)) refresh[key] = overrides[key];
    });
    if (has('mnbt')) refresh.mnbt = overrides.mnbt;
    if (has('osl') && overrides.osl > 0) refresh.osl = overrides.osl;

    vpa.applyParams(refresh);
    syncVisibility();
  }

  try {
    apply();
  } catch (error) {
    var message = error && error.message ? error.message : String(error);
    window.PAE_SCHEDULER_BOOTSTRAP_ERROR = message;
    var banner = $('banner');
    if (banner) {
      banner.hidden = false;
      banner.textContent = '初始参数应用失败：' + message;
    }
    if (window.console && typeof window.console.error === 'function') {
      window.console.error('pae-html-scheduler bootstrap failed:', message);
    }
  }
})();
