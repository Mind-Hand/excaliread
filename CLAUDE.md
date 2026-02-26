# CLAUDE.md

## Project Overview

**Excaliread** = Excalidraw infinite canvas reading + NotebookLM AI brain + MarginNote interaction + Readwise memory system

- **Core Value**: AI-powered immersive reading tool for PDF reading, annotation, and knowledge management on infinite canvas
- **Target Users**: Students, researchers, knowledge workers
- **Differentiator**: Spatial thinking on infinite canvas + AI intelligent assistance

## Project Structure

Monorepo with clear separation between core library, PDF extension, application, and backend:

```
excaliread/
├── packages/
│   ├── excalidraw/              # Core Excalidraw library (minimize changes)
│   ├── excalidraw-pdf/          # NEW: PDF extension package
│   │   └── src/
│   │       ├── types/elements.ts       # PDFPageImageElement, AnnotationCardElement
│   │       ├── tools/PDFTextSelectionTool.ts  # Text selection on PDF
│   │       └── utils/
│   │           ├── pdfLoader.ts         # PDF.js integration
│   │           ├── textExtractor.ts     # Text position extraction
│   │           └── coordinateMapper.ts  # Coordinate transforms
│   ├── common/                  # @excalidraw/common
│   ├── element/                 # @excalidraw/element
│   ├── math/                    # @excalidraw/math
│   └── utils/                   # @excalidraw/utils
│
├── excaliread-app/              # Main application (based on excalidraw-app)
│   ├── components/
│   │   ├── PDFImporter/         # PDF import dialog & service
│   │   │   ├── PDFImportDialog.tsx
│   │   │   ├── PDFImportButton.tsx
│   │   │   └── PDFImporter.ts
│   │   ├── AnnotationTools/     # Annotation card system (Week 2)
│   │   │   ├── CardCreator.tsx
│   │   │   ├── AIActionMenu.tsx
│   │   │   └── AnnotationContextMenu.tsx
│   │   ├── AIPanel/             # AI sidebar (Week 3)
│   │   │   ├── AISidebar.tsx
│   │   │   ├── SummarizeButton.tsx
│   │   │   ├── TranslateButton.tsx
│   │   │   └── QAInput.tsx
│   │   ├── Auth/                # Authentication (Week 3)
│   │   │   ├── LoginForm.tsx
│   │   │   └── RegisterForm.tsx
│   │   └── ExcalireadToolbar.tsx
│   ├── data/
│   │   ├── SceneStorage.ts
│   │   └── AuthService.ts
│   ├── api/
│   │   ├── AIService.ts
│   │   └── PDFService.ts
│   ├── hooks/
│   │   ├── usePDFTextSelection.ts
│   │   └── useAnnotationCard.ts
│   └── App.tsx
│
├── python-backend/              # FastAPI backend
│   ├── app/
│   │   ├── main.py              # FastAPI app entry
│   │   ├── routes/
│   │   │   ├── pdf.py           # PDF upload/management
│   │   │   ├── scenes.py        # Scene persistence
│   │   │   ├── ai.py            # AI services (summarize/qa/translate)
│   │   │   └── auth.py          # JWT authentication
│   │   ├── services/
│   │   │   ├── ai_service.py    # OpenAI/Claude integration
│   │   │   └── pdf_service.py   # PDF processing
│   │   ├── db/
│   │   │   ├── models.py        # SQLAlchemy models
│   │   │   ├── connection.py    # DB connection
│   │   │   └── migrations/
│   │   └── utils/auth.py
│   ├── requirements.txt
│   └── Dockerfile
│
├── docker-compose.yml
├── mvp_plan.md                  # Full MVP specification
└── CLAUDE.md                    # This file
```

## Technical Architecture

### Frontend

- **React 19.2** + **TypeScript 5.9** + **Vite**
- **@excalidraw/excalidraw** - Core canvas library
- **PDF.js 4.10.38** - PDF parsing and rendering
- PDF pages rendered as 2x DPI PNG ImageElements with text metadata in `customData`

### Backend

- **Python 3.11+** + **FastAPI**
- **PostgreSQL** (Host: 127.0.0.1, DB: excaliread, User: liliangcai)
- **SQLAlchemy** ORM
- **OpenAI API / Anthropic Claude API** for AI features

### Key Data Types

- `PDFPageImageElement`: ExcalidrawImageElement with `customData.excaliread` containing page index, text content items with normalized bounds (0-1)
- `AnnotationCardElement`: ExcalidrawTextElement with linked source reference and AI metadata

### Database Tables

- `users` - User accounts with JWT auth
- `pdf_documents` - PDF metadata, file hash (SHA-256 dedup), text content (JSONB)
- `excalidraw_scenes` - Scene elements/files/appState (JSONB), linked to PDF
- `annotations` - Annotation index for fast querying

## Development Workflow

1. **Package Development**: Work in `packages/*` for editor features
2. **App Development**: Work in `excaliread-app/` for app-specific features
3. **Backend Development**: Work in `python-backend/` for API features
4. **Testing**: Always run `yarn test:update` before committing
5. **Type Safety**: Use `yarn test:typecheck` to verify TypeScript

## Development Commands

