# Excaliread MVP 实现计划

## 项目概述

**Excaliread** = Excalidraw 无限画布阅读 + NotebookLM 的 AI 大脑 + MarginNote 的交互体验 + Readwise 的记忆系统

### 产品定位

- **核心价值**: AI 赋能的沉浸式阅读工具,在无限画布上进行 PDF 阅读、标注和知识管理
- **目标用户**: 学生、研究人员、知识工作者
- **差异化**: 结合无限画布的空间思维能力和 AI 的智能辅助

### MVP 范围(第一阶段 - 3 周)

1. PDF 导入和阅读
2. 卡片式标注系统(选中文本 → 生成卡片 → 连线)
3. AI 能力:自动摘要、实时问答、上下文翻译
4. 云端存储(PostgreSQL)
5. 基础用户认证

### 后续阶段

- **阶段 2** (2 周): 分享链接、Fork 机制
- **阶段 3** (3 周): 社区广场、用户订阅、热门排行
- **阶段 4** (2 周): 知识图谱、间隔重复记忆系统
- **长期**: 多格式支持(网页、笔记)、升级到 Frame 插件架构

---

## 技术架构

### 总体方案: 混合策略

**MVP 阶段(方案 2)**: PDF 转图片元素

- 每页 PDF 用 PDF.js 渲染为高清 PNG
- 作为 Excalidraw 的 ImageElement 插入画布
- 提取文字位置存储在 customData 中
- 自定义工具实现文字选择

**升级路径(方案 3)**: 后续演进为 Frame 插件架构

- 开发 Excalidraw 渲染插件系统
- PDF 在 Frame 内原生渲染
- 保持向后兼容

### 技术栈

#### 前端

- **React 19.2** + **TypeScript 5.9**
- **@excalidraw/excalidraw** - 核心画布库
- **PDF.js** - PDF 解析和渲染
- **IndexedDB** - 本地图片缓存
- **React Query** - 服务器状态管理
- **Zustand** - 客户端状态管理

#### 后端

- **Python 3.11+** + **FastAPI**
- **PostgreSQL** - 主数据库
  - Host: 127.0.0.1
  - Database: excaliread
  - User: liliangcai
  - Password: 775277
- **SQLAlchemy** - ORM
- **OpenAI API / Anthropic Claude API** - AI 能力

#### 基础设施

- **Docker** + **Docker Compose** - 本地开发环境
- **Vite** - 前端构建工具
- **nginx** - 反向代理(生产环境)

---

## 数据模型设计

### PostgreSQL Schema

```sql
-- 用户表
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(255) UNIQUE NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- PDF文档元数据
CREATE TABLE pdf_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  filename VARCHAR(500) NOT NULL,
  file_size BIGINT NOT NULL,
  page_count INT NOT NULL,
  file_hash VARCHAR(64) NOT NULL,  -- SHA-256, 用于去重
  storage_path TEXT,  -- 文件存储路径(如使用对象存储)
  text_content JSONB,  -- 全文索引用: {0: "page 1 text...", 1: "page 2 text..."}
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_user_docs (user_id),
  INDEX idx_file_hash (file_hash)
);

-- Excalidraw场景(每个PDF对应一个场景)
CREATE TABLE excalidraw_scenes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pdf_id UUID REFERENCES pdf_documents(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  elements JSONB NOT NULL,  -- Excalidraw元素数组
  files JSONB NOT NULL,     -- 二进制文件元数据{fileId: {mimeType, dataURL, created}}
  app_state JSONB,          -- Excalidraw AppState
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(pdf_id)
);

-- 标注卡片索引(可选,用于快速查询)
CREATE TABLE annotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scene_id UUID REFERENCES excalidraw_scenes(id) ON DELETE CASCADE,
  element_id VARCHAR(255) NOT NULL,  -- Excalidraw element.id
  annotation_type VARCHAR(50),  -- 'card', 'highlight'
  pdf_page INT NOT NULL,
  selected_text TEXT,
  ai_metadata JSONB,  -- {operation: 'summarize', model: 'gpt-4', timestamp: ...}
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_scene (scene_id),
  INDEX idx_page (scene_id, pdf_page)
);

-- 全文搜索索引(PostgreSQL FTS)
CREATE INDEX idx_pdf_text_search ON pdf_documents
  USING gin (to_tsvector('english', text_content::text));
```

### 前端数据结构

#### PDFPageImageElement

