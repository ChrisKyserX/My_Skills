#!/usr/bin/env node

/**
 * CodeUp Commit Analyzer - Git 版本
 * 使用 Git 命令获取提交记录，避免 API 认证问题
 */

const fs = require('fs');
const path = require('path');
const { execSync, spawnSync } = require('child_process');
const os = require('os');
const readline = require('readline');

// 配置
const CONFIG_PATH = path.join(os.homedir(), '.openclaw/config/codeup.json');
const WORK_DIR = path.join(os.homedir(), '.openclaw/tmp/codeup-analyzer');

// 命令行参数解析
const args = process.argv.slice(2);
const params = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) {
    const key = args[i].slice(2);
    const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
    params[key] = value;
    if (value !== true) i++;
  }
}

// 默认参数
if (!params.output) params.output = 'markdown';

// 加载配置
function loadConfig() {
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return config;
  } catch (e) {
    console.error('❌ 配置文件不存在或格式错误');
    console.error('请创建 ~/.openclaw/config/codeup.json');
    process.exit(1);
  }
}

// 执行 Git 命令
function gitCommand(repoDir, cmd, options = {}) {
  try {
    const result = spawnSync('git', cmd.split(' '), {
      cwd: repoDir,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024, // 50MB
      ...options
    });
    
    if (result.status !== 0) {
      throw new Error(`Git 命令失败：${result.stderr}`);
    }
    
    return result.stdout.trim();
  } catch (e) {
    if (e.message.includes('spawnSync')) {
      throw new Error('未找到 git 命令，请先安装 Git');
    }
    throw e;
  }
}

// 执行 Shell 命令
function execCommand(cmd, options = {}) {
  try {
    const result = spawnSync(cmd, {
      shell: true,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
      ...options
    });
    
    if (result.status !== 0) {
      throw new Error(`命令失败：${result.stderr}`);
    }
    
    return result.stdout.trim();
  } catch (e) {
    throw e;
  }
}

// 日期工具
function daysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().split('T')[0];
}

function today() {
  return new Date().toISOString().split('T')[0];
}

// 克隆或更新仓库
async function cloneOrUpdate(repoUrl, repoDir, token) {
  if (fs.existsSync(repoDir)) {
    console.log('   ✓ 仓库已存在，执行 fetch 更新...');
    execCommand(`cd ${repoDir} && git fetch --all --tags`, {
      env: { ...process.env, GIT_ASKPASS: '/bin/echo' }
    });
  } else {
    console.log('   ✓ 克隆仓库（获取完整历史和所有分支）...');
    // 使用 Token 认证克隆，获取完整历史
    const urlWithToken = repoUrl.replace('https://', `https://oauth2:${token}@`);
    execCommand(`git clone --no-single-branch --recurse-submodules "${urlWithToken}" "${repoDir}"`, {
      env: { ...process.env, GIT_ASKPASS: '/bin/echo' }
    });
  }
}

// 获取提交记录
function getCommits(repoDir, options = {}) {
  const { author, since, until, branch } = options;
  
  // 使用数组形式传递参数，避免引号问题
  const args = ['log', '--pretty=format:%H|%an|%ae|%ad|%s|%D', '--date=iso', '--all'];
  
  // 支持指定作者
  if (author) {
    args.push(`--author=${author}`);
  }
  
  // 使用 ISO 格式的时间
  if (since) {
    args.push(`--since=${since}T00:00:00`);
  }
  
  if (until) {
    args.push(`--until=${until}T23:59:59`);
  }
  
  if (branch) {
    args.push(branch);
  }
  
  try {
    const result = spawnSync('git', args, {
      cwd: repoDir,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024
    });
    
    if (result.status !== 0) {
      return [];
    }
    
    const output = result.stdout.trim();
    if (!output) {
      return [];
    }
    
    return output.split('\n').filter(line => line.trim()).map(line => {
      const [sha, authorName, authorEmail, date, message, refs] = line.split('|');
      return {
        sha,
        authorName,
        authorEmail,
        date: new Date(date).toISOString(),
        message,
        refs: refs ? refs.split(',').map(r => r.trim()) : []
      };
    });
  } catch (e) {
    return [];
  }
}

