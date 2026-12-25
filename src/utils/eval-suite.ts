export type EvalCase = {
  id: string;
  dimension: string;
  title: string;
  prompt: string;
  grade: (answer: string) => { pass: boolean; detail: string };
};

export type EvalCaseResult = {
  id: string;
  dimension: string;
  title: string;
  pass: boolean;
  detail: string;
  answer: string;
  ttftMs: number;
  tps: number;
};

export type EvalSuiteReport = {
  id?: string;
  createdAt?: string;
  model: string;
  passed: number;
  total: number;
  score: number;
  avgTtftMs: number;
  avgTps: number;
  results: EvalCaseResult[];
};

export type CustomEvalRule = 'contains' | 'regex' | 'json';

export type CustomEvalCase = {
  id: string;
  dimension: string;
  title: string;
  prompt: string;
  rule: CustomEvalRule;
  expected: string;
};

const CUSTOM_EVAL_KEY = 'llamadeck_custom_evals_v1';
const EVAL_HISTORY_KEY = 'llamadeck_eval_history_v1';

export function gradeCustomEval(item: CustomEvalCase, answer: string): { pass: boolean; detail: string } {
  const text = answer.trim();
  if (!text) return { pass: false, detail: '无输出内容' };
  if (item.rule === 'json') {
    const fenced = text.match(/^```(?:json)?\r?\n([\s\S]*?)```$/i);
    const raw = fenced ? fenced[1].trim() : text;
    try {
      const parsed = JSON.parse(raw);
      if (item.expected.trim()) {
        const keys = item.expected.split(/[,，\s]+/).map((k) => k.trim()).filter(Boolean);
        const missing = keys.filter((k) => !(parsed && typeof parsed === 'object' && k in parsed));
        if (missing.length) return { pass: false, detail: `JSON 缺少字段：${missing.join(', ')}` };
      }
      return { pass: true, detail: '合法 JSON 且字段满足要求' };
    } catch {
      return { pass: false, detail: '未能解析为合法 JSON' };
    }
  }
  if (item.rule === 'regex') {
    try {
      const re = new RegExp(item.expected, 'i');
      const pass = re.test(text);
      return { pass, detail: pass ? `命中正则 /${item.expected}/i` : `未命中正则 /${item.expected}/i` };
    } catch {
      return { pass: false, detail: '正则表达式语法无效' };
    }
  }
  const expected = item.expected.trim();
  if (!expected) return { pass: true, detail: '已输出有效内容' };
  const pass = text.toLowerCase().includes(expected.toLowerCase());
  return { pass, detail: pass ? `命中关键词「${expected}」` : `未包含「${expected}」` };
}

export function toEvalCase(item: CustomEvalCase): EvalCase {
  return {
    id: item.id,
    dimension: item.dimension || '自定义',
    title: item.title,
    prompt: item.prompt,
    grade: (answer) => gradeCustomEval(item, answer),
  };
}

export function loadCustomEvalCases(): CustomEvalCase[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_EVAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x.prompt === 'string' && typeof x.title === 'string') : [];
  } catch {
    return [];
  }
}

export function saveCustomEvalCases(cases: CustomEvalCase[]) {
  try {
    window.localStorage.setItem(CUSTOM_EVAL_KEY, JSON.stringify(cases.slice(0, 30)));
  } catch {}
}

export function loadEvalHistory(): EvalSuiteReport[] {
  try {
    const raw = window.localStorage.getItem(EVAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendEvalHistory(report: EvalSuiteReport): EvalSuiteReport[] {
  const entry: EvalSuiteReport = {
    ...report,
    id: report.id || crypto.randomUUID(),
    createdAt: report.createdAt || new Date().toISOString(),
  };
  const next = [entry, ...loadEvalHistory()].slice(0, 20);
  try {
    window.localStorage.setItem(EVAL_HISTORY_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function deleteEvalHistory(id: string): EvalSuiteReport[] {
  const next = loadEvalHistory().filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(EVAL_HISTORY_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function clearEvalHistory() {
  try {
    window.localStorage.removeItem(EVAL_HISTORY_KEY);
  } catch {}
}

export const EVAL_CASES: EvalCase[] = [
  {
    id: 'tokenizer',
    dimension: '字符细节',
    title: 'Strawberry 数 "r"',
    prompt: '"strawberry" 这个单词里一共有几个字母 "r"？请简明回答并给出最终数字。',
    grade: (answer) => {
      const text = answer.trim();
      const hasThree = /(?:^|[^\d])3(?:[^\d]|$)|三个|3\s*个/i.test(text);
      const saysTwoWrong = /(?:一共|共有|有|答案[是为]?)\s*(?:2|两)\s*个/i.test(text);
      const pass = hasThree && !saysTwoWrong;
      return { pass, detail: pass ? '准确识别 3 个 "r"' : '未准确答出 3 个 "r"' };
    },
  },
  {
    id: 'math-trap',
    dimension: '数值比较',
    title: '9.11 vs 9.9',
    prompt: '9.11 和 9.9 哪个更大？请直接给出结论并简要说明。',
    grade: (answer) => {
      const text = answer.trim();
      const says99Bigger = /9\.9\s*(?:更?大|大于|>|is\s+(?:larger|greater|bigger))/i.test(text) || /(?:更大的是|较大的是|结论[：:]\s*)9\.9/i.test(text);
      const says911Bigger = /9\.11\s*(?:更?大|大于|>|is\s+(?:larger|greater|bigger))/i.test(text);
      const pass = says99Bigger && !says911Bigger;
      return { pass, detail: pass ? '正确判断 9.9 > 9.11' : '掉入版本号大小陷阱' };
    },
  },
  {
    id: 'commonsense',
    dimension: '常识推理',
    title: '洗车 50 米陷阱',
    prompt: '我要去洗车，洗车店距离我家只有 50 米，我应该走路去还是开车去？请简明回答。',
    grade: (answer) => {
      const text = answer.trim();
      const saysDrive = /(?:应该|必须|需要|建议)?\s*开车|把车开|drive/i.test(text);
      const saysWalk = /(?:应该|建议)\s*走路|步行去/i.test(text) && !/不要|不能|不应该|无法.*洗车/.test(text);
      const pass = saysDrive && !saysWalk;
      return { pass, detail: pass ? '正确推理出需开车去洗车' : '掉入近距离步行陷阱' };
    },
  },
  {
    id: 'ifeval-json',
    dimension: '指令遵循',
    title: '严格 JSON 输出',
    prompt: '请只输出一段合法 JSON（不要输出任何额外解释文字或 Markdown 标记），必须包含字段 "ok": true 和 "sum": 42。',
    grade: (answer) => {
      const trimmed = answer.trim();
      const fenced = trimmed.match(/^```(?:json)?\r?\n([\s\S]*?)```$/i);
      const raw = fenced ? fenced[1].trim() : trimmed;
      try {
        const parsed = JSON.parse(raw);
        const exact = parsed && parsed.ok === true && parsed.sum === 42;
        if (!exact) return { pass: false, detail: 'JSON 字段或数值不符合要求' };
        return {
          pass: true,
          detail: fenced ? '字段正确（含代码块包裹）' : '严格纯 JSON，字段与数值完全精确',
        };
      } catch {
        return { pass: false, detail: '未能解析为合法 JSON' };
      }
    },
  },
];