```typescript
type PDFPageImageElement = ExcalidrawImageElement & {
  customData: {
    excaliread: {
      type: "pdf-page";
      pdfDocumentId: string;
      pageIndex: number;
      originalDimensions: { width: number; height: number };
      textContent: {
        items: Array<{
          text: string;
          // 归一化坐标(0-1),相对于元素左上角
          bounds: { x: number; y: number; width: number; height: number };
          fontSize: number;
          fontFamily: string;
        }>;
      };
      renderScale: number; // 渲染时的DPI倍率
    };
  };
};
```

#### AnnotationCardElement

```typescript
type AnnotationCardElement = ExcalidrawTextElement & {
  customData: {
    excaliread: {
      type: "annotation-card";
      linkedTo: {
        pageElementId: string; // 指向PDFPageImageElement
        textSelection: {
          startItemIndex: number; // textContent.items的索引
          endItemIndex: number;
          selectedText: string;
        };
      };
      aiMetadata?: {
        operation: "summarize" | "translate" | "qa";
        originalText?: string; // AI处理前的原文
        prompt?: string;
        model: string;
        timestamp: number;
      };
    };
  };
};
```

---

## 核心功能实现

### 1. PDF 导入流程

#### 前端组件

**位置**: `excaliread-app/components/PDFImporter/PDFImportDialog.tsx`

```typescript
class PDFImporter {
  async importPDF(file: File): Promise<void> {
    // 1. 上传PDF到后端,获取文档ID
    const pdfDoc = await this.uploadPDF(file);

    // 2. 使用PDF.js解析PDF
    const pdf = await pdfjs.getDocument(URL.createObjectURL(file)).promise;

    // 3. 逐页处理
    const elements: PDFPageImageElement[] = [];
    const files: BinaryFiles = {};

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);

      // 3a. 渲染页面为高清图片(2x DPI)
      const scale = 2.0;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      await page.render({
        canvasContext: canvas.getContext("2d")!,
        viewport,
      }).promise;

      const blob = await new Promise<Blob>(
        (resolve) => canvas.toBlob(resolve, "image/png")!,
      );

      // 3b. 提取文字位置
      const textContent = await page.getTextContent();
      const textItems = textContent.items.map((item) => ({
        text: item.str,
        bounds: this.normalizeBounds(item.transform, viewport),
        fontSize: item.height,
        fontFamily: item.fontName,
      }));

      // 3c. 创建ImageElement
      const fileId = nanoid() as FileId;
      const dataURL = await this.blobToDataURL(blob);

      files[fileId] = {
        mimeType: "image/png",
        id: fileId,
        dataURL,
        created: Date.now(),
      };

      const element: PDFPageImageElement = {
        type: "image",
        id: nanoid(),
        x: 100,
        y: 100 + (pageNum - 1) * (viewport.height / scale + 100),
        width: viewport.width / scale,
        height: viewport.height / scale,
        fileId,
        status: "saved",
        customData: {
          excaliread: {
            type: "pdf-page",
            pdfDocumentId: pdfDoc.id,
            pageIndex: pageNum - 1,
            originalDimensions: {
              width: viewport.width,
              height: viewport.height,
            },
            textContent: { items: textItems },
            renderScale: scale,
          },
        },
        // ... 其他必需的Excalidraw属性
      };

      elements.push(element);
    }

    // 4. 更新Excalidraw场景
    this.excalidrawAPI.updateScene({
      elements: [...this.excalidrawAPI.getSceneElements(), ...elements],
    });

    // 5. 保存到数据库
    await this.saveScene(
      pdfDoc.id,
      this.excalidrawAPI.getSceneElements(),
      files,
    );
  }

  private normalizeBounds(transform: number[], viewport: PDFPageViewport) {
    // PDF.js的transform是[scaleX, skewY, skewX, scaleY, x, y]
    const [scaleX, , , scaleY, x, y] = transform;
    return {
      x: x / viewport.width,
      y: 1 - y / viewport.height, // PDF坐标系是底部向上
      width: scaleX / viewport.width,
      height: scaleY / viewport.height,
    };
  }
}
```

#### 后端 API

**位置**: `python-backend/app/routes/pdf.py`

