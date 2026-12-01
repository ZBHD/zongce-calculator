const fs = require('fs');
const path = require('path');

/**
 * <script setup> 里引用未定义的绑定。
 *
 * 这一类缺陷在本项目已经发生两次，而且**打包完全不报错**，只能等用户点到那一页
 * 才暴露成「整页空白」：
 *
 *   · MobileApps.vue 用了 computed 却没从 vue import ——「记录」页整页白屏；
 *   · ExportJobsPanel.vue 在脚本里直接写了 lastCreatedId，但它只是 defineProps
 *     的返回字段（模板里能自动展开，脚本里必须写 props.lastCreatedId）——
 *     导出任务面板整个不渲染。
 *
 * 两者都是 ReferenceError at setup()，Vue 把组件渲染吞掉，界面上只剩空白。
 * 静态扫一遍就能拦住，比等用户在手机上发现便宜得多。
 */
const CLIENT_SRC = path.resolve(__dirname, '../../client/src');

function vueFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...vueFiles(full));
    else if (entry.name.endsWith('.vue')) out.push(full);
  }
  return out;
}

/** 收集 <script setup> 里可用的绑定名。 */
function declaredNames(script) {
  const names = new Set();
  for (const m of script.matchAll(/(?:const|let|var|function|async function|class)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(m[1]);
  }
  for (const m of script.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*(?:,|from)/g)) {
    names.add(m[1]);
  }
  for (const m of script.matchAll(/import\s*\{([^}]+)\}/g)) {
    m[1].split(',').forEach(part => {
      const alias = part.trim().split(/\s+as\s+/).pop().trim();
      if (alias) names.add(alias);
    });
  }
  // defineProps 的解构（const { a, b } = defineProps(...)）
  for (const m of script.matchAll(/(?:const|let)\s*\{([^}]+)\}\s*=\s*defineProps/g)) {
    m[1].split(',').forEach(part => {
      const alias = part.trim().split(':').pop().trim();
      if (alias) names.add(alias);
    });
  }
  // ref/reactive 等解构出来的
  for (const m of script.matchAll(/(?:const|let)\s*\{([^}]+)\}\s*=/g)) {
    m[1].split(',').forEach(part => {
      const alias = part.trim().split(':').pop().trim();
      if (alias) names.add(alias);
    });
  }
  return names;
}

/** defineProps 声明了、但只在模板里可用（脚本里必须走 props.x）的字段。 */
function propNames(script) {
  const names = new Set();
  const m = script.match(/defineProps\(\s*\{([\s\S]*?)\}\s*\)/);
  if (!m) return names;
  for (const f of m[1].matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)) names.add(f[1]);
  return names;
}

const VUE_APIS = ['ref', 'computed', 'watch', 'watchEffect', 'reactive', 'onMounted',
  'onUnmounted', 'onBeforeUnmount', 'nextTick', 'toRef', 'toRefs', 'shallowRef',
  'provide', 'inject', 'defineAsyncComponent', 'markRaw'];

test('没有 .vue 在 <script setup> 里引用未定义的绑定', () => {
  const problems = [];

  for (const file of vueFiles(CLIENT_SRC)) {
    const src = fs.readFileSync(file, 'utf8');
    const m = src.match(/<script setup[^>]*>([\s\S]*?)<\/script>/);
    if (!m) continue;
    const script = m[1];

    // 去掉 import 行与注释，避免把 import 的路径/注释里的词当成引用。
    // 统一换行符：仓库里混着 CRLF，行尾的 \r 会让「是否缩进」之类的行首判断失准。
    let body = script
      .replace(/\r\n?/g, '\n')
      .replace(/^\s*import[\s\S]*?from\s*['"][^'"]*['"];?/gm, '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');

    // ② 只声明为 prop、却在脚本里裸用（必须写 props.xxx）
    //
    // 必须先把 defineProps({...}) 整块删掉再扫：块内是 `name: { type: String }`
    // 这样的字段声明，直接扫会把每个 prop 名当成一次裸用，满屏误报。
    const props = propNames(script);
    if (props.size) {
      body = body.replace(/defineProps\(\s*\{[\s\S]*?\}\s*\)/g, 'defineProps({})');
    }

    const declared = declaredNames(script);

    // ① Vue API 漏 import
    for (const api of VUE_APIS) {
      if (declared.has(api)) continue;
      if (new RegExp('(^|[^\\w.$])' + api + '\\s*\\(').test(body)) {
        problems.push(`${path.relative(CLIENT_SRC, file)}: 缺少 import ${api}`);
      }
    }

    // ② prop 裸用。
    //
    // 只看**顶层**引用：函数参数会屏蔽同名 prop（例如 WorkflowProgress 里
    // `doAction(type, className)` 的 type 遮蔽了 prop type），做完整作用域分析
    // 需要真正的解析器，代价不值得。而真实故障都发生在顶层 ——
    // `watch(lastCreatedId, …)`、`if (user.role)` 这类，都在模块作用域里。
    for (const prop of props) {
      if (declared.has(prop)) continue;
      const bare = new RegExp('(^|[^\\w.$])' + prop + '(?![\\w$])');
      const lines = body.split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (!bare.test(line)) continue;
        if (/props\./.test(line)) continue;                   // 已走 props.x
        if (/^\s*[A-Za-z_$][\w$]*\s*:/.test(line)) continue;   // 对象字面量的键
        // 顶层的声明/赋值缩进为 0；缩进 > 0 说明在函数体内，可能是参数遮蔽
        if (/^\s+/.test(line)) continue;
        // 顶层出现 `function f(<prop>, …)` —— 参数自己声明了同名绑定，是遮蔽不是裸用
        if (/^(?:async\s+)?function\b/.test(line) && new RegExp('[(,]\\s*' + prop + '\\s*[,)]').test(line)) continue;
        problems.push(`${path.relative(CLIENT_SRC, file)}: prop "${prop}" 在脚本顶层裸用（应写 props.${prop}）`);
        break;
      }
    }
  }

  if (problems.length) {
    throw new Error('发现 <script setup> 未定义绑定：\n  ' + problems.join('\n  '));
  }
});
