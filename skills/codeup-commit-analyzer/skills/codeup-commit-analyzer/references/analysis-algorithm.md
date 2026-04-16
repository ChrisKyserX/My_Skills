# 代码变更分析算法详解

## 文件变更统计

### 算法逻辑

```javascript
function analyzeFileChanges(commits) {
  const fileStats = {};
  
  // 1. 遍历所有提交的所有文件
  for (const commit of commits) {
    for (const file of commit.diff.files) {
      const key = file.path;
      
      if (!fileStats[key]) {
        fileStats[key] = {
          path: file.path,
          count: 0,
          added: 0,
          removed: 0
        };
      }
      
      fileStats[key].count++;
      fileStats[key].added += file.added;
      fileStats[key].removed += file.removed;
    }
  }
  
  // 2. 按修改次数排序，取 Top10
  const topFiles = Object.values(fileStats)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  
  return topFiles;
}
```

### 输出示例

```
📁 主要修改文件：
  • src/components/Table.vue (8 次修改，+234/-45)
  • src/views/UserList.vue (5 次修改，+189/-34)
  • src/api/user.js (4 次修改，+123/-56)
```

---

## 模块识别算法

### 路径模式匹配

根据文件路径识别所属功能模块：

```javascript
function identifyModule(filePath) {
  const patterns = {
    '组件模块': /^src\/components\//,
    '视图模块': /^src\/views\//,
    'API 模块': /^src\/api\//,
    '工具模块': /^src\/utils\//,
    '服务模块': /^src\/service\//,
    '控制器': /^src\/controller\//,
    '数据模型': /^src\/model\//,
    '中间件': /^src\/middleware\//,
    '配置文件': /^config\//,
    '测试文件': /^test\//,
    '文档': /^docs\//
  };
  
  for (const [module, pattern] of Object.entries(patterns)) {
    if (pattern.test(filePath)) {
      return module;
    }
  }
  
  return '其他';
}
```

### 模块汇总

```javascript
function analyzeModuleChanges(commits) {
  const modules = {};
  
  for (const commit of commits) {
    if (commit.diff) {
      for (const file of commit.diff) {
        const module = identifyModule(file.path);
        
        if (!modules[module]) {
          modules[module] = { added: 0, removed: 0, files: new Set() };
        }
        
        modules[module].added += file.added || 0;
        modules[module].removed += file.removed || 0;
        modules[module].files.add(file.path);
      }
    }
  }
  
  // 按新增行数排序
  return Object.entries(modules)
    .sort((a, b) => b[1].added - a[1].added);
}
```

### 输出示例

```
📦 主要修改模块：
  • 用户管理模块 (+456 行) - 新增用户列表、详情、编辑功能
  • 表单组件 (+234 行) - 优化表单验证逻辑
  • API 接口 (+123 行) - 新增用户相关接口
```

---

## 提交类型识别

### 约定式提交解析