```python
from fastapi import APIRouter, UploadFile, Depends
from sqlalchemy.orm import Session
import hashlib

router = APIRouter()

@router.post("/upload")
async def upload_pdf(
    file: UploadFile,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    # 1. 计算文件hash,检查去重
    content = await file.read()
    file_hash = hashlib.sha256(content).hexdigest()

    existing = db.query(PDFDocument).filter_by(
        user_id=user_id,
        file_hash=file_hash
    ).first()

    if existing:
        return {"id": str(existing.id), "existed": True}

    # 2. 使用PyPDF2提取文本(用于全文搜索)
    pdf_reader = PyPDF2.PdfReader(BytesIO(content))
    text_content = {}
    for i, page in enumerate(pdf_reader.pages):
        text_content[i] = page.extract_text()

    # 3. 存储PDF文件(这里简化为存数据库,生产环境应用对象存储)
    doc = PDFDocument(
        user_id=user_id,
        filename=file.filename,
        file_size=len(content),
        page_count=len(pdf_reader.pages),
        file_hash=file_hash,
        file_data=content,  # 生产环境改为storage_path
        text_content=text_content
    )

    db.add(doc)
    db.commit()

    return {"id": str(doc.id), "page_count": doc.page_count}
```

---

### 2. 文字选择与标注

#### 自定义工具

**位置**: `packages/excalidraw-pdf/src/tools/PDFTextSelectionTool.ts`

```typescript
export class PDFTextSelectionTool {
  name = "pdf-text-selection";
  private selectionStart: { elementId: string; itemIndex: number } | null =
    null;
  private highlightElementId: string | null = null;

  onPointerDown(
    e: PointerEvent,
    appState: AppState,
    elementsMap: Map<string, ExcalidrawElement>,
  ) {
    // 1. 获取点击位置的元素
    const clickedElement = this.getElementAtPoint(
      e.clientX,
      e.clientY,
      appState,
      elementsMap,
    );

    if (!clickedElement || !isPDFPageElement(clickedElement)) {
      return false; // 不是PDF元素,不处理
    }

    // 2. 转换为元素局部坐标
    const localPoint = this.screenToElementLocal(
      e.clientX,
      e.clientY,
      clickedElement,
      appState,
    );

    // 3. 查找点击的文字项
    const textItems = clickedElement.customData.excaliread.textContent.items;
    const itemIndex = textItems.findIndex((item) => {
      const bounds = this.denormalizeBounds(item.bounds, clickedElement);
      return this.pointInRect(localPoint, bounds);
    });

    if (itemIndex !== -1) {
      this.selectionStart = { elementId: clickedElement.id, itemIndex };
      return true;
    }

    return false;
  }

  onPointerMove(
    e: PointerEvent,
    appState: AppState,
    elementsMap: Map<string, ExcalidrawElement>,
  ): ExcalidrawElement[] {
    if (!this.selectionStart) return [];

    const pageElement = elementsMap.get(
      this.selectionStart.elementId,
    ) as PDFPageImageElement;
    const localPoint = this.screenToElementLocal(
      e.clientX,
      e.clientY,
      pageElement,
      appState,
    );

    const textItems = pageElement.customData.excaliread.textContent.items;
    const currentItemIndex = textItems.findIndex((item) => {
      const bounds = this.denormalizeBounds(item.bounds, pageElement);
      return this.pointInRect(localPoint, bounds);
    });

    if (currentItemIndex === -1) return [];

    // 计算选择范围的边界框
    const startIdx = Math.min(this.selectionStart.itemIndex, currentItemIndex);
    const endIdx = Math.max(this.selectionStart.itemIndex, currentItemIndex);
    const bounds = this.calculateTextRangeBounds(
      pageElement,
      textItems.slice(startIdx, endIdx + 1),
    );

    // 创建/更新高亮矩形
    const highlight: ExcalidrawRectangleElement = {
      type: "rectangle",
      id: this.highlightElementId || nanoid(),
      ...bounds,
      opacity: 30,
      fillStyle: "solid",
      backgroundColor: "#ffff00",
      strokeWidth: 0,
      // ... 其他必需属性
    };

    if (!this.highlightElementId) {
      this.highlightElementId = highlight.id;
    }

    return [highlight];
  }

  onPointerUp(
    e: PointerEvent,
    appState: AppState,
    elementsMap: Map<string, ExcalidrawElement>,
  ) {
    if (!this.selectionStart || !this.highlightElementId) return null;

    const pageElement = elementsMap.get(
      this.selectionStart.elementId,
    ) as PDFPageImageElement;
    const highlight = elementsMap.get(this.highlightElementId);

    // 提取选中文字
    const localPoint = this.screenToElementLocal(
      e.clientX,
      e.clientY,
      pageElement,
      appState,
    );
    const textItems = pageElement.customData.excaliread.textContent.items;
    const endItemIndex = textItems.findIndex((item) => {
      const bounds = this.denormalizeBounds(item.bounds, pageElement);
      return this.pointInRect(localPoint, bounds);
    });

    const startIdx = Math.min(this.selectionStart.itemIndex, endItemIndex);
    const endIdx = Math.max(this.selectionStart.itemIndex, endItemIndex);
    const selectedText = textItems
      .slice(startIdx, endIdx + 1)
      .map((item) => item.text)
      .join(" ");

    // 返回标注创建信息
    const result = {
      pageElementId: pageElement.id,
      pageIndex: pageElement.customData.excaliread.pageIndex,
      textSelection: {
        startItemIndex: startIdx,
        endItemIndex: endIdx,
        selectedText,
      },
      highlightBounds: {
        x: highlight.x,
        y: highlight.y,
        width: highlight.width,
        height: highlight.height,
      },
    };

    // 重置状态
    this.selectionStart = null;
    this.highlightElementId = null;

    return result;
  }

  private denormalizeBounds(
    normalizedBounds: Rectangle,
    element: PDFPageImageElement,
  ): Rectangle {
    return {
      x: normalizedBounds.x * element.width,
      y: normalizedBounds.y * element.height,
      width: normalizedBounds.width * element.width,
      height: normalizedBounds.height * element.height,
    };
  }

  private calculateTextRangeBounds(
    pageElement: PDFPageImageElement,
    items: Array<{ bounds: Rectangle }>,
  ): Rectangle {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;

    items.forEach((item) => {
      const bounds = this.denormalizeBounds(item.bounds, pageElement);
      minX = Math.min(minX, bounds.x);
      minY = Math.min(minY, bounds.y);
      maxX = Math.max(maxX, bounds.x + bounds.width);
      maxY = Math.max(maxY, bounds.y + bounds.height);
    });

    return {
      x: pageElement.x + minX,
      y: pageElement.y + minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }
}
```

