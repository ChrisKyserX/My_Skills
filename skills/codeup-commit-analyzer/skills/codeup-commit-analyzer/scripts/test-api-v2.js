#!/usr/bin/env node

/**
 * CodeUp API 测试脚本 V2 - 尝试不同的认证方式
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const CONFIG_PATH = path.join(require('os').homedir(), '.openclaw/config/codeup.json');
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));

// 尝试不同的 API 端点
const API_ENDPOINTS = [
  // 阿里云 CodeUp 企业版 API
  'https://devops.aliyuncs.com',
  // 阿里云 CodeUp 公有云 API  
  'https://codeup.aliyun.com',
  // 尝试使用 openapi 网关
  'https://openapi.aliyun.com'
];

// HTTP 请求（不跟随重定向）
async function request(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      headers: {
        ...headers,
        'User-Agent': 'CodeUp-Test/1.0',
        'Accept': 'application/json'
      },
      timeout: 10000
    }, (res) => {
      // 不跟随重定向，直接返回
      if ([301, 302, 303].includes(res.statusCode)) {
        reject(new Error(`重定向到登录页面：${res.headers.location}`));
        return;
      }
      
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            resolve({ _raw: data });
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 200)}`));
        }
      });
    });
    
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('请求超时 (10 秒)'));
    });
    req.end();
  });
}

async function testAuthMethods() {
  const token = config.accessToken;
  const orgId = config.defaultOrg;
  
  console.log('🔍 测试不同的认证方式和 API 端点\n');
  
  // 测试 1: 使用 PRIVATE-TOKEN header
  console.log('📌 测试 1: PRIVATE-TOKEN header (CodeUp 标准)');
  try {
    const user = await request('https://codeup.aliyun.com/api/v3/user', {
      'PRIVATE-TOKEN': token
    });
    console.log('   ✅ 成功 - 用户:', user.username || user.name);
  } catch (e) {
    console.log('   ❌ 失败:', e.message);
  }
  console.log('');
  
  // 测试 2: 使用 Authorization: Bearer
  console.log('📌 测试 2: Authorization: Bearer');
  try {
    const user = await request('https://codeup.aliyun.com/api/v3/user', {
      'Authorization': `Bearer ${token}`
    });
    console.log('   ✅ 成功 - 用户:', user.username || user.name);
  } catch (e) {
    console.log('   ❌ 失败:', e.message);
  }
  console.log('');
  
  // 测试 3: 使用阿里云 OpenAPI 格式
  console.log('📌 测试 3: 阿里云 OpenAPI 格式');
  try {
    const user = await request('https://devops.aliyuncs.com/api/v3/user', {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    });
    console.log('   ✅ 成功 - 用户:', user.username || user.name);
  } catch (e) {
    console.log('   ❌ 失败:', e.message);
  }
  console.log('');
  
  // 测试 4: 直接使用仓库路径查询提交
  console.log('📌 测试 4: 直接查询仓库提交（不经过用户 API）');
  try {
    const commits = await request(
      `https://codeup.aliyun.com/api/v3/projects/banniu-plugin-html/repository/commits?per_page=5`,
      {
        'PRIVATE-TOKEN': token
      }
    );
    console.log('   ✅ 成功 - 提交数:', Array.isArray(commits) ? commits.length : '未知');
  } catch (e) {
    console.log('   ❌ 失败:', e.message);
  }
  console.log('');
  
  console.log('💡 建议:');
  console.log('   1. 确认 Token 是否有效（在 CodeUp 个人设置中重新生成）');
  console.log('   2. 确认 Token 权限（需要读取仓库和提交记录）');
  console.log('   3. 检查是否需要使用企业版 API 端点');
  console.log('   4. 可能需要配置 Cookie 或 Session 认证');
}

testAuthMethods().catch(console.error);
