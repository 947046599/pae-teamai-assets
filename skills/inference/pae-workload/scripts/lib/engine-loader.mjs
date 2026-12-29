import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function readRequired(filePath, label) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`无法读取${label}: ${path.relative(process.cwd(), filePath)}`, { cause: error });
  }
}

function domStub() {
  const base = {
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    querySelector() { return domStub(); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { width: 0, height: 0, left: 0, top: 0 }; },
    getContext() { return null; },
  };
  return new Proxy(base, {
    get(target, key) {
      if (key in target) return target[key];
      return domStub();
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
}

function installBrowserStubs(context) {
  const document = {
    getElementById() { return domStub(); },
    createElement() { return domStub(); },
    createTextNode() { return {}; },
    addEventListener() {},
    querySelector() { return domStub(); },
    querySelectorAll() { return []; },
  };
  context.document = document;
  context.window = {
    document,
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 1280,
    innerHeight: 800,
  };
}

function loadQueryModules(skillRoot, context) {
  const uiFile = path.join(skillRoot, 'vendor', 'workload-ui.js');
  const queryFile = path.join(skillRoot, 'vendor', 'profiling-query.js');
  const hostApiFile = path.join(skillRoot, 'vendor', 'host-api.js');
  vm.runInContext(readRequired(uiFile, '负载分析页面逻辑'), context, {
    filename: 'workload-ui.js',
  });
  vm.runInContext(readRequired(queryFile, '负载分析查询逻辑'), context, {
    filename: 'profiling-query.js',
  });
  vm.runInContext(readRequired(hostApiFile, 'Host API 查询逻辑'), context, {
    filename: 'host-api.js',
  });
  if (!context.PA || !context.PA.ui || !context.PA.ui.buildProfileFor
      || !context.PA.profiling || !context.PA.profiling.withState
      || !context.PA.hostApi || !context.PA.hostApi.withState
      || !context.PA.hostApi.parseText) {
    throw new Error('内置负载分析查询模块加载不完整');
  }
}

export function loadValidationEngine(skillRoot, models, semantics, options = {}) {
  const catalog = { models, semantics };
  const modelsRuntime = readRequired(
    path.join(skillRoot, 'vendor', 'models-runtime.js'),
    '模型运行时',
  );
  const engineBundle = readRequired(
    path.join(skillRoot, 'vendor', 'workload-engine.bundle.js'),
    '计算引擎',
  );
  const context = {
    console,
    __PAE_MODEL_CATALOG__: catalog,
  };
  if (options.withQuery) installBrowserStubs(context);
  vm.createContext(context);
  vm.runInContext(modelsRuntime, context, { filename: 'models-runtime.js' });
  vm.runInContext(engineBundle, context, { filename: 'workload-engine.bundle.js' });
  if (!context.PA || !context.PA.parse || !context.PA.dataset || !context.PA.scanner) {
    throw new Error('内置计算引擎加载不完整');
  }
  if (options.withQuery) loadQueryModules(skillRoot, context);
  return context.PA;
}

function parseRank(PA, rank) {
  if (rank.error) return { ...rank, seg: null, err: rank.error };
  const full = PA.parse.parseFull(rank.csv, rank.dir);
  if (full && full.err) {
    throw new Error(`${rank.dir}: ${full.err}`);
  }
  const parsed = PA.parse.parseText(rank.csv, rank.dir);
  if (parsed.err) {
    throw new Error(`${rank.dir}: ${parsed.err}`);
  }
  return {
    key: rank.key,
    dir: rank.dir,
    dp: rank.dp,
    pp: rank.pp,
    tp: rank.tp,
    dcp: rank.dcp,
    ep: rank.ep,
    rn: rank.rn,
    seg: parsed.seg,
  };
}

export function preflightInput(PA, input, models, semantics) {
  const parsedRanks = [];
  for (const rank of input.ranks) {
    if (input.form === 'whole' && rank.error) {
      throw new Error(`${rank.dir}: ${rank.error}`);
    }
    if (rank.error) {
      parsedRanks.push({
        key: rank.key,
        dir: rank.dir,
        dp: rank.dp,
        pp: rank.pp,
        tp: rank.tp,
        dcp: rank.dcp,
        ep: rank.ep,
        rn: rank.rn,
        err: rank.error,
      });
    } else {
      parsedRanks.push(parseRank(PA, rank));
    }
  }
  try {
    return PA.dataset.assemble({
      form: input.form,
      name: input.name,
      ranks: parsedRanks,
      models,
      sem: semantics,
    });
  } catch (error) {
    throw new Error(`结构组装失败: ${error && error.message ? error.message : error}`, {
      cause: error,
    });
  }
}

function parseAnalysisRank(PA, rank, form) {
  const metadata = {
    key: rank.key,
    dir: rank.dir,
    dp: rank.dp,
    pp: rank.pp,
    tp: rank.tp,
    dcp: rank.dcp,
    ep: rank.ep,
    rn: rank.rn,
  };
  if (rank.error) {
    if (form === 'whole') throw new Error(`${rank.dir}: ${rank.error}`);
    return { parsedRank: { ...metadata, err: rank.error }, full: null };
  }
  const full = PA.parse.parseFull(rank.csv, rank.dir);
  if (full && full.err) {
    if (form === 'whole') throw new Error(`${rank.dir}: ${full.err}`);
    return { parsedRank: { ...metadata, err: full.err }, full: null };
  }
  const parsed = PA.parse.parseText(rank.csv, rank.dir);
  if (parsed.err) {
    if (form === 'whole') throw new Error(`${rank.dir}: ${parsed.err}`);
    return { parsedRank: { ...metadata, err: parsed.err }, full: null };
  }
  return { parsedRank: { ...metadata, seg: parsed.seg }, full };
}

export function buildAnalysisState(PA, input, models, semantics) {
  const parsedRanks = [];
  const segs = new Map();
  for (const rank of input.ranks) {
    const parsed = parseAnalysisRank(PA, rank, input.form);
    parsedRanks.push(parsed.parsedRank);
    if (parsed.full) segs.set(rank.key, parsed.full);
  }
  if (!segs.size) throw new Error('输入中没有任何可分析的 rank');
  const rec = PA.dataset.assemble({
    form: input.form,
    name: input.name,
    ranks: parsedRanks,
    models,
    sem: semantics,
  });
  const repStage = (rec.stages || []).find((stage) => stage.repKey);
  const repRank = rec.ranks.find((rank) => !rank.err);
  const rankKey = repStage ? repStage.repKey : (repRank ? repRank.key : null);
  const apis = new Map();
  for (const rank of input.ranks) {
    if (typeof rank.apiText !== 'string' || !rank.apiText.trim()) continue;
    const parsed = PA.hostApi.parseText(rank.apiText);
    apis.set(rank.key, parsed.error ? { error: parsed.error } : parsed);
  }
  const state = {
    rec,
    segs,
    apis,
    sem: semantics,
    sel: rankKey ? { rk: rankKey, kind: 'file' } : { kind: 'file' },
    label: '整份文件',
    profile: null,
  };
  if (PA.ui && typeof PA.ui.buildProfileFor === 'function') {
    state.profile = PA.ui.buildProfileFor({ rec, segs });
  }
  return { rec, segs, state };
}