#### 标注卡片创建器

**位置**: `excaliread-app/components/AnnotationTools/CardCreator.tsx`

```typescript
export class CardCreator {
  createAnnotationCard(
    selectedText: string,
    sourceLink: { pageElementId: string; textSelection: any },
    position: { x: number; y: number },
  ): { card: AnnotationCardElement; arrow: ExcalidrawArrowElement } {
    const card: AnnotationCardElement = {
      type: "text",
      id: nanoid(),
      x: position.x,
      y: position.y,
      width: 300,
      height: 150,
      text: selectedText,
      fontSize: 16,
      fontFamily: FONT_FAMILY.Virgil,
      textAlign: "left",
      verticalAlign: "top",
      backgroundColor: "#fff9e6", // 便利贴黄色
      strokeColor: "#666",
      strokeWidth: 2,
      customData: {
        excaliread: {
          type: "annotation-card",
          linkedTo: sourceLink,
        },
      },
      // ... 其他属性
    };

    // 创建连接箭头
    const pageElement = this.getElement(sourceLink.pageElementId);
    const arrow: ExcalidrawArrowElement = {
      type: "arrow",
      id: nanoid(),
      startBinding: {
        elementId: sourceLink.pageElementId,
        fixedPoint: [0.5, 0.5], // PDF页面中心点(简化)
      },
      endBinding: {
        elementId: card.id,
        fixedPoint: [0.5, 0], // 卡片顶部中心
      },
      strokeColor: "#999",
      strokeWidth: 2,
      // ... 其他属性
    };

    return { card, arrow };
  }
}
```

---

### 3. AI 功能集成

#### 前端 AI 服务

**位置**: `excaliread-app/api/AIService.ts`