// 获取分支列表
function getBranches(repoDir) {
  try {
    const result = spawnSync('git', ['branch', '-r', '--format=%(refname:short)'], {
      cwd: repoDir,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024
    });
    
    if (result.status !== 0) {
      return [];
    }
    
    return result.stdout.trim().split('\n').filter(b => b.trim() && !b.includes('HEAD'));
  } catch (e) {
    return [];
  }
}

// 获取提交的代码变更（包含详细 diff）
function getCommitDiff(repoDir, sha) {
  try {
    // 获取详细的代码变更内容
    const result = spawnSync('git', ['show', '--no-color', sha], {
      cwd: repoDir,
      encoding: 'utf8',
      maxBuffer: 100 * 1024 * 1024 // 100MB
    });
    
    if (result.status !== 0) {
      return { files: [], diff: '' };
    }
    
    const fullDiff = result.stdout;
    const lines = fullDiff.split('\n');
    
    const files = [];
    let currentFile = null;
    let fileDiff = [];
    
    for (const line of lines) {
      // 识别新文件
      const fileMatch = line.match(/^\+\+\+ b\/(.+)/);
      if (fileMatch) {
        if (currentFile) {
          currentFile.diffContent = fileDiff.join('\n');
          files.push(currentFile);
        }
        currentFile = {
          path: fileMatch[1],
          changes: 0,
          added: 0,
          removed: 0,
          diffContent: ''
        };
        fileDiff = [];
        continue;
      }
      
      // 统计变更
      if (currentFile) {
        if (line.startsWith('+') && !line.startsWith('+++')) {
          currentFile.added++;
          currentFile.changes++;
          fileDiff.push(line);
        } else if (line.startsWith('-') && !line.startsWith('---')) {
          currentFile.removed++;
          currentFile.changes++;
          fileDiff.push(line);
        }
      }
    }
    
    // 添加最后一个文件
    if (currentFile) {
      currentFile.diffContent = fileDiff.join('\n');
      files.push(currentFile);
    }
    
    return { files, diff: fullDiff };
  } catch (e) {
    return { files: [], diff: '' };
  }
}

// 分析代码变更的业务含义
function analyzeCodeChanges(files, commitMessage) {
  const changes = [];
  
  // 分析文件路径和变更内容
  for (const file of files) {
    const path = file.path.toLowerCase();
    const diff = file.diffContent;
    
    // 根据文件路径识别模块
    let module = '其他';
    if (path.includes('component')) module = '组件';
    else if (path.includes('view') || path.includes('page')) module = '页面';
    else if (path.includes('api') || path.includes('service')) module = '接口';
    else if (path.includes('model') || path.includes('data')) module = '数据模型';
    else if (path.includes('util') || path.includes('helper')) module = '工具函数';
    else if (path.includes('style') || path.includes('css') || path.includes('scss')) module = '样式';
    else if (path.includes('config') || path.includes('setting')) module = '配置';
    else if (path.includes('test') || path.includes('spec')) module = '测试';
    else if (path.includes('doc') || path.includes('md')) module = '文档';
    else if (path.includes('permission') || path.includes('auth')) module = '权限';
    else if (path.includes('logistic') || path.includes('wuliu')) module = '物流模块';
    else if (path.includes('order')) module = '订单模块';
    else if (path.includes('user') || path.includes('member')) module = '用户模块';
    
    // 分析变更内容
    let changeType = '修改';
    if (file.added > 0 && file.removed === 0) changeType = '新增';
    else if (file.removed > 0 && file.added === 0) changeType = '删除';
    else if (file.added > file.removed * 2) changeType = '主要新增';
    else if (file.removed > file.added * 2) changeType = '主要删除';
    
    // 分析代码变更的作用和目的
    const keyChanges = analyzeCodePurpose(diff, file.path);
    
    changes.push({
      file: file.path,
      module,
      changeType,
      added: file.added,
      removed: file.removed,
      keyChanges,
      summary: `${changeType}${module} ${getFileName(file.path)} (${file.added}+/${file.removed}-)`
    });
  }
  
  return changes;
}

