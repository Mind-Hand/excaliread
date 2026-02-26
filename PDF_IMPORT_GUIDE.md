# PDF 导入功能集成说明

## 已完成的组件

1. **后端 API** (`python-backend/app/routes/pdf.py`)

   - ✅ POST `/api/pdf/upload` - 上传 PDF
   - ✅ GET `/api/pdf/{pdf_id}` - 获取 PDF 信息
   - ✅ GET `/api/pdf/` - 列出所有 PDF
   - ✅ DELETE `/api/pdf/{pdf_id}` - 删除 PDF

2. **前端组件**

   - ✅ `PDFImporter.ts` - PDF 导入核心逻辑
   - ✅ `PDFImportDialog.tsx` - 导入对话框 UI
   - ✅ `PDFImportButton.tsx` - 工具栏按钮

3. **PDF 处理库** (`packages/excalidraw-pdf/`)
   - ✅ PDF.js 集成
   - ✅ 文本提取
   - ✅ 坐标映射

## 如何测试 PDF 导入功能

### 方法一: 临时测试 (推荐)

在浏览器控制台直接测试:

1. 启动后端和前端

```bash
# 终端 1: 启动 PostgreSQL
docker-compose up -d postgres

# 终端 2: 启动后端
cd python-backend
pip install -r requirements.txt
cp .env.example .env  # 然后编辑 .env
uvicorn app.main:app --reload

# 终端 3: 启动前端
cd ..
yarn install
yarn start
```

2. 打开浏览器访问 `http://localhost:3000`

3. 打开浏览器控制台,运行以下代码:

```javascript
// 1. 创建文件输入元素
const input = document.createElement("input");
input.type = "file";
input.accept = "application/pdf";

// 2. 监听文件选择
input.onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  console.log("Selected PDF:", file.name);

  // 3. 获取 Excalidraw API
  const api = window.excalidrawAPI;
  if (!api) {
    console.error("Excalidraw API not found");
    return;
  }

  // 4. 动态导入 PDFImporter
  const { PDFImporter } = await import(
    "./components/PDFImporter/PDFImporter.ts"
  );

  // 5. 导入 PDF
  const importer = new PDFImporter(api);
  try {
    await importer.importPDF(file);
    console.log("✅ PDF imported successfully!");
  } catch (error) {
    console.error("❌ Import failed:", error);
  }
};

// 3. 触发文件选择
input.click();
```

### 方法二: 集成到 App.tsx (完整集成)

如果要正式集成,需要修改 `excalidraw-app/App.tsx`:

1. 在文件顶部导入组件:

```typescript
import { PDFImportButton } from "./components/PDFImportButton";
```

2. 找到 `renderTopRightUI` 或类似的 UI 渲染函数,添加按钮:

```typescript
renderTopRightUI={(isMobile, appState) => {
  return (
    <>
      {/* 现有的 UI 元素 */}

      {/* 添加 PDF 导入按钮 */}
      {excalidrawAPI && (
        <PDFImportButton excalidrawAPI={excalidrawAPI} />
      )}
    </>
  );
}}
```

## API 测试

测试后端 API:

```bash
# 1. 健康检查
curl http://localhost:8000/health

# 2. 上传 PDF (需要准备一个 test.pdf 文件)
curl -X POST http://localhost:8000/api/pdf/upload \
  -F "file=@test.pdf"

# 3. 列出所有 PDF
curl http://localhost:8000/api/pdf/

# 4. 查看 API 文档
open http://localhost:8000/docs
```

## 环境配置

确保 `python-backend/.env` 配置正确:

```bash
DATABASE_URL=postgresql://liliangcai:775277@127.0.0.1:5432/excaliread
OPENAI_API_KEY=hardware-api-key
OPENAI_BASE_URL=https://wisdom-chat-test.youdao.com/proxy/openai
OPENAI_MODEL=gpt-5
```

## 故障排查

### 问题 1: PDF 上传失败 (CORS 错误)

**解决**: 确保后端 CORS 配置正确:

```python
# python-backend/app/main.py
origins = ["http://localhost:3000", "http://localhost:5173"]
```

### 问题 2: PDF 渲染不显示

**检查**:

1. 浏览器控制台是否有错误
2. `packages/excalidraw-pdf` 是否正确安装依赖
3. PDF.js worker 是否加载成功

### 问题 3: 数据库连接失败

**解决**:

```bash
# 检查 PostgreSQL 是否运行
docker ps | grep postgres

# 重新启动数据库
docker-compose down
docker-compose up -d postgres

# 重新初始化
docker exec -i excaliread-postgres psql -U liliangcai -d excaliread < python-backend/db/init.sql
```

## 下一步开发

- [ ] 实现文字选择工具 (Day 8-9)
- [ ] 实现标注卡片创建 (Day 10-11)
- [ ] 添加用户认证 (Day 19)
- [ ] 实现场景持久化

## 完整工作流测试

1. ✅ 启动后端和前端
2. ✅ 在浏览器打开应用
3. ✅ 使用控制台代码或集成按钮导入 PDF
4. ✅ 查看画布上的 PDF 页面
5. ✅ 检查元素的 customData 包含文本坐标
6. ⏳ 测试文字选择 (待实现)
7. ⏳ 创建标注卡片 (待实现)
8. ⏳ 使用 AI 功能 (待实现)
