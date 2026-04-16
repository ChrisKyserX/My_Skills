#!/usr/bin/env node

/**
 * CodeUp API 测试脚本
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const CONFIG_PATH = path.join(require('os').homedir(), '.openclaw/config/codeup.json');

// 加载配置
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
console.log('✅ 配置文件加载成功\n');
console.log('Base URL:', config.baseUrl);
console.log('Org ID:', config.defaultOrg);
console.log('Token:', config.accessToken.substring(0, 10) + '...\n');

// HTTP 请求（跟随重定向）
async function request(url, headers = {}, maxRedirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      headers: {
        ...headers,
        'User-Agent': 'CodeUp-Test/1.0',
        'Accept': 'application/json'
      }
    }, (res) => {
      // 跟随重定向
      if ([301, 302, 303].includes(res.statusCode) && maxRedirects > 0 && res.headers.location) {
        const redirectUrl = new URL(res.headers.location, url).href;
        console.log(`   ↪ 重定向到：${redirectUrl}`);
        request(redirectUrl, headers, maxRedirects - 1).then(resolve).catch(reject);
        return;
      }
      
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log(`   ← HTTP ${res.statusCode}`);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const json = JSON.parse(data);
            resolve(json);
          } catch (e) {
            resolve(data);
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 200)}`));
        }
      });
    });
    
    req.on('error', reject);
    req.end();
  });
}

async function test() {
  const token = config.accessToken;
  const baseUrl = config.baseUrl;
  const orgId = config.defaultOrg;
  
  // 测试 1: 获取当前用户
  console.log('📌 测试 1: 获取当前用户信息');
  try {
    const user = await request(`${baseUrl}/api/v3/user`, { 'PRIVATE-TOKEN': token });
    console.log('   ✅ 成功');
    console.log('   用户:', user.name || user.username, `(${user.email || user.username})`);
    console.log('   ID:', user.id, '\n');
  } catch (e) {
    console.log('   ❌ 失败:', e.message, '\n');
  }
  
  // 测试 2: 获取组织下的仓库
  console.log('📌 测试 2: 获取组织仓库列表');
  try {
    const repos = await request(`${baseUrl}/api/v4/groups/${orgId}/projects?per_page=5`, { 'PRIVATE-TOKEN': token });
    console.log('   ✅ 成功');
    console.log('   仓库数量:', Array.isArray(repos) ? repos.length : '未知');
    if (Array.isArray(repos) && repos.length > 0) {
      console.log('   示例仓库:');
      repos.slice(0, 3).forEach(r => {
        console.log(`     - ${r.path_with_namespace || r.name}`);
      });
    }
    console.log('');
  } catch (e) {
    console.log('   ❌ 失败:', e.message, '\n');
  }
  
  // 测试 3: 获取指定仓库的提交
  console.log('📌 测试 3: 获取 banniu-plugin-html 仓库的提交');
  const repoPath = 'banniu-plugin-html';
  try {
    const commits = await request(
      `${baseUrl}/api/v4/projects/${encodeURIComponent(repoPath)}/repository/commits?per_page=5`,
      { 'PRIVATE-TOKEN': token }
    );
    console.log('   ✅ 成功');
    console.log('   提交数量:', Array.isArray(commits) ? commits.length : '未知');
    if (Array.isArray(commits) && commits.length > 0) {
      console.log('   最近提交:');
      commits.slice(0, 3).forEach(c => {
        const date = new Date(c.committed_date).toLocaleString('zh-CN');
        console.log(`     - ${c.message.substring(0, 50)} (${date})`);
      });
    }
    console.log('');
  } catch (e) {
    console.log('   ❌ 失败:', e.message, '\n');
  }
  
  // 测试 4: 获取提交的差异
  console.log('📌 测试 4: 获取提交差异');
  try {
    const commits = await request(
      `${baseUrl}/api/v4/projects/${encodeURIComponent(repoPath)}/repository/commits?per_page=1`,
      { 'PRIVATE-TOKEN': token }
    );
    
    if (Array.isArray(commits) && commits.length > 0) {
      const sha = commits[0].id;
      console.log(`   使用提交：${sha.substring(0, 10)}...`);
      
      const diff = await request(
        `${baseUrl}/api/v4/projects/${encodeURIComponent(repoPath)}/repository/commits/${sha}/diff`,
        { 'PRIVATE-TOKEN': token }
      );
      
      console.log('   ✅ 成功');
      console.log('   变更文件数:', Array.isArray(diff) ? diff.length : '未知');
      if (Array.isArray(diff) && diff.length > 0) {
        console.log('   文件示例:');
        diff.slice(0, 3).forEach(f => {
          console.log(`     - ${f.path} (+${f.diff?.split('\n').filter(l => l.startsWith('+')).length || 0} -${f.diff?.split('\n').filter(l => l.startsWith('-')).length || 0})`);
        });
      }
    }
    console.log('');
  } catch (e) {
    console.log('   ❌ 失败:', e.message, '\n');
  }
  
  console.log('✅ 测试完成');
}

test().catch(console.error);
