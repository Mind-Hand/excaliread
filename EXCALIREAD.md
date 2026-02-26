# Excaliread

**AI 赋能的沉浸式阅读工具** - 在无限画布上进行 PDF 阅读、标注和知识管理

Excaliread = Excalidraw 无限画布 + NotebookLM 的 AI 大脑 + MarginNote 的交互体验 + Readwise 的记忆系统

## 🚀 快速开始

### 前置条件

- Node.js 18+
- Python 3.11+
- PostgreSQL 14+ (或使用 Docker)
- Docker & Docker Compose (可选)

### 方式一: Docker Compose (推荐)

```bash
# 1. 克隆仓库
git clone <your-repo-url>
cd excalidraw

# 2. 切换到 excaliread 分支
git checkout excaliread

# 3. 配置后端环境变量
cd python-backend
cp .env.example .env
# 编辑 .env 文件,填入你的 API 密钥

# 4. 启动服务
cd ..
docker-compose up -d postgres

# 5. 安装前端依赖
yarn install

# 6. 安装 PDF.js
cd packages/excalidraw-pdf
yarn add pdfjs-dist@^4.0.379

# 7. 启动前端开发服务器
cd ../..
yarn start

# 前端访问: http://localhost:3000
```

### 方式二: 本地开发

```bash
# 1. 启动 PostgreSQL (确保数据库已创建)
psql -U liliangcai -c "CREATE DATABASE excaliread;"

# 2. 运行初始化脚本
psql -U liliangcai -d excaliread -f python-backend/db/init.sql

# 3. 安装 Python 依赖
cd python-backend
pip install -r requirements.txt

# 4. 配置环境变量
cp .env.example .env
# 编辑 .env

# 5. 启动后端
uvicorn app.main:app --reload --port 8000

# 6. 新终端: 安装前端依赖并启动
cd ..
yarn install
yarn start
```

## 📁 项目结构

```
excaliread/
├── packages/
│   ├── excalidraw/              # Excalidraw 核心库
│   └── excalidraw-pdf/          # PDF 扩展包 (新增)
│       ├── src/
│       │   ├── types/           # TypeScript 类型定义
│       │   ├── tools/           # 自定义工具 (文字选择等)
│       │   └── utils/           # PDF加载、坐标映射
│       └── package.json
│
├── excalidraw-app/              # 前端应用 (待修改)
│
├── python-backend/              # FastAPI 后端 (新增)
│   ├── app/
│   │   ├── main.py              # 主应用
│   │   ├── routes/              # API 路由
│   │   ├── services/            # AI 服务
│   │   └── db/                  # 数据库模型
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
│
├── docker-compose.yml           # Docker 配置
└── README.md
```

## ✨ 核心功能 (MVP)

### 已完成 ✅

- ✅ 项目结构搭建
- ✅ PostgreSQL 数据库配置
- ✅ Python 后端框架 (FastAPI)
- ✅ PDF 扩展包基础 (@excalidraw/excalidraw-pdf)
- ✅ 类型定义 (PDFPageImageElement, AnnotationCardElement)
- ✅ PDF 加载工具 (PDF.js 集成)
- ✅ 坐标映射工具
- ✅ AI 服务 (OpenAI 代理配置)
- ✅ PDF 上传 API (去重、文本提取)
- ✅ PDF 导入 UI 组件 (拖拽上传)
- ✅ PDF 页面渲染到画布 (2x DPI)
- ✅ 场景持久化 (自动保存到 PostgreSQL)
- ✅ Excaliread 工具栏组件
- ✅ PDF.js worker 配置

### 进行中 🔨

- 🔨 文字选择工具 (Week 2)
- 🔨 标注卡片创建器 (Week 2)
- 🔨 AI 功能集成 (Week 3)

### 待开发 ⏳

- ⏳ 用户认证 (Week 3)
- ⏳ 知识图谱 (阶段 4)
- ⏳ 间隔重复系统 (阶段 4)
- ⏳ 社区功能 (阶段 2-3)

## 🛠️ 开发指南

### 前端开发

```bash
# 启动开发服务器
yarn start

# 类型检查
yarn test:typecheck

# 运行测试
yarn test

# 代码格式化
yarn fix
```

### 后端开发

```bash
cd python-backend

# 启动开发服务器 (热重载)
uvicorn app.main:app --reload

# API 文档
# 访问 http://localhost:8000/docs
```

### 数据库管理

```bash
# 连接数据库
psql -U liliangcai -d excaliread

# 查看表
\dt

# 重置数据库
psql -U liliangcai -c "DROP DATABASE excaliread;"
psql -U liliangcai -c "CREATE DATABASE excaliread;"
psql -U liliangcai -d excaliread -f python-backend/db/init.sql
```

## 🧪 测试

### 功能测试检查清单

- [ ] PDF 导入: 上传 10 页 PDF → 画布显示 10 张图片
- [ ] 文字提取: 查看元素 customData,确认文本坐标正确
- [ ] 文字选择: 拖动选择 PDF 文字 → 显示黄色高亮
- [ ] 创建卡片: 释放鼠标 → 生成卡片并连线
- [ ] AI 摘要: 选中文字,点击摘要 → 生成总结
- [ ] AI 翻译: 选中英文,点击翻译 → 输出中文
- [ ] 数据持久化: 刷新页面 → 标注保留

## 📝 开发计划

查看完整计划: `/Users/admin/.claude/plans/nifty-mapping-kurzweil.md`

### Week 1: PDF 导入和基础渲染 ✅ (已完成)

- ✅ Day 1-2: 项目搭建
- ✅ Day 3-4: PDF 导入功能
- ✅ Day 5-7: PDF 渲染到画布和场景持久化

**进度**: 100% (7/7 天) - Week 1 完成! 🎉

### Week 2: 文字选择和标注系统 (下一步)

- ⏳ Day 8-9: 自定义文字选择工具
- ⏳ Day 10-11: 标注卡片创建
- ⏳ Day 12-14: 标注管理

### Week 3: AI 功能和收尾

- ⏳ Day 15-16: AI 后端服务
- ⏳ Day 17-18: AI 前端集成
- ⏳ Day 19: 用户认证
- ⏳ Day 20-21: 优化和测试

**整体进度**: 33% (7/21 天)

## 🤝 贡献

欢迎提交 Issue 和 Pull Request!

## 📄 License

MIT License

## 🙏 致谢

- [Excalidraw](https://github.com/excalidraw/excalidraw) - 核心画布库
- [PDF.js](https://mozilla.github.io/pdf.js/) - PDF 渲染引擎
- [FastAPI](https://fastapi.tiangolo.com/) - Python Web 框架
- [OpenAI](https://openai.com/) & [Anthropic](https://www.anthropic.com/) - AI 能力