基于 [Conventional Commits](https://www.conventionalcommits.org/) 规范：

```javascript
function analyzeCommitTypes(commits) {
  const types = {
    feat: 0,      // 新功能
    fix: 0,       // Bug 修复
    refactor: 0,  // 重构
    docs: 0,      // 文档
    chore: 0,     // 维护任务
    style: 0,     // 代码格式
    test: 0,      // 测试
    perf: 0,      // 性能优化
    ci: 0,        // CI 配置
    build: 0,     // 构建系统
    other: 0      // 其他
  };
  
  for (const commit of commits) {
    const msg = commit.message.toLowerCase().trim();
    
    if (msg.startsWith('feat')) types.feat++;
    else if (msg.startsWith('fix')) types.fix++;
    else if (msg.startsWith('refactor')) types.refactor++;
    else if (msg.startsWith('docs')) types.docs++;
    else if (msg.startsWith('chore')) types.chore++;
    else if (msg.startsWith('style')) types.style++;
    else if (msg.startsWith('test')) types.test++;
    else if (msg.startsWith('perf')) types.perf++;
    else if (msg.startsWith('ci')) types.ci++;
    else if (msg.startsWith('build')) types.build++;
    else types.other++;
  }
  
  return types;
}
```

### 输出示例

```
🔧 提交类型分布：
  • feat (功能开发): 8 次 (53%)
  • fix (Bug 修复): 5 次 (33%)
  • refactor (重构): 2 次 (14%)
```

---

## 智能洞察生成

### 规则引擎

```javascript
function generateInsights(branchAnalysis) {
  const insights = [];
  
  // 1. 最活跃分支
  const sortedByCommits = Object.entries(branchAnalysis)
    .sort((a, b) => b[1].commits.length - a[1].commits.length);
  
  if (sortedByCommits.length > 0) {
    const [key, data] = sortedByCommits[0];
    insights.push({
      type: 'most_active',
      message: `最活跃分支：${data.branch} (${data.repo}) - ${data.commits.length} 次提交`,
      priority: 'high'
    });
  }
  
  // 2. 代码变更最多
  const sortedByChanges = Object.entries(branchAnalysis)
    .sort((a, b) => {
      const aChanges = a[1].stats.added + a[1].stats.removed;
      const bChanges = b[1].stats.added + b[1].stats.removed;
      return bChanges - aChanges;
    });
  
  if (sortedByChanges.length > 0) {
    const [key, data] = sortedByChanges[0];
    insights.push({
      type: 'most_changes',
      message: `代码变更最多：${data.branch} (+${data.stats.added} -${data.stats.removed})`,
      priority: 'medium'
    });
  }
  
  // 3. 功能分支检测
  for (const [key, data] of Object.entries(branchAnalysis)) {
    if (data.branch.startsWith('feature/') || data.branch.startsWith('feat/')) {
      insights.push({
        type: 'feature_branch',
        message: `功能分支：${data.branch} - 开发中，建议关注进度`,
        priority: 'medium'
      });
    }
  }
  
  // 4. 提交频率异常
  const dailyCommits = {};
  for (const branch of Object.values(branchAnalysis)) {
    for (const commit of branch.commits) {
      const date = commit.committed_date.split('T')[0];
      dailyCommits[date] = (dailyCommits[date] || 0) + 1;
    }
  }
  
  const avgDaily = Object.values(dailyCommits).reduce((a, b) => a + b, 0) / Object.keys(dailyCommits).length;
  for (const [date, count] of Object.entries(dailyCommits)) {
    if (count > avgDaily * 2) {
      insights.push({
        type: 'spike',
        message: `提交高峰：${date} (${count} 次，是平均值的${(count/avgDaily).toFixed(1)}倍)`,
        priority: 'low'
      });
    }
  }
  
  // 5. 代码质量评估
  const avgCommitSize = Object.values(branchAnalysis)
    .flatMap(b => b.commits)
    .reduce((sum, c) => {
      const changes = c.diff?.reduce((s, f) => s + (f.added || 0) + (f.removed || 0), 0) || 0;
      return sum + changes;
    }, 0) / Object.values(branchAnalysis).flatMap(b => b.commits).length;
  
  if (avgCommitSize < 50) {
    insights.push({
      type: 'quality_good',
      message: `代码质量：平均每次提交 ${avgCommitSize.toFixed(0)} 行，粒度合理 ✅`,
      priority: 'low'
    });
  } else if (avgCommitSize > 200) {
    insights.push({
      type: 'quality_warning',
      message: `代码质量：平均每次提交 ${avgCommitSize.toFixed(0)} 行，建议拆分更小的提交 ⚠️`,
      priority: 'medium'
    });
  }
  
  return insights.sort((a, b) => {
    const priority = { high: 3, medium: 2, low: 1 };
    return priority[b.priority] - priority[a.priority];
  });
}
```

### 输出示例

```
💡 洞察与建议

1. **最活跃分支**: `master` (frontend-app) - 15 次提交，主要是用户管理功能开发
2. **代码变更最多**: `main` (backend-api) - +890 行，订单模块是重点
3. **功能分支**: `feature/user-auth` - 认证功能开发中，建议尽快合并
4. **提交高峰**: 04-14 (12 次提交，是平均值的 2.1 倍)
5. **代码质量**: 平均每次提交 +50 行，粒度合理 ✅
```

---

## 性能优化

### 并发控制

```javascript
async function fetchWithConcurrency(items, processor, concurrency = 5) {
  const results = [];
  const executing = [];
  
  for (const item of items) {
    const promise = processor(item).then(result => {
      executing.splice(executing.indexOf(promise), 1);
      return result;
    });
    
    results.push(promise);
    executing.push(promise);
    
    if (executing.length >= concurrency) {
      await Promise.race(executing);
    }
  }
  
  return Promise.all(results);
}
```

### 缓存策略

```javascript
const cache = new Map();

async function cachedRequest(key, fn, ttl = 60000) {
  const cached = cache.get(key);
  
  if (cached && Date.now() - cached.timestamp < ttl) {
    return cached.data;
  }
  
  const data = await fn();
  cache.set(key, { data, timestamp: Date.now() });
  return data;
}
```

---

## 错误处理

### 重试机制

```javascript
async function retry(fn, maxRetries = 3, delay = 1000) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i === maxRetries - 1) throw error;
      
      if (error.message.includes('rate limit')) {
        await sleep(delay * (i + 1));
      } else {
        throw error;
      }
    }
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
```

### 数据验证

```javascript
function validateCommit(commit) {
  const required = ['id', 'message', 'committed_date', 'author'];
  
  for (const field of required) {
    if (!commit[field]) {
      throw new Error(`提交记录缺少必需字段：${field}`);
    }
  }
  
  return true;
}
```
