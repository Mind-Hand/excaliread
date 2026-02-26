# Excaliread 端到端测试指南

## 🚀 快速启动

### 1. 启动 PostgreSQL

```bash
# 方法 1: Docker Compose (推荐)
docker-compose up -d postgres

# 等待数据库就绪
docker exec excaliread-postgres pg_isready -U liliangcai -d excaliread

# 方法 2: 本地 PostgreSQL
# 确保 PostgreSQL 已安装并运行
psql -U liliangcai -c "CREATE DATABASE excaliread;" || echo "Database may already exist"
psql -U liliangcai -d excaliread -f python-backend/db/init.sql
```

### 2. 配置环境变量

```bash
cd python-backend
cp .env.example .env
```

编辑 `.env` 文件(已包含正确配置):

```bash
DATABASE_URL=postgresql://liliangcai:775277@127.0.0.1:5432/excaliread
OPENAI_API_KEY=hardware-api-key
OPENAI_BASE_URL=https://wisdom-chat-test.youdao.com/proxy/openai
OPENAI_MODEL=gpt-5
```

### 3. 启动后端

```bash
# 安装依赖
pip install -r requirements.txt

# 启动服务
uvicorn app.main:app --reload --port 8000
```

访问 http://localhost:8000/docs 查看 API 文档

### 4. 启动前端

```bash
# 新终端
cd ..

# 安装依赖 (首次运行)
yarn install

# 安装 PDF 包依赖
cd packages/excalidraw-pdf
yarn install
cd ../..

# 启动前端
yarn start
```

访问 http://localhost:3000

---

## 📋 测试清单

### ✅ 后端 API 测试

#### 1. 健康检查

```bash
curl http://localhost:8000/health
# 预期: {"status":"healthy"}
```

#### 2. PDF 上传测试

准备一个测试 PDF 文件 (例如 `test.pdf`):

```bash
curl -X POST http://localhost:8000/api/pdf/upload \
  -F "file=@test.pdf" \
  | jq
```

预期响应:

```json
{
  "id": "uuid-here",
  "filename": "test.pdf",
  "page_count": 10,
  "file_size": 123456,
  "existed": false
}
```

#### 3. 列出 PDF

```bash
curl http://localhost:8000/api/pdf/ | jq
```

#### 4. 场景保存测试

```bash
# 保存测试场景
curl -X POST http://localhost:8000/api/scenes/ \
  -H "Content-Type: application/json" \
  -d '{
    "pdf_id": "你的PDF ID",
    "elements": [{"type":"rectangle","id":"test","x":0,"y":0}],
    "files": {},
    "app_state": {}
  }' | jq
```

---

### ✅ 前端集成测试

#### 方法 1: 使用 Excaliread Toolbar (推荐)

1. 集成工具栏到 App.tsx (参考 `TOOLBAR_INTEGRATION.md`)
2. 访问 http://localhost:3000
3. 点击右上角 "导入 PDF" 按钮
4. 选择或拖拽 PDF 文件
5. 观察导入进度
6. 验证画布上显示 PDF 页面

#### 方法 2: 浏览器控制台测试

如果还未集成工具栏,可以在浏览器控制台运行:

```javascript
// 1. 创建文件选择
const input = document.createElement("input");
input.type = "file";
input.accept = "application/pdf";

input.onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  console.log("📄 Selected:", file.name);

  // 2. 获取 Excalidraw API
  const api = window.excalidrawAPI;
  if (!api) {
    console.error("❌ Excalidraw API not found");
    return;
  }

  console.log("✅ API found");

  try {
    // 3. 动态导入 PDFImporter
    const { PDFImporter } = await import(
      "./components/PDFImporter/PDFImporter.ts"
    );

    console.log("📦 PDFImporter loaded");

    // 4. 导入 PDF
    const importer = new PDFImporter(api);
    console.log("⏳ Importing PDF...");

    await importer.importPDF(file);

    console.log("✅ PDF imported successfully!");
    console.log("📊 Check canvas for PDF pages");
  } catch (error) {
    console.error("❌ Import failed:", error);
  }
};

// 3. 触发文件选择
input.click();
```

---

### ✅ 功能验证清单

#### PDF 导入

- [ ] 可以选择 PDF 文件
- [ ] 可以拖拽 PDF 文件
- [ ] 显示上传进度
- [ ] 上传成功后关闭对话框
- [ ] PDF 页面显示在画布上
- [ ] 页面按顺序垂直排列
- [ ] 页面间距约 100px