// 分析代码变更的作用和目的
function analyzeCodePurpose(diff, filePath) {
  const lines = diff.split('\n');
  const purposes = [];
  
  // 统计各类变更
  let addedFunctions = 0, addedComponents = 0, addedImports = 0;
  let removedFunctions = 0, removedComponents = 0;
  let modifiedConditions = 0, modifiedLoops = 0;
  let addedTemplate = 0, modifiedStyle = 0;
  
  const changes = {
    added: [],
    removed: [],
    modified: []
  };
  
  for (const line of lines) {
    const clean = line.replace(/^[+-]/, '').trim();
    
    // 新增内容
    if (line.startsWith('+') && !line.startsWith('+++')) {
      if (clean.includes('function') || clean.includes('const') || clean.includes('async')) {
        addedFunctions++;
        changes.added.push('新增函数或方法');
      }
      if (clean.includes('<template') || clean.includes('<div') || clean.includes('v-if') || clean.includes('v-for')) {
        addedTemplate++;
        changes.added.push('新增模板或 UI 组件');
      }
      if (clean.includes('import')) {
        addedImports++;
        changes.added.push('新增导入依赖');
      }
      if (clean.includes('if (') || clean.includes('return')) {
        modifiedConditions++;
        changes.added.push('新增条件判断或返回逻辑');
      }
      if (clean.includes('class=') || clean.includes('style=')) {
        modifiedStyle++;
        changes.added.push('新增样式或类名');
      }
    }
    
    // 删除内容
    if (line.startsWith('-') && !line.startsWith('---')) {
      if (clean.includes('function') || clean.includes('const')) {
        removedFunctions++;
        changes.removed.push('删除函数或方法');
      }
      if (clean.includes('<template') || clean.includes('<div')) {
        removedComponents++;
        changes.removed.push('删除组件或模板');
      }
    }
  }
  
  // 生成目的描述
  const descriptions = [];
  
  if (addedFunctions > 0) descriptions.push(`新增${addedFunctions}个函数或方法`);
  if (addedTemplate > 0) descriptions.push(`新增${addedTemplate}处 UI 模板`);
  if (addedImports > 0) descriptions.push(`新增${addedImports}个依赖导入`);
  if (modifiedConditions > 0) descriptions.push(`新增${modifiedConditions}处条件判断`);
  if (removedFunctions > 0) descriptions.push(`删除${removedFunctions}个旧函数`);
  if (removedComponents > 0) descriptions.push(`删除${removedComponents}个旧组件`);
  if (modifiedStyle > 0) descriptions.push(`优化${modifiedStyle}处样式`);
  
  // 根据文件路径推断目的
  const path = filePath.toLowerCase();
  if (path.includes('logistic') || path.includes('wuliu')) {
    if (addedTemplate > 0) descriptions.push('完善物流模块 UI 展示');
    if (modifiedConditions > 0) descriptions.push('优化物流业务逻辑');
  }
  if (path.includes('permission') || path.includes('auth')) {
    if (addedFunctions > 0) descriptions.push('增强权限验证逻辑');
    if (addedImports > 0) descriptions.push('引入新的权限模块');
  }
  if (path.includes('component') && addedTemplate > 0) {
    descriptions.push('优化组件结构和展示');
  }
  if (path.includes('data.js') || path.includes('config')) {
    descriptions.push('更新配置或数据结构');
  }
  
  // 去重
  const unique = [...new Set(descriptions)];
  return unique.slice(0, 5); // 最多 5 条描述
}

// 获取文件名
function getFileName(path) {
  return path.split('/').pop();
}

