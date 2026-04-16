---
name: codeup-commit-analyzer
description: 分析阿里云 CodeUp 当前用户在指定时间范围内的代码提交记录，按分支归集并输出分支维度的代码修改摘要文档。使用场景：团队周报/月报、代码审查、工作量统计、项目进度追踪。支持查询所有仓库或指定仓库，默认时间范围为最近 7 天，单次触发输出一个汇总文档。
---

# CodeUp Commit Analyzer

分析阿里云 CodeUp 代码提交记录，按分支维度输出代码修改摘要。

## 配置要求

使用前需要配置阿里云 CodeUp 访问凭证。

### 配置文件 (`~/.openclaw/config/codeup.json`)

```json
{
  "baseUrl": "https://codeup.aliyun.com",
  "accessToken": "your_personal_access_token",
  "defaultOrg": "your_organization_id"
}
```

### 获取 Access Token

1. 登录 https://codeup.aliyun.com
2. 右上角头像 → 个人设置 → 访问令牌
3. 创建个人访问令牌（至少需要：读取仓库、读取提交记录权限）
4. 复制令牌到配置文件

### 环境变量（可选）

```bash
export CODEUP_ACCESS_TOKEN="your_token"
export CODEUP_ORG_ID="your_org"
```

---

## 使用方式

### 基础用法

```bash
# 默认模式：查询所有仓库、最近 7 天、所有作者的提交
openclaw skill run codeup-commit-analyzer --org "your-org-id" --repo "your-repo"

# 指定时间范围
openclaw skill run codeup-commit-analyzer \
  --org "your-org-id" \
  --repo "your-repo" \
  --since "2026-04-01" \
  --until "2026-04-16"

# 指定作者
openclaw skill run codeup-commit-analyzer \
  --org "your-org-id" \
  --repo "your-repo" \
  --author "username"

# 指定仓库（单个或多个）
openclaw skill run codeup-commit-analyzer \
  --org "your-org-id" \
  --repo "repo1,repo2"
```

### 高级用法

```bash
# 查询指定作者今天的提交，输出 Markdown 文件
openclaw skill run codeup-commit-analyzer \
  --org "your-org-id" \
  --repo "your-repo" \
  --author "username" \
  --since "2026-04-16" \
  --until "2026-04-16" \
  --output "markdown"

# 生成飞书文档（待实现）
openclaw skill run codeup-commit-analyzer \
  --org "your-org-id" \
  --output "feishu" \
  --feishu-doc-title "代码提交周报 - 2026-W16"
```

### 参数说明

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `org` | string | ✅ | - | 组织名称/ID |
| `repo` | string | ✅ | - | 仓库名（逗号分隔多个） |
| `author` | string | ❌ | 所有作者 | 作者用户名 |
| `since` | date | ❌ | 7 天前 | 开始日期 (YYYY-MM-DD) |
| `until` | date | ❌ | 今天 | 结束日期 (YYYY-MM-DD) |
| `output` | string | ❌ | markdown | 输出格式 (markdown/feishu) |
| `feishu-doc-title` | string | ❌ | 自动生成 | 飞书文档标题 |

### 输出文件

Markdown 报告默认保存到：`~/.openclaw/workspace/docs/codeup-report-[作者]-[日期].md`

---

## 输出结构

技能输出单个 Markdown 文档，包含以下内容：

### 1. 全局概览
- 总提交数、涉及仓库数、涉及分支数
- 新增/删除代码行数统计

### 2. 分支分布表
- 每个分支的提交数、代码变更统计

### 3. 分支详情（核心部分）
每个分支包含：
- **分支统计**: 提交数、新增/删除行数、修改文件数
- **代码修改摘要**: 
  - 主要修改文件 Top10
  - 主要修改模块（按路径识别）
  - 提交类型分布（feat/fix/refactor/docs/chore）
- **提交记录明细**: 按时间排序的完整提交列表

### 4. 洞察与建议
- 最活跃分支
- 代码变更最多的分支
- 提交节奏分析
- 代码质量评估

---

## 核心逻辑

### 查询流程

```
1. 获取当前用户信息
   ↓
2. 解析仓库列表（全部 or 指定）
   ↓
3. 计算时间范围（默认最近 7 天）
   ↓
4. 采集所有提交记录（当前用户 + 时间范围）
   ↓
5. 按分支归集提交记录
   ↓
6. 分析每个分支的代码变更
   ↓
7. 生成汇总文档（单个文档包含所有分支）
```

### 分支归集规则

- 分支标识：`分支名 (仓库名)`
- 同一分支在不同仓库视为不同分支
- 例如：`master (frontend-app)` 和 `master (backend-api)` 是两个分支

### 代码变更摘要算法

详见 `references/analysis-algorithm.md`

---

## API 依赖

使用阿里云 CodeUp REST API：

| 接口 | 用途 |
|------|------|
| `GET /api/v3/user` | 获取当前用户信息 |
| `GET /api/v3/groups/:id/projects` | 获取组织下仓库列表 |
| `GET /api/v3/projects/:id/repository/commits` | 获取提交记录 |
| `GET /api/v3/projects/:id/repository/commits/:sha/diff` | 获取代码变更详情 |

**认证方式**: HTTP Header `PRIVATE-TOKEN: <access_token>`

**速率限制**: 建议每秒不超过 5 次请求，脚本已内置节流逻辑

---

## 输出示例

详见 `references/output-example.md`

---

## 错误处理

### 常见问题

**1. 认证失败**
```
错误：Invalid access token
解决：检查 codeup.json 中的 accessToken 是否正确
```

**2. 权限不足**
```
错误：Forbidden - Insufficient permissions
解决：确保 Access Token 有读取仓库和提交记录的权限
```

**3. 组织 ID 错误**
```
错误：Organization not found
解决：检查 org 参数是否正确，可从 CodeUp 组织 URL 获取
```

**4. API 速率限制**
```
错误：Rate limit exceeded
解决：脚本已自动重试，等待 60 秒后重试
```

---

## 扩展功能

### 飞书集成

当 `output=feishu` 时，自动创建飞书文档：
- 使用 Feishu Doc API 创建文档
- 标题可自定义（`feishu-doc-title` 参数）
- 默认标题：`代码提交报告（分支维度）- 时间范围`

### 增量分析（待实现）

支持基于上次分析时间，只分析新增提交：
```bash
--incremental true
```

### 趋势对比（待实现）

与上周/上月数据对比：
```bash
--compare-with "last-week"
```

---

## 开发说明

### 目录结构

```
codeup-commit-analyzer/
├── SKILL.md                    # 本文档
├── src/
│   ├── index.js               # 主入口
│   ├── codeup-api.js          # CodeUp API 封装
│   ├── analyzer.js            # 分析引擎
│   └── reporter.js            # 报告生成
├── scripts/
│   └── analyze.js             # 主执行脚本
└── references/
    ├── analysis-algorithm.md  # 分析算法详解
    └── output-example.md      # 输出示例
```

### 测试

```bash
# 单元测试
npm test

# 真实仓库测试
node scripts/analyze.js --org "test-org" --repo "test-repo"
```

---

## 注意事项

1. **敏感信息**: Access Token 需要安全存储，不要提交到版本控制
2. **私有仓库**: 确保 Token 有足够权限访问所有目标仓库
3. **大组织处理**: 仓库多时首次查询可能较慢，已实现并发优化
4. **分支识别**: CodeUp API 返回的提交包含分支信息，无需额外推断
5. **时间范围**: 默认最近 7 天，可根据需要调整

---

*Skill Version: 1.0.0*  
*Last Updated: 2026-04-16*
