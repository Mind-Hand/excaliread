# Excaliread Toolbar 集成指南

## 方法: 将 Excaliread Toolbar 添加到 App.tsx

### 步骤 1: 导入组件

在 `excalidraw-app/App.tsx` 文件顶部添加导入:

```typescript
import { ExcalireadToolbar } from "./components/ExcalireadToolbar";
```

### 步骤 2: 添加工具栏到 JSX

在 `App.tsx` 的 `<Excalidraw>` 组件**内部**添加工具栏:

找到这一行:

```tsx
<Excalidraw
  ...
>
  <AppMainMenu ... />
  <AppWelcomeScreen ... />
  {/* 在这里添加 */}
  <ExcalireadToolbar excalidrawAPI={excalidrawAPI} />
  ...
</Excalidraw>
```

### 完整示例

```tsx
export default function App() {
  // ... 现有代码

  return (
    <div
      style={{ height: "100%" }}
      className={clsx("excalidraw-app", {
        "is-collaborating": isCollaborating,
      })}
    >
      <Excalidraw
        ref={excalidrawRefCallback}
        // ... 其他 props
      >
        <AppMainMenu
          onCollabDialogOpen={onCollabDialogOpen}
          isCollaborating={isCollaborating}
          isCollabEnabled={!isCollabDisabled}
          theme={appTheme}
          setTheme={(theme) => setAppTheme(theme)}
          refresh={() => forceRefresh((prev) => !prev)}
        />

        <AppWelcomeScreen
          onCollabDialogOpen={onCollabDialogOpen}
          isCollabEnabled={!isCollabDisabled}
        />

        {/* ✨ 添加 Excaliread 工具栏 */}
        <ExcalireadToolbar excalidrawAPI={excalidrawAPI} />

        {/* ... 其他组件 */}
      </Excalidraw>
    </div>
  );
}
```

### 步骤 3: 重启开发服务器

```bash
yarn start
```

### 验证

启动后,你应该在右上角看到一个工具栏:

- 显示 "Excaliread" 品牌
- "导入 PDF" 按钮
- MVP 标签和版本号

点击 "导入 PDF" 按钮应该打开 PDF 导入对话框。

## 位置说明

工具栏默认位置: `top: 12px; right: 12px;`

如果与其他 UI 元素冲突,可以在 `ExcalireadToolbar.scss` 中调整位置:

```scss
.excaliread-toolbar {
  top: 60px; // 调整垂直位置
  right: 12px; // 调整水平位置
}
```

## 移动端适配

工具栏已支持响应式设计:

- 移动端隐藏部分文本,只显示图标
- 自动调整间距和尺寸
