import { useEffect, useState } from 'react';
import UiIcon from '../UiIcon';

export type HotPromptCategory = 'all' | 'logic' | 'coding' | 'reasoning' | 'creative';

export type HotPromptItem = {
  id: string;
  category: Exclude<HotPromptCategory, 'all'>;
  title: string;
  tag: string;
  prompt: string;
};

export const HOT_TEST_PROMPTS: HotPromptItem[] = [
  {
    id: 'strawberry',
    category: 'logic',
    title: 'Strawberry 数字母',
    tag: '经典 Tokenizer 陷阱',
    prompt: '"strawberry" 这个单词里一共有几个字母 "r"？请逐个字母标号拆解后再给出最终答案。',
  },
  {
    id: 'decimal-compare',
    category: 'logic',
    title: '9.11 vs 9.9 比大小',
    tag: '版本号幻觉测试',
    prompt: '9.11 和 9.9 哪个更大？请先直接给出结论，再用一句话解释原因。',
  },
  {
    id: 'car-wash',
    category: 'logic',
    title: '洗车距离逻辑陷阱',
    tag: '常识推理热门题',
    prompt: '我要去洗车，洗车店距离我家只有 50 米，我应该走路去还是开车去？为什么？',
  },
  {
    id: 'boil-ice',
    category: 'logic',
    title: '弱智吧：冻开水省电',
    tag: '中文反常识测试',
    prompt: '如果我把烧好的开水冻成冰块存起来，下次要用的时候再拿出来煮开，能省电吗？请认真分析。',
  },
  {
    id: 'spinning-hexagon',
    category: 'coding',
    title: '旋转六边形弹跳小球',
    tag: '物理 + 前端编码名题',
    prompt: '请用单文件 HTML + CSS + JavaScript 写一个物理模拟：一个受重力与弹性碰撞影响的小球，在匀速旋转的正六边形内部真实反弹。',
  },
  {
    id: 'pelican-svg',
    category: 'coding',
    title: '鹈鹕骑自行车 SVG',
    tag: '空间构图经典测题',
    prompt: '请输出一段完整的 SVG 代码，画一只骑着自行车的鹈鹕（Pelican riding a bicycle），要求元素清晰、构图与比例尽量合理。',
  },
  {
    id: 'ts-plimit',
    category: 'coding',
    title: 'TypeScript 并发限流队列',
    tag: '工程代码质量测试',
    prompt: '用 TypeScript 实现一个支持最大并发数限制的异步任务调度函数 pLimit(concurrency)，保留任务返回值顺序与错误透传，并附上简明示例。',
  },
  {
    id: 'truth-liar',
    category: 'reasoning',
    title: '甲乙丙真假话推理',
    tag: '多步逻辑演绎',
    prompt: '甲、乙、丙三人中只有一人说了真话。甲说：“乙在说谎”；乙说：“丙在说谎”；丙说：“甲和乙都在说谎”。请问谁说了真话？请一步步推理。',
  },
  {
    id: 'ifeval-strict',
    category: 'reasoning',
    title: '零英文严格格式遵循',
    tag: '指令遵循 IFEval',
    prompt: '用恰好 3 个要点介绍本地运行大语言模型的优势，每个要点必须以【】包裹的 4 字标题开头，且全文不能出现任何英文字母或阿拉伯数字。',
  },
  {
    id: 'style-rewrite',
    category: 'creative',
    title: '一文三体风格改写',
    tag: '中文文风与文学性',
    prompt: '请把“今天下班太晚，外卖凉了，但想到明天是周末，心情又好起来了”分别改写成：1）鲁迅风格；2）一首宋词；3）赛博朋克风格。',
  },
  {
    id: 'three-killers',
    category: 'reasoning',
    title: '河岸过河变体陷阱',
    tag: '防背题变体推理',
    prompt: '农夫带一只狼和一棵白菜过河，船上除了农夫还能装下两样东西。请问农夫最少需要划几次船就能把它们都安全送到对岸？',
  },
  {
    id: 'sql-window',
    category: 'coding',
    title: 'SQL 连续登录天数',
    tag: '经典大厂面试 SQL',
    prompt: '有一张用户登录表 logins(user_id, login_date)，请写出标准 SQL 查询每个用户的最长连续登录天数，并简要说明核心思路。',
  },
];

const CATEGORIES: { key: HotPromptCategory; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'logic', label: '逻辑陷阱' },
  { key: 'coding', label: '编程 / SVG' },
  { key: 'reasoning', label: '推理 / 约束' },
  { key: 'creative', label: '文风创作' },
];

export default function HotPromptsModal({
  open,
  onPick,
  onSend,
  onClose,
}: {
  open: boolean;
  onPick: (prompt: string) => void;
  onSend: (prompt: string) => void;
  onClose: () => void;
}) {
  const [cat, setCat] = useState<HotPromptCategory>('all');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const list = cat === 'all' ? HOT_TEST_PROMPTS : HOT_TEST_PROMPTS.filter((item) => item.category === cat);

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="热门大模型测试题库" onClick={onClose}>
      <section className="s-hot-prompts-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>热门大模型测试题库</h2>
            <p>精选互联网高频逻辑陷阱、编码物理模拟、SVG 构图与指令遵循测题，一键检验本地模型真实水平</p>
          </div>
          <button type="button" className="s-close" aria-label="关闭" onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>

        <div className="s-connect-tabs" role="tablist" aria-label="测题分类">
          {CATEGORIES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={cat === item.key}
              className={`s-kind-pill ${cat === item.key ? 'active' : ''}`}
              onClick={() => setCat(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="s-hot-prompt-grid">
          {list.map((item) => (
            <div key={item.id} className="s-hot-prompt-card">
              <div className="s-hot-prompt-head">
                <strong>{item.title}</strong>
                <span className="s-tag">{item.tag}</span>
              </div>
              <p>{item.prompt}</p>
              <div className="s-hot-prompt-actions">
                <button
                  type="button"
                  onClick={() => {
                    onPick(item.prompt);
                    onClose();
                  }}
                >
                  填入输入框
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    onSend(item.prompt);
                    onClose();
                  }}
                >
                  <UiIcon name="send" size={13} />
                  直接发送
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