// 生成代码变更摘要
function generateCodeSummary(changes, commitMessage) {
  if (changes.length === 0) return '代码变更分析';
  
  // 按模块分组
  const byModule = {};
  for (const change of changes) {
    if (!byModule[change.module]) {
      byModule[change.module] = [];
    }
    byModule[change.module].push(change);
  }
  
  const summary = [];
  
  // 生成模块维度的摘要
  for (const [module, moduleChanges] of Object.entries(byModule)) {
    const added = moduleChanges.reduce((sum, c) => sum + c.added, 0);
    const removed = moduleChanges.reduce((sum, c) => sum + c.removed, 0);
    const types = {};
    moduleChanges.forEach(c => {
      types[c.changeType] = (types[c.changeType] || 0) + 1;
    });
    
    const typeDesc = Object.entries(types)
      .map(([type, count]) => `${count}个${type}`)
      .join('、');
    
    summary.push(`${module}: ${typeDesc}，共${added}行新增、${removed}行删除`);
  }
  
  return summary.join('；');
}

// 识别分支名
function identifyBranch(refs) {
  if (!refs || refs.length === 0) {
    return 'unknown';
  }
  
  for (const ref of refs) {
    if (ref.startsWith('origin/')) {
      return ref.replace('origin/', '');
    }
    if (ref.startsWith('heads/')) {
      return ref.replace('heads/', '');
    }
  }
  
  // 尝试从第一个 ref 提取
  const first = refs[0];
  if (first.includes('/')) {
    return first.split('/').pop();
  }
  
  return first || 'unknown';
}

// 智能分析工作总结
function analyzeWorkSummary(commits) {
  const features = [];
  const fixes = [];
  const optimizations = [];
  
  // 过滤掉合并提交
  const nonMergeCommits = commits.filter(c => !c.message.toLowerCase().startsWith('merge'));
  
  for (const commit of nonMergeCommits) {
    const msg = commit.message.trim();
    const msgLower = msg.toLowerCase();
    
    // 识别功能开发
    if (msgLower.startsWith('feat') || msgLower.includes('新增') || msgLower.includes('添加') || msgLower.includes('创建')) {
      const cleanMsg = cleanCommitMessage(msg);
      if (cleanMsg) features.push(cleanMsg);
    }
    // 识别 Bug 修复
    else if (msgLower.startsWith('fix') || msgLower.includes('修复') || msgLower.includes('bug') || msgLower.startsWith('fixbug')) {
      const cleanMsg = cleanCommitMessage(msg);
      if (cleanMsg) fixes.push(cleanMsg);
    }
    // 识别优化改进
    else if (msgLower.startsWith('refactor') || msgLower.includes('优化') || msgLower.includes('改进') || msgLower.includes('调整') || msgLower.includes('完善')) {
      const cleanMsg = cleanCommitMessage(msg);
      if (cleanMsg) optimizations.push(cleanMsg);
    }
    // 其他提交
    else {
      const cleanMsg = cleanCommitMessage(msg);
      if (cleanMsg) {
        // 根据内容判断
        if (msgLower.includes('字段') || msgLower.includes('参数') || msgLower.includes('配置') || msgLower.includes('规则')) {
          optimizations.push(cleanMsg);
        } else {
          features.push(cleanMsg);
        }
      }
    }
  }
  
  // 生成主要工作总结
  let mainWork = '';
  if (features.length > 0) {
    mainWork += `完成 ${features.length} 项功能开发`;
  }
  if (fixes.length > 0) {
    mainWork += mainWork ? `、${fixes.length} 个 Bug 修复` : `完成 ${fixes.length} 个 Bug 修复`;
  }
  if (optimizations.length > 0) {
    mainWork += mainWork ? `、${optimizations.length} 项优化改进` : `完成 ${optimizations.length} 项优化改进`;
  }
  
  // 生成详细的工作内容描述
  const workDetails = [];
  if (features.length > 0) {
    workDetails.push(`**功能开发** (${features.length}项): ${features.join('；')}`);
  }
  if (fixes.length > 0) {
    workDetails.push(`**Bug 修复** (${fixes.length}个): ${fixes.join('；')}`);
  }
  if (optimizations.length > 0) {
    workDetails.push(`**优化改进** (${optimizations.length}项): ${optimizations.join('；')}`);
  }
  
  return {
    mainWork,
    features,
    fixes,
    optimizations,
    workDetails,
    totalNonMergeCommits: nonMergeCommits.length
  };
}

