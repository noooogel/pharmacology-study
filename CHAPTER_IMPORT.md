# 章节 JSON 增量导入规范

本仓库采用“源代码包固定、章节 JSON 增量导入”的方式更新网站。不要在每章更新时重新上传整套网站源码。

## Dot / Codex 交付格式

每个待导入章节提供：

- `patches/chapter-NN.json`：单章结构化数据。
- `patches/manifest.json`：本批次全部章节的清单。

章节 JSON 沿用当前第五章的字段结构，至少包括：

- `id`、`title`、`status`、`selfStudy`、`source`
- `tasks`、`sections`、`audit`、`cards`、`quiz`、`shortQuestions`、`pageAudit`

`source` 至少提供“大纲”“教材”“目录”“逐页读取”四项核查记录。若给出印刷页码范围（例如 `P56–68`），`pageAudit` 必须逐页覆盖该范围且页码不能重复。

清单格式：

```json
{
  "schemaVersion": 1,
  "chapters": [
    {
      "id": "06",
      "title": "章节标题",
      "file": "chapter-06.json",
      "operation": "add"
    }
  ]
}
```

## 冲突策略

- `add`：只允许新增；目标章节已存在且内容不同则拒绝导入。
- `upsert`：明确授权的修订；必须填写 `reason`。可选填写 `expectedExistingSha256` 防止覆盖非预期版本。
- `replace`：只允许替换已存在章节；必须填写 `reason`。
- 内容完全相同的重复导入视为幂等操作，不会重复写入。
- JSON 文件与 manifest 必须一一对应；重复章节号、重复条目 ID、字段缺失、页码不完整都会使验证失败。

## 批次与部署

1. Dot / Codex 按既定正序、倒序工作，避免制作同一章节。
2. 汇总时把所有待导入章节 JSON 和 manifest 放进 `patches/`。
3. 推送后，`Validate Chapter Imports` 自动恢复固定源码包、检查清单与章节内容，并执行网站构建；此流程不部署网站。
4. 全部章节汇总完成、冲突解决后，再更新 `deploy/DEPLOY_NOW` 文件内容，触发一次 GitHub Pages 部署。也可在 Actions 中手动运行部署工作流。
5. 部署后检查线上入口、章节数量、第四/第五章内容及手机/桌面布局。

## 学习进度与教材隐私

- 构建只替换 `chapters/NN.json` 的学习内容，不修改网站应用运行时代码、进度存储键或导入/导出逻辑。
- 网站保持同一 GitHub Pages 域名和路径；浏览器本地存储不会因静态文件重新部署而被清除。跨设备进度仍以网站现有导出/导入功能迁移。
- 只允许提交章节 JSON、清单和网站构建代码。教材 PDF、PPT、讲义及其他原始课件不得进入仓库、源码归档或 Pages 发布目录。
