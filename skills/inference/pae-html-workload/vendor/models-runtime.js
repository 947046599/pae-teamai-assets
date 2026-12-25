/* 由 build-assets.mjs 从原 models.js 抽取模型数据后的浏览器运行时。
 * 模型定义与结构展开口径保持与原页面一致；模型数据按需注入，不把全量目录写死在引擎里。 */
(function (root) {
  'use strict';

  var catalog = root.__PAE_MODEL_CATALOG__;
  if (!catalog && typeof document !== 'undefined') {
    var holder = document.getElementById('pae-model-catalog');
    if (holder) {
      try {
        catalog = JSON.parse(holder.textContent || '{}');
      } catch (error) {
        throw new Error('模型目录 JSON 无法解析: ' + (error && error.message ? error.message : error));
      }
    }
  }
  if (!catalog || !Array.isArray(catalog.models) || !catalog.semantics) {
    throw new Error('pae-html-workload: 缺少模型目录');
  }

  var PA_MODELS = catalog.models;
  var PA_SEMANTICS = catalog.semantics;

  function expandModel(m) {
    var spec = [null];
    var no = 0;
    for (var bi = 0; bi < m.blocks.length; bi++) {
      var b = m.blocks[bi];
      for (var r = 0; r < b.repeat; r++) {
        var parts = b.parts;
        for (var pi = 0; pi < parts.length; pi++) {
          var type = parts[pi][0];
          var cnt = parts[pi][1];
          for (var c = 0; c < cnt; c++) {
            no++;
            spec.push({ no: no, type: type });
          }
        }
      }
    }
    spec.layers = no;
    return spec;
  }

  for (var i = 0; i < PA_MODELS.length; i++) {
    var m = PA_MODELS[i];
    m._expanded = expandModel(m);
    var acc = [0];
    var cur = 0;
    for (var j = 0; j < m.blocks.length; j++) {
      cur += m.blocks[j].repeat * m.blocks[j].parts.reduce(function (sum, part) {
        return sum + part[1];
      }, 0);
      acc.push(cur);
    }
    m.blockBoundaries = acc;
    m._unitKinds = null;
    if (m.singleTypes && m.singleTypes.length) {
      var unitKinds = [];
      for (var layer = 1; layer <= m._expanded.layers; layer++) {
        unitKinds.push(m.singleTypes.indexOf(m._expanded[layer].type) >= 0 ? 'single' : 'pair');
      }
      m._unitKinds = unitKinds;
    } else if (m.unitForm === 'pair') {
      var pairKinds = [];
      for (var pairLayer = 1; pairLayer <= m._expanded.layers; pairLayer++) pairKinds.push('pair');
      m._unitKinds = pairKinds;
    }
  }

  var kindMap = {};
  var tableCols = PA_SEMANTICS.utilCols && PA_SEMANTICS.utilCols.tableCols
    ? PA_SEMANTICS.utilCols.tableCols
    : [];
  for (var colIndex = 0; colIndex < tableCols.length; colIndex++) {
    if (tableCols[colIndex].kind) kindMap[tableCols[colIndex].key] = tableCols[colIndex].kind;
  }
  PA_SEMANTICS.utilCols.kindOf = function (key) {
    return kindMap[key] || null;
  };

  root.PA = root.PA || {};
  root.PA_MODELS = PA_MODELS;
  root.PA_SEMANTICS = PA_SEMANTICS;
  root.PA.models = {
    MODELS: PA_MODELS,
    SEMANTICS: PA_SEMANTICS,
    expandModel: expandModel,
  };
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this);
