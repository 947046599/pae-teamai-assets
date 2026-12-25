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

export function loadValidationEngine(skillRoot, models, semantics) {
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
  vm.createContext(context);
  vm.runInContext(modelsRuntime, context, { filename: 'models-runtime.js' });
  vm.runInContext(engineBundle, context, { filename: 'workload-engine.bundle.js' });
  if (!context.PA || !context.PA.parse || !context.PA.dataset || !context.PA.scanner) {
    throw new Error('内置计算引擎加载不完整');
  }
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