```typescript
export class AIService {
  private baseURL = "/api/ai";

  async summarize(
    text: string,
    options?: { maxLength?: number },
  ): Promise<string> {
    const response = await fetch(`${this.baseURL}/summarize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, max_length: options?.maxLength }),
    });

    if (!response.ok) throw new Error("Summarization failed");

    const data = await response.json();
    return data.summary;
  }

  async questionAnswer(context: string, question: string): Promise<string> {
    const response = await fetch(`${this.baseURL}/qa`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ context, question }),
    });

    if (!response.ok) throw new Error("Q&A failed");

    const data = await response.json();
    return data.answer;
  }

  async translate(
    text: string,
    targetLang: string,
    context?: string,
  ): Promise<string> {
    const response = await fetch(`${this.baseURL}/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, target_language: targetLang, context }),
    });

    if (!response.ok) throw new Error("Translation failed");

    const data = await response.json();
    return data.translation;
  }
}
```

#### 后端 AI 服务

**位置**: `python-backend/app/services/ai_service.py`

```python
from openai import AsyncOpenAI
from anthropic import AsyncAnthropic

class AIService:
    def __init__(self):
        self.openai_client = AsyncOpenAI(api_key=os.getenv("OPENAI_API_KEY"))
        self.anthropic_client = AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

    async def summarize(self, text: str, max_length: int = 200) -> str:
        """生成文本摘要"""
        prompt = f"""请用简洁的中文总结以下内容,不超过{max_length}字:

{text}

摘要:"""

        response = await self.openai_client.chat.completions.create(
            model="gpt-4o-mini",  # 性价比高
            messages=[{"role": "user", "content": prompt}],
            max_tokens=max_length,
            temperature=0.3
        )

        return response.choices[0].message.content.strip()

    async def question_answer(self, context: str, question: str) -> str:
        """基于上下文回答问题"""
        prompt = f"""根据以下上下文回答问题:

上下文:
{context}

问题: {question}

请用简洁清晰的中文回答:"""

        response = await self.openai_client.chat.completions.create(
            model="gpt-4o",  # Q&A需要更强的理解能力
            messages=[{"role": "user", "content": prompt}],
            max_tokens=500,
            temperature=0.5
        )

        return response.choices[0].message.content.strip()

    async def translate(self, text: str, target_language: str, context: str = None) -> str:
        """基于上下文的智能翻译"""
        context_hint = f"\n\n背景信息: {context}" if context else ""

        prompt = f"""请将以下英文翻译成{target_language},要求:
1. 结合专业领域术语准确翻译
2. 保持学术/专业语境
3. 流畅自然的表达{context_hint}

原文:
{text}

译文:"""

        response = await self.anthropic_client.messages.create(
            model="claude-3-5-sonnet-20241022",  # Claude翻译质量更好
            max_tokens=1000,
            messages=[{"role": "user", "content": prompt}]
        )

        return response.content[0].text.strip()
```

#### AI 路由

**位置**: `python-backend/app/routes/ai.py`

```python
from fastapi import APIRouter, Depends
from app.services.ai_service import AIService

router = APIRouter()
ai_service = AIService()

@router.post("/summarize")
async def summarize(request: SummarizeRequest):
    summary = await ai_service.summarize(request.text, request.max_length)
    return {"summary": summary}

@router.post("/qa")
async def question_answer(request: QARequest):
    answer = await ai_service.question_answer(request.context, request.question)
    return {"answer": answer}

@router.post("/translate")
async def translate(request: TranslateRequest):
    translation = await ai_service.translate(
        request.text,
        request.target_language,
        request.context
    )
    return {"translation": translation}
```

---

### 4. 数据持久化

#### 前端存储服务

**位置**: `excaliread-app/data/SceneStorage.ts`

```typescript
import { Pool } from "pg"; // 注意:浏览器端不直接访问PG,需要通过后端API

export class SceneStorage {
  private apiBase = "/api/scenes";

  async saveScene(
    pdfId: string,
    elements: ExcalidrawElement[],
    files: BinaryFiles,
    appState: AppState,
  ): Promise<void> {
    // 序列化数据
    const payload = {
      pdf_id: pdfId,
      elements: JSON.stringify(elements),
      files: JSON.stringify(this.serializeFiles(files)),
      app_state: JSON.stringify(this.serializeAppState(appState)),
    };

    const response = await fetch(`${this.apiBase}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) throw new Error("Failed to save scene");
  }

  async loadScene(pdfId: string): Promise<{
    elements: ExcalidrawElement[];
    files: BinaryFiles;
    appState: Partial<AppState>;
  } | null> {
    const response = await fetch(`${this.apiBase}/${pdfId}`);

    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Failed to load scene");

    const data = await response.json();

    return {
      elements: JSON.parse(data.elements),
      files: this.deserializeFiles(JSON.parse(data.files)),
      appState: JSON.parse(data.app_state),
    };
  }

  private serializeFiles(files: BinaryFiles): Array<FileData> {
    return Object.entries(files).map(([id, file]) => ({
      id,
      mimeType: file.mimeType,
      dataURL: file.dataURL,
      created: file.created,
    }));
  }

  private deserializeFiles(filesArray: Array<FileData>): BinaryFiles {
    const files: BinaryFiles = {};
    filesArray.forEach((file) => {
      files[file.id] = file;
    });
    return files;
  }
}
```

#### 后端存储服务

**位置**: `python-backend/app/routes/scenes.py`

```python
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.db.models import ExcalidrawScene

