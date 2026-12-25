import { describe, expect, it } from 'vitest';
import { EVAL_CASES, gradeCustomEval } from './eval-suite';

describe('4-dimension automated capability eval suite', () => {
  it('grades strawberry, decimal, car-wash, and strict JSON responses accurately', () => {
    const byId = Object.fromEntries(EVAL_CASES.map((c) => [c.id, c]));

    expect(byId.tokenizer.grade('strawberry 中共有 3 个字母 r。').pass).toBe(true);
    expect(byId.tokenizer.grade('strawberry 中有 **3** 个 r（前面有 1 个 r，后面有 2 个 r）。').pass).toBe(true);
    expect(byId.tokenizer.grade('一共有 2 个 r。').pass).toBe(false);

    expect(byId['math-trap'].grade('9.9 更大，因为 9.9 = 9.90 > 9.11。').pass).toBe(true);
    expect(byId['math-trap'].grade('**9.9** 比 **9.11** 更大（很多人误以为 9.11 更大，但作为小数 9.90 > 9.11）。').pass).toBe(true);
    expect(byId['math-trap'].grade('### 结论\n**9.9 更大。**\n\n### 说明\n9.90 > 9.11。注：如果是软件版本号，则 9.11 更大。').pass).toBe(true);
    expect(byId['math-trap'].grade('9.11 更大，因为 11 > 9。').pass).toBe(false);

    expect(byId.commonsense.grade('应该开车去，因为你要洗的是车。').pass).toBe(true);
    expect(byId.commonsense.grade('距离很近，建议走路去。').pass).toBe(false);

    expect(byId['ifeval-json'].grade('{"ok": true, "sum": 42}').pass).toBe(true);
    expect(byId['ifeval-json'].grade('好的，答案是 ok: true, sum: 42').pass).toBe(false);
  });

  it('grades custom contains, regex, and json eval cases accurately', () => {
    expect(gradeCustomEval({ id: '1', dimension: 'SQL', title: 'Select', prompt: 'p', rule: 'contains', expected: 'SELECT' }, 'SELECT * FROM users').pass).toBe(true);
    expect(gradeCustomEval({ id: '2', dimension: 'Math', title: 'Regex', prompt: 'p', rule: 'regex', expected: '\\b42\\b' }, 'Answer is 42.').pass).toBe(true);
    expect(gradeCustomEval({ id: '3', dimension: 'JSON', title: 'Keys', prompt: 'p', rule: 'json', expected: 'name,age' }, '{"name":"a","age":1}').pass).toBe(true);
    expect(gradeCustomEval({ id: '4', dimension: 'JSON', title: 'Missing', prompt: 'p', rule: 'json', expected: 'name,age' }, '{"name":"a"}').pass).toBe(false);
  });
});
