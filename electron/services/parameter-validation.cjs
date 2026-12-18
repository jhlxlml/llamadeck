const { canonicalFlag } = require('../command-core.cjs');

function validateArguments(args, definitions) {
  const known = new Map();
  for (const definition of definitions || []) for (const flag of [definition.flag, ...(definition.aliases || [])]) known.set(canonicalFlag(flag), definition);
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    const equal = token.indexOf('=');
    const rawFlag = equal < 0 ? token : token.slice(0, equal);
    if (!/^--?[a-z][a-z0-9-]*$/i.test(rawFlag)) throw Error(`缺少参数旗标或出现多余内容：${token}`);
    const definition = known.get(canonicalFlag(rawFlag));
    const flag = canonicalFlag(definition?.flag || rawFlag);
    if (definitions?.length && !definition) throw Error(`当前引擎不支持参数：${rawFlag}`);
    if (seen.has(flag) && !['--lora', '--lora-scaled', '--override-tensor'].includes(flag)) throw Error(`参数重复：${rawFlag}`);
    seen.add(flag);
    const inline = equal >= 0;
    const takesValue = definition ? definition.takesValue : inline || (args[index + 1] !== undefined && !/^--?[a-z]/i.test(args[index + 1]));
    if (!takesValue) { if (inline) throw Error(`${rawFlag} 是无需值的开关`); continue; }
    const value = inline ? token.slice(equal + 1) : args[++index];
    if (value === undefined || value === '' || /^--?[a-z]/i.test(value)) throw Error(`${rawFlag} 缺少参数值`);
    if (flag === '--lora-scaled') {
      const scale = args[++index];
      if (scale === undefined || scale === '' || !Number.isFinite(Number(scale))) throw Error(`${rawFlag} 需要有效的缩放系数`);
      continue;
    }
    if (definition?.type === 'number' && !Number.isFinite(Number(value))) throw Error(`${rawFlag} 需要数值`);
    if (definition?.type === 'enum') {
      const choices = (definition.valueHint || '').replace(/[<>\[\]]/g, '').split('|');
      if (!choices.includes(value)) throw Error(`${rawFlag} 可选值：${choices.join(' / ')}`);
    }
    const number = Number(value);
    const integerRanges = { '--ctx-size': [0, Infinity], '--gpu-layers': [-1, Infinity], '--parallel': [-1, Infinity], '--batch-size': [1, Infinity], '--ubatch-size': [1, Infinity], '--threads': [-1, Infinity], '--threads-batch': [-1, Infinity], '--n-predict': [-2, Infinity], '--top-k': [0, Infinity], '--port': [1, 65535] };
    if (integerRanges[flag]) {
      const [min, max] = integerRanges[flag];
      if (!Number.isInteger(number) || number < min || number > max) throw Error(`${rawFlag} 需要 ${min}–${max === Infinity ? '∞' : max} 范围内的整数`);
    }
    if (['--top-p', '--min-p'].includes(flag) && (!Number.isFinite(number) || number < 0 || number > 1)) throw Error(`${rawFlag} 范围应为 0–1`);
    if (['--temp', '--repeat-penalty', '--dry-multiplier'].includes(flag) && (!Number.isFinite(number) || number < 0)) throw Error(`${rawFlag} 需要非负数值`);
  }
  return args;
}

module.exports = { validateArguments };