```bash
# Frontend
yarn install                     # Install dependencies
yarn start                       # Start dev server (http://localhost:3000)
yarn test:typecheck              # TypeScript type checking
yarn test:update                 # Run all tests (with snapshot updates)
yarn fix                         # Auto-fix formatting and linting

# Backend
cd python-backend
pip install -r requirements.txt  # Install Python deps
uvicorn app.main:app --reload --port 8000  # Start backend

# Database
docker-compose up -d postgres    # Start PostgreSQL
```

## Architecture Notes

### Package System

- Uses Yarn workspaces for monorepo management
- Internal packages use path aliases (see `vitest.config.mts`)
- Build system uses esbuild for packages, Vite for the app
- TypeScript throughout with strict configuration

### API Endpoints

- `POST /api/pdf/upload` - Upload PDF (dedup by SHA-256)
- `GET /api/pdf/` - List user PDFs
- `GET /api/pdf/{id}` - Get PDF metadata
- `DELETE /api/pdf/{id}` - Delete PDF
- `POST /api/scenes/` - Save/update scene
- `GET /api/scenes/{pdf_id}` - Load scene
- `POST /api/ai/summarize` - AI text summarization
- `POST /api/ai/qa` - AI question answering
- `POST /api/ai/translate` - AI translation

### Mock Auth (MVP)

- Default user ID: `00000000-0000-0000-0000-000000000001`
- To be replaced with JWT auth in Week 3

---

## MVP Implementation Plan

### Current Progress

**Week 1: PDF Import & Rendering** - COMPLETE (90%)

- [x] Project scaffolding (excalidraw fork, excalidraw-pdf package, Python backend)
- [x] PostgreSQL database setup with models
- [x] Docker Compose dev environment
- [x] PDFImportDialog component (upload UI with drag-and-drop)
- [x] PDF.js integration (render pages to 2x DPI PNG)
- [x] Text extraction with normalized coordinates
- [x] PDFPageImageElement type definitions
- [x] Backend PDF upload API with deduplication
- [x] PDF pages as ImageElement on canvas
- [x] Text position metadata in customData
- [x] Scene save/load to PostgreSQL
- [ ] **BLOCKING**: Fix TypeScript compilation errors in excalidraw-pdf types
- [ ] E2E test: import PDF and view on canvas

### Week 2: Text Selection & Annotation System - NOT STARTED

- [ ] Implement PDFTextSelectionTool
  - Click position → text item mapping
  - Drag selection with yellow highlight rectangle
  - Register custom tool in Excalidraw
- [ ] Implement CardCreator
  - AnnotationCardElement type
  - Selected text → annotation card flow
  - Arrow connection between card and PDF source
  - Sticky note style cards
- [ ] Annotation management
  - Context menu (edit/delete/AI operations)
  - Save/load annotations to database
  - Optimize text selection UX
- [ ] Test: select text, create cards, save/load persistence

### Week 3: AI Features & Completion - NOT STARTED

- [ ] AI backend service (ai_service.py)
  - Summarize (GPT-4o-mini)
  - Question answering (GPT-4o)
  - Translate (Claude 3.5 Sonnet)
- [ ] AI API routes (/api/ai/\*)
- [ ] Frontend AI integration
  - AIService.ts client
  - AI action buttons on annotation cards
  - Summarize, Q&A, Translate workflows
- [ ] User authentication
  - JWT auth middleware
  - Register/login endpoints
  - Protected API routes
- [ ] Testing & optimization
  - PDF rendering cache, lazy loading
  - UI/UX polish (loading states, error messages)
  - End-to-end testing
  - Bug fixes

### Known Issues

1. **TypeScript errors in excalidraw-pdf**: `ExcalidrawImageElement` and `ExcalidrawTextElement` not properly exported from Excalidraw types
2. **Module resolution**: `@excalidraw/excalidraw-pdf` not found in PDFImporter.ts
3. **FileId branding**: `string` not assignable to branded `FileId` type

### Post-MVP Roadmap

- **Phase 2** (2 weeks): Share links, Fork mechanism
- **Phase 3** (3 weeks): Community feed, subscriptions, rankings
- **Phase 4** (2 weeks): Knowledge graph, spaced repetition memory system
- **Long-term**: Multi-format support (web pages, notes), Frame plugin architecture

### Performance Targets

- Import 50-page PDF: < 30s
- First canvas render: < 2s
- Text selection response: < 100ms
- AI summary response: < 3s

---

## Key Reference Files

| File | Purpose |
| --- | --- |
| `mvp_plan.md` | Full MVP specification with code examples |
| `packages/excalidraw-pdf/src/utils/pdfLoader.ts` | PDF.js integration |
| `packages/excalidraw-pdf/src/utils/coordinateMapper.ts` | Coordinate math |
| `excalidraw-app/components/PDFImporter/PDFImporter.ts` | Import orchestration |
| `excalidraw-app/components/ExcalireadToolbar.tsx` | Custom toolbar |
| `python-backend/app/routes/pdf.py` | PDF API endpoints |
| `python-backend/app/routes/scenes.py` | Scene persistence API |
| `python-backend/app/db/models.py` | SQLAlchemy models |