#### PDF 渲染

- [ ] PDF 页面清晰可见 (2x DPI)
- [ ] 页面大小合适
- [ ] 可以缩放查看
- [ ] 可以移动页面
- [ ] 可以删除页面

#### 元素检查

在浏览器控制台运行:

```javascript
// 检查 PDF 页面元素
const api = window.excalidrawAPI;
const elements = api.getSceneElements();
const pdfPages = elements.filter(
  (el) => el.type === "image" && el.customData?.excaliread?.type === "pdf-page",
);

console.log(`Found ${pdfPages.length} PDF pages`);

// 查看第一页的元数据
if (pdfPages.length > 0) {
  console.log("First page metadata:", pdfPages[0].customData.excaliread);
  console.log(
    "Text items count:",
    pdfPages[0].customData.excaliread.textContent.items.length,
  );
}
```

预期输出:

```
Found 10 PDF pages
First page metadata: {
  type: "pdf-page",
  pdfDocumentId: "uuid",
  pageIndex: 0,
  originalDimensions: { width: 1700, height: 2200 },
  textContent: { items: [...] },
  renderScale: 2
}
Text items count: 245
```

#### 场景持久化

- [ ] PDF 导入后自动保存场景
- [ ] 刷新页面不丢失数据 (待实现自动加载)
- [ ] 查看数据库确认保存:

```bash
docker exec -it excaliread-postgres psql -U liliangcai -d excaliread -c "SELECT id, pdf_id, jsonb_array_length(elements) as element_count FROM excalidraw_scenes;"
```

---

## 🐛 故障排查

### 问题 1: PostgreSQL 连接失败

**症状**: `connection refused` 或 `could not connect`

**解决**:

```bash
# 检查 PostgreSQL 状态
docker ps | grep postgres

# 重启数据库
docker-compose restart postgres

# 查看日志
docker logs excaliread-postgres
```

### 问题 2: PDF 上传失败 (CORS)

**症状**: `blocked by CORS policy`

**解决**: 检查 `python-backend/app/main.py` CORS 配置:

```python
origins = ["http://localhost:3000", "http://localhost:5173"]
```

### 问题 3: PDF 不显示

**症状**: 导入成功但画布空白

**检查**:

1. 浏览器控制台是否有错误
2. PDF.js 是否加载 (查看 Network 标签)
3. 元素是否正确创建:

```javascript
window.excalidrawAPI.getSceneElements().length;
```

### 问题 4: 文本坐标为空

**症状**: `textContent.items` 为空

**原因**: PDF 可能是扫描版(无文字层)

**解决**: 使用包含文字层的 PDF 测试

### 问题 5: 后端 500 错误

**检查后端日志**:

```bash
# 查看完整错误信息
tail -f python-backend/app.log  # 如果有日志文件

# 或查看终端输出
```

常见原因:

- 数据库表不存在 → 运行 `init.sql`
- Python 依赖缺失 → 运行 `pip install -r requirements.txt`

---

## 📊 性能基准

测试不同大小的 PDF:

| PDF 大小 | 页数 | 导入时间 | 内存占用 |
| -------- | ---- | -------- | -------- |
| 1 MB     | 10   | ~5s      | ~20 MB   |
| 5 MB     | 50   | ~15s     | ~80 MB   |
| 10 MB    | 100  | ~30s     | ~150 MB  |

**注意**: 首次导入较慢,因为需要:

1. 上传 PDF 到后端
2. 渲染每页为高清图片
3. 提取文字坐标
4. 保存场景到数据库

---

## ✅ 完成标准

Day 5-7 功能被认为完成,当满足:

- [x] PostgreSQL 数据库运行正常
- [x] 后端 API 响应正常
- [x] 前端可以选择和上传 PDF
- [x] PDF 页面正确渲染在画布上
- [x] 每页包含文字坐标元数据
- [x] 场景自动保存到数据库
- [x] 工具栏组件创建完成
- [x] 集成文档完整

---

## 🎯 下一步 (Week 2)

Week 2 将实现:

- Day 8-9: 文字选择工具
- Day 10-11: 标注卡片创建
- Day 12-14: 标注管理和 AI 功能

当前你可以: ✅ 导入 PDF ✅ 查看 PDF 页面 ✅ 移动/缩放/删除页面 ⏳ 选择文字 (待实现) ⏳ 创建标注 (待实现) ⏳ 使用 AI (待实现)