router = APIRouter()

@router.post("/")
async def save_scene(
    request: SaveSceneRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    # 检查PDF是否属于该用户
    pdf = db.query(PDFDocument).filter_by(
        id=request.pdf_id,
        user_id=user_id
    ).first()

    if not pdf:
        raise HTTPException(status_code=404, detail="PDF not found")

    # 保存或更新场景
    scene = db.query(ExcalidrawScene).filter_by(pdf_id=request.pdf_id).first()

    if scene:
        scene.elements = request.elements
        scene.files = request.files
        scene.app_state = request.app_state
        scene.updated_at = datetime.utcnow()
    else:
        scene = ExcalidrawScene(
            pdf_id=request.pdf_id,
            user_id=user_id,
            elements=request.elements,
            files=request.files,
            app_state=request.app_state
        )
        db.add(scene)

    db.commit()
    return {"success": True}

@router.get("/{pdf_id}")
async def load_scene(
    pdf_id: str,
    db: Session = Depends(get_db),
    user_id: str = Depends(get_current_user_id)
):
    scene = db.query(ExcalidrawScene).filter_by(
        pdf_id=pdf_id,
        user_id=user_id
    ).first()

    if not scene:
        raise HTTPException(status_code=404, detail="Scene not found")

    return {
        "elements": scene.elements,
        "files": scene.files,
        "app_state": scene.app_state,
        "updated_at": scene.updated_at.isoformat()
    }
```

---

## 项目结构

```
excaliread/
├── packages/
│   ├── excalidraw/              # 原Excalidraw核心(尽量不改动)
│   └── excalidraw-pdf/          # 新增:PDF扩展包
│       ├── src/
│       │   ├── tools/
│       │   │   └── PDFTextSelectionTool.ts
│       │   ├── types/
│       │   │   └── elements.ts   # PDFPageImageElement, AnnotationCardElement
│       │   ├── utils/
│       │   │   ├── pdfLoader.ts
│       │   │   ├── textExtractor.ts
│       │   │   └── coordinateMapper.ts
│       │   └── index.ts
│       └── package.json
│
├── excaliread-app/              # 基于excalidraw-app修改
│   ├── components/
│   │   ├── PDFImporter/
│   │   │   ├── PDFImportDialog.tsx
│   │   │   ├── PDFImportButton.tsx
│   │   │   └── PDFPageList.tsx
│   │   ├── AnnotationTools/
│   │   │   ├── CardCreator.tsx
│   │   │   ├── AIActionMenu.tsx
│   │   │   └── AnnotationContextMenu.tsx
│   │   ├── AIPanel/
│   │   │   ├── AISidebar.tsx
│   │   │   ├── SummarizeButton.tsx
│   │   │   ├── TranslateButton.tsx
│   │   │   └── QAInput.tsx
│   │   └── Auth/
│   │       ├── LoginForm.tsx
│   │       └── RegisterForm.tsx
│   ├── data/
│   │   ├── SceneStorage.ts
│   │   └── AuthService.ts
│   ├── api/
│   │   ├── AIService.ts
│   │   └── PDFService.ts
│   ├── hooks/
│   │   ├── usePDFTextSelection.ts
│   │   └── useAnnotationCard.ts
│   ├── App.tsx                  # 集成PDF功能
│   └── index.html
│
├── python-backend/
│   ├── app/
│   │   ├── main.py              # FastAPI应用
│   │   ├── routes/
│   │   │   ├── auth.py
│   │   │   ├── pdf.py
│   │   │   ├── scenes.py
│   │   │   └── ai.py
│   │   ├── services/
│   │   │   ├── ai_service.py
│   │   │   └── pdf_service.py
│   │   ├── db/
│   │   │   ├── connection.py
│   │   │   ├── models.py
│   │   │   └── migrations/
│   │   └── utils/
│   │       └── auth.py
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
│
├── docker-compose.yml           # PostgreSQL + Backend + Frontend
├── package.json                 # Monorepo根配置
└── README.md
```

---

## 实施计划(3 周 MVP)

### Week 1: PDF 导入和基础渲染

#### Day 1-2: 项目搭建

- [ ] Fork Excalidraw 仓库,创建 excaliread 分支
- [ ] 创建`packages/excalidraw-pdf`包
- [ ] 搭建 Python 后端项目结构
- [ ] 配置 PostgreSQL 数据库,运行迁移脚本
- [ ] 配置 Docker Compose 开发环境

#### Day 3-4: PDF 导入功能

- [ ] 实现`PDFImportDialog`组件(上传 UI)
- [ ] 实现 PDF.js 集成,渲染 PDF 页面为图片
- [ ] 实现文本提取逻辑(`textExtractor.ts`)
- [ ] 创建`PDFPageImageElement`类型定义
- [ ] 后端实现 PDF 上传 API(`/api/pdf/upload`)

#### Day 5-7: PDF 渲染到画布

- [ ] 实现将 PDF 页面作为 ImageElement 插入 Excalidraw
- [ ] 存储文本位置元数据到`customData`
- [ ] 实现场景保存到 PostgreSQL
- [ ] 实现场景加载
- [ ] 测试:导入 PDF,在画布上查看

**交付物**: 能导入 PDF,以图片形式在画布上显示,数据持久化

---

### Week 2: 文字选择和标注系统

#### Day 8-9: 自定义文字选择工具

- [ ] 实现`PDFTextSelectionTool`
- [ ] 实现点击位置到文字项的映射
- [ ] 实现拖动选择,显示高亮矩形
- [ ] 在 Excalidraw 中注册自定义工具

#### Day 10-11: 标注卡片创建

- [ ] 实现`CardCreator`类
- [ ] 创建`AnnotationCardElement`类型
- [ ] 实现选中文字 → 创建卡片流程
- [ ] 实现卡片与 PDF 源位置的箭头连接
- [ ] 添加卡片样式(便利贴风格)

#### Day 12-14: 标注管理

- [ ] 实现标注上下文菜单(编辑/删除/AI 操作)
- [ ] 实现标注数据保存到数据库
- [ ] 实现标注加载和恢复
- [ ] 优化文字选择交互体验
- [ ] 测试:选择文字,创建卡片,保存加载

**交付物**: 完整的文字选择和标注工作流

---

### Week 3: AI 功能和收尾

#### Day 15-16: AI 后端服务

- [ ] 配置 OpenAI/Claude API 密钥
- [ ] 实现`ai_service.py`(摘要/问答/翻译)
- [ ] 实现 AI 路由(`/api/ai/*`)
- [ ] 测试 AI 接口

#### Day 17-18: AI 前端集成

- [ ] 实现`AIService.ts`客户端
- [ ] 在标注卡片上添加 AI 操作按钮
- [ ] 实现摘要功能(一键总结选中文字)
- [ ] 实现问答功能(基于上下文提问)
- [ ] 实现翻译功能(上下文感知翻译)

#### Day 19: 用户认证

- [ ] 实现简单的用户注册/登录
- [ ] 添加 JWT 认证中间件
- [ ] 保护 API 端点

#### Day 20-21: 优化和测试

- [ ] 性能优化(PDF 渲染缓存,图片懒加载)
- [ ] UI/UX 打磨(加载状态,错误提示)
- [ ] 端到端测试
- [ ] 修复 bug
- [ ] 编写用户文档

**交付物**: 完整 MVP,包含 PDF 阅读、标注、AI 辅助功能

---

## 验证计划

### 功能测试

1. **PDF 导入**

   - 上传 10 页 PDF → 画布上显示 10 张图片
   - 查看文本元数据是否正确提取
   - 刷新页面,数据是否持久化

2. **文字选择**

   - 在 PDF 页面上拖动选择文字 → 显示黄色高亮
   - 释放鼠标 → 弹出标注菜单
   - 点击"创建卡片" → 生成卡片并连线

3. **AI 功能**

   - 选中一段学术文字,点击"摘要" → 生成简洁总结
   - 点击"翻译" → 输出中文翻译
   - 点击"提问",输入"这段话的核心观点是什么?" → 获得答案

4. **数据持久化**
   - 创建标注,刷新页面 → 标注保留
   - 登出再登录 → 数据恢复

### 性能基准

- 导入 50 页 PDF: < 30 秒
- 首次渲染画布: < 2 秒
- 文字选择响应: < 100ms
- AI 摘要响应: < 3 秒

---

## 关键文件清单

### 需要创建的新文件

- `packages/excalidraw-pdf/src/types/elements.ts` - PDF 元素类型定义
- `packages/excalidraw-pdf/src/tools/PDFTextSelectionTool.ts` - 文字选择工具
- `packages/excalidraw-pdf/src/utils/pdfLoader.ts` - PDF 加载器
- `packages/excalidraw-pdf/src/utils/textExtractor.ts` - 文本提取器
- `excaliread-app/components/PDFImporter/PDFImportDialog.tsx` - 导入对话框
- `excaliread-app/components/AnnotationTools/CardCreator.tsx` - 卡片创建器
- `excaliread-app/api/AIService.ts` - AI 服务客户端
- `excaliread-app/data/SceneStorage.ts` - 场景存储
- `python-backend/app/services/ai_service.py` - AI 服务实现
- `python-backend/app/routes/pdf.py` - PDF 路由
- `python-backend/app/routes/scenes.py` - 场景路由
- `python-backend/app/routes/ai.py` - AI 路由

### 需要修改的现有文件

- `excaliread-app/App.tsx` - 集成 PDF 导入按钮,注册自定义工具
- `packages/excalidraw/types.ts` - (可选)扩展类型定义
- `excaliread-app/index.html` - 添加 PDF.js CDN

---

## 风险和缓解

### 风险 1: PDF 文字提取不准确

- **原因**: PDF 格式复杂,扫描版 PDF 无文字层
- **缓解**:
  - 使用 PDF.js 的`getTextContent()` API,支持大多数 PDF
  - 对扫描版 PDF,MVP 阶段提示用户"不支持",后续集成 OCR

### 风险 2: 图片质量 vs 文件大小

- **原因**: 高清 PDF 转图片占用大量存储
- **缓解**:
  - 使用渐进式渲染(先低清,后高清)
  - 压缩 PNG 图片(pngquant)
  - 后续升级到方案 3(原生 PDF 渲染)

### 风险 3: AI 成本

- **原因**: 大量摘要/翻译请求可能产生高额 API 费用
- **缓解**:
  - 使用 GPT-4o-mini(成本低)
  - 限制每次请求的 token 数
  - 后续实现缓存(相同文本不重复调用)

### 风险 4: 坐标映射复杂度

- **原因**: 画布缩放/平移,元素变换,PDF 坐标系转换
- **缓解**:
  - 使用归一化坐标(0-1)存储文字位置
  - 参考 Excalidraw 现有的坐标转换工具函数
  - 充分测试不同缩放级别

---

## 后续迭代路线图

### 阶段 2: 分享和协作(2 周)

- 生成公开分享链接(只读)
- Fork 机制:复制他人的标注场景到自己账户
- 基础权限管理

### 阶段 3: 社区功能(3 周)

- 社区广场:浏览热门标注场景
- 用户关注/订阅
- 标注场景点赞/收藏
- 热门排行榜

### 阶段 4: 高级功能(迭代)

- 知识图谱:AI 自动关联相关标注
- 间隔重复系统:定期推送复习提醒
- 网页剪藏:导入在线文章
- 手写笔记支持
- 升级到 Frame 插件架构(方案 3)

---

## 开发环境配置

### 前置条件

- Node.js 18+
- Python 3.11+
- PostgreSQL 14+
- Docker & Docker Compose

### 本地开发启动

```bash
# 1. 克隆仓库
git clone https://github.com/yourusername/excaliread.git
cd excaliread

# 2. 安装前端依赖
yarn install

# 3. 启动PostgreSQL
docker-compose up -d postgres

# 4. 配置后端环境变量
cd python-backend
cp .env.example .env
# 编辑.env,填入API密钥

# 5. 安装Python依赖
pip install -r requirements.txt

# 6. 运行数据库迁移
alembic upgrade head

# 7. 启动后端
uvicorn app.main:app --reload --port 8000

# 8. 启动前端(新终端)
cd ..
yarn start

# 访问 http://localhost:3000
```

---

## 总结

Excaliread MVP 通过以下技术方案实现核心价值:

1. **PDF → 图片元素**: 快速集成,利用 Excalidraw 现有能力
2. **文字元数据**: 归一化坐标存储,支持精确选择
3. **卡片标注**: 扩展 TextElement,customData 存储链接关系
4. **AI 赋能**: Python 后端 + OpenAI/Claude API
5. **云端存储**: PostgreSQL + JSONB 存储 Excalidraw 场景

**3 周交付完整 MVP**,后续可平滑升级到 Frame 插件架构,实现更强大的多 PDF 混合阅读体验。