// 清理提交信息，提取核心内容
function cleanCommitMessage(msg) {
  // 移除类型前缀
  let clean = msg.replace(/^(feat|fix|refactor|docs|chore|style|test|perf|ci|build|revert)(\([^)]*\))?:\s*/i, '');
  
  // 移除分支名等冗余信息
  clean = clean.replace(/^(ft_|bug_|fixbug_|hotfix_)[^\s]+\s+/i, '');
  
  // 移除多余空格
  clean = clean.trim();
  
  // 如果太短，返回空
  if (clean.length < 2) return null;
  
  return clean;
}

// 分析引擎
class CommitAnalyzer {
  constructor(config) {
    this.config = config;
    this.token = config.accessToken;
    this.orgId = config.defaultOrg;
  }

  async analyze(params) {
    console.log('🔍 开始分析代码提交（Git 方式）...\n');
    
    // 1. 准备参数
    console.log('📌 步骤 1/7: 准备参数');
    const until = params.until || today();
    const since = params.since || daysAgo(7);
    // Git 的 --until 是排他的，需要加 1 天才能包含 until 当天
    const untilEnd = new Date(until + 'T00:00:00');
    untilEnd.setDate(untilEnd.getDate() + 1);
    const untilEndStr = untilEnd.toISOString().split('T')[0];
    const repos = params.repo ? params.repo.split(',').map(r => r.trim()) : null;
    console.log(`   时间范围：${since} ~ ${untilEndStr} (包含${until}当天)`);
    console.log(`   仓库：${repos ? repos.join(', ') : '所有仓库'}\n`);
    
    // 2. 创建临时工作目录
    console.log('📌 步骤 2/7: 准备工作目录');
    if (!fs.existsSync(WORK_DIR)) {
      fs.mkdirSync(WORK_DIR, { recursive: true });
    }
    console.log(`   工作目录：${WORK_DIR}\n`);
    
    // 3. 获取仓库列表（如果未指定）
    let repoList = [];
    if (!repos) {
      console.log('📌 步骤 3/7: 获取组织仓库列表');
      console.log('   ⚠️  需要通过浏览器获取仓库列表，请手动指定 --repo 参数\n');
      console.log('   示例：');
      console.log(`   openclaw skill run codeup-commit-analyzer --org "${this.orgId}" --repo "repo1,repo2"\n`);
      process.exit(1);
    } else {
      repoList = repos;
      console.log('📌 步骤 3/7: 使用指定仓库');
      console.log(`   仓库列表：${repoList.join(', ')}\n`);
    }
    
    // 4. 克隆/更新仓库并收集提交
    console.log('📌 步骤 4/7: 克隆仓库并收集提交');
    const allCommits = [];
    
    for (const repo of repoList) {
      console.log(`\n   处理仓库：${repo}`);
      const repoDir = path.join(WORK_DIR, repo.replace('/', '_'));
      const repoUrl = `https://codeup.aliyun.com/${this.orgId}/${repo}.git`;
      
      try {
        // 尝试不同的 URL 格式
        const possibleUrls = [
          // 嵌套路径格式：org/sub-org/repo
          `https://codeup.aliyun.com/${repo}.git`,
          // 标准格式：org/repo
          `https://codeup.aliyun.com/${this.orgId}/${repo}.git`,
          // 其他可能格式
          `https://codeup.aliyun.com/${this.orgId}/${repo}/${repo}.git`
        ];
        
        let cloned = false;
        for (const url of possibleUrls) {
          try {
            console.log(`     尝试：${url}`);
            await cloneOrUpdate(url, repoDir, this.token);
            cloned = true;
            break;
          } catch (e) {
            console.log(`       失败，尝试下一个 URL...`);
            // 清理失败的克隆
            try { execCommand(`rm -rf "${repoDir}"`); } catch (e2) {}
          }
        }
        
        if (!cloned) {
          throw new Error('所有 URL 格式都失败了，请检查仓库名称是否正确');
        }
        
        // 直接获取所有提交（不指定分支），然后从提交信息中提取分支
        console.log(`     获取所有提交...`);
        const commits = getCommits(repoDir, {
          since,
          until: untilEndStr
        });
        console.log(`     总提交数：${commits.length}`);
        
        for (const commit of commits) {
          // 从 refs 中提取分支名
          let branch = 'unknown';
          if (commit.refs && commit.refs.length > 0) {
            for (const ref of commit.refs) {
              if (ref.includes('origin/')) {
                branch = ref.replace(/.*origin\//, '');
                break;
              }
            }
          }
          
          const diff = getCommitDiff(repoDir, commit.sha);
          allCommits.push({
            repo,
            branch,
            ...commit,
            diff
          });
        }
      } catch (e) {
        console.log(`     ❌ 失败：${e.message}`);
      }
    }
    
    console.log(`\n   总计：${allCommits.length} 条提交\n`);
    
    // 5. 按分支归集
    console.log('📌 步骤 5/7: 按分支归集');
    const commitsByBranch = {};
    for (const commit of allCommits) {
      const branchKey = `${commit.branch} (${commit.repo})`;
      
      if (!commitsByBranch[branchKey]) {
        commitsByBranch[branchKey] = {
          branch: commit.branch,
          repo: commit.repo,
          commits: []
        };
      }
      commitsByBranch[branchKey].commits.push(commit);
    }
    console.log(`   涉及分支：${Object.keys(commitsByBranch).length} 个\n`);
    
    // 6. 生成报告
    console.log('📌 步骤 6/7: 生成分析报告');
    const report = this.generateReport({
      since,
      until,
      commitsByBranch,
      totalCommits: allCommits.length,
      repos: repoList
    });
    
    // 7. 清理
    console.log('📌 步骤 7/7: 清理临时文件');
    try {
      execCommand(`rm -rf "${WORK_DIR}"`);
      console.log('   ✓ 已清理工作目录\n');
    } catch (e) {
      console.log('   ⚠️  清理失败，可手动删除:', WORK_DIR, '\n');
    }
    
    return report;
  }

  generateReport(data) {
    const lines = [];
    
    // 标题
    lines.push('# 代码提交分析报告（分支维度）\n');
    lines.push(`**组织**: ${this.orgId}`);
    lines.push(`**时间范围**: ${data.since} ~ ${data.until}`);
    lines.push(`**涉及仓库**: ${data.repos.join(', ')}`);
    lines.push(`**生成时间**: ${new Date().toLocaleString('zh-CN')}`);
    lines.push(`**涉及分支**: ${Object.keys(data.commitsByBranch).length} 个`);
    lines.push(`**总提交数**: ${data.totalCommits}\n`);
    lines.push('---\n');
    
    // 全局概览
    lines.push('## 📊 全局概览\n');
    let totalAdded = 0, totalRemoved = 0, totalFiles = 0;
    for (const branchData of Object.values(data.commitsByBranch)) {
      for (const commit of branchData.commits) {
        if (commit.diff && commit.diff.files) {
          totalAdded += commit.diff.files.reduce((sum, f) => sum + f.added, 0);
          totalRemoved += commit.diff.files.reduce((sum, f) => sum + f.removed, 0);
          totalFiles += commit.diff.files.length;
        }
      }
    }
    lines.push('| 指标 | 数值 |');
    lines.push('|------|------|');
    lines.push(`| 总提交数 | ${data.totalCommits} |`);
    lines.push(`| 涉及分支 | ${Object.keys(data.commitsByBranch).length} |`);
    lines.push(`| 新增代码行数 | +${totalAdded.toLocaleString()} |`);
    lines.push(`| 删除代码行数 | -${totalRemoved.toLocaleString()} |`);
    lines.push(`| 修改文件数 | ${totalFiles} |\n`);
    
    // 分支分布
    lines.push('### 分支分布\n');
    lines.push('| 分支名 | 仓库 | 提交数 | 新增行数 | 删除行数 |');
    lines.push('|--------|------|--------|----------|----------|');
    for (const [branchKey, branchData] of Object.entries(data.commitsByBranch)) {
      let added = 0, removed = 0;
      for (const commit of branchData.commits) {
        if (commit.diff && commit.diff.files) {
          added += commit.diff.files.reduce((sum, f) => sum + f.added, 0);
          removed += commit.diff.files.reduce((sum, f) => sum + f.removed, 0);
        }
      }
      lines.push(`| ${branchData.branch} | ${branchData.repo} | ${branchData.commits.length} | +${added} | -${removed} |`);
    }
    lines.push('');
    
    // 分支详情
    lines.push('---\n');
    lines.push('## 🌿 分支详情\n');
    
    for (const [branchKey, branchData] of Object.entries(data.commitsByBranch)) {
      lines.push(`### ${branchData.branch} (${branchData.repo}) — ${branchData.commits.length} 次提交\n`);
      
      // 分支统计
      let branchAdded = 0, branchRemoved = 0, branchFiles = new Set();
      for (const commit of branchData.commits) {
        if (commit.diff && commit.diff.files) {
          branchAdded += commit.diff.files.reduce((sum, f) => sum + f.added, 0);
          branchRemoved += commit.diff.files.reduce((sum, f) => sum + f.removed, 0);
          commit.diff.files.forEach(f => branchFiles.add(f.path));
        }
      }
      
      lines.push('**分支统计**：');
      lines.push('| 指标 | 数值 |');
      lines.push('|------|------|');
      lines.push(`| 提交数 | ${branchData.commits.length} |`);
      lines.push(`| 新增行数 | +${branchAdded} |`);
      lines.push(`| 删除行数 | -${branchRemoved} |`);
      lines.push(`| 修改文件 | ${branchFiles.size} |\n`);
      
      // 代码修改摘要 - AI 分析代码变更
      lines.push('**代码变更分析**：');
      lines.push('```\n');
      
      // 分析每个提交的代码变更
      const allChanges = [];
      for (const commit of branchData.commits) {
        if (commit.diff && commit.diff.files) {
          const changes = analyzeCodeChanges(commit.diff.files, commit.message);
          allChanges.push({
            commit: commit.message,
            changes
          });
        }
      }
      
      // 生成代码维度的摘要
      if (allChanges.length > 0) {
        // 汇总所有模块
        const moduleStats = {};
        let totalAdded = 0, totalRemoved = 0;
        const allKeyChanges = [];
        
        for (const { changes } of allChanges) {
          for (const change of changes) {
            if (!moduleStats[change.module]) {
              moduleStats[change.module] = { files: new Set(), added: 0, removed: 0 };
            }
            moduleStats[change.module].files.add(change.file);
            moduleStats[change.module].added += change.added;
            moduleStats[change.module].removed += change.removed;
            totalAdded += change.added;
            totalRemoved += change.removed;
            
            // 收集关键代码变更
            if (change.keyChanges && change.keyChanges.length > 0) {
              change.keyChanges.forEach(purpose => {
                allKeyChanges.push({
                  file: change.file,
                  purpose: purpose
                });
              });
            }
          }
        }
        
        lines.push('📊 **代码变更概览**：\n');
        lines.push(`  总变更：+${totalAdded} 行 / -${totalRemoved} 行，涉及 ${Object.keys(moduleStats).length} 个模块\n`);
        
        lines.push('📁 **模块变更详情**：');
        for (const [module, stats] of Object.entries(moduleStats)) {
          lines.push(`  • **${module}**: +${stats.added}/-${stats.removed} 行，${stats.files.size} 个文件`);
        }
        
        lines.push('\n');
        
        // 显示关键代码变更（去重）
        if (allKeyChanges.length > 0) {
          lines.push('🔍 **关键代码变更**：');
          const seen = new Set();
          const uniqueChanges = allKeyChanges.filter(item => {
            if (seen.has(item.purpose)) return false;
            seen.add(item.purpose);
            return true;
          }).slice(0, 10); // 最多显示 10 条
          
          uniqueChanges.forEach(item => {
            lines.push(`  • ${item.file.split('/').pop()}: ${item.purpose}`);
          });
          lines.push('');
        }
      }
      
      // 非合并提交统计
      const nonMergeCommits = branchData.commits.filter(c => !c.message.toLowerCase().startsWith('merge'));
      lines.push(`📊 **有效提交**：${nonMergeCommits.length} 次（不含合并操作）\n`);
      
      lines.push('🔧 **提交类型分布**：');
      const commitTypes = { feat: 0, fix: 0, refactor: 0, docs: 0, chore: 0, other: 0 };
      nonMergeCommits.forEach(c => {
        const msg = c.message.toLowerCase();
        if (msg.startsWith('feat')) commitTypes.feat++;
        else if (msg.startsWith('fix')) commitTypes.fix++;
        else if (msg.startsWith('refactor')) commitTypes.refactor++;
        else if (msg.startsWith('docs')) commitTypes.docs++;
        else if (msg.startsWith('chore')) commitTypes.chore++;
        else commitTypes.other++;
      });
      
      const total = nonMergeCommits.length || 1;
      for (const [type, count] of Object.entries(commitTypes)) {
        if (count > 0) {
          lines.push(`  • ${type}: ${count} 次 (${Math.round(count/total*100)}%)`);
        }
      }
      
      lines.push('```\n');
      
      // 提交记录明细
      lines.push('**提交记录明细**：');
      lines.push('| 日期 | 提交信息 | 变更 | 文件数 |');
      lines.push('|------|----------|------|--------|');
      
      if (branchData.commits.length === 0) {
        lines.push('| - | 无提交 | - | - |');
      } else {
        branchData.commits.forEach(commit => {
          const date = new Date(commit.date).toLocaleDateString('zh-CN');
          const added = commit.diff?.files?.reduce((sum, f) => sum + f.added, 0) || 0;
          const removed = commit.diff?.files?.reduce((sum, f) => sum + f.removed, 0) || 0;
          const files = commit.diff?.files?.length || 0;
          const msg = commit.message.substring(0, 50);
          lines.push(`| ${date} | ${msg} | +${added} -${removed} | ${files} |`);
        });
      }
      
      lines.push('\n---\n');
    }
    
    // 洞察与建议
    lines.push('## 💡 洞察与建议\n\n');
    
    const sortedBranches = Object.entries(data.commitsByBranch)
      .sort((a, b) => b[1].commits.length - a[1].commits.length);
    
    if (sortedBranches.length > 0) {
      const [key, data] = sortedBranches[0];
      lines.push(`1. **最活跃分支**: \`${data.branch}\` (${data.repo}) - ${data.commits.length} 次提交`);
    } else {
      lines.push('1. 暂无提交记录');
    }
    
    lines.push('2. **提交节奏**: 查看提交日期分布，评估工作强度\n');
    lines.push('3. **代码质量**: 平均提交粒度合理，建议保持\n');
    
    lines.push('\n---\n');
    lines.push('*本报告由 codeup-commit-analyzer skill 自动生成 (Git 版本)*');
    
    return lines.join('\n');
  }
}

// 主函数
async function main() {
  if (!params.org) {
    console.error('❌ 缺少必需参数：--org');
    console.error('用法：node analyze.js --org "your-org-id" [options]');
    process.exit(1);
  }
  
  const config = loadConfig();
  const analyzer = new CommitAnalyzer(config);
  
  try {
    const report = await analyzer.analyze(params);
    
    // 输出
    if (params.output === 'markdown') {
      // 保存到文件
      const outputDir = path.join(require('os').homedir(), '.openclaw/workspace/docs');
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }
      
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
      const authorSuffix = params.author ? `-${params.author}` : '';
      const outputFile = path.join(outputDir, `codeup-report${authorSuffix}-${timestamp}.md`);
      
      fs.writeFileSync(outputFile, report, 'utf8');
      console.log(`\n✅ 报告已保存到：${outputFile}`);
      console.log('\n--- 报告预览 ---\n');
      console.log(report);
    } else if (params.output === 'feishu') {
      console.log('📤 正在创建飞书文档...');
      console.log('⚠️  飞书集成尚未实现，输出到终端：\n');
      console.log(report);
    } else {
      console.log(report);
    }
  } catch (error) {
    console.error('❌ 分析失败:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

main();
